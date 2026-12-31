# Status operations runbook

## Activate monitoring and hosting

The repository is prepared for operation; local source and a successful build do not prove production activation. At initial setup there is no configured Git remote.

1. Create or choose the public GitHub repository, configure the remote and publish the reviewed source.
2. Enable GitHub Actions and review the monitoring workflow. It publishes data to `status-data` and reads the settings listed below. The platform API starts it every ten minutes. When the API is down, the backup Worker in `backup-worker/` starts it: every 5 minutes it reads the last published result and starts the collector when that is 14 minutes old or older. See [Backup start](#backup-start). Exclude the `status-data` branch from preview builds in the Cloudflare Pages project; data commits also start with `[CF-Pages-Skip]`, because that branch holds no website.
3. Create the Cloudflare Pages project for the static SPA. Build with `pnpm build`; serve `build/client`. The production site reads GitHub's public Contents response for the `status-data` branch with a minute-scoped cache key, then decodes its Base64 payload locally. It needs no browser token and avoids stale raw-file copies. When GitHub limits or refuses that request, the page reads the raw file instead; the 30-minute freshness check still applies. The site redirects `/feed.xml` and `/status.json` to the published files on `status-data`. Set `VITE_FEED_URL` only if a different public RSS mirror is needed. Confirm SPA fallback routing.
4. Trigger the monitoring workflow manually and inspect collection and history persistence. Deploy the frontend separately through Pages. Then inspect the next scheduled run; Actions queueing and raw-file CDN caching can add latency.
5. Open the deployed site, verify current observation timestamps, inspect a service detail and the public JSON output, and check refresh on a nested route if applicable. Verify desktop and mobile layouts.
6. Configure the `status.furries.ph` domain and DNS through Cloudflare only when authorized. Verify HTTPS and a fresh snapshot from the custom domain.
7. Observe subsequent scheduled runs and confirm history survives on the `status-data` branch. The frontend reads its configured public URL, so observations update without rebuilding the site. Local development defaults to `/status.json`.

Keep four distinct records: local checks, collector observations, successful scheduled workflow runs and deployed custom-domain verification. A registry change also needs a frontend rebuild because the display inventory is bundled with the application.

Deployment references: [React Router SPA hosting](https://reactrouter.com/how-to/spa) and [GitHub scheduled workflow behavior](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule).

History is stored as daily aggregates for 30 UTC dates: worst observed status, total checks and successful checks. Historical days without samples display No data; no success samples are invented. This bounds the public feed while preserving real check counts.

## Daily interpretation

The inventory lives in `config/services.json`. Each entry has a stable ID, display name, group, description and an HTTP, Supabase, Cloudflare, provider-feed, platform-read, operational-telemetry, media or lifecycle check. The current registry contains no heartbeat placeholders.

An HTTP result establishes only the configured URL's expected response at the recorded time. A responding dashboard login screen does not validate sign-in, authorization, data access or mutations. Protected capabilities use bounded reads or operational receipts with explicit scope. Missing recent successes in an idle workflow remain Unknown. Never mark them operational merely to complete coverage.

Data is stale after 30 minutes. Treat stale or missing observations as Unknown monitoring gaps and investigate collection/deployment before interpreting old green results. The 30-day history contains recorded samples only. A sample availability percentage is not continuous uptime: missed runs and sparse evidence limit what it establishes.

The short links check looks up `/status-check/never-made`, a link that does not exist, and expects HTTP 404 with the "This short link does not work" page. Do not create a link at that address. If that page is reworded, change `scripts/probes/links.mjs` with it.

## Collect and validate locally

```sh
pnpm monitor
pnpm validate:data
pnpm typecheck
pnpm test
pnpm build
```

The monitor makes real endpoint and provider network requests and writes generated status artifacts. Inspect its output and diff. A local DNS or network failure is an observation from that collector environment, not automatic proof of a global outage.

## Publish an incident or schedule maintenance

Authorized operators prepare, validate and publish public incident and maintenance records as Markdown files in `content/incidents/`. The collector parses their front matter and `## Updates` section, then writes the validated public feed. Public updates render the Markdown extension flavor set: CommonMark plus GitHub-flavored tables, task lists, strikethrough, footnotes, autolinks and hard breaks. Raw HTML and executable component markup remain text, never executable output. Exact templates, writing guidance and end-to-end procedure live only in the ignored local `.operator/` directory, so they are not included in the public site, public data feed or repository history. Do not create a hidden browser route for these materials: this static site has no server-side authentication.

Published records use valid existing service IDs, UTC timestamps, timestamped public-safe updates and an explicit resolution only after direct verification. The collector publishes reviewed records to `status-data`; an edit is not public until it is committed, pushed, collected and visible through the configured public data URL.

## Add or change a service

1. Review the real public hostname and intended capability with the platform inventory.
2. Add or update `config/services.json`; keep existing IDs stable so history and incidents remain linked.
3. Prefer a dedicated public health endpoint. If using a page response, label the scope as reachability. Use `expectedStatus` or `contains` only when the expected response is stable and meaningful.
4. For protected or uninstrumented capabilities, add a reviewed real read/receipt probe with a documented scope. Do not introduce placeholder signals solely to fill the inventory. Provider probes are server-only; never add browser credentials.
5. Run validation and collector tests, then deliberately collect and inspect fresh evidence. Verify the inventory, group and detail view in the rendered page.

## Investigate stale data or failed deployment

- Check the last successful Actions run and whether the platform API still starts the workflow. When the API does not, the `status-backup` Worker must: open its Cron Events in the Cloudflare dashboard. A failed run names the step that GitHub refused. The workflow "Start collection when the last check is old" is only a last resort, because GitHub starts it hours apart; GitHub also switches its schedule off after 60 days without activity in the repository. The workflow installs no packages, so every script it runs must work with Node alone.
- Check repository write permissions and history persistence steps. Preserve existing history when repairing the pipeline.
- Check the collector's exit state, DNS/network access and endpoint errors. Do not overwrite failures with synthetic successes.
- Check the configured public data URLs, branch visibility and CDN caching. If the frontend itself failed to publish, inspect Pages build/deploy logs without copying secrets into issues.
- Compare generated data timestamps with the deployed response. A current local snapshot and stale deployed snapshot indicate a publication problem.
- Rerun after fixing the cause and verify fresh public output. Retain gaps honestly.

If collection cannot be restored immediately, the Unknown monitoring-gap presentation must remain visible. Publish an incident for the monitoring problem where appropriate.

## Backup start

Three things can start the collector, `monitor.yml`:

| Start | Interval | Works when |
| --- | --- | --- |
| Platform API | 10 minutes | The API runs its schedule |
| `status-backup` Worker (`backup-worker/`) | Looks every 5 minutes, starts when the last result is 14 minutes old | The API is down. It shares no code, database or credential with the API |
| `monitor-backup.yml` | Set to 15 minutes; GitHub ran it 3.5 to 10.4 hours apart from 24 to 31 December 2026 | Both of the above are down, for example when Cloudflare is |

When the API stops, the next result is published about 20 minutes after the last one at the latest, and then every 15 minutes. The page marks results as stale after 30 minutes, so it shows the API outage before that.

The Worker signs in to GitHub on every run, also when nothing is due. A credential problem therefore shows as failed Cron Events before an outage, not during one.

### Set up or change the Worker

Only with authorization to add cloud resources. The Worker needs a GitHub App of its own, not the one the platform API uses, so that one revoked key cannot stop both starts. The app settings are documented privately for operators.

GitHub supplies the key in a format that the Worker cannot read. Convert it first, and keep both files outside the repository:

```sh
openssl pkcs8 -topk8 -nocrypt -in downloaded-key.pem -out worker-key.pem
```

Run from the repository root. The first command asks to create the Worker:

```sh
pnpm dlx wrangler@4 secret put GITHUB_APP_ID --config backup-worker/wrangler.jsonc
pnpm dlx wrangler@4 secret put GITHUB_APP_INSTALLATION_ID --config backup-worker/wrangler.jsonc
pnpm dlx wrangler@4 secret put GITHUB_APP_PRIVATE_KEY --config backup-worker/wrangler.jsonc < worker-key.pem
pnpm dlx wrangler@4 deploy --config backup-worker/wrangler.jsonc
```

Delete both key files afterwards. Then check that the Cron Events of `status-backup` succeed; a new schedule can take 15 minutes to begin. A change to `backup-worker/` or `scripts/collection-age.mjs` reaches the Worker only with a new `deploy`.

To test the start itself, stop the API's status schedule for 30 minutes at a quiet time, with authorization, and check that the published time still advances.

## Rollback and verification

Revert a faulty application or configuration change through version control, rerun checks and deploy the corrected build. Preserve measured history and incident records; do not roll them back blindly with code. Verify a fresh collector run, visible status timestamps, affected services, incident state and public output after recovery.

Do not treat HTTP reachability, local builds, passing unit tests or a deployed static page as certification of the complete Furries PH platform.

## Provider configuration and local refresh

Copy `.env.monitor.example` to `.env.monitor.local` for local use. This file is ignored. Use the package command to load both local configuration files:

```sh
pnpm monitor
```

`pnpm monitor` automatically loads `.env.monitor.local` and `.env.cloudflare.local` when present; existing process environment variables take precedence. Without `CLOUDFLARE_API_TOKEN` the Cloudflare checks show Unknown and all other checks still run. `pnpm monitor:watch` collects every 10 minutes by default and copies fresh artifacts to an existing preview build. `STATUS_MONITOR_INTERVAL_SECONDS` is clamped to 5 minutes through 1 hour. Keep all provider configuration out of `VITE_` variables and public artifacts.

| Collector variable | GitHub configuration | Purpose |
| --- | --- | --- |
| SANITY_ASSET_POOL_LIMIT_BYTES | Environment variable | Verified combined image-and-file asset allowance from Sanity Manage, expressed in bytes |
| SANITY_DOCUMENT_POOL_LIMIT | Environment variable | Verified Content Lake document allowance from Sanity Manage |
| CLOUDFLARE_WORKER_NAME | Environment variable | Worker scope; defaults to partners-api |
| CLOUDFLARE_DAILY_REQUEST_LIMIT | Environment variable | Daily allowance of Worker requests; blank publishes no level |
| CLOUDFLARE_MONTHLY_REQUEST_LIMIT | Environment variable | Reserved; no check reads it |
| CLOUDFLARE_DAILY_OBSERVABILITY_LIMIT | Environment variable | Dashboard Observability-event daily allowance |
| CLOUDFLARE_MONTHLY_BUILD_MINUTES_LIMIT | Environment variable | Dashboard Workers-build-minute monthly allowance |
| STATUS_SLOW_RESPONSE_MS | Environment variable | HTTP slow-response threshold; default 3000 ms |
| STATUS_METRICS_EVERY_RUN | Environment variable | Set to 1 to scrape Supabase privileged metrics on every run (for example around registration openings); default off, scraping only on the first run of each UTC hour |

Set account dashboard allowances as repository variables after confirming them in Cloudflare: Workers requests per day, Observability events per day and Workers build minutes per month. The collector compares account-wide Workers analytics with the daily allowances and publishes only a level in words: normal, high, very high or limit reached. Never publish the count. The status page and the platform API read these words, so change `scripts/probes/cloudflare.mjs`, `app/lib/usage-level.ts` and the platform API together. A missing count shows as unavailable; use is never inferred. Missing permissions, empty analytics or missing zone scope remain explicit Unknown monitoring gaps unless independent direct evidence proves impact. Analytics estimate observed usage and are not billing totals or a guarantee that every account limit is covered. Worker checks inspect a 15-minute window for runtime errors and resource-limit outcomes. Request checks also warn on observed zone 429 and server errors. Both checks publish a share in percent, never the number of calls or responses.

This repository is public. Credentials belong in the `status-monitor` environment of this repository, never in files, issues or pull requests. `.env.monitor.example` lists the names a local run can use. What each credential may do, and how to rotate it, is documented privately for operators.

Supabase uses a bounded GET of `/rest/v1/partners?select=id&limit=1` to exercise an existing table read, `/auth/v1/health` for GoTrue readiness, and `/customer/v1/privileged/metrics` for connection and database-volume headroom. One privileged metrics scrape per collector run feeds both the database-capacity and the product-limits components, so the metrics endpoint is read once per run, not twice. The scrape runs only on the first run of each UTC hour (minute below 10, the :07 run) unless `STATUS_METRICS_EVERY_RUN` is `1`. Other runs republish the previous capacity and limits observations unchanged (status, message, original `checkedAt`); a missing previous observation, one with monitoring-gap or dependency evidence, or one older than 75 minutes forces a scrape. The page gives only these two components a 75-minute stale window (matching the reuse limit), so they do not show a monitoring failure between hourly scrapes; a check older than 75 minutes is stale and never shows as healthy. Every other component, and the snapshot itself, keep the 30-minute window. The product-limits component publishes only aggregate database disk use/capacity, busiest database connection pool, Realtime subscriptions and pooler clients/ceiling. It never publishes account totals, sign-in limits, raw metrics, labels, rows or credentials. Organization plan allowances, MAU, egress and Storage billing use are not inferred because they are not returned by these collector endpoints. Capacity warnings do not imply database failure. Auth readiness does not exercise user sign-in, MFA or token refresh.

Sanity uses one bounded aggregate Content Lake query to publish live image count/bytes, file count/bytes and document count. Image and file assets use the same plan asset pool, so `SANITY_ASSET_POOL_LIMIT_BYTES` produces one combined storage counter rather than two duplicated quotas. Set `SANITY_DOCUMENT_POOL_LIMIT` and the asset allowance only from the current project’s Sanity Manage plan screen, as plan add-ons and Enterprise agreements can change them. Sanity's public project and Content Lake APIs do not expose Management usage, monthly plan consumption or plan entitlement; blank variables deliberately remain unavailable. If the query response supplies standard `RateLimit-*` or `X-RateLimit-*` headers, the collector publishes its actual request-window consumption; otherwise the page states that the provider did not expose a rate window. Neither condition changes operational health by itself.

Legacy heartbeat support (unused by the current registry): a heartbeat file is an array of records with `serviceId` matching the inventory check's `signal`, `status` (operational/degraded/outage/maintenance), `checkedAt` (ISO timestamp), and a short public-safe `message`. One matching record is required. Records older than 15 minutes, dated in the future, duplicated, or malformed are rejected. The collector publishes a fixed summary, never arbitrary fields or the raw submitted message. The producer must actually test the declared workflow; never write success records solely to clear gaps. To use producers in Actions, add a reviewed step that obtains fresh signals securely and sets the file path; the supplied workflow does not fabricate or transport those signals.

Provider incident feeds are separate shared-infrastructure evidence. Every incident exposed by the configured Supabase and Cloudflare public summary feeds becomes a generated status record for the matching provider component. The collector keeps a record until 90 days after it is resolved, so the snapshot stays small, and marks an active record resolved only after a successful later feed no longer lists it; a failed, rate-limited or malformed feed preserves the previous record unchanged. A matching manual Markdown record with the same ID wins, and provider payload bodies are never copied into the public feed. A provider-wide incident may affect declared dependents, but does not certify impact to every project workflow; a green provider feed never certifies this project's database or workflows. Missing credentials are monitoring faults, not evidence of a provider outage. Explicit lifecycle entries alone can be Not launched.

## Verification boundary

Fixture tests, configured workflows and a local build do not prove deployed collection. Successful queries alone do not prove recent delivery. Scheduled production activation requires separate evidence; retain this distinction when publishing operational reports.

## Workflow telemetry scope

Platform probes check reviewed operational tables through the service-role-only `status_operations_summary` database function. For each table it reads at most one identifier inside the database and returns only whether the read succeeded and whether the identifier is a string; registration, social and survey probes additionally check public discovery responses. These establish data availability inside Postgres with service_role grants, not protected writes or authorization correctness. They no longer prove that the PostgREST schema cache exposes each table; the database component's `/rest/v1/partners` read still exercises that path. Media monitoring verifies an existing image payload through the public API proxy; it does not upload assets or test protected files.

Operational probes read their counts from the same single `status_operations_summary` request per run, over a 15-minute window ending at the run time. The function returns a version, counts and booleans only, never rows, identifiers, timestamps or error text. Email covers the outcomes the platform's own mail sender recorded for sign-in mail, payment plan notices, campaigns and planning reminders; linked messaging covers Discord and Telegram planning receipts. Background jobs cover asset webhooks and the planning outbox; social publishing covers recorded provider publication, not federation inbox delivery. Failures and overdue work cause degradation; readable empty email, jobs, publishing and LAN datasets are reported as idle operational states while stating that active execution is not exercised. Payment records are only checked for readability; their number is not published, and they never certify external checkout availability. Active LAN synchronization requires a recent session heartbeat and projected operation pair. SMS is an explicit Not launched entry; its check, which reads permitted devices, active SIMs and delivery receipts without sending a message, stays in the collector for when a gateway phone is set up.

### Status summary request

Each collector run sends 4 Supabase project requests: one `POST /rest/v1/rpc/status_operations_summary` shared by the 7 operations and 12 platform services, the `/rest/v1/partners` database read, `/auth/v1/health`, and one privileged metrics scrape shared by database capacity and product limits on the first run of each UTC hour (3 requests on the other runs). Before these changes a run sent about 64 (40 count HEAD requests, 20 table reads, 2 metrics scrapes, the partners read and Auth health).

The collector depends on `public.status_operations_summary(timestamptz, timestamptz, text[])`, created by the partners.furries.ph migration `20261217040000_status_operations_summary.sql` and extended with the sign-in and payment plan mail counts by `20261224160000_audit_status_email_delivery.sql`. Apply both migrations before deploying a collector that uses it. If the function is missing, the request returns HTTP 404 and those 19 services publish Unknown monitoring gaps, never false health. Without the second migration only Email shows Unknown. Section names and `version: 1` are a contract between `scripts/probes/status-summary.mjs` and the migration; a renamed or missing key also produces Unknown.

Failure mapping, unchanged in meaning from the former per-table requests:

- HTTP 429 on the summary: operations report the database API rate-limit gap; platform services report degraded rate limiting.
- HTTP 5xx on the summary: platform services report a server-error outage, as a 5xx table read did. A cancelled statement (PostgREST code 57014, the 8 s service_role statement timeout) is the monitoring query running out of time and is an Unknown gap instead.
- Other non-2xx, malformed or wrong-version responses, timeouts and network errors: Unknown gaps.
- A table read that fails inside the function reports `schema` (missing table, column or grant: access gap), `server` (outage, as before), `busy` (waited longer than the 2 s lock timeout) or `budget` (skipped because the call had already run 5 s). `busy` and `budget` are Unknown gaps, never outages. Operations sections that are not `ok` are Unknown gaps.

One request now carries the evidence for 19 services, so a single 429, 5xx or timeout affects all of them together, with the same per-service messages as before. Reported latency for summary-backed services, and for database capacity and product limits, is the probe's own work plus the shared request's duration; time spent waiting on a request another probe already started is not counted twice. Expect these latencies to look alike within one run; that is not a regression.
