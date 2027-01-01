// Reads how busy the platform is from the messages in the status report.
// The report gives this in words and percentages, never as exact counts, and this file turns those words back into values the page can show.

// The collector publishes the use of a daily allowance as a level in words and
// recent responses as a share, never as a count. No build-time environment
// access, so the node test runner can import this file directly.
// The four levels that the use of a daily allowance can have.
export type UsageLevel = "normal" | "high" | "very high" | "limit reached";

/** The published level of one daily allowance, or null when the message has none. */
// Finds the level of one daily allowance in a message.
export function readUsageLevel(
  // Takes the message from the status report.
  message: string,
  // Takes which allowance is wanted: requests to the backend, or records kept for spotting problems.
  allowance: "Worker requests" | "Observability events",
// Gives back the level, or nothing if the message has none.
): UsageLevel | null {
  // Prepares the search for the exact sentence that the report uses.
  const match = new RegExp(
    // The sentence names the allowance and then one of the four levels.
    `Cloudflare dashboard ${allowance} today: (normal|high|very high|limit reached)\\b`,
  // Looks for it in the message.
  ).exec(message);
  // Gives back the level that was found, or nothing.
  return match ? (match[1] as UsageLevel) : null;
}

// Describes a share of responses: the number, and the text to show for it.
export type ZoneShare = { percent: number; label: string };

/** The published shares of refused and failed zone responses, or null when the message has none. */
// Finds the share of requests that were refused or failed in the last 15 minutes.
export function readZoneShares(
  // Takes the message from the status report.
  message: string,
// Gives back both shares, or nothing if the message has none.
): { throttled: ZoneShare; failed: ZoneShare } | null {
  // Searches the message for both numbers.
  const match =
    // The sentence gives the percentage refused for asking too often (code 429) and the percentage that failed on the server (codes starting with 5).
    /Last 15 minutes across the zone: (less than )?(\d+) percent HTTP 429, (less than )?(\d+) percent HTTP 5xx/.exec(
      // Searches in this message.
      message,
    );
  // Gives back nothing if the sentence is not there.
  if (!match) return null;
  // A helper that prepares one share.
  const read = (less: string | undefined, percent: string) => ({
    // Turns the percentage into a number.
    percent: Number(percent),
    // Writes the text to show, with "Less than" in front if the report said so.
    label: `${less ? "Less than " : ""}${percent}%`,
  });
  // Gives back the refused share and the failed share.
  return { throttled: read(match[1], match[2]), failed: read(match[3], match[4]) };
}
