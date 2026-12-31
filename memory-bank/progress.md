## 2026-09-13 - Correct Cloudflare account telemetry

- The request-limits service stays known when a supplemental optional meter is unavailable; Observability aggregates are shown only when a verified total is returned.

# Progress

## 2026-12-31 - Short links coverage (TASK007)

- `links.furries.ph` has its own check (`scripts/probes/links.mjs`). The registry has 44 components. The documented count of 42 had missed the Sanity media pools entry.

## 2026-12-31 - Reliable backup start (TASK006)

- GitHub ran `monitor-backup.yml` 27 times in 6.5 days instead of about 627 times. The `status-backup` Worker in `backup-worker/` now holds that job; the workflow stays as a last resort.
- Repository work only. The Worker is not deployed.

## 2026-12-17 - One aggregate database read per run (TASK005)

- Operations and platform probes share one `status_operations_summary` request per run. Supabase requests per run fall from about 64 to 5. Published services, rules and messages are unchanged (31,500 differential comparisons, 0 differences).
- A separate change on top shares one privileged metrics scrape between database capacity and product limits: 4 Supabase requests per run, identical results. It can be dropped without breaking the collector.
- A further change scrapes those metrics only on the first run of each UTC hour and republishes the previous capacity and limits observations on other runs (24 scrapes a day); `STATUS_METRICS_EVERY_RUN=1` restores every-run scraping. Tested in `supabase-metrics-hourly.test.mjs`.
- Lock waits, the in-function 5 s budget and a cancelled statement are Unknown gaps, never outages.
- Local typecheck, 104 tests (100 with the summary change alone), data validation and build pass.

## 2026-09-12 - Cloudflare-owned collector cadence

- Removed the GitHub Actions schedule. The platform API starts the collector six times per hour. A separate small workflow starts it when the last result is old, for example while the API is down. The collector still owns provider reads and observation/history publication; until a run succeeds, stale monitoring remains an honest visible failure state.

## 2026-09-10

- Initial implementation plan recorded before code changes.
- AI guidance, contribution/security templates and operational documentation added.
- Frontend and monitoring implementation completed in TASK001: 34 components, 30-day daily aggregates, incidents, maintenance and independent scheduled publication.
- `pnpm typecheck`, `pnpm test` (13 tests), `pnpm validate:data` and `pnpm build` passed. Production UI verified in Playwright at desktop/mobile sizes, including failure and incident fixtures; screenshots retained in ignored `output/`.
- Local collector observed 10 operational public endpoints and 24 unknown entries at 2026-09-09T20:32:57.292Z. See `docs/verification.md` for evidence boundaries.
- Production activation remains separate: remote publication, Actions, deployment configuration, DNS and live verification are not implied by repository readiness.

## TASK002 - 2026-09-10 (historical interim policy; superseded below)

Supersedes the initial unknown-state policy and 34-entry inventory above with 39 components and explicit degraded monitoring gaps. Added real Supabase database/auth/capacity probes, Cloudflare runtime/request analytics, provider incidents and expiring service heartbeat ingestion. Snapshot v2 and UI distinguish evidence and historical No data. Local live Supabase query/auth/capacity and both public provider feeds validated. Production activation remains separate. Integration checks and final evidence are tracked in TASK002.

## TASK002 latest telemetry revision - 2026-09-10

- Restored Unknown for genuinely unavailable or insufficient evidence; earlier blanket degraded-monitoring semantics are superseded.
- Replaced every registry heartbeat placeholder with real platform reads, operational telemetry or public media delivery checks; inventory remains 39.
- All live read paths succeeded. `monitor:watch` maintains fresh local preview data.
- No plan quota is invented. Idle delivery, payment and LAN paths retain honest Unknown where read success does not prove workflow availability.
- Current test suite: 52 passing. Final browser verification of this revision remains pending; TASK002 stays active. Production activation remains separate.
