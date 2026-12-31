import { collectionDue } from "../scripts/collection-age.mjs";

// The platform API starts monitor.yml every ten minutes. When the API is down, nobody
// starts it. This Worker shares no code, database or credential with the API.
// Every five minutes it reads the last published result and starts monitor.yml when it is old.
const API = "https://api.github.com";
const REPOSITORY = "furriesph/status.furries.ph";
const PUBLISHED = `${API}/repos/${REPOSITORY}/contents/status.json?ref=status-data`;
const PUBLISHED_COPY = `https://raw.githubusercontent.com/${REPOSITORY}/status-data/status.json`;
const TIMEOUT_MS = 10_000;

const base64url = (bytes) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
const encode = (text) => new TextEncoder().encode(text);

function request(url, { token, ...init } = {}) {
  return fetch(url, {
    ...init,
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "Furries-PH-Status-Backup",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(token && { Authorization: `Bearer ${token}` }),
      ...init.headers,
    },
  });
}

/** A short-lived token, so no long-lived token that can expire unnoticed is stored. */
async function githubToken(env, now) {
  const pem = env.GITHUB_APP_PRIVATE_KEY ?? "";
  if (!pem.includes("-----BEGIN PRIVATE KEY-----"))
    throw new Error("GITHUB_APP_PRIVATE_KEY must be a PKCS#8 key; see docs/runbook.md");
  const der = Uint8Array.from(atob(pem.replace(/-----[^-]+-----|\s/g, "")), (c) => c.charCodeAt(0));
  const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("pkcs8", der, algorithm, false, ["sign"]);
  const seconds = Math.floor(now / 1000);
  // The start lies in the past to allow for a clock difference with GitHub.
  const claims = { iss: env.GITHUB_APP_ID, iat: seconds - 60, exp: seconds + 300 };
  const unsigned = [{ alg: "RS256", typ: "JWT" }, claims]
    .map((part) => base64url(encode(JSON.stringify(part))))
    .join(".");
  const signature = new Uint8Array(await crypto.subtle.sign(algorithm, key, encode(unsigned)));
  const response = await request(
    `${API}/app/installations/${env.GITHUB_APP_INSTALLATION_ID}/access_tokens`,
    { method: "POST", token: `${unsigned}.${base64url(signature)}` },
  );
  if (!response.ok) throw new Error(`GitHub refused the app sign-in: HTTP ${response.status}`);
  return (await response.json()).token;
}

/** The current file, or the public copy, which can be five minutes behind. Empty when neither answers. */
async function lastPublished(token) {
  for (const [url, options] of [
    [PUBLISHED, { token, headers: { Accept: "application/vnd.github.raw+json" } }],
    [PUBLISHED_COPY, {}],
  ]) {
    try {
      const response = await request(url, options);
      if (response.ok) return await response.text();
      console.warn(JSON.stringify({ message: "published result not read", status: response.status }));
    } catch {
      console.warn(JSON.stringify({ message: "published result not read", status: "no answer" }));
    }
  }
  return "";
}

/** Returns true when it started a collection. Throws when it could not, so the run counts as failed. */
export async function startWhenDue(env, now = Date.now()) {
  // Sign in on every run, also when nothing is due: a broken credential then shows
  // before an outage and not during one.
  const token = await githubToken(env, now);
  if (!collectionDue(await lastPublished(token), now)) return false;
  const response = await request(
    `${API}/repos/${REPOSITORY}/actions/workflows/monitor.yml/dispatches`,
    { method: "POST", token, body: JSON.stringify({ ref: "main" }) },
  );
  if (!response.ok) throw new Error(`GitHub did not start the collector: HTTP ${response.status}`);
  console.log(JSON.stringify({ message: "last result is old; collector started" }));
  return true;
}

export default {
  async scheduled(_controller, env) {
    await startWhenDue(env);
  },
};
