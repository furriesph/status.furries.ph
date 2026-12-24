// The collector publishes the use of a daily allowance as a level in words and
// recent responses as a share, never as a count. No build-time environment
// access, so the node test runner can import this file directly.
export type UsageLevel = "normal" | "high" | "very high" | "limit reached";

/** The published level of one daily allowance, or null when the message has none. */
export function readUsageLevel(
  message: string,
  allowance: "Worker requests" | "Observability events",
): UsageLevel | null {
  const match = new RegExp(
    `Cloudflare dashboard ${allowance} today: (normal|high|very high|limit reached)\\b`,
  ).exec(message);
  return match ? (match[1] as UsageLevel) : null;
}

export type ZoneShare = { percent: number; label: string };

/** The published shares of refused and failed zone responses, or null when the message has none. */
export function readZoneShares(
  message: string,
): { throttled: ZoneShare; failed: ZoneShare } | null {
  const match =
    /Last 15 minutes across the zone: (less than )?(\d+) percent HTTP 429, (less than )?(\d+) percent HTTP 5xx/.exec(
      message,
    );
  if (!match) return null;
  const read = (less: string | undefined, percent: string) => ({
    percent: Number(percent),
    label: `${less ? "Less than " : ""}${percent}%`,
  });
  return { throttled: read(match[1], match[2]), failed: read(match[3], match[4]) };
}
