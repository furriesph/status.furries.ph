// Checks whether cms.furries.ph, the site where editors write content, is working.
// status.furries.ph uses the result to show people whether the service is up. The check visits as someone who is not signed in.

// CMS deliberately redirects signed-out HTML requests. Check that contract, not the destination page.
// Runs the check and gives back a result with a status and a message.
export async function probeCms(
  // Takes the service being checked.
  service,
  // Allows a pretend web request, clock and time limit to be used in tests. The normal limit is 10 seconds.
  { fetchImpl = fetch, now = () => new Date(), timeoutMs = 10000 } = {},
// The steps of the check begin here.
) {
  // Notes the starting time, so the response time can be measured.
  const start = performance.now(),
    // Sets an alarm that stops the check if it takes too long.
    signal = AbortSignal.timeout(timeoutMs);
  // Builds every result in the same shape. The evidence is "direct" when the service itself was really tested.
  const result = (status, message, evidence = "direct") => ({
    // Says which service was checked.
    serviceId: service.id,
    // Says how the service is doing.
    status,
    // Explains the result in words.
    message,
    // Says whether the result comes from a real test or from a gap in the monitoring.
    evidence,
    // Records when the check was made.
    checkedAt: now().toISOString(),
    // Records how long it took, in thousandths of a second.
    latencyMs: Math.round(performance.now() - start),
  });
  // Tries the check, so a failed connection can be reported.
  try {
    // Opens the CMS address the way a browser would.
    const gate = await fetchImpl("https://cms.furries.ph/", {
      // Notices if the visitor is sent elsewhere, without following along.
      redirect: "manual",
      // Gives up when the time limit is reached.
      signal,
      // Asks for a normal web page.
      headers: { Accept: "text/html" },
    });
    // Discards the page's content, since only the reply's details matter here.
    await gate.body?.cancel();
    // Checks if the CMS says there were too many requests.
    if (gate.status === 429)
      // Reports it as working poorly.
      return result("degraded", "CMS access gate is rate limited.");
    // Checks if the CMS had an error of its own.
    if (gate.status >= 500)
      // Reports an outage.
      return result("outage", "CMS access gate returned a server error.");
    // Checks that a visitor who is not signed in is handled as planned.
    if (
      // The visitor must be sent to another address.
      gate.status !== 302 ||
      // That address must be the Partners dashboard.
      !["https://partners.furries.ph", "https://partners.furries.ph/"].includes(
        // Reads where the visitor was sent.
        gate.headers.get("location"),
      // The address the visitor was sent to is the one compared above.
      ) ||
      // The reply must also say that browsers should not keep a copy of it.
      !gate.headers.get("cache-control")?.includes("no-store")
    )
      // If any of these is wrong, prepares a result.
      return result(
        // Marks the CMS as working poorly.
        "degraded",
        // Explains that the sign-in gate did not behave as expected.
        "CMS signed-out access gate did not match its expected redirect and cache policy.",
      );
    // Makes a second request to the same address, this time for the CMS program itself.
    const shell = await fetchImpl("https://cms.furries.ph/", {
      // Again does not follow the visitor being sent elsewhere.
      redirect: "manual",
      // Uses the same time limit.
      signal,
      // Accepts any kind of content, which is how a program asks rather than a browser page.
      headers: { Accept: "*/*" },
    });
    // Checks that the CMS answered normally.
    if (shell.status !== 200) {
      // If not, discards the content.
      await shell.body?.cancel();
      // Prepares a result for the unusual answer.
      return result(
        // Calls it an outage for a server error, and working poorly for anything else.
        shell.status >= 500 ? "outage" : "degraded",
        // Gives the reply number the CMS sent.
        `CMS shell returned HTTP ${shell.status}.`,
      );
    }
    // Gets ready to read the content piece by piece.
    const reader = shell.body?.getReader();
    // Checks whether there is anything to read.
    if (!reader)
      // If not, prepares a result.
      return result(
        // Says the state is not known.
        "unknown",
        // Explains that the content could not be checked.
        "CMS shell content could not be checked.",
        // Marks it as a gap in the monitoring, not a proven fault.
        "monitoring-gap",
      );
    // Will hold the text as it arrives.
    let text = "",
      // Counts how much has arrived.
      size = 0;
    // Prepares to turn the raw data into text.
    const decoder = new TextDecoder();
    // Reads the content, making sure the connection is closed afterwards.
    try {
      // Keeps reading until there is nothing left.
      for (;;) {
        // Reads the next piece.
        const { done, value } = await reader.read();
        // Stops when everything has arrived.
        if (done) break;
        // Adds the size of this piece to the total.
        size += value.length;
        // Checks for more than about one million characters' worth of data (1 MB).
        if (size > 1048576)
          // If there is too much, prepares a result.
          return result(
            // Says the state is not known.
            "unknown",
            // Explains that the content was larger than the check allows.
            "CMS shell exceeded the verification bound.",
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
    // Looks for the word "sanity", the name of the software behind the CMS.
    if (!text.toLowerCase().includes("sanity"))
      // If it is missing, prepares a result.
      return result(
        // Marks the CMS as working poorly.
        "degraded",
        // Explains that the expected program was not there.
        "CMS shell did not contain the expected application content.",
      );
    // If everything passed, prepares a good result.
    return result(
      // Says the CMS is working.
      "operational",
      // Says what was tested, and that signing in and editing were not.
      "CMS signed-out access gate and Sanity shell responded as configured. Authenticated editing and SSO were not exercised.",
    );
  // Handles a connection that failed or took too long.
  } catch {
    // Prepares a result for it.
    return result(
      // Reports an outage.
      "outage",
      // Explains that the CMS could not be reached in time.
      "CMS gate or shell could not be reached within the request deadline.",
    );
  }
}
