# Code map: backup-worker

[Back to the list](README.md)

### [backup-worker/index.mjs](../../backup-worker/index.mjs)

This is a small backup program on Cloudflare's servers that keeps status.furries.ph up to date when the main starter fails. Normally partners-api starts the job that checks every Furries PH service. If partners-api is down, this program notices that the last result is old and starts the job itself through GitHub, where the job runs.

- **Function** `base64url()` ([line 22](../../backup-worker/index.mjs#L22)): A helper that turns raw data into text that is safe to use in web requests.
- **Function** `encode()` ([line 32](../../backup-worker/index.mjs#L32)): A helper that turns text into raw data, ready for signing.
- **Function** `request()` ([line 35](../../backup-worker/index.mjs#L35)): A helper that sends a request to GitHub. It is given an address and, if needed, a sign-in token (a kind of digital pass).
- **Function** `githubToken()` ([line 60](../../backup-worker/index.mjs#L60)): A short-lived token, so no long-lived token that can expire unnoticed is stored. Signs in to GitHub as an app and returns a short-lived token. It is given the stored settings and the current time.
- **Call** `POST {API}/app/installations/{env.GITHUB_APP_INSTALLATION_ID}/access_tokens` ([line 87](../../backup-worker/index.mjs#L87)): Asks GitHub for a token,
- **Function** `lastPublished()` ([line 101](../../backup-worker/index.mjs#L101)): The current file, or the public copy, which can be five minutes behind. Empty when neither answers. Fetches the last published status result, trying two places in order.
- **Function** `startWhenDue()` ([line 130](../../backup-worker/index.mjs#L130)): Returns true when it started a collection. Throws when it could not, so the run counts as failed. The main job: starts a new status check if the last result is too old. It answers yes if it started one.
- **Call** `POST {API}/repos/{REPOSITORY}/actions/workflows/monitor.yml/dispatches` ([line 138](../../backup-worker/index.mjs#L138)): Otherwise asks GitHub to start the checking job.
- **Function** `scheduled()` ([line 155](../../backup-worker/index.mjs#L155)): Cloudflare calls this on the schedule set in the settings file next to this one.

### [backup-worker/wrangler.jsonc](../../backup-worker/wrangler.jsonc)

These are the settings Cloudflare uses to run the status backup program in this folder. They say what the program is called, how often it runs and which secrets it needs. The program restarts status checks for status.furries.ph when partners-api does not.
