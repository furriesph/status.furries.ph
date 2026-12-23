# TASK002 - Provider, database and capacity monitoring

**Status:** Active - integration verification and configuration gaps tracked
**Created:** 2026-09-10

## Request

Detect Supabase database issues, Cloudflare incidents, API/request limits and uptime problems; replace missing instrumentation with real telemetry; retain Unknown where evidence is genuinely unavailable (latest user policy).

## Acceptance criteria

- Real server-only Supabase read/auth/capacity checks and separate public provider incident feeds.
- Cloudflare account runtime and request-budget analytics, zone response errors, public endpoint limits and latency signals.
- Unknown only for genuinely unavailable/invalid/stale/insufficient evidence; degraded/outage require observed impact. Explicit lifecycle is not_launched; historical absent dates are No data.
- Real platform read, operations receipt/count and media probes replace all registry heartbeat placeholders; conservative dependency propagation.
- Collector secrets remain private, public summaries contain no raw rows/metrics/identifiers.
- Tests, data validation, build, rendered browser checks and live evidence are recorded separately from production activation.

## Subtasks

- [x] Implement provider/database/capacity and heartbeat checks.
- [x] Update schema, 40-service inventory and frontend evidence presentation.
- [x] Update AI guidance and operational configuration documentation.
- [x] Verify live Supabase query/auth/capacity and public provider feeds.
- [x] Complete final rendered verification for the latest telemetry revision (previous browser pass is historical).
- [ ] Obtain missing execution evidence without inventing health.
- [x] Live-verify Cloudflare account telemetry.
- [x] Replace placeholder heartbeat inventory with reviewed real platform/operations/media probes.

## Progress log

### 2026-09-12 - Cloudflare-owned production cadence

GitHub's internal schedule is removed. The platform API starts the collector six times per hour.

### 2026-09-10

Plan recorded in docs/provider-monitoring-plan.md. Server-only checks and v2 semantics implemented. Heartbeat inputs have an explicit local file contract; the workflow has no heartbeat file producer.

Final local integration checks passed: typecheck, 37 tests, live collection of 39 observations, data validation and production build. Playwright verified desktop/mobile rendering, stale/error/invalid feeds, incident override and recovery. Public artifact secret comparison passed. Future heartbeat timestamps are rejected independently. Evidence and remaining live gates are recorded in docs/provider-monitoring-verification.md. Account analytics and protected workflow producers remain outstanding; the task is not fully live-certified.

### 2026-09-10 - latest user policy and live telemetry

Unknown restored for genuinely unavailable evidence. Real platform reads, operational receipt/count queries and media checks replace every registry heartbeat placeholder. Plan quotas are not invented. Idle workflows retain Unknown. Local monitor:watch refreshes the preview.

### Final local verification — 2026-09-10
57 tests, typecheck, live collection, schema validation and build passed. Desktop/mobile Playwright verified 39 rendered observations, unknown/stale/failure behavior and recovery. Secret comparison passed. CMS gate/shell mismatch corrected. Continuous local preview collector running. Detailed current evidence and unresolved external barriers: docs/actual-telemetry-verification.md.

### Live account budget update — 2026-09-10
The collector now reads the actual Worker settings and account-wide request analytics.

### Collector publication lock — 2026-09-10
Added an exclusive local publication lock so the local watcher and an on-demand collection cannot collide while replacing status artifacts on Windows. Parallel collector verification, the full suite, data validation and build passed.

### Daily Cloudflare product limits — 2026-09-10
The collector now reads the live account inventory on every Cloudflare limits check and publishes actual UTC-day Worker requests alongside the active product rules.

### Supabase product limits — 2026-09-10
Added a direct metrics component for live database disk and connection ceilings/use, Realtime subscriptions and pooler capacity. It uses the same 80% capacity-warning threshold as the database capacity component. Plan allowances, MAU, egress and Storage billing usage remain stated as unavailable rather than inferred.

### Independent Discord and Telegram readiness — 2026-09-10
Split the former combined messaging component into direct Discord and Telegram status rows, so a problem with one cannot turn the other Unknown.

### Payment workflow boundary — 2026-09-10
Source inspection confirmed no hosted payment-provider integration is configured. The status inventory now distinguishes operational manual payment confirmation/reconciliation from the explicitly not-launched hosted external checkout capability. Full suite: 62 tests and a live 42-observation collection passed.

### Verbose product diagnostics — 2026-09-10
Every expanded service now has progress bars for the 15-minute freshness window, 3-second response-time budget and recorded 30-day observed-success rate. Supabase adds direct disk, database-connection and pooler headroom. Cloudflare adds the actual Workers Standard monthly inclusion and labels daily Worker use as quota-unavailable because no daily hard cap exists. Each row presents its measured scope, observed evidence, possible causes and a next check; potential causes are visibly diagnostic, not unproven incident claims. Full suite: 62 tests, data validation and production build passed. Playwright confirmed desktop and 390px mobile rendering.

### Duplicate-detail removal — 2026-09-10
Removed the redundant raw observation facts from every expanded row. The signal panel is now the single presentation of timestamps, latency, success and capacity values; Diagnosis remains the single presentation of evidence, possible causes and next checks. Typecheck, 62 tests, data validation and build passed; Playwright confirmed the rendered row.

### Markdown incident publishing — 2026-09-10
Replaced `config/incidents.json` with Markdown source files in `content/incidents/`. The collector discovers common Markdown extensions, parses constrained front matter and a final `## Updates` section, validates the converted records and emits the existing public JSON/RSS feed. The status UI safely renders public Markdown updates without raw HTML. The hidden local operator templates now produce source-ready Markdown records. Full suite: 65 tests, data validation, production build and a browser-mocked Markdown incident rendering check passed.

### Markdown extension flavor set — 2026-09-10
Replaced the hand-written renderer with the full public Markdown extension flavor set: CommonMark plus GFM tables, task lists, strikethrough, footnotes, autolinks and hard breaks. Markdown source can contain those blocks inside an update without breaking collector parsing. Raw HTML and executable component markup remain inert. Full suite: 65 tests, validation, build and a local browser-mocked table/task-list/footnote rendering check passed.

### Persistent provider incident history and rate-aware cadence — 2026-09-11
The collector now publishes every incident exposed by the Supabase and Cloudflare public summary feeds as a generated record scoped to its provider component. A generated record is retained and marked resolved only after a successful later feed no longer lists it; a failed, rate-limited or malformed feed cannot silently remove it. Provider payload bodies remain private and manual Markdown IDs still win. GitHub Actions runs every 10 minutes and writes the retained public snapshot to `status-data`; the browser uses a 10-minute refresh interval. This limits account telemetry to at most 144 collections per day. Full suite: 67 tests, data validation, production build and a live rendered Incident history view with all five current provider records passed.

### 2026-09-13 - Live limit-panel visibility

The public panels render the collected capacity metrics: Supabase disk, database connections, pooler clients and Realtime subscriptions; Cloudflare request, response and error rates and product inventory. Plan allowances that are not returned are shown as unavailable rather than estimated.

The browser now reads the public raw `status-data` file rather than the GitHub Contents API. The latter failed client-side and caused the page to discard an otherwise valid live snapshot as unknown.

### 2026-09-13 - Cloudflare dashboard allowances

Replaced an inferred monthly Workers inclusion with the verified dashboard allowances, set as repository variables. Cards without a permitted use counter show the allowance with unavailable use.

### 2026-09-13 - Correct Cloudflare account and account telemetry

The request-limits component retains real account-wide quota data when optional zone analytics or product meters are unavailable. Build-minute use remains unavailable because the public collector API does not return it.

### 2026-09-13 - Desktop compact service rows

The desktop default now uses the same compact two-row service summary as the constrained layout: service name and status share the first row, while the 30-day history fills the row beneath. Expanded diagnostics are unchanged. Typecheck, test, data validation, build and live visual checks are pending deployment verification.

### 2026-09-13 - Sanity media-pool counters

The Sanity component now publishes live image/file byte totals, a combined asset-pool progress counter and a document-pool progress counter whenever the verified account allowances are configured as repository variables. It also consumes provider rate-limit headers when available. Sanity's public APIs do not expose the Management usage dashboard, plan identity or monthly quota consumption, so empty allowance variables and absent headers are visibly unavailable instead of inferred.

### 2026-09-13 - Public snapshot delivery correction

The browser feed now uses the CORS-enabled public raw branch URL. The attempted GitHub web raw URL returns a cross-origin-blocked redirect in browsers, which discarded a valid fresh snapshot and made every service Unknown. Minute-scoped cache keys remain in place to receive the newest collector publication without adding provider collection traffic.

### 2026-09-13 - Fresh snapshot source correction

GitHub's raw branch CDN can retain an old object past the collector freshness window even when the browser changes its cache key. The browser now reads the public GitHub Contents response and decodes the current Base64 payload locally. This keeps the ten-minute browser refresh rate while avoiding browser credentials, collector traffic and stale raw-file mirrors.

The Contents request must use GitHub's JSON media type. The raw media type bypasses the response envelope and is incompatible with the Base64 decoder; the fetch selects the correct media type from the configured public endpoint.
