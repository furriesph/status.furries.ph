# Find your way around the code

[Back to the README](../README.md) · [Code map](code-map/README.md)

This repository is the website status.furries.ph, a public page that shows whether each Furries PH service is working. It has two halves: the page that visitors see, and a collector, a program that regularly checks the services and writes down the results. The collector checks the other Furries PH websites, partners-api (the shared backend), the shared database, and outside services such as Cloudflare, Supabase, Sanity, Discord and Telegram. The page itself only reads the published results, so visitors never start a check.

## How a request travels

This example follows one check from the moment it starts to the moment a visitor sees it.

1. Every ten minutes partners-api asks GitHub, the service that stores this code, to run the job in [.github/workflows/monitor.yml](../.github/workflows/monitor.yml). If the last result is too old, the small program in [backup-worker/index.mjs](../backup-worker/index.mjs) starts the job instead.
2. The job runs [scripts/collect-status.mjs](../scripts/collect-status.mjs), which reads the list of services from [config/services.json](../config/services.json).
3. The files in [scripts/probes](../scripts/probes) and [scripts/status-core.mjs](../scripts/status-core.mjs) check each service and note whether it answered as expected.
4. [scripts/validate-status.mjs](../scripts/validate-status.mjs) checks that the results have the right form. The job then saves them as `status.json` in a separate branch (a parallel copy of the project) called `status-data`.
5. A visitor opens the page or presses Refresh. The page is in [app/routes/status.tsx](../app/routes/status.tsx), and [app/lib/use-status.ts](../app/lib/use-status.ts) asks for the newest results.
6. [app/lib/status-feed.ts](../app/lib/status-feed.ts) downloads `status.json` from GitHub and tries a second address if the first one fails.
7. [app/lib/service-status.ts](../app/lib/service-status.ts) decides the status of each service. Results that are too old become "Unknown".
8. [app/components/service-row.tsx](../app/components/service-row.tsx) draws each service with its status and its last 30 days.

## What each folder is for

| Folder | What it holds |
| --- | --- |
| [app](../app) | The web page that visitors see. |
| [app/routes](../app/routes) | The status page itself. The site has only this one page. |
| [app/components](../app/components) | Parts of the page: a service row, the incident list, the theme switcher and early loading of links. |
| [app/lib](../app/lib) | Helpers that download the results, check them and decide each status. |
| [config](../config) | The list of services to check. |
| [content](../content) | Text written by staff. |
| [content/incidents](../content/incidents) | Announcements of problems and planned maintenance, one file each. |
| [scripts](../scripts) | The collector and the tools that check its results. |
| [scripts/probes](../scripts/probes) | One file for each kind of check, such as the database, Cloudflare or short links. |
| [backup-worker](../backup-worker) | A small separate program that starts the collector when partners-api does not. |
| [public](../public) | Files that are sent to visitors unchanged, such as icons and fonts, and sample results for local use. |
| [tests](../tests) | Automatic checks that developers run to make sure the code still works. |
| [docs](../docs) | The runbook (step-by-step instructions for staff), plans, reports and the code map. |
| [memory-bank](../memory-bank) | Project notes and task records for the people and AI helpers who work on the code. |
| [.github](../.github) | Forms for reporting problems and instructions for contributors. |
| [.github/workflows](../.github/workflows) | Jobs that GitHub runs by itself, including the collector. |

## Where to look when you want to change something

| I want to | Open |
| --- | --- |
| Change the text on the page | [app/routes/status.tsx](../app/routes/status.tsx) |
| Change the header or its links | [app/root.tsx](../app/root.tsx) |
| Add, rename or remove a service | [config/services.json](../config/services.json), after reading [docs/runbook.md](runbook.md) |
| Announce a problem or planned maintenance | Add a file to [content/incidents](../content/incidents), after reading [docs/runbook.md](runbook.md) |
| Change the names of the statuses, such as "Degraded" | [app/lib/status.ts](../app/lib/status.ts) |
| Change when a result counts as too old | [app/lib/service-status.ts](../app/lib/service-status.ts) |
| Change what opens when a visitor clicks a service | [app/components/service-row.tsx](../app/components/service-row.tsx) |
| Change how incidents are shown | [app/components/incidents.tsx](../app/components/incidents.tsx) |
| Change colours, fonts or spacing | [app/styles.css](../app/styles.css) |
| Change how a service is checked | The matching file in [scripts/probes](../scripts/probes) |
| Change the steps of the collector job | [.github/workflows/monitor.yml](../.github/workflows/monitor.yml) |
| Change how often the backup program looks | [backup-worker/wrangler.jsonc](../backup-worker/wrangler.jsonc) |

## Every file, function, page and call

The [code map](code-map/README.md) lists every code file with what it does, every function, every web address, and every request sent to another service. Each entry links to its line.

## How the comments work

A comment is a note for people, and it does nothing when the code runs. Comments start with `//` in TypeScript and JavaScript, sit between `/*` and `*/` in styles (and between `{/*` and `*/}` in the visible part of a page), and start with `#` in settings files such as those in [.github/workflows](../.github/workflows). Each comment explains the line below it. When code or text would be sent to visitors as it is, the explanation sits above it instead of inside. Files such as [package.json](../package.json) and [config/services.json](../config/services.json) can't hold comments.
