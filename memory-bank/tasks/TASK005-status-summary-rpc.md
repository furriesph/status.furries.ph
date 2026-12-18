# TASK005 - One aggregate database read per collector run

**Status:** In review (local worktree, not committed; database migration not applied)
**Created:** 2026-12-17

## Request

Cut the collector's Supabase requests per run from about 64 to 4 without changing any published service, rule or message. Part of the platform cost-reduction work (workstream 5).

## Acceptance criteria

- Operations and platform probes read one shared `POST /rest/v1/rpc/status_operations_summary` per run; no HEAD count requests and no per-table reads remain.
- The database function is service_role only, SECURITY INVOKER, `search_path=''`, `lock_timeout=2s`, and returns a version, counts and booleans only.
- Status, evidence and message per service are identical to the former probes for the same data.
- A lock wait (`busy`), the 5 s in-function time budget (`budget`) or a cancelled statement (57014) is an Unknown gap, never an outage.
- Database capacity and product limits share one privileged metrics scrape. This is a separate change stacked on the summary change: the summary change alone is complete and green (5 Supabase requests per run), and dropping the metrics change never breaks the collector.
- No feature probe or service is removed; reminder-email code and cadence are untouched (the function only reads `planning_notification_outbox`).

## Design

- `scripts/probes/platform-targets.mjs`: `PLATFORM_TARGETS` (moved unchanged) and the 20 unique `PLATFORM_TABLES`.
- `scripts/probes/status-summary.mjs`: memoized loader (`createStatusSummaryLoader`), `summaryQueue` and `summaryCounts`. Body `{p_since: run time - 15 min, p_now: run time, p_tables}`; 256 KiB response bound; 429 `rate-limit`, 5xx `server` (or `timeout` for code 57014), other non-2xx `denied`, bad shape `invalid`, network or parse error `failed`.
- `operations.mjs` and `platform.mjs` take a `summary` option; `collect()` creates one shared loader per run. Latency is own work minus the wait on the shared promise plus the shared request's duration.
- Platform table read errors: `schema` access gap, `server` outage, `busy` and `budget` the "could not be verified" gap, anything else the unexpected-response gap.
- Metrics sharing (separate change): `createSupabaseMetricsLoader` in `supabase.mjs`, created and forwarded as `supabaseMetrics` by `collect()` and `probe()` in `status-core.mjs`; 429, 5xx and other non-2xx keep their exact branches. Tested by `supabase-metrics-sharing.test.mjs`.
- Database: partners.furries.ph `supabase/migrations/20261217040000_status_operations_summary.sql` and `supabase/tests/database/status_operations_summary.test.sql` (25 pgTAP assertions, rolled-back outbox fixtures, exact per-queue deltas, service_role grants on the 11 section tables and 20 platform tables, key sets, 22023 rejections, budget case).

## Progress log

### 2026-12-17

- Implemented the collector change; adapted the operations and platform tests and added `status-summary.test.mjs`.
- Implemented the metrics sharing as a separate change on top, with `supabase-metrics-sharing.test.mjs`.
- Local checks: `pnpm typecheck`, `pnpm test` (104 of 104; baseline 74; 100 of 100 with the summary change alone), `pnpm validate:data` (43 services) and `pnpm build` pass.
- Differential harness, old per-table probes against the new probes on the same simulated data (database 200/429/503/403, provider and public API failures): 31,500 comparisons, 0 differences in status, evidence or message.
- Production dry runs of the migration, forced to roll back: grants, configuration, 11 ok sections, 20 platform tables, missing-table schema gap, one-day outbox parity with direct counts, exact fixture deltas, 5 rejected inputs and the budget case all passed; the pgTAP file itself ran 25 of 25 ok. Cold call 409 ms, warm 9.9 ms. Nothing persisted.
- Not done here: applying the migration, `pnpm monitor` live parity against production, deployment.
- Review fix: the metrics wiring in `status-core.mjs` and the metrics wording in these docs moved out of the summary change into the metrics change. Checked on a clean copy of HEAD: HEAD plus the summary change passes 100 of 100 tests and `validate:data`; HEAD plus both changes passes 104 of 104.
- Hourly metrics change (2026-12-18): `reusableMetricsObservations` in `status-core.mjs` skips the shared scrape unless the run minute is below 10 UTC or `STATUS_METRICS_EVERY_RUN=1`, and republishes the previous capacity and limits observations unchanged; missing, gap or older than 75 minutes previous observations force a scrape. New `supabase-metrics-hourly.test.mjs` (fake clock). Workflow env defaults the variable to 0. The page stale window for only these two components is 75 minutes (`observationStaleMs`, in the new env-free `app/lib/service-status.ts`, re-exported from `status.ts`); others keep 30 minutes. Tested in `metrics-stale-window.test.mjs`.

## Rollout gates

1. Apply the partners migration through the user-run Supabase path after `pnpm supabase:migrations:list` and `pnpm supabase:publish:dry-run`; never `--include-all` (production history has drifted from the repo). Run `supabase test db` with the new pgTAP file on a local stack or branch first.
2. Run `pnpm monitor` locally and compare status, evidence and message per service with the last published `status.json` during a quiet window.
3. Only then merge this collector change; the push to main triggers a collection immediately.
4. After a few runs, check edge logs: 4 Supabase requests per run and no HEAD requests from the collector.
5. Owner acceptance: a summary call cancelled by the 8 s statement timeout (PostgREST code 57014) is an Unknown gap, where a per-table read that timed out used to publish an outage for that service. Any other 5xx on the shared call, including a PGRST003 pool timeout (504), still publishes the server-error outage for all 12 platform services at once.
