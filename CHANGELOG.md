# Changelog

## Unreleased

- Show "All monitored services operational" when every launched service works. Services marked Not launched no longer turn the summary into "Some services need attention".
- Say that a Supabase measurement is not reported when it is missing, instead of showing it as zero.
- Say that Cloudflare usage is below a warning level only when there is a level to compare with.
- Add short links (`links.furries.ph`) to the status page. The check looks up a link that does not exist and expects the page that says so.
- Add a Cloudflare Worker that starts collection when the last result is 14 minutes old or older, because GitHub ran the backup schedule hours apart. The GitHub schedule stays as a last resort. The Worker must be set up and deployed separately.
- Show SMS delivery as Not launched, because no gateway phone is set up. The SMS check stays in the collector and can be restored in `config/services.json`.
- Show "Page not found" with a link to the status page at an unknown address, instead of the message about a monitoring failure.
- Write provider incident titles with plain hyphens, also the ones already stored.
- Show the use of the daily Cloudflare allowances as a level: normal, high, very high or limit reached.
- Show recent Worker failures and zone HTTP 429 and 5xx responses as a share of the traffic. The total number of responses is no longer shown.
- Start collection without the platform API when the last result is 14 minutes old or older, so the page also reports an outage of the API itself.
- Start collection again: the collector workflow no longer runs a step that needs installed packages.
- Read the status snapshot from a second public copy when GitHub limits or refuses the first request.
- Fix the RSS feed: the link and `/feed.xml` now lead to the feed that the collector publishes.
- Fix the Supabase provider check, which asked for components the provider no longer lists. A missing component is now named instead of hiding the others.
- Report Email from the outcomes of the platform's own mail sender instead of a retired gateway. Requires the partners database migration `20261224160000_audit_status_email_delivery.sql` first.
- Show only the figures that a visitor needs.
- Remove provider incidents from the snapshot 90 days after they are resolved and write the snapshot without indentation.
- Read queue counts and platform table checks with one aggregate database request per run (`status_operations_summary`) instead of about 60 count and read requests. Published services, rules and messages are unchanged. A lock wait or the database time budget on the monitoring query now shows as Unknown, never as an outage. Requires the partners database migration `20261217040000_status_operations_summary.sql` first.
- Share one privileged Supabase metrics scrape between database capacity and product limits, halving metrics scrapes to one per run with identical results.
- Scrape Supabase privileged metrics only on the first collector run of each UTC hour (144 to 24 scrapes a day) and republish the previous capacity and limits observations with their original check time on other runs. A missing, failed or older than 75 minutes observation forces a scrape; set `STATUS_METRICS_EVERY_RUN=1` to scrape every run. The page keeps these two components current for 75 minutes and every other component for 30.
- Add Midnight and AMOLED dark themes with a System default and a top bar theme switcher. The choice is shared across furries.ph subdomains; status colours lighten on dark to stay readable and distinct.
- Add Sanity shared-asset and document-pool counters from verified plan allowances, plus response-header API rate-window reporting when available.
- Fix public snapshot delivery so browser clients load the current CORS-enabled `status-data` branch feed instead of treating fresh observations as unavailable.
- Read the public GitHub Contents payload for live checks, avoiding raw-file CDN responses that can remain stale beyond the monitoring freshness window.

## Unreleased

- Expand coverage to 39 components with Supabase query/auth/database-capacity probes, Cloudflare runtime/request analytics and public provider incident feeds.
- Detect rate limits, slow HTTP responses, database headroom warnings and configured account request budgets.
- Preserve Unknown for genuinely unavailable/stale/insufficient evidence; add Not launched and neutral historical No data.
- Replace registry heartbeat placeholders with real platform reads, operational count/receipt telemetry and verified media image delivery; retain scoped dependency impact and collector-only secrets.
- Validate Supabase, platform, operational, media and Cloudflare account/zone reads against live data. Add continuous local preview collection.
- Keep absent recent workflow successes Unknown. No quota is invented.
- Show expanded, time-aware progress bars and diagnostic details for every service; publish product headroom only from observed limits and label unavailable quotas plainly.
- Remove the repeated raw-observation facts from expanded rows; live signal bars and diagnosis now present each measurement once.
- Publish incident and maintenance source from Markdown files with common Markdown extensions, validated front matter and safely rendered public updates.
- Render the Markdown extension flavor set for public updates: CommonMark, GFM tables/task lists/strikethrough/footnotes/autolinks, and hard breaks.
- Publish every incident exposed by Supabase and Cloudflare public summary feeds as scoped generated records, retain them as resolved history after a successful absence, and keep provider payload bodies private.
- Reduce scheduled and local continuous collection to a 10-minute default cadence to limit Cloudflare account API usage.
- Publish retained status data from the public repository's scheduled GitHub Actions collector to the `status-data` branch.
- Show verified Cloudflare dashboard allowances. The levels for daily Workers requests and daily Observability events come from live account analytics; the monthly build-minute allowance is shown without its use. A missing optional zone or product meter stays explicit without hiding the live account-wide data.
- Use the compact two-row service summary on desktop: status remains beside the service name and the 30-day history spans the row beneath it.


- Introduce a public Furries PH status dashboard using the Partners v2 frontend stack.
- Add public endpoint observations, explicit capability coverage, incident records, maintenance and measured history.
- Add scheduled collection, static hosting configuration and machine-readable status output.
- Add AI contributor instructions, a Memory Bank, operational runbook and contribution templates.

Production hosting and scheduled monitoring require separate activation and verification.
- Render all collected Supabase and Cloudflare resource/rate metrics in the public live-signal panels, including Realtime subscriptions, zone HTTP 429/5xx rates and product inventory.
- Load the live status feed from the public raw data branch so browser requests consistently render current observations.
