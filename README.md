<div align="center">

  <p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/banner-dark.png">
    <img src="docs/readme/banner-light.png" alt="Status. See whether each Furries PH service is working right now." width="100%">
  </picture>
  </p>

  <p>
    <a href="https://status.furries.ph"><img src="https://img.shields.io/website?url=https%3A%2F%2Fstatus.furries.ph&up_message=online&up_color=2ea44f&down_message=offline&down_color=d1242f&label=status.furries.ph&style=for-the-badge" alt="Live check of status.furries.ph"></a>
    <a href="https://github.com/furriesph/status.furries.ph/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/furriesph/status.furries.ph/ci.yml?branch=main&style=for-the-badge&label=checks" alt="Result of the code checks on main"></a>
    <a href="https://github.com/furriesph/status.furries.ph/actions/workflows/monitor.yml"><img src="https://img.shields.io/github/actions/workflow/status/furriesph/status.furries.ph/monitor.yml?branch=main&style=for-the-badge&label=collector" alt="Result of the last collector run"></a>
    <a href="https://github.com/furriesph/status.furries.ph/commits/main"><img src="https://img.shields.io/github/last-commit/furriesph/status.furries.ph?style=for-the-badge" alt="Last commit"></a>
    <a href="https://github.com/furriesph/status.furries.ph/issues"><img src="https://img.shields.io/github/issues/furriesph/status.furries.ph?style=for-the-badge" alt="Open issues"></a>
    <a href="https://github.com/furriesph/status.furries.ph/stargazers"><img src="https://img.shields.io/github/stars/furriesph/status.furries.ph?style=for-the-badge" alt="Stars"></a>
    <a href="docs/code-map/README.md"><img src="https://img.shields.io/badge/code-every_line_explained-ff4522?style=for-the-badge" alt="Every line of code is explained"></a>
  </p>
  <p>
    <img src="https://img.shields.io/badge/React-19-087EA4?style=for-the-badge&logo=react&logoColor=white" alt="React 19">
    <img src="https://img.shields.io/badge/Vite-8-646CFF?style=for-the-badge&logo=vite&logoColor=white" alt="Vite 8">
    <img src="https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript 5">
  </p>

  <p><a href="https://status.furries.ph"><b>Live site</b></a> &nbsp;•&nbsp; <a href="#quick-start"><b>Quick start</b></a> &nbsp;•&nbsp; <a href="#features"><b>Features</b></a> &nbsp;•&nbsp; <a href="#commands"><b>Commands</b></a> &nbsp;•&nbsp; <a href="docs/code-guide.md"><b>Code guide</b></a> &nbsp;•&nbsp; <a href="#documentation"><b>Documentation</b></a></p>

  <p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/screenshot-dark.webp">
    <img src="docs/readme/screenshot-light.webp" alt="The status page on 1 January 2027" width="860">
  </picture>
  </p>

</div>

<details>
<summary><b>Table of contents</b></summary>

- [Overview](#overview)
- [Features](#features)
- [In numbers](#in-numbers)
- [How it fits together](#how-it-fits-together)
- [Built with](#built-with)
- [Quick start](#quick-start)
- [Commands](#commands)
- [Configuration](#configuration)
- [Project structure](#project-structure)
- [Testing](#testing)
- [Deployment](#deployment)
- [Find your way around the code](#find-your-way-around-the-code)
- [What the status means](#what-the-status-means)
- [Documentation](#documentation)
- [Contributing](#contributing)
- [Security](#security)
- [Support](#support)
- [The Furries PH platform](#the-furries-ph-platform)
- [License](#license)

</details>

## Overview

Furries PH runs event registration, a partner dashboard, a social network, moderation tools and the API behind them. This page tells attendees, organisers and staff whether those services work right now, and what happened in the last 30 days.

It keeps two questions apart: "does the page open?" and "does the feature behind it work?". A login page that loads does not prove that signing in works, so the page never claims that it does.

The site has no accounts and needs no sign-in. Visitors read published results and never start a check.

## Features

<table>
  <tr>
    <td width="50%" valign="top">
      <h4><img src="docs/readme/icons/layers.svg" alt="" width="20"> &nbsp;44 services in five groups</h4>
      Public services, infrastructure, operations, community workflows and communications.
    </td>
    <td width="50%" valign="top">
      <h4><img src="docs/readme/icons/badge-check.svg" alt="" width="20"> &nbsp;Honest answers</h4>
      Missing or old evidence shows as Unknown, with the reason. It never shows as healthy.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h4><img src="docs/readme/icons/activity.svg" alt="" width="20"> &nbsp;Details for each service</h4>
      Expand one to see how fresh the check is, its response time, what was observed, possible causes and the next check.
    </td>
    <td width="50%" valign="top">
      <h4><img src="docs/readme/icons/calendar-range.svg" alt="" width="20"> &nbsp;30 days of history</h4>
      Each day shows its worst observed status. Days without checks say "No data".
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h4><img src="docs/readme/icons/siren.svg" alt="" width="20"> &nbsp;Incidents and maintenance</h4>
      Staff announcements and incidents from Supabase and Cloudflare appear together.
    </td>
    <td width="50%" valign="top">
      <h4><img src="docs/readme/icons/search.svg" alt="" width="20"> &nbsp;Search and filters</h4>
      Find a service by name or group.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h4><img src="docs/readme/icons/rss.svg" alt="" width="20"> &nbsp;Feeds</h4>
      Follow incidents by <a href="https://status.furries.ph/feed.xml">RSS</a>, or read the results as <a href="https://status.furries.ph/status.json">JSON</a>.
    </td>
    <td width="50%" valign="top">
      <h4><img src="docs/readme/icons/life-buoy.svg" alt="" width="20"> &nbsp;Works during an outage</h4>
      The page reads results from GitHub, and a separate small program starts checks when the platform API is down.
    </td>
  </tr>
</table>

## In numbers

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/stats-dark.png">
    <img src="docs/readme/stats-light.png" alt="73 code files, 10,110 lines of code, 261 functions, 20 check files. Languages: JavaScript 65%, TypeScript 21%, CSS 11%, YAML 2%, Other 1%" width="100%">
  </picture>
</p>

<p align="center"><sub>Counted on 1 January 2027, without blank lines and explanatory comments.</sub></p>

## How it fits together

```mermaid
flowchart LR
  api["Platform API"] -->|"every 10 minutes"| collector["Collector on GitHub Actions"]
  backup["Backup Worker"] -->|"when the last result is old"| collector
  collector -->|"checks"| services["Furries PH services and providers"]
  collector -->|"publishes results"| data[("status-data branch")]
  data --> page["status.furries.ph"]
  visitor["Visitor"] --> page
```

The collector and the page share only the published files, so new results appear without rebuilding the site.

## Built with

| Layer | Technology | Why it is here |
| --- | --- | --- |
| Page | React 19 and React Router 8, SPA mode | Draws the page in the browser. No server is needed |
| Build | Vite 8 and TypeScript 5 | Turns the source into finished files and catches mistakes |
| Styles | Tailwind CSS 4 | Colours, spacing and phone layout |
| Packages | pnpm 10.9 | Matches the Partners dashboard |
| Collector | Node.js 22 scripts, without installed packages | Checks each service and writes the results |
| Schedule | GitHub Actions and a Cloudflare Worker | Runs the collector, also when the platform API is down |
| Hosting | Cloudflare Pages | Serves the finished files |

## Quick start

**You need** Git, pnpm 10.9 and Node.js 22 ([.node-version](.node-version)). Use 22.22 or newer, because React Router 8 requires it.

1. Get the code and install the packages.

   ```sh
   git clone https://github.com/furriesph/status.furries.ph.git
   cd status.furries.ph
   pnpm install
   ```

2. Start the site.

   ```sh
   pnpm dev
   ```

3. Open `http://127.0.0.1:4430`. You should see the status page with the sample results in `public/status.json`. They are old, so services show as Unknown.

You need no keys or settings file for this.

To see fresh results on your computer, run the collector:

```sh
pnpm monitor
```

> [!NOTE]
> `pnpm monitor` sends real requests to the configured services and changes `public/status.json` and `public/feed.xml`. Look at the changes before you commit them. Checks without a key show Unknown, and the others still run.

## Commands

`package.json` is the source of truth for commands.

| Command | What it does |
| --- | --- |
| `pnpm dev` | Starts the site on port 4430 and updates it as you edit |
| `pnpm build` | Builds the finished site in `build/client` |
| `pnpm preview` | Shows the finished build on port 4430 |
| `pnpm typecheck` | Creates the route types and checks the code for type mistakes |
| `pnpm test` | Runs the automatic checks |
| `pnpm validate:data` | Checks the service list, the incident files and the results file |
| `pnpm monitor` | Runs every check once and updates the local results |
| `pnpm monitor:watch` | Repeats the checks every 10 minutes. Use it beside `pnpm dev` or `pnpm preview`. It also updates an existing build |

No command in this table changes the live site. See [Deployment](#deployment) for what does.

## Configuration

Nothing is required for local work on the page.

**The page.** These values are public. Copy [.env.example](.env.example) to `.env.local` to change them.

| Variable | What it is for | Required |
| --- | --- | --- |
| `VITE_STATUS_URL` | Where local development reads the results. Default: `/status.json`. A production build ignores it and reads GitHub | No |
| `VITE_FEED_URL` | Where the RSS link points. Set it only when you need a different public mirror | No |
| `VITE_PARTNERS_API_URL` | The API of the problem-report box. Without it, a build uses `https://api.furries.ph`, and local development shows no box | No |

**The collector.** Copy [.env.monitor.example](.env.monitor.example) to `.env.monitor.local`. It explains every variable. `pnpm monitor` also loads `.env.cloudflare.local` when it exists. On GitHub, the collector reads its settings from the repository. The [runbook](docs/runbook.md#provider-configuration-and-local-refresh) lists them.

| Variable | What it is for | Required |
| --- | --- | --- |
| `STATUS_SLOW_RESPONSE_MS` | How slow an answer may be before a service counts as degraded. Default: 3000 milliseconds | No |
| `STATUS_METRICS_EVERY_RUN` | Set to `1` to measure database capacity on every run instead of once an hour | No |
| `STATUS_MONITOR_INTERVAL_SECONDS` | The time between local checks with `pnpm monitor:watch`, from 300 to 3600. Default: 600 | No |
| Provider keys and IDs | Let the collector check the database, Cloudflare, Sanity, Discord and Telegram | No. Without one, its checks show Unknown |

Public incident feeds of providers need no key.

> [!IMPORTANT]
> This repository is public. Never commit a key, and never put one in a variable that starts with `VITE_`, because every visitor can read those. The `.local` files stay out of Git.

## Project structure

```text
status.furries.ph/
├── app/                   The page that visitors see
│   ├── routes/status.tsx  The status page
│   ├── components/        Service rows, incidents and the theme switcher
│   └── lib/               Downloads the results and decides each status
├── config/services.json   The list of services to check
├── content/incidents/     Announcements of problems and maintenance
├── scripts/               The collector and its checks
│   └── probes/            One file for each kind of check
├── backup-worker/         Starts the collector when the platform API does not
├── public/                Icons, fonts, host rules and sample results
├── tests/                 Automatic checks
├── docs/                  Runbook, coverage, plans, reports and code map
├── memory-bank/           Project notes and tasks
└── .github/               Workflows, issue forms and contributor rules
```

## Testing

Run these before you open a pull request. [GitHub runs the same checks](.github/workflows/ci.yml) on every push and pull request.

```sh
pnpm typecheck
pnpm test
pnpm validate:data
pnpm build
```

After a change to a check, also run `pnpm monitor` and read the results. After a visual change, check desktop and phone widths, keyboard use and the status texts, and add screenshots to the pull request.

## Deployment

The page is a static Cloudflare Pages project: build with `pnpm build` and serve `build/client`. Results do not need a new build. A change to the list of services does, because the list is part of the page.

> [!WARNING]
> A push to `main` that changes `config/`, `content/incidents/`, `scripts/` or the collector workflow starts the live collector at once. It publishes new results and incidents to everyone.

| Part | Where it runs | How it goes live |
| --- | --- | --- |
| Page | Cloudflare Pages | A build of the site |
| Collector | GitHub Actions, [monitor.yml](.github/workflows/monitor.yml) | The version on `main` |
| Results | The public `status-data` branch | Published by the collector |
| Backup Worker | Cloudflare Workers, [backup-worker](backup-worker) | **Live.** A separate deploy, described in the [runbook](docs/runbook.md#set-up-or-change-the-worker) |

- Two database migrations in the partners database must be applied before a collector that uses them. [Monitoring coverage](docs/monitoring-coverage.md#the-database-summary) names them.
- Change DNS, cloud resources or the production site only with authorization. Set up the domain only after a preview passes verification.
- A successful build does not prove that monitoring, DNS or hosting work. Check each one with the [runbook](docs/runbook.md).

## Find your way around the code

Every line of code has a plain-language comment, so you can follow it without having coded before.

| Start here | What you find |
| --- | --- |
| [**Code guide**](docs/code-guide.md) | How a request travels, step by step, and where to look when you want to change something |
| [**Code map**](docs/code-map/README.md) | Every file, function, page, address and call to another service, each linked to its line |

<details>
<summary><b>What each folder is for</b></summary>

| Folder | What it holds |
| --- | --- |
| [app](app) | The web page that visitors see. |
| [app/routes](app/routes) | The status page itself. The site has only this one page. |
| [app/components](app/components) | Parts of the page: a service row, the incident list, the theme switcher and early loading of links. |
| [app/lib](app/lib) | Helpers that download the results, check them and decide each status. |
| [config](config) | The list of services to check. |
| [content](content) | Text written by staff. |
| [content/incidents](content/incidents) | Announcements of problems and planned maintenance, one file each. |
| [scripts](scripts) | The collector and the tools that check its results. |
| [scripts/probes](scripts/probes) | One file for each kind of check, such as the database, Cloudflare or short links. |
| [backup-worker](backup-worker) | A small separate program that starts the collector when partners-api does not. |
| [public](public) | Files that are sent to visitors unchanged, such as icons and fonts, and sample results for local use. |
| [tests](tests) | Automatic checks that developers run to make sure the code still works. |
| [docs](docs) | The runbook (step-by-step instructions for staff), plans, reports and the code map. |
| [memory-bank](memory-bank) | Project notes and task records for the people and AI helpers who work on the code. |
| [.github](.github) | Forms for reporting problems and instructions for contributors. |
| [.github/workflows](.github/workflows) | Jobs that GitHub runs by itself, including the collector. |

</details>

## What the status means

| Status | Meaning |
| --- | --- |
| Operational | The configured check passed at its recorded time |
| Degraded or outage | The check or an active incident reports impact |
| Maintenance | A maintenance record reports planned impact |
| Unknown | Evidence is unavailable, invalid, too old or not enough for the workflow. The detail explains why |
| Not launched | The service is listed as not launched yet |

Keep these rules when you change the page or a check:

- Results are too old after 30 minutes. Database capacity and Supabase limits are measured once an hour, so they have 75 minutes.
- History keeps up to 30 days of measured samples. A gap is not a success.
- The percentage is the share of recorded checks that passed. It is not continuous uptime or a service-level agreement.
- Internal workflows need their own fresh evidence, even when their public page opens.
- An empty queue shows as idle and operational. It does not prove that a delivery works.
- Limits and usage are never estimated. A striped bar means that no measured share is shown.

[Monitoring coverage](docs/monitoring-coverage.md) explains what is checked, how often, and what each result does and does not prove.

## Documentation

| Document | Read it for |
| --- | --- |
| [Runbook](docs/runbook.md) | Checks, incidents, maintenance, recovery and the backup Worker |
| [Monitoring coverage](docs/monitoring-coverage.md) | What is measured, how results travel and what they prove |
| [Service inventory](docs/service-inventory.md) | Every service with its kind of check |
| [Code map](docs/code-map/README.md) | Every file, function, page and call, in plain words |
| [Changelog](CHANGELOG.md) | What changed |
| [Implementation plan](docs/implementation-plan.md) | The original scope |
| [Memory Bank](memory-bank/projectbrief.md) | Architecture, current context and tracked tasks |
| [AGENTS.md](AGENTS.md) | Instructions for AI contributors |

## Contributing

1. Read [CONTRIBUTING.md](CONTRIBUTING.md) and the matching rules in [.github/instructions](.github/instructions).
2. Make a branch and keep the change small.
3. Explain new lines in plain language, as the existing comments do.
4. Run the [checks](#testing), then open a pull request. The form asks for the behaviour, the results and what is still unknown.

Keep service IDs stable, because history and incidents refer to them. When a platform service is added, renamed or retired, review the [service inventory](docs/service-inventory.md). AI contributors also follow [AGENTS.md](AGENTS.md).

## Security

Do not report a vulnerability in a public issue. Follow the [security policy](SECURITY.md).

## Support

- A wrong or missing status: [open an issue](https://github.com/furriesph/status.furries.ph/issues/new/choose). Leave out personal details and keys.
- Attendees: [support.furries.ph](https://support.furries.ph)
- Event organisers: [docs.furries.ph](https://docs.furries.ph)

## The Furries PH platform

<details>
<summary><b>The other Furries PH sites</b></summary>

| Site | What it is for |
| --- | --- |
| [Rego](https://rego.furries.ph) | Attendees find events, register and pay |
| [Partners](https://partners.furries.ph) | Organisers run their events |
| [furries.ph](https://furries.ph) | News, events and guides |
| [CMS](https://cms.furries.ph) | Editors write the content of furries.ph |
| [Docs](https://docs.furries.ph) | Guides for organisers and developers |
| [Support](https://support.furries.ph) | Help for attendees |
| [Admin](https://admin.furries.ph) | Staff look after the platform |
| [Moderation](https://moderation.furries.ph) | Staff review reports from Social |
| [Social](https://social.furries.ph) | The social network |
| [Signals](https://signals.furries.ph) | Surveys |
| [Join](https://join.furries.ph) | The waitlist page |
| [Links](https://links.furries.ph) | Short links to Rego |
| [MCP](https://mcp.furries.ph) | Lets AI apps use Partners |

</details>

## License

This repository has no licence file, so all rights are reserved by Furries PH.

<div align="center">
  <br>
  <sub>Made for the Philippine furry community by <a href="https://furries.ph">Furries PH</a>.</sub>
</div>
