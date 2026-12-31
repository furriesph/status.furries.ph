# TASK006 - Reliable backup start

**Status:** In review
**Created:** 2026-12-31

## Request

Start the collector reliably when the platform API is down, without depending on that API.

## Evidence

Runs of `monitor-backup.yml` from 2026-12-24 14:46 to 2026-12-31 03:38 UTC: 27, where the schedule asks for about 627. Time between runs: 3.5 hours at least, 6.0 hours in the middle, 10.4 hours at most. All succeeded, so the schedule is the problem and not the workflow.

## Options

- **Scheduled Cloudflare Worker (chosen).** Runs on time, on a host already in use, and is separate from the API. It stops together with the API when all of Cloudflare fails; the GitHub schedule stays for that case.
- **Outside cron service.** Also covers a Cloudflare failure, but adds a provider that holds a GitHub credential.
- **Database schedule (`pg_cron`).** Shares the database with the API, so both can fail together.
- **More GitHub schedules.** Same delays.

## Design

- `scripts/collection-age.mjs` holds the 14-minute rule for both the Worker and the workflow.
- The Worker starts `monitor.yml` directly. GitHub can switch off a workflow with a schedule, so `monitor-backup.yml` is not in the path.
- It signs in to GitHub on every run, so that a broken credential shows before an outage.

## Remaining

Set up the credential, deploy the Worker and check its Cron Events. See "Backup start" in `docs/runbook.md`.
