// Checks whether links.furries.ph, the short link service, is working.
// status.furries.ph uses the result. It asks for a link that was never made and expects the "does not work" page.

// A working short link redirects and may be paused at any time, so no real link is used.
// Looking up a link that was never made must give the "does not work" page.
// Names the address used for the check.
export const LINKS_CHECK_URL =
  // This address does not belong to any real short link.
  "https://links.furries.ph/status-check/never-made";
// The words that must appear on the page.
const EXPECTED = "this short link does not work";
// Runs the check and gives back a result with a status and a message.
export async function probeLinks(
  // Takes the service being checked.
  service,
  // Allows a pretend web request, clock and time limit in tests. The normal limit is 10 seconds.
  { fetchImpl = fetch, now = () => new Date(), timeoutMs = 10000 } = {},
// The steps of the check begin here.
) {
  // Notes the starting time.
  const start = performance.now();
  // Builds every result in the same shape, marked as really tested unless said otherwise.
  const result = (status, message, evidence = "direct") => ({
    // Says which service was checked.
    serviceId: service.id,
    // Says how it is doing.
    status,
    // Explains the result in words.
    message,
    // Says whether it was really tested or is a gap in the monitoring.
    evidence,
    // Records when the check was made.
    checkedAt: now().toISOString(),
    // Records how long it took, in thousandths of a second.
    latencyMs: Math.round(performance.now() - start),
  });
  // Tries the check, so a failed connection can be reported.
  try {
    // Asks for the made-up short link.
    const response = await fetchImpl(LINKS_CHECK_URL, {
      // Notices if it leads elsewhere, without following it.
      redirect: "manual",
      // Gives up when the time limit is reached.
      signal: AbortSignal.timeout(timeoutMs),
      // Says the request comes from the Furries PH status check and wants a web page.
      headers: { "User-Agent": "FurriesPH-Status/1.0", Accept: "text/html" },
    });
    // Checks for any answer other than "not found", which is the expected one.
    if (response.status !== 404) {
      // Discards the content.
      await response.body?.cancel();
      // Checks if the service says there were too many requests.
      if (response.status === 429)
        // Reports it as working poorly.
        return result("degraded", "Short links are rate limited (HTTP 429).");
      // Checks if the service had an error of its own.
      if (response.status >= 500)
        // Prepares a result for that.
        return result(
          // Reports an outage.
          "outage",
          // Gives the error number that was sent.
          `Short link lookup returned a server error (HTTP ${response.status}).`,
        );
      // Checks if the made-up link sent the visitor somewhere.
      if (response.status >= 300 && response.status < 400)
        // Prepares a result for that.
        return result(
          // Says the state is not known.
          "unknown",
          // Asks for a person to look into it, and says the other address was not opened.
          "The check address redirected and needs operator review; the destination was not followed.",
          // Marks it as a gap in the monitoring.
          "monitoring-gap",
        );
      // Prepares a result for any other answer.
      return result(
        // Reports it as working poorly.
        "degraded",
        // Gives the unexpected reply number.
        `Short link lookup returned an unexpected HTTP ${response.status}.`,
      );
    }
    // Gets ready to read the page piece by piece.
    const reader = response.body?.getReader();
    // Will hold the text as it arrives.
    let text = "",
      // Counts how much has arrived.
      size = 0;
    // Prepares to turn the raw data into text.
    const decoder = new TextDecoder();
    // Reads only if there is something to read.
    if (reader) {
      // Reads the page, making sure the connection is closed afterwards.
      try {
        // Keeps reading until there is nothing left.
        for (;;) {
          // Reads the next piece.
          const { done, value } = await reader.read();
          // Stops when everything has arrived.
          if (done) break;
          // Adds the size of this piece to the total.
          size += value.byteLength;
          // Checks whether the page is larger than 1 MB.
          if (size > 1048576)
            // If so, prepares a result.
            return result(
              // Says the state is not known.
              "unknown",
              // Explains that the page was larger than the check allows.
              "Short link response exceeded the verification bound.",
              // Marks it as a gap in the monitoring.
              "monitoring-gap",
            );
          // Adds this piece to the text.
          text += decoder.decode(value, { stream: true });
        }
        // Adds any last leftover characters.
        text += decoder.decode();
      // Runs whether the reading worked or not.
      } finally {
        // Closes the connection and ignores any problem in doing so.
        await reader.cancel().catch(() => {});
      }
    }
    // A plain 404 from the network edge, without this page, is not the link service.
    // Looks for the expected words on the page, ignoring capital letters.
    if (!text.toLowerCase().includes(EXPECTED))
      // If they are missing, prepares a result.
      return result(
        // Reports it as working poorly.
        "degraded",
        // Explains that the wrong page came back.
        "Short link lookup did not return the expected page.",
      );
    // If everything passed, prepares a good result.
    return result(
      // Says short links are working.
      "operational",
      // Says what was tested, and that making links and opening a real one were not.
      "Short link lookup answered as expected for a link that does not exist. Creating links and opening a real link were not exercised.",
    );
  // Handles a connection that failed or took too long.
  } catch {
    // Prepares a result for it.
    return result(
      // Reports an outage.
      "outage",
      // Explains that the service could not be reached in time.
      "Short links could not be reached within the probe deadline.",
    );
  }
}
