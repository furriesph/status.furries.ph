# Actual platform telemetry verification

2026-09-10, Asia/Singapore. Supersedes the interim no-Unknown policy and earlier provider-monitoring verification report.

## Verified implementation

- All 42 configured components have concrete probes or an explicit prelaunch lifecycle. No registry entry depends on an unpopulated heartbeat file.
- Live database query, Auth readiness and product capacity metrics pass. Twelve platform domains perform bounded data reads; registration, social and survey discovery additionally exercise actual public API routes. These checks do not certify protected writes.
- Public media delivery verifies an existing image payload. CMS checks its expected signed-out redirect and independently verifies the Studio shell; it does not treat a Partners page as proof of Studio health.
- Live Worker invocation and zone HTTP response analytics are read; recent zone server errors are surfaced independently of provider-wide incidents. No account identifier is published.
- Discord and Telegram have distinct status components, so a problem with one does not hide the other. Payment records and hosted external checkout are separate components. Operational queue counts, backlog and recent receipts populate email, messaging, SMS, publishing, background jobs, payments and LAN details without sending messages or changing records.
- Missing, invalid, stale or insufficient evidence remains Unknown. Provider-wide incidents do not overwrite successful direct project checks.
- Every incident exposed by the public Supabase and Cloudflare summary feeds becomes a generated record scoped to its provider component. Records remain as resolved history when a successful later feed no longer lists them. Automated records show sanitized provider title, state, impact and timing only; provider payload bodies are never published, and the records do not claim impact to every application workflow.
- `pnpm monitor:watch` keeps a local preview build current. Production activation is separate.
- Every expanded service now presents the measured scope, time-aware signal bars for freshness, response-time budget and recorded 30-day success, plus observed evidence, possible causes and the next check. Supabase exposes real disk, database-connection and pooler headroom. Causes are explicitly diagnostic possibilities, never asserted as facts without evidence.

## Validation

`pnpm typecheck`, `pnpm test` (67 tests), live `pnpm monitor`, `pnpm validate:data`, and `pnpm build` passed. The local status page's Incident history view rendered all five records exposed by the two live provider summary feeds. Playwright verified the rendered progress-bar and diagnostic-detail flow at desktop and 390px mobile widths against the live snapshot, plus local network-mocked safe rendering of a Markdown incident update. Configured provider credentials, private origins and account identifiers were compared against every public/build artifact and were absent. Both local secret files are gitignored.

At 2026-09-09T21:13:06Z, collection reported 29 operational, four degraded, five unknown and one not launched. These are observations at that time; the live collector can change them. Screenshots: `output/status-actual-desktop.png`, `output/status-actual-mobile.png`, `output/status-actual-infrastructure.png`.

## What these checks do not prove

| Area | Limit of the evidence |
| --- | --- |
| SMS | Readiness is read, never tested by sending; monitoring must not enable sending or invent readiness |
| LAN | An idle LAN is a known idle operational state; synchronization is exercised only during a connected session |
| Payments | Records are read; they do not prove external checkout availability |
| Publishing and jobs | Readable queues without recent work are known idle operational states; active worker execution is outside the measured scope |

Instrumentation findings are separated from actual platform faults and idle activity. No messages, charges, identity changes, database mutations or production deployments were performed.
