// Reads the published snapshot. No build-time environment access, so the node
// test runner can import it directly.
const SOURCE_TIMEOUT_MS = 8_000;
const MAX_LENGTH = 30_000_000;

function decodeGitHubContents(value: unknown): string {
  if (
    !value ||
    typeof value !== "object" ||
    !("encoding" in value) ||
    !("content" in value) ||
    value.encoding !== "base64" ||
    typeof value.content !== "string"
  )
    throw new Error("Status feed has an unexpected GitHub response.");
  const binary = atob(value.content.replace(/\s/g, ""));
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

async function readSource<T>(
  source: string,
  parse: (value: unknown) => T,
  signal: AbortSignal,
  fetchImpl: typeof fetch,
  now: number,
): Promise<T> {
  // Each source has its own time limit, so a hanging one leaves time for the next.
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener("abort", abort);
  if (signal.aborted) abort();
  const timeout = setTimeout(abort, SOURCE_TIMEOUT_MS);
  try {
    // The public GitHub raw mirror can retain an older response despite no-store.
    // Keep one cache key per minute so a manual refresh reaches the latest published snapshot
    // without increasing collector or Cloudflare-account API traffic.
    const separator = source.includes("?") ? "&" : "?";
    const usesGitHubContents = source.startsWith("https://api.github.com/");
    const response = await fetchImpl(
      `${source}${separator}v=${Math.floor(now / 60_000)}`,
      {
        signal: controller.signal,
        cache: "no-store",
        credentials: "omit",
        headers: {
          Accept: usesGitHubContents
            ? "application/vnd.github+json"
            : "application/vnd.github.raw",
        },
      },
    );
    if (!response.ok) throw new Error("Status feed unavailable");
    const body = await response.text();
    const text = usesGitHubContents
      ? decodeGitHubContents(JSON.parse(body))
      : body;
    if (text.length > MAX_LENGTH) throw new Error("Status feed too large");
    return parse(JSON.parse(text));
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", abort);
  }
}

/**
 * The first source that gives a valid snapshot. GitHub's contents API is
 * current but allows few requests per network address, and it returns nothing
 * for a file above 1 MB. The raw copy can lag by some minutes, so it comes
 * second; the page's freshness check covers an old copy.
 */
export async function loadSnapshot<T>(
  sources: string[],
  parse: (value: unknown) => T,
  signal: AbortSignal,
  fetchImpl: typeof fetch = fetch,
  now: number = Date.now(),
): Promise<T> {
  let failure: unknown;
  for (const source of new Set(sources)) {
    try {
      return await readSource(source, parse, signal, fetchImpl, now);
    } catch (error) {
      if (signal.aborted) throw error;
      failure = error;
    }
  }
  throw failure;
}
