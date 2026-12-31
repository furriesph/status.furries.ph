# TASK007 - Short links on the status page

**Status:** In review
**Created:** 2026-12-31

## Request

Add `links.furries.ph` to the service inventory with a check that fits it.

## Design

- The site has no page that answers HTTP 200 and a working link redirects, so the ordinary HTTP check does not fit.
- `scripts/probes/links.mjs` looks up `/status-check/never-made`, which does not exist. HTTP 404 with the "This short link does not work" page is operational. A server error or no answer is an outage, HTTP 429 or another page is degraded, and a redirect is Unknown and is not followed.
- The check does not create a link or open a real one, and says so.
- The bundled snapshot has an Unknown entry for the service until a collector run checks it.

## Progress log

### 2026-12-31

- Probe, tests, registry entry, scope text and documentation added. The live address was not checked from the development environment; the first collector run after release does that.
