# Changelog

## Unreleased

- Reject browser snapshot observations/history that postdate their containing snapshot, impossible calendar dates and duplicate incident IDs. Scheduled future maintenance and valid leap dates remain supported.
- Point the default production RSS link at the same retained public `status-data` branch as the JSON download; keep valid explicit mirror overrides.

- Add Sanity shared-asset and document-pool counters from verified plan allowances, plus response-header API rate-window reporting when available.
- Fix public snapshot delivery so browser clients load the current CORS-enabled `status-data` branch feed instead of treating fresh observations as unavailable.
- Read the public GitHub Contents payload for live checks, avoiding raw-file CDN responses that can remain stale beyond the monitoring freshness window.

## Unreleased

- Expand coverage to 39 components with Supabase query/auth/database-capacity probes, Cloudflare runtime/request analytics and public provider incident feeds.
- Detect rate limits, slow HTTP responses, database headroom warnings and configured account request budgets.
- Preserve Unknown for genuinely unavailable/stale/insufficient evidence; add Not launched and neutral historical No data.
- Replace registry heartbeat placeholders with real platform reads, operational count/receipt telemetry and verified media image delivery; retain scoped dependency impact and collector-only secrets.
- Validate Supabase, platform, operational, media and Cloudflare account/zone reads live locally. Add noninteractive existing Wrangler OAuth refresh and continuous local preview collection.
- Keep absent recent workflow successes Unknown and report observed SMS readiness gaps. Cloudflare billing permission blocks plan quota discovery; no quota is invented.
- Show expanded, time-aware progress bars and diagnostic details for every service; publish product headroom only from observed limits and label unavailable quotas plainly.
- Remove the repeated raw-observation facts from expanded rows; live signal bars and diagnosis now present each measurement once.
- Publish incident and maintenance source from Markdown files with common Markdown extensions, validated front matter and safely rendered public updates.
- Render the Markdown extension flavor set for public updates: CommonMark, GFM tables/task lists/strikethrough/footnotes/autolinks, and hard breaks.
- Publish every incident exposed by Supabase and Cloudflare public summary feeds as scoped generated records, retain them as resolved history after a successful absence, and keep provider payload bodies private.
- Reduce scheduled and local continuous collection to a 10-minute default cadence to limit Cloudflare account API usage.
- Publish retained status data from the public repository's scheduled GitHub Actions collector to the `status-data` branch.
- Show verified Cloudflare dashboard allowances for daily Workers requests, daily Observability events and monthly build minutes. Daily request and CPU time use come from Workers analytics; Observability events use Cloudflare's bounded account telemetry query when it returns a verified aggregate. A missing optional zone or product meter stays explicit without hiding the live account-wide data.
- Use the compact two-row service summary on desktop: status remains beside the service name and the 30-day history spans the row beneath it.


- Introduce a public Furries PH status dashboard using the Partners v2 frontend stack.
- Add public endpoint observations, explicit capability coverage, incident records, maintenance and measured history.
- Add scheduled collection, static hosting configuration and machine-readable status output.
- Add AI contributor instructions, a Memory Bank, operational runbook and contribution templates.

Production hosting and scheduled monitoring require separate activation and verification.
- Render all collected Supabase and Cloudflare resource/rate metrics in the public live-signal panels, including Realtime subscriptions, zone response volume, HTTP 429/5xx rates and product inventory.
- Load the live status feed from the public raw data branch so browser requests consistently render current observations.

- 2026-10-30 follow-up: browser incident validation now matches canonical lifecycle rules at snapshot time: required resolution, ordered non-future updates, unique services, maintenance bounds, nonempty text and approved fields. Invalid resolved records invalidate the feed instead of silently hiding incidents. Future planned maintenance remains valid. Local parser parity, actual-page recovery fixtures, typecheck, data validation and build verify this; hosted collection remains unverified.
