// Shared tools for the status page: where the status report is found, what the statuses are called, and a strict check that a downloaded report is sound.
// It also prepares the 30-day history that is shown for each service.

// Brings in the agreed shapes of the data below.
import type {
  // A service's results for one day.
  DailyHistory,
  // A problem or planned work.
  Incident,
  // One check result.
  Observation,
  // A service that is watched.
  Service,
  // The whole published report.
  Snapshot,
  // The six status names.
  Status,
} from "./types";
// Passes on the status rules from the neighbouring file, so that pages can get everything from here.
export {
  // The rule for whether an incident is going on now.
  activeIncident,
  // The rule for whether a result is recent.
  isFresh,
  // The 75-minute limit for database measurements.
  METRICS_STALE_MS,
  // The message for services that cannot be checked.
  monitoringGap,
  // The rule for how long a result stays current.
  observationStaleMs,
  // The rule that picks one status for the whole platform.
  overallStatus,
  // The rule that picks a service's status.
  serviceStatus,
  // The ranking from best to worst.
  severity,
  // The 30-minute limit for ordinary checks.
  STALE_MS,
// Takes all of these from the file with the status rules.
} from "./service-status";

// Gives the words that visitors see for each status.
export const labels: Record<Status, string> = {
  // The words for working normally.
  operational: "Operational",
  // The words for not known.
  unknown: "Unknown",
  // The words for working badly.
  degraded: "Degraded",
  // The words for not working.
  outage: "Outage",
  // The words for planned work.
  maintenance: "Maintenance",
  // The words for a service that is not open yet.
  not_launched: "Not launched",
};
// Accepts a web address from the settings only if it is safe to use, and otherwise gives back a spare one.
function publicUrl(value: unknown, fallback: string): string {
  // Uses the spare address if none was given.
  if (typeof value !== "string" || !value) return fallback;
  // Accepts an address on this same site.
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  // Tries to read it as a full web address.
  try {
    // Splits the address into its parts.
    const url = new URL(value);
    // Accepts only secure addresses that carry no username or password.
    if (url.protocol === "https:" && !url.username && !url.password)
      // Uses the address as given.
      return value;
  // Handles text that is not a web address.
  } catch {
    /* Invalid configuration uses local data. */
  }
  // Uses the spare address in every other case.
  return fallback;
}
// Sets where the page reads the status report first.
export const statusUrl = publicUrl(
  // Checks whether this is the live site.
  import.meta.env.PROD
    // The live site reads the newest report from GitHub.
    ? "https://api.github.com/repos/furriesph/status.furries.ph/contents/status.json?ref=status-data"
    // A developer's copy uses the address from its settings.
    : import.meta.env.VITE_STATUS_URL,
  // If that is missing or unsafe, uses the report file on the site itself.
  "/status.json",
);
// Sets the address of the report as a plain file.
export const statusDownloadUrl = publicUrl(
  // Checks whether this is the live site.
  import.meta.env.PROD
    // The live site uses GitHub's plain copy of the file.
    ? "https://raw.githubusercontent.com/furriesph/status.furries.ph/status-data/status.json"
    // A developer's copy uses the address from its settings.
    : import.meta.env.VITE_STATUS_URL,
  // If that is missing or unsafe, uses the report file on the site itself.
  "/status.json",
);
// The collector publishes the feed to the data branch, not to this site.
// Sets the address of the feed that people can follow for status news.
export const feedUrl = publicUrl(
  // Uses the address from the settings if it is safe.
  import.meta.env.VITE_FEED_URL,
  // Otherwise depends on whether this is the live site.
  import.meta.env.PROD
    // The live site uses the feed file stored on GitHub.
    ? "https://raw.githubusercontent.com/furriesph/status.furries.ph/status-data/feed.xml"
    // A developer's copy uses the one on the site itself.
    : "/feed.xml",
);
// An empty report, with nothing in it yet.
export const emptySnapshot: Snapshot = {
  // Uses version 2 of the report's layout.
  schemaVersion: 2,
  // Has no creation time.
  generatedAt: null,
  // Has no check results.
  observations: [],
  // Has no daily history.
  history: [],
  // Has no incidents.
  incidents: [],
};
// Checks whether something is a real date.
const isDate = (value: unknown): value is string =>
  // It must be text that can be read as a date.
  typeof value === "string" && Number.isFinite(Date.parse(value));
// Checks whether something is a set of named values.
const isObject = (v: unknown): v is Record<string, unknown> =>
  // It must be such a set and not empty.
  typeof v === "object" && v !== null;
// Checks a downloaded report completely before the page trusts it. It takes the raw data and the known services, and gives back the report or an error.
export function parseSnapshot(value: unknown, services: Service[]): Snapshot {
  // Lists the IDs of all known services.
  const ids = new Set(services.map((service) => service.id));
  // Checks one result.
  function observation(v: unknown): v is Observation {
    // All of the following must be true.
    return (
      // It is a set of named values.
      isObject(v) &&
      // It names a service.
      typeof v.serviceId === "string" &&
      // That service is known.
      ids.has(v.serviceId) &&
      // It has a status.
      typeof v.status === "string" &&
      // That status is one of the six.
      Object.hasOwn(labels, v.status) &&
      // It says when the check happened.
      isDate(v.checkedAt) &&
      // The response time may be missing.
      (v.latencyMs === null ||
        // Otherwise it must be a number.
        (typeof v.latencyMs === "number" &&
          // It must be a real, limited number.
          Number.isFinite(v.latencyMs) &&
          // It cannot be below zero.
          v.latencyMs >= 0)) &&
      // It has a message.
      typeof v.message === "string" &&
      // The note on how the result was found may be missing.
      (v.evidence === undefined ||
        // Otherwise it must be a direct check, a check of something it depends on, or a gap in monitoring.
        ["direct", "dependency", "monitoring-gap"].includes(String(v.evidence)))
    );
  }
  // Checks one incident.
  function incident(v: unknown): v is Incident {
    // All of the following must be true.
    return (
      // It is a set of named values.
      isObject(v) &&
      // It has an ID.
      typeof v.id === "string" &&
      // It has a title.
      typeof v.title === "string" &&
      // Its stage must be one of these.
      [
        // Staff are looking into it.
        "investigating",
        // The cause is known.
        "identified",
        // A fix is being watched.
        "monitoring",
        // It is over.
        "resolved",
        // It is planned work.
        "scheduled",
      // Compares the stage with that list.
      ].includes(String(v.status)) &&
      // Its effect must be none, reduced quality, outage or maintenance.
      ["operational", "degraded", "outage", "maintenance"].includes(String(v.impact)) &&
      // It has a list of affected services.
      Array.isArray(v.serviceIds) &&
      // That list is not empty.
      v.serviceIds.length > 0 &&
      // Every service in it is known.
      v.serviceIds.every((id) => typeof id === "string" && ids.has(id)) &&
      // It has a start time.
      isDate(v.startedAt) &&
      // The time it was resolved may be missing, but must be a real date if given.
      (v.resolvedAt === undefined || isDate(v.resolvedAt)) &&
      // The same goes for its end time.
      (v.endsAt === undefined || isDate(v.endsAt)) &&
      // It has a list of updates.
      Array.isArray(v.updates) &&
      // There is at least one update.
      v.updates.length > 0 &&
      // Every update must be sound.
      v.updates.every(
        // Looks at each update.
        (update) =>
          // It is a set of named values.
          isObject(update) &&
          // It has a real date.
          isDate(update.at) &&
          // It has a message.
          typeof update.message === "string",
      )
    );
  }
  // Checks one service's results for one day.
  function daily(v: unknown): v is DailyHistory {
    // All of the following must be true.
    return (
      // It is a set of named values.
      isObject(v) &&
      // It names a service.
      typeof v.serviceId === "string" &&
      // That service is known.
      ids.has(v.serviceId) &&
      // It has a date.
      typeof v.date === "string" &&
      // The date is written as year, month and day in numbers.
      /^\d{4}-\d{2}-\d{2}$/.test(v.date) &&
      // That day really exists.
      isDate(`${v.date}T00:00:00Z`) &&
      // It has a status.
      typeof v.status === "string" &&
      // That status is one of the six.
      Object.hasOwn(labels, v.status) &&
      // It has a number of checks.
      typeof v.checks === "number" &&
      // That is a whole number.
      Number.isSafeInteger(v.checks) &&
      // There was at least one check.
      v.checks > 0 &&
      // It has a number of checks that went well.
      typeof v.operationalChecks === "number" &&
      // That is a whole number too.
      Number.isSafeInteger(v.operationalChecks) &&
      // It cannot be below zero.
      v.operationalChecks >= 0 &&
      // It cannot be more than all the checks.
      v.operationalChecks <= v.checks &&
      // The day is called "operational" exactly when every check went well.
      (v.status === "operational") === (v.checks === v.operationalChecks)
    );
  }
  // Refuses the whole report if any part below is wrong.
  if (
    // It is not a set of named values.
    !isObject(value) ||
    // It does not use version 2 of the layout.
    value.schemaVersion !== 2 ||
    // Its creation time is not a real date. An empty one is allowed.
    !(value.generatedAt === null || isDate(value.generatedAt)) ||
    // It has no list of check results.
    !Array.isArray(value.observations) ||
    // One of the results is not sound.
    !value.observations.every(observation) ||
    // It has no list of daily history.
    !Array.isArray(value.history) ||
    // One of the days is not sound.
    !value.history.every(daily) ||
    // It has no list of incidents.
    !Array.isArray(value.incidents) ||
    // One of the incidents is not sound.
    !value.incidents.every(incident) ||
    // A service has more than one result.
    new Set(value.observations.map((o) => o.serviceId)).size !==
      // This is found by comparing the number of services with the number of results.
      value.observations.length ||
    // A service has the same day twice.
    new Set(value.history.map((o) => `${o.serviceId}:${o.date}`)).size !==
      // This is found in the same way.
      value.history.length
  )
    // Stops with an error, so that the page never shows bad data.
    throw new Error("The status feed is invalid.");
  // Gives back the report, now known to be sound.
  return value as unknown as Snapshot;
}
// Prepares the last 30 days of one service, for the history shown on the page.
export function dailyHistory(
  // Takes all the daily history.
  history: DailyHistory[],
  // Takes the ID of the service.
  serviceId: string,
  // Takes the current time.
  now: number,
// These three details are all it needs to build the history.
) {
  // Starts from the current day.
  const today = new Date(now);
  // Goes back to midnight in world time (UTC).
  today.setUTCHours(0, 0, 0, 0);
  // Makes 30 entries, oldest first and ending with today.
  return Array.from({ length: 30 }, (_, index) => {
    // Works out when that day began.
    const start = today.getTime() - (29 - index) * 86_400_000;
    // Writes the day as year, month and day.
    const date = new Date(start).toISOString().slice(0, 10);
    // Looks for that day's results.
    const day = history.find(
      // They must be for this service and this date.
      (o) => o.serviceId === serviceId && o.date === date,
    );
    // Gives back one entry for the day.
    return {
      // The date.
      date,
      // The day's status, or nothing if there were no checks.
      status: day?.status ?? null,
      // How many checks were made, or zero.
      samples: day?.checks ?? 0,
      // How many went well, or zero.
      operationalChecks: day?.operationalChecks ?? 0,
    };
  });
}
