// Pure status derivation with no build-time environment access, so the
// node test runner can import it directly.
import type { Incident, Service, Snapshot, Status } from "./types";

// GitHub Actions schedules every ten minutes but does not guarantee an exact
// start time. Thirty minutes catches a genuinely missing collector without
// turning a healthy snapshot Unknown during ordinary queue delay.
export const STALE_MS = 30 * 60 * 1000;
// Database capacity and Supabase product limits are scraped on the first
// collector run of each UTC hour and republished unchanged in between, so their
// checks stay current for 75 minutes (the collector's reuse limit). Older data
// is stale and never shows as healthy.
export const METRICS_STALE_MS = 75 * 60 * 1000;
export function observationStaleMs(service: Service) {
  return service.check.kind === "supabase" &&
    (service.check.target === "capacity" || service.check.target === "limits")
    ? METRICS_STALE_MS
    : STALE_MS;
}
export const severity: Record<Status, number> = {
  operational: 0,
  unknown: 1,
  not_launched: 1,
  maintenance: 2,
  degraded: 3,
  outage: 4,
};
export function isFresh(
  at: string | null,
  now: number,
  windowMs: number = STALE_MS,
) {
  const time = at ? Date.parse(at) : NaN;
  return (
    Number.isFinite(time) && now - time <= windowMs && time <= now + 60_000
  );
}
export function activeIncident(incident: Incident, now: number) {
  if (incident.status === "resolved" || Date.parse(incident.startedAt) > now)
    return false;
  return (
    incident.status !== "scheduled" ||
    !incident.endsAt ||
    Date.parse(incident.endsAt) > now
  );
}
export function serviceStatus(
  service: Service,
  snapshot: Snapshot,
  now: number,
  unavailable = false,
): Status {
  const observation = snapshot.observations.find(
    (o) => o.serviceId === service.id,
  );
  let status: Status =
    !unavailable &&
    isFresh(snapshot.generatedAt, now) &&
    observation &&
    isFresh(observation.checkedAt, now, observationStaleMs(service))
      ? observation.evidence === "monitoring-gap"
        ? "unknown"
        : observation.status
      : "unknown";
  for (const incident of snapshot.incidents)
    if (
      incident.serviceIds.includes(service.id) &&
      activeIncident(incident, now) &&
      severity[incident.impact] > severity[status]
    )
      status = incident.impact;
  return status;
}
export function monitoringGap(
  service: Service,
  snapshot: Snapshot,
  now: number,
  unavailable = false,
): string | null {
  if (unavailable)
    return "Monitoring failure: the current status feed could not be verified.";
  if (!isFresh(snapshot.generatedAt, now))
    return "Monitoring failure: status updates are missing or older than 30 minutes.";
  const observation = snapshot.observations.find(
    (item) => item.serviceId === service.id,
  );
  if (!observation || !isFresh(observation.checkedAt, now, observationStaleMs(service)))
    return "Monitoring failure: a fresh service check is missing.";
  return observation.evidence === "monitoring-gap" || observation.status === "unknown" ? observation.message : null;
}
