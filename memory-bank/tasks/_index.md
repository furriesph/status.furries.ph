# Task index

| ID | Task | Status |
| --- | --- | --- |
| TASK001 | Platform status site and monitoring readiness | Complete locally; production activation pending |
| TASK002 | Database, provider and resource-limit monitoring | Active; local validation complete |
| [TASK004](TASK004-midnight-amoled-themes.md) | Midnight and AMOLED dark themes with a shared header switcher | In review; local commit, visual review and release pending |
| [TASK007](TASK007-short-links-coverage.md) | Short links on the status page | In review; first live check pending |
| [TASK005](TASK005-status-summary-rpc.md) | One aggregate database read per collector run (about 64 to 4 Supabase requests, metrics sharing a separate change) | In review; partners migration must be applied before the collector ships |
| [TASK006](TASK006-reliable-backup-start.md) | Reliable start of the collector when the platform API is down | In review; Worker setup and deployment pending |

- [TASK008](TASK008-plain-language-code-comments.md): Complete, 2026-12-31. Plain-language comment on every line of code, a code map in `docs/code-map`, and a README guide.
- [TASK009](TASK009-possible-bugs.md): In review, 2027-01-01. Fixes for the possible bugs found while commenting.
