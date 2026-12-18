# Furries PH Status

A public status dashboard for the Furries PH platform, including the API, registration, partner dashboard, social and moderation surfaces. It separates public reachability checks from capabilities that require additional monitoring so that an available web shell does not imply a working authenticated workflow.

Built with React 19, React Router 8 (SPA mode), Vite 8, TypeScript and Tailwind CSS 4, using pnpm 10.9 to match Partners v2.

## Local development

Use the Node version declared by the repository and install pnpm 10.9. `package.json` is the source of truth for commands.

```sh
pnpm install
pnpm dev
```

```sh
pnpm typecheck
pnpm test
pnpm validate:data
pnpm build
```

Collect fresh observations from the configured endpoints and provider APIs:

```sh
pnpm monitor
```

Collection makes network requests and updates generated public status data. Inspect the resulting diff before committing it. For a continuously refreshed local preview, run `pnpm monitor:watch` alongside `pnpm dev` or `pnpm preview`; it collects every 10 minutes by default and updates an existing preview build. Set `STATUS_MONITOR_INTERVAL_SECONDS` between 300 and 3600 only when a different local cadence is required.

## What the status means

- **Operational:** the configured check passed at its recorded time.
- **Degraded / outage:** the configured check or an active incident reports impact.
- **Maintenance:** a relevant maintenance record reports planned impact.
- **Unknown:** evidence is genuinely unavailable, invalid, stale or insufficient for the stated workflow; the detail explains why.
- **Not launched:** an explicitly configured prelaunch service.

The page identifies evidence and last-check times. Expanding a service shows three time-aware progress bars for observation freshness, the 3-second response-time budget and recorded 30-day success, followed by product capacity bars where the collector has a real ceiling. Each detail also separates observed evidence, possible causes and the next check. A striped bar means the collector has a count but no actual quota; it never estimates a limit. Observations older than 30 minutes are stale. History retains up to 30 days of measured samples; gaps are not successes. Sample availability is not continuous uptime or an SLA.

Daily UTC aggregates preserve the worst observed status and actual check counts while keeping the public feed small. Expand any service for its history and monitoring scope.

Internal workflows require fresh service-owned evidence even while their public landing pages respond successfully. Real platform reads, queue receipts and media checks replace heartbeat placeholders. Readable empty LAN, publishing and job queues report an idle operational state while explicitly not certifying live execution or delivery. Historical dates without samples display neutral No data. Review the inventory when a platform surface is added, renamed or retired.

## Monitoring and hosting

The browser uses a minute-bounded cache key when reading the public snapshot, so a manual refresh reaches the latest published data without invoking collector APIs. The existing `partners-api` Cloudflare Cron Trigger dispatches the GitHub Actions collector every 10 minutes (UTC minutes 07, 17, 27, 37, 47 and 57); GitHub Actions only runs the requested collection and publishes `status.json` and `feed.xml` to the public `status-data` branch. This makes at most 144 scheduled Cloudflare-account collections per day; browser refreshes only read the published feed every 10 minutes and do not call Cloudflare account APIs. Cloudflare delivery, Actions queueing and raw-file CDN caching can delay fresh data; the page's stale indicator is part of the operating model. The organization GitHub App needs `Actions: write` only for this repository, while the workflow needs `GITHUB_TOKEN` contents-write permission for `status-data`. Supabase project probes and Cloudflare account analytics require collector-only credentials. Queue counts and platform table checks come from one `status_operations_summary` database request per run, so the collector depends on that function existing in the partners database (migration `20261217040000_status_operations_summary.sql`); if it is missing, those 20 services show Unknown, never false health. Copy `.env.monitor.example` to the ignored `.env.monitor.local`; `pnpm monitor` loads this and ignored `.env.cloudflare.local`. Follow the runbook for local Wrangler refresh and GitHub secret mappings. Public provider incident feeds need no credentials.

Deploy as a static Cloudflare Pages project using `pnpm build` and output directory `build/client`. In production the app reads the public raw `status-data` branch file with its short public cache. The downloadable JSON and RSS links use the same public raw branch files. Configure `VITE_FEED_URL` as the corresponding `feed.xml` URL if a different public mirror is needed. Never add a browser token. Observation updates do not require a site rebuild. Local development defaults to `/status.json`. Set up `status.furries.ph` in the hosting dashboard only after a preview passes verification.

Repository setup and local checks do not establish that monitoring, DNS or production hosting are active. Verify each separately using the [runbook](docs/runbook.md).

## Repository guidance

- [AGENTS.md](AGENTS.md): instructions for AI contributors.
- [Memory Bank](memory-bank/projectbrief.md): architecture, current context and tracked tasks.
- [Runbook](docs/runbook.md): checks, incidents, maintenance and recovery.
- [Contributing](CONTRIBUTING.md) and [security policy](SECURITY.md).
- [Implementation plan](docs/implementation-plan.md).

## Infrastructure coverage

The 42-entry registry includes real Supabase read-only database queries, GoTrue readiness, database connection/storage headroom, live Supabase product capacity, Cloudflare Worker execution failures, live daily Worker usage, the live Cloudflare product inventory, zone HTTP 429/server errors, separate Discord and Telegram readiness, manual payment reconciliation and provider incident feeds. HTTP probes also detect rate limiting and slow responses. Every incident exposed by the configured Supabase and Cloudflare public summary feeds is automatically published as a scoped provider incident record, alongside operator-authored Markdown records. Generated records remain as resolved history once a successful later provider feed no longer lists them. They identify provider-wide impact without claiming that every dependent Furries PH workflow is affected. Supabase product limits publish live database disk and connection ceilings, Auth-user count, Realtime subscriptions and pooler capacity without exposing raw metrics. When the optional Management API credential is configured, the panel also shows aggregate Auth, Realtime, REST and Storage activity across the latest provider minute samples and the configured rolling-hour Auth limits. Sanity publishes live image, file and document-pool totals, with progress counters for the shared asset and document allowances when the project’s verified allowance variables are configured; a direct API rate-window counter is shown only if Sanity returns it. Cloudflare renders live account-wide daily Worker requests and CPU time against the account's configured dashboard quota, 15-minute zone response volume, HTTP 429 and 5xx rates, plus current product inventory. The known dashboard allowances for Workers requests, Observability events and build minutes are shown while any product use that has no collector response remains unavailable. Account analytics are sampled evidence, not exact billing totals; unavailable use is explicitly labelled and never estimated.

Database capacity and Supabase product limits scrape the privileged metrics endpoint only on the first collector run of each UTC hour (the :07 run). Other runs republish the previous capacity and limits observations unchanged, with their original check time, so the page shows their true age. The page keeps these two components current for 75 minutes, matching the reuse limit, and treats older checks as stale; every other component keeps the 30-minute window. A missing, failed or older than 75 minutes previous observation forces a fresh scrape. Owners can set the repository variable `STATUS_METRICS_EVERY_RUN` to `1` around registration openings to scrape on every run; any other value, including unset, keeps the hourly default.

Local live verification has confirmed Supabase query/auth/capacity, platform data reads, operational count queries, media delivery, Cloudflare Worker/zone analytics and both public provider feeds. Successful reads do not certify writes, payment checkout or idle delivery workflows. Cloudflare plan discovery returned HTTP 403; no request quota is invented. SMS telemetry observed no ready device/SIM. This does not establish scheduled production monitoring or deployment. See [TASK002](memory-bank/tasks/TASK002-provider-monitoring.md).
