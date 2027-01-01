// The rules that decide what each service on the status page is called: working, slow, down, under maintenance or unknown.
// It combines the latest automatic checks with incidents, and says "unknown" rather than guess when the checks are old or missing.

// Pure status derivation with no build-time environment access, so the
// node test runner can import it directly.
// Brings in the agreed shapes of incidents, services, the published status report and the status names.
import type { Incident, Service, Snapshot, Status } from "./types";

// GitHub Actions schedules every ten minutes but does not guarantee an exact
// start time. Thirty minutes catches a genuinely missing collector without
// turning a healthy snapshot Unknown during ordinary queue delay.
// Ordinary check results count as current for 30 minutes.
export const STALE_MS = 30 * 60 * 1000;
// Database capacity and Supabase product limits are scraped on the first
// collector run of each UTC hour and republished unchanged in between, so their
// checks stay current for 75 minutes (the collector's reuse limit). Older data
// is stale and never shows as healthy.
// Database capacity and Supabase limit results count as current for 75 minutes.
export const METRICS_STALE_MS = 75 * 60 * 1000;
// Says how long a service's result stays current. It takes a service and gives back a length of time.
export function observationStaleMs(service: Service) {
  // Looks for the checks that go through Supabase, the company that hosts the database.
  return service.check.kind === "supabase" &&
    // Only its capacity and limit checks get the longer time.
    (service.check.target === "capacity" || service.check.target === "limits")
    // Uses 75 minutes for those.
    ? METRICS_STALE_MS
    // Uses 30 minutes for everything else.
    : STALE_MS;
}
// Ranks the statuses from best to worst, so that the worst one can win.
export const severity: Record<Status, number> = {
  // Working is the best.
  operational: 0,
  // Unknown is just below working.
  unknown: 1,
  // Not launched ranks the same as unknown.
  not_launched: 1,
  // Maintenance is worse than unknown.
  maintenance: 2,
  // Reduced quality is worse than maintenance.
  degraded: 3,
  // A full outage is the worst.
  outage: 4,
};
// Finds the one status for the whole platform. It takes the status of every service and gives back the worst of them.
export function overallStatus(statuses: Status[]): Status {
  // Leaves out services that have not launched yet, because nobody can use them and nothing is wrong with them.
  const launched = statuses.filter((status) => status !== "not_launched");
  // Goes through the rest and keeps the worst status found, starting from "operational".
  return launched.reduce<Status>(
    // Replaces the worst one so far only when this service is in a worse state.
    (worst, status) => (severity[status] > severity[worst] ? status : worst),
    // Stays the answer if nothing is worse.
    "operational",
  );
}
// Says whether a result is recent enough to trust.
export function isFresh(
  // Takes the time of the result, which may be missing.
  at: string | null,
  // Takes the current time.
  now: number,
  // Takes how old a result may be, which is 30 minutes unless told otherwise.
  windowMs: number = STALE_MS,
// The three details above are all this rule needs.
) {
  // Reads the time, treating a missing or unreadable one as no time at all.
  const time = at ? Date.parse(at) : NaN;
  // Gives back yes or no.
  return (
    // Yes only if the time is real, not too old, and at most one minute in the future to allow for clocks that differ.
    Number.isFinite(time) && now - time <= windowMs && time <= now + 60_000
  );
}
// Says whether an incident is going on right now.
export function activeIncident(incident: Incident, now: number) {
  // Checks whether it is resolved or has not started yet.
  if (incident.status === "resolved" || Date.parse(incident.startedAt) > now)
    // In both cases it is not active.
    return false;
  // Otherwise it is active, with one exception.
  return (
    // Anything that is not planned work counts as active until it is resolved.
    incident.status !== "scheduled" ||
    // Planned work without an end time also counts as active.
    !incident.endsAt ||
    // Planned work with an end time is active only until that time.
    Date.parse(incident.endsAt) > now
  );
}
// Works out the one status to show for a service.
export function serviceStatus(
  // Takes the service.
  service: Service,
  // Takes the latest published report.
  snapshot: Snapshot,
  // Takes the current time.
  now: number,
  // Takes whether the report could not be loaded at all.
  unavailable = false,
// Gives back one of the six status names.
): Status {
  // Looks for this service's check result in the report.
  const observation = snapshot.observations.find(
    // Matches it by the service's ID.
    (o) => o.serviceId === service.id,
  );
  // Starts with the status from the automatic check, if it can be trusted.
  let status: Status =
    // The report must have loaded.
    !unavailable &&
    // The report itself must be recent.
    isFresh(snapshot.generatedAt, now) &&
    // There must be a result for this service.
    observation &&
    // That result must be recent enough for this kind of check.
    isFresh(observation.checkedAt, now, observationStaleMs(service))
      // Looks at whether the check itself failed to measure the service.
      ? observation.evidence === "monitoring-gap"
        // If so, the status is unknown.
        ? "unknown"
        // Otherwise uses the status the check found.
        : observation.status
      // If any of those conditions fails, the status is unknown.
      : "unknown";
  // Then looks at every incident in the report.
  for (const incident of snapshot.incidents)
    // An incident counts only if all of the following are true.
    if (
      // It affects this service.
      incident.serviceIds.includes(service.id) &&
      // It is going on right now.
      activeIncident(incident, now) &&
      // It is worse than the status found so far.
      severity[incident.impact] > severity[status]
    )
      // If so, shows the incident's status instead.
      status = incident.impact;
  // Gives back the final status.
  return status;
}
// Explains, in words for the page, why a service cannot be checked properly.
export function monitoringGap(
  // Takes the service.
  service: Service,
  // Takes the latest published report.
  snapshot: Snapshot,
  // Takes the current time.
  now: number,
  // Takes whether the report could not be loaded at all.
  unavailable = false,
// Gives back a message, or nothing if monitoring is fine.
): string | null {
  // Checks first whether the report could not be loaded.
  if (unavailable)
    // Says that the status feed could not be verified.
    return "Monitoring failure: the current status feed could not be verified.";
  // Checks whether the report is missing a time or is too old.
  if (!isFresh(snapshot.generatedAt, now))
    // Says that updates are missing or older than 30 minutes.
    return "Monitoring failure: status updates are missing or older than 30 minutes.";
  // Looks for this service's check result.
  const observation = snapshot.observations.find(
    // Matches it by the service's ID.
    (item) => item.serviceId === service.id,
  );
  // Checks whether that result is missing or too old.
  if (!observation || !isFresh(observation.checkedAt, now, observationStaleMs(service)))
    // Says that a fresh check is missing.
    return "Monitoring failure: a fresh service check is missing.";
  // If the check could not measure the service or found it unknown, gives back the check's own message. Otherwise gives back nothing.
  return observation.evidence === "monitoring-gap" || observation.status === "unknown" ? observation.message : null;
}
