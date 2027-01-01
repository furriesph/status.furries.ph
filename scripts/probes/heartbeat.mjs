// Checks services that report on their own health, instead of being visited like a website.
// status.furries.ph uses it to turn such a report into a status. A missing, old or odd report is shown as "unknown".

// Lists the only states a service may report.
const states = ["operational", "degraded", "outage", "maintenance"];
// Reads a service's latest report and gives back a result for the status page.
export function probeHeartbeat(
  // Takes the service being checked.
  service,
  // Takes the reports that were received, and a clock that tests can replace.
  { signals = [], now = () => new Date() } = {},
// The steps of the check begin here.
) {
  // Notes the current time.
  const current = now();
  // Prepares the result used when there is no good report.
  const base = {
    // Says which service it is about.
    serviceId: service.id,
    // Starts with the state unknown.
    status: "unknown",
    // Records when the check was made.
    checkedAt: current.toISOString(),
    // Leaves the response time empty, because nothing was visited.
    latencyMs: null,
    // Holds the message shown to people.
    message:
      // Explains that no recent report was received.
      "Health is unknown: a recent service health signal has not been received.",
    // Marks it as a gap in the monitoring, not a proven fault.
    evidence: "monitoring-gap",
  };
  // Looks for reports about this service, if a proper list was given.
  const matches = Array.isArray(signals)
    // Keeps the reports whose name matches the one this service uses.
    ? signals.filter((signal) => signal?.serviceId === service.check.signal)
    // Otherwise uses an empty list.
    : [];
  // Unless there is exactly one matching report, returns "unknown".
  if (matches.length !== 1) return base;
  // Takes that report.
  const signal = matches[0];
  // Reads when the report was made.
  const stamp = Date.parse(signal.checkedAt);
  // Checks the report for problems before trusting it.
  if (
    // Its state must be one of the four allowed.
    !states.includes(signal.status) ||
    // Its time must be readable.
    !Number.isFinite(stamp) ||
    // Its time must not be in the future.
    stamp > current.valueOf() ||
    // It must be no more than 15 minutes old.
    current.valueOf() - stamp > 15 * 60000 ||
    // Its message must be text.
    typeof signal.message !== "string" ||
    // Its message must not be blank.
    !signal.message.trim() ||
    // Its message must be no longer than 500 characters.
    signal.message.length > 500 ||
    // Its message must not contain web links, email addresses or anything that looks like a secret key.
    /https?:\/\/|bearer\s|eyJ[A-Za-z0-9_-]{8}|sb_secret_|sk_live_|[\w.+-]+@[\w.-]+\.[a-z]{2}/i.test(
      // The message is what gets searched for these.
      signal.message,
    )
  )
    // If any of these is wrong, prepares a result.
    return {
      // Uses the "unknown" result as a starting point.
      ...base,
      // Replaces its message.
      message:
        // Explains that the report was too old or not valid.
        "Health is unknown: the supplied health signal is expired or invalid.",
    };
  // Only reviewed, public-safe, short summaries enter the status feed. Never copy arbitrary fields.
  // Prepares the result for a good report.
  return {
    // Starts from the same basic details.
    ...base,
    // Uses the state the service reported.
    status: signal.status,
    // Uses the time the service made its report.
    checkedAt: signal.checkedAt,
    // Writes a standard message with the state, without copying the service's own words.
    message: `A recent service-owned health check reports ${signal.status}.`,
    // Marks it as a real health check.
    evidence: "direct",
  };
}
