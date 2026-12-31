// A working short link redirects and may be paused at any time, so no real link is used.
// Looking up a link that was never made must give the "does not work" page.
export const LINKS_CHECK_URL =
  "https://links.furries.ph/status-check/never-made";
const EXPECTED = "this short link does not work";
export async function probeLinks(
  service,
  { fetchImpl = fetch, now = () => new Date(), timeoutMs = 10000 } = {},
) {
  const start = performance.now();
  const result = (status, message, evidence = "direct") => ({
    serviceId: service.id,
    status,
    message,
    evidence,
    checkedAt: now().toISOString(),
    latencyMs: Math.round(performance.now() - start),
  });
  try {
    const response = await fetchImpl(LINKS_CHECK_URL, {
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "User-Agent": "FurriesPH-Status/1.0", Accept: "text/html" },
    });
    if (response.status !== 404) {
      await response.body?.cancel();
      if (response.status === 429)
        return result("degraded", "Short links are rate limited (HTTP 429).");
      if (response.status >= 500)
        return result(
          "outage",
          `Short link lookup returned a server error (HTTP ${response.status}).`,
        );
      if (response.status >= 300 && response.status < 400)
        return result(
          "unknown",
          "The check address redirected and needs operator review; the destination was not followed.",
          "monitoring-gap",
        );
      return result(
        "degraded",
        `Short link lookup returned an unexpected HTTP ${response.status}.`,
      );
    }
    const reader = response.body?.getReader();
    let text = "",
      size = 0;
    const decoder = new TextDecoder();
    if (reader) {
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > 1048576)
            return result(
              "unknown",
              "Short link response exceeded the verification bound.",
              "monitoring-gap",
            );
          text += decoder.decode(value, { stream: true });
        }
        text += decoder.decode();
      } finally {
        await reader.cancel().catch(() => {});
      }
    }
    // A plain 404 from the network edge, without this page, is not the link service.
    if (!text.toLowerCase().includes(EXPECTED))
      return result(
        "degraded",
        "Short link lookup did not return the expected page.",
      );
    return result(
      "operational",
      "Short link lookup answered as expected for a link that does not exist. Creating links and opening a real link were not exercised.",
    );
  } catch {
    return result(
      "outage",
      "Short links could not be reached within the probe deadline.",
    );
  }
}
