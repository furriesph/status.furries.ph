# Technical context

Stack: React 19, React Router 8 SPA mode, Vite 8, TypeScript, Tailwind CSS 4 and pnpm 10.9, aligned with Partners v2. Consult `package.json` and the lockfile for exact installed versions and runnable scripts.

Commands: `pnpm dev`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm monitor`, `pnpm monitor:watch`, `pnpm validate:data`.

Hosting target: Cloudflare Pages; output: `build/client`. The platform API starts the GitHub Actions collector every ten minutes; the `status-backup` Worker (`backup-worker/`) starts it when the last result is old, with `monitor-backup.yml` as a slow last resort. A published snapshot remains current for 30 minutes to accommodate delivery and queue delay, then becomes Unknown. The workflow atomically retains `status.json` and `feed.xml` on the public `status-data` branch. No browser secrets are needed for collection.

The production browser reads the `status-data` branch through GitHub's public Contents API and falls back to the raw branch file. Downloadable JSON and RSS links use the raw branch files. Never authenticate public browser data access with a token. Local status URL defaults to `/status.json`.

No live deployment is established by scaffolding. Initial repository inspection found no configured Git remote. Activation requirements and incident procedures are in `docs/runbook.md`.

Local monitoring loads ignored .env.monitor.local and .env.cloudflare.local. The watch command refreshes the local preview every 10 minutes by default, clamped to 5 minutes through 1 hour.
