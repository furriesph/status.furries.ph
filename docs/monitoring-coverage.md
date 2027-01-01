# Monitoring coverage

What the status page measures, how the results reach visitors, and what they prove. The [service inventory](service-inventory.md) lists each service. The [runbook](runbook.md) has the operating steps.

## How results are collected and published

| Start | How it works |
| --- | --- |
| Platform API | Starts the GitHub Actions collector every 10 minutes |
| Backup Worker (`backup-worker/`) | Looks at the age of the last result every 5 minutes and starts the collector when the API is down |

GitHub Actions only runs the requested collection. It publishes `status.json` and `feed.xml` to the public `status-data` branch. This makes at most 144 scheduled Cloudflare-account collections a day.

Cloudflare delivery, Actions queueing and raw-file caching can delay fresh data. The page's stale indicator is part of the operating model.

## How the page reads them

- In production, the page reads the `status-data` branch through GitHub's public Contents API. It reads the raw branch file when that API is limited or unavailable.
- It adds the current minute to the address, so a manual refresh reaches the latest published data without starting a check.
- An open page reads the published feed again every 10 minutes. It never calls Cloudflare account APIs.
- The JSON and RSS links use the raw branch files. `/status.json` and `/feed.xml` on the site redirect to them.
- Local development reads `/status.json`.
- Never add a browser token. Collector keys never reach the browser or the published files.

## What a service shows

Expanding a service shows three time-aware progress bars: how fresh the observation is, the 3-second response-time budget and the recorded 30-day success. Product capacity bars follow where the collector has a real ceiling. Each detail also separates observed evidence, possible causes and the next check.

Daily UTC totals keep the worst observed status and the real check counts, which keeps the public feed small. Dates without samples show a neutral "No data".

Internal workflows need fresh evidence owned by the service, even while their public landing pages respond. Real platform reads, queue receipts and media checks provide it. Readable but empty LAN, publishing and job queues report an idle operational state, and say that live execution or delivery is not certified.

## Infrastructure coverage

The registry has 44 entries. It includes:

- read-only Supabase database queries and sign-in service readiness
- database connection and storage headroom, and live Supabase product capacity
- Cloudflare Worker execution failures, the level of daily Worker usage and the live product inventory
- HTTP 429 and server errors across the zone
- separate Discord and Telegram readiness
- manual payment reconciliation
- provider incident feeds

HTTP checks also detect rate limiting and slow responses.

### Supabase

Product limits publish live database disk and connection ceilings, Realtime subscriptions and pooler capacity, without the raw metrics. Account totals, sign-in limits and payment counts are not published.

### Sanity

The page shows live totals for images, files and documents. Progress counters for the shared asset and document allowances appear when the project's verified allowance variables are set. A counter for the API rate window appears only if Sanity returns it.

### Cloudflare

- The use of the daily allowances for Worker requests and Observability events is a level in words: normal, high, very high or limit reached. It is never a count.
- HTTP 429 and 5xx responses are a share of the last 15 minutes.
- The current product inventory is shown.
- The build-minute allowance is shown without its use.
- Product use without a collector response stays unavailable. It is labelled and never estimated.

Account analytics are sampled evidence, not exact billing totals.

### Provider incidents

Every incident in the configured Supabase and Cloudflare public summary feeds is published automatically, beside the Markdown records that operators write. A generated record stays as resolved history for 90 days after a successful later feed no longer lists it.

These records name provider-wide impact. They do not claim that every dependent Furries PH workflow is affected.

## Hourly capacity measurements

Database capacity and Supabase product limits read the privileged metrics endpoint only on the first collector run of each UTC hour (the :07 run).

- Other runs publish the previous observations again, unchanged and with their original check time, so the page shows their true age.
- The page keeps these two services current for 75 minutes and every other one for 30.
- A missing, failed or older than 75 minutes observation forces a fresh measurement.
- Owners can set the repository variable `STATUS_METRICS_EVERY_RUN` to `1` around registration openings to measure on every run. Any other value, including unset, keeps the hourly default.

## The database summary

Queue counts and platform table checks come from one `status_operations_summary` database request per run. The collector depends on that function in the partners database, from these migrations:

- `20261217040000_status_operations_summary.sql`
- `20261224160000_audit_status_email_delivery.sql`

If the function is missing, the 19 services that use it show Unknown, never false health.

## What the evidence proves

Local live verification has confirmed Supabase query, sign-in readiness and capacity, platform data reads, operational count queries, media delivery, Cloudflare Worker and zone analytics, and both public provider feeds.

Successful reads do not certify writes, payment checkout or idle delivery workflows. They also do not establish scheduled production monitoring or deployment. Verify each of those separately. See [TASK002](../memory-bank/tasks/TASK002-provider-monitoring.md).
