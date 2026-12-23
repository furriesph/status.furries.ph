import type {
  DailyHistory,
  Incident,
  Observation,
  Service,
  Snapshot,
  Status,
} from "./types";
export {
  activeIncident,
  isFresh,
  METRICS_STALE_MS,
  monitoringGap,
  observationStaleMs,
  serviceStatus,
  severity,
  STALE_MS,
} from "./service-status";

export const labels: Record<Status, string> = {
  operational: "Operational",
  unknown: "Unknown",
  degraded: "Degraded",
  outage: "Outage",
  maintenance: "Maintenance",
  not_launched: "Not launched",
};
function publicUrl(value: unknown, fallback: string): string {
  if (typeof value !== "string" || !value) return fallback;
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password)
      return value;
  } catch {
    /* Invalid configuration uses local data. */
  }
  return fallback;
}
export const statusUrl = publicUrl(
  import.meta.env.PROD
    ? "https://api.github.com/repos/furriesph/status.furries.ph/contents/status.json?ref=status-data"
    : import.meta.env.VITE_STATUS_URL,
  "/status.json",
);
export const statusDownloadUrl = publicUrl(
  import.meta.env.PROD
    ? "https://raw.githubusercontent.com/furriesph/status.furries.ph/status-data/status.json"
    : import.meta.env.VITE_STATUS_URL,
  "/status.json",
);
// The collector publishes the feed to the data branch, not to this site.
export const feedUrl = publicUrl(
  import.meta.env.VITE_FEED_URL,
  import.meta.env.PROD
    ? "https://raw.githubusercontent.com/furriesph/status.furries.ph/status-data/feed.xml"
    : "/feed.xml",
);
export const emptySnapshot: Snapshot = {
  schemaVersion: 2,
  generatedAt: null,
  observations: [],
  history: [],
  incidents: [],
};
const isDate = (value: unknown): value is string =>
  typeof value === "string" && Number.isFinite(Date.parse(value));
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null;
export function parseSnapshot(value: unknown, services: Service[]): Snapshot {
  const ids = new Set(services.map((service) => service.id));
  function observation(v: unknown): v is Observation {
    return (
      isObject(v) &&
      typeof v.serviceId === "string" &&
      ids.has(v.serviceId) &&
      typeof v.status === "string" &&
      Object.hasOwn(labels, v.status) &&
      isDate(v.checkedAt) &&
      (v.latencyMs === null ||
        (typeof v.latencyMs === "number" &&
          Number.isFinite(v.latencyMs) &&
          v.latencyMs >= 0)) &&
      typeof v.message === "string" &&
      (v.evidence === undefined ||
        ["direct", "dependency", "monitoring-gap"].includes(String(v.evidence)))
    );
  }
  function incident(v: unknown): v is Incident {
    return (
      isObject(v) &&
      typeof v.id === "string" &&
      typeof v.title === "string" &&
      [
        "investigating",
        "identified",
        "monitoring",
        "resolved",
        "scheduled",
      ].includes(String(v.status)) &&
      ["operational", "degraded", "outage", "maintenance"].includes(String(v.impact)) &&
      Array.isArray(v.serviceIds) &&
      v.serviceIds.length > 0 &&
      v.serviceIds.every((id) => typeof id === "string" && ids.has(id)) &&
      isDate(v.startedAt) &&
      (v.resolvedAt === undefined || isDate(v.resolvedAt)) &&
      (v.endsAt === undefined || isDate(v.endsAt)) &&
      Array.isArray(v.updates) &&
      v.updates.length > 0 &&
      v.updates.every(
        (update) =>
          isObject(update) &&
          isDate(update.at) &&
          typeof update.message === "string",
      )
    );
  }
  function daily(v: unknown): v is DailyHistory {
    return (
      isObject(v) &&
      typeof v.serviceId === "string" &&
      ids.has(v.serviceId) &&
      typeof v.date === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(v.date) &&
      isDate(`${v.date}T00:00:00Z`) &&
      typeof v.status === "string" &&
      Object.hasOwn(labels, v.status) &&
      typeof v.checks === "number" &&
      Number.isSafeInteger(v.checks) &&
      v.checks > 0 &&
      typeof v.operationalChecks === "number" &&
      Number.isSafeInteger(v.operationalChecks) &&
      v.operationalChecks >= 0 &&
      v.operationalChecks <= v.checks &&
      (v.status === "operational") === (v.checks === v.operationalChecks)
    );
  }
  if (
    !isObject(value) ||
    value.schemaVersion !== 2 ||
    !(value.generatedAt === null || isDate(value.generatedAt)) ||
    !Array.isArray(value.observations) ||
    !value.observations.every(observation) ||
    !Array.isArray(value.history) ||
    !value.history.every(daily) ||
    !Array.isArray(value.incidents) ||
    !value.incidents.every(incident) ||
    new Set(value.observations.map((o) => o.serviceId)).size !==
      value.observations.length ||
    new Set(value.history.map((o) => `${o.serviceId}:${o.date}`)).size !==
      value.history.length
  )
    throw new Error("The status feed is invalid.");
  return value as unknown as Snapshot;
}
export function dailyHistory(
  history: DailyHistory[],
  serviceId: string,
  now: number,
) {
  const today = new Date(now);
  today.setUTCHours(0, 0, 0, 0);
  return Array.from({ length: 30 }, (_, index) => {
    const start = today.getTime() - (29 - index) * 86_400_000;
    const date = new Date(start).toISOString().slice(0, 10);
    const day = history.find(
      (o) => o.serviceId === serviceId && o.date === date,
    );
    return {
      date,
      status: day?.status ?? null,
      samples: day?.checks ?? 0,
      operationalChecks: day?.operationalChecks ?? 0,
    };
  });
}
