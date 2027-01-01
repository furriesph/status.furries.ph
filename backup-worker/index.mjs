// This is a small backup program on Cloudflare's servers that keeps status.furries.ph up to date when the main starter fails.
// Normally partners-api starts the job that checks every Furries PH service. If partners-api is down, this program notices that the last result is old and starts the job itself through GitHub, where the job runs.

// Brings in the shared rule that decides whether the last result is too old.
import { collectionDue } from "../scripts/collection-age.mjs";

// The platform API starts monitor.yml every ten minutes. When the API is down, nobody
// starts it. This Worker shares no code, database or credential with the API.
// Every five minutes it reads the last published result and starts monitor.yml when it is old.
// The address of GitHub's service for programs.
const API = "https://api.github.com";
// The GitHub project that holds the status site.
const REPOSITORY = "furriesph/status.furries.ph";
// Where to read the latest published status result from GitHub.
const PUBLISHED = `${API}/repos/${REPOSITORY}/contents/status.json?ref=status-data`;
// A public copy of the same result, used if the first address fails.
const PUBLISHED_COPY = `https://raw.githubusercontent.com/${REPOSITORY}/status-data/status.json`;
// Waits at most ten seconds for any answer.
const TIMEOUT_MS = 10_000;

// A helper that turns raw data into text that is safe to use in web requests.
const base64url = (bytes) =>
  // Turns the data into ordinary letters and symbols.
  btoa(String.fromCharCode(...bytes))
    // Swaps the plus sign for a dash.
    .replaceAll("+", "-")
    // Swaps the slash for an underscore.
    .replaceAll("/", "_")
    // Removes the padding at the end.
    .replaceAll("=", "");
// A helper that turns text into raw data, ready for signing.
const encode = (text) => new TextEncoder().encode(text);

// A helper that sends a request to GitHub. It is given an address and, if needed, a sign-in token (a kind of digital pass).
function request(url, { token, ...init } = {}) {
  // Sends the request.
  return fetch(url, {
    // Uses whatever extra settings the caller gave.
    ...init,
    // Gives up after ten seconds.
    signal: AbortSignal.timeout(TIMEOUT_MS),
    // Adds the details GitHub expects.
    headers: {
      // Asks for GitHub's standard answer format.
      Accept: "application/vnd.github+json",
      // Tells GitHub which program is asking.
      "User-Agent": "Furries-PH-Status-Backup",
      // Asks for one fixed version of GitHub's service, so that later changes do not break this.
      "X-GitHub-Api-Version": "2022-11-28",
      // Adds the token when there is one.
      ...(token && { Authorization: `Bearer ${token}` }),
      // Lets the caller replace any of these details.
      ...init.headers,
    },
  });
}

/** A short-lived token, so no long-lived token that can expire unnoticed is stored. */
// Signs in to GitHub as an app and returns a short-lived token. It is given the stored settings and the current time.
async function githubToken(env, now) {
  // Reads the app's private key from the secret settings.
  const pem = env.GITHUB_APP_PRIVATE_KEY ?? "";
  // Checks that the key is in the expected form.
  if (!pem.includes("-----BEGIN PRIVATE KEY-----"))
    // If not, stops with a message pointing to the instructions.
    throw new Error("GITHUB_APP_PRIVATE_KEY must be a PKCS#8 key; see docs/runbook.md");
  // Turns the key's text into raw data.
  const der = Uint8Array.from(atob(pem.replace(/-----[^-]+-----|\s/g, "")), (c) => c.charCodeAt(0));
  // Names the signing method that GitHub requires.
  const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  // Loads the key so that it can be used only for signing.
  const key = await crypto.subtle.importKey("pkcs8", der, algorithm, false, ["sign"]);
  // Gets the current time in seconds.
  const seconds = Math.floor(now / 1000);
  // The start lies in the past to allow for a clock difference with GitHub.
  // States which app is asking, and that the request is valid from one minute ago until five minutes from now.
  const claims = { iss: env.GITHUB_APP_ID, iat: seconds - 60, exp: seconds + 300 };
  // Puts the signing method and that statement together.
  const unsigned = [{ alg: "RS256", typ: "JWT" }, claims]
    // Turns each part into web-safe text.
    .map((part) => base64url(encode(JSON.stringify(part))))
    // Joins them with a dot, as the format requires.
    .join(".");
  // Signs the text with the private key, which proves that it came from this app.
  const signature = new Uint8Array(await crypto.subtle.sign(algorithm, key, encode(unsigned)));
  // Asks GitHub for a token,
  const response = await request(
    // for this app's own installation,
    `${API}/app/installations/${env.GITHUB_APP_INSTALLATION_ID}/access_tokens`,
    // using the signed statement as proof.
    { method: "POST", token: `${unsigned}.${base64url(signature)}` },
  );
  // Stops with an error if GitHub refuses.
  if (!response.ok) throw new Error(`GitHub refused the app sign-in: HTTP ${response.status}`);
  // Returns the token.
  return (await response.json()).token;
}

/** The current file, or the public copy, which can be five minutes behind. Empty when neither answers. */
// Fetches the last published status result, trying two places in order.
async function lastPublished(token) {
  // Goes through the two places.
  for (const [url, options] of [
    // First, the current file on GitHub, using the token.
    [PUBLISHED, { token, headers: { Accept: "application/vnd.github.raw+json" } }],
    // Second, the public copy, which needs no token.
    [PUBLISHED_COPY, {}],
  // Tries each place in turn, stopping at the first that works.
  ]) {
    // Tries this place.
    try {
      // Sends the request.
      const response = await request(url, options);
      // If it worked, returns the text of the result.
      if (response.ok) return await response.text();
      // Otherwise writes a warning to the logs with GitHub's reply number.
      console.warn(JSON.stringify({ message: "published result not read", status: response.status }));
    // If there was no answer at all, the next line runs instead.
    } catch {
      // Writes a warning that nothing answered.
      console.warn(JSON.stringify({ message: "published result not read", status: "no answer" }));
    }
  }
  // Returns empty text when neither place worked, which later counts as "too old".
  return "";
}

/** Returns true when it started a collection. Throws when it could not, so the run counts as failed. */
// The main job: starts a new status check if the last result is too old. It answers yes if it started one.
export async function startWhenDue(env, now = Date.now()) {
  // Sign in on every run, also when nothing is due: a broken credential then shows
  // before an outage and not during one.
  // Signs in to GitHub.
  const token = await githubToken(env, now);
  // Reads the last result, and stops here if it is still fresh.
  if (!collectionDue(await lastPublished(token), now)) return false;
  // Otherwise asks GitHub to start the checking job.
  const response = await request(
    // The address that starts that particular job.
    `${API}/repos/${REPOSITORY}/actions/workflows/monitor.yml/dispatches`,
    // Runs it from the main version of the code.
    { method: "POST", token, body: JSON.stringify({ ref: "main" }) },
  );
  // Stops with an error if GitHub did not accept the request.
  if (!response.ok) throw new Error(`GitHub did not start the collector: HTTP ${response.status}`);
  // Notes in the logs that a check was started.
  console.log(JSON.stringify({ message: "last result is old; collector started" }));
  // Reports that a check was started.
  return true;
}

// What Cloudflare runs.
export default {
  // Cloudflare calls this on the schedule set in the settings file next to this one.
  async scheduled(_controller, env) {
    // Does the main job.
    await startWhenDue(env);
  },
};
