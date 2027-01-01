// The heart of the health checks behind status.furries.ph. It tests each Furries PH service and makes sure that the lists and reports it works with are correct.
// It runs as a script, not in a visitor's browser. The public status page shows the report that these checks lead to.

// Brings in the list of platform areas that can be checked.
import { PLATFORM_TARGETS } from "./probes/platform.mjs";
// Brings in the tool that fetches a status summary once so it can be shared.
import { createStatusSummaryLoader } from "./probes/status-summary.mjs";
// Brings in the tool that fetches the database provider's measurements.
import { createSupabaseMetricsLoader } from "./probes/supabase.mjs";
// The only states a service can be shown in.
const STATES = [
  // Working normally.
  "operational",
  // Working, but with problems.
  "degraded",
  // Not working.
  "outage",
  // Down on purpose while work is done.
  "maintenance",
  // Not open to the public yet.
  "not_launched",
  // Nobody can tell at the moment.
  "unknown",
];
// The two outside status pages that may be used: those of Supabase (the database) and Cloudflare (the servers).
const PROVIDER_HOSTS = ["status.supabase.com", "www.cloudflarestatus.com"];
// A helper that stops everything when something is wrong.
const fail = (message) => {
  // Stops with the given message.
  throw new Error(message);
};
// Checks that something is real text and not blank.
const string = (value) => typeof value === "string" && value.trim().length > 0;
// Checks that something is a real date and time written in one exact form.
const date = (value) =>
  // It must be text.
  string(value) &&
  // It must be a full date and time in UTC, world standard time, with or without thousandths of a second.
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value) &&
  // It must be readable as a date.
  Number.isFinite(Date.parse(value)) &&
  // It must exist on the calendar, so 31 February is refused.
  new Date(value).toISOString() === value.replace(/(?<=:\d{2})Z$/, ".000Z");
// Checks that a record holds only details that are expected.
const keys = (value, allowed) => {
  // Looks for any of these problems.
  if (
    // The record is missing.
    !value ||
    // It is not a record at all.
    typeof value !== "object" ||
    // It is a list instead.
    Array.isArray(value) ||
    // It has a detail that nobody expects.
    Object.keys(value).some((key) => !allowed.includes(key))
  )
    // Stops if so, which catches typing mistakes and stops private details slipping into the public report.
    fail("Unexpected schema field");
};
// Checks that a web address is safe to visit and to publish.
const safe = (value) => {
  // Tries to read the address.
  try {
    // Splits it into its parts.
    const u = new URL(value);
    // Says yes only if all of these are true.
    return (
      // It uses a secure connection.
      u.protocol === "https:" &&
      // It is the main Furries PH site.
      (u.hostname === "furries.ph" ||
        // Or it is one of the Furries PH sites under it.
        u.hostname.endsWith(".furries.ph") ||
        // Or it is one of the two outside status pages.
        PROVIDER_HOSTS.includes(u.hostname)) &&
      // It holds no username.
      !u.username &&
      // It holds no password.
      !u.password &&
      // It names no unusual connection number.
      !u.port &&
      // It has no extra search details.
      !u.search &&
      // It has no extra page position.
      !u.hash
    );
  // If the address cannot be read at all,
  } catch {
    // it is not safe.
    return false;
  }
};
// Checks the list of services to monitor. It takes the list and gives it back if all is well, or stops with a reason.
export function validateServices(services) {
  // There must be a list with at least one service.
  if (!Array.isArray(services) || !services.length)
    // Stops if there is not.
    fail("Services must be a non-empty array");
  // Keeps track of the service IDs seen so far.
  const ids = new Set();
  // Goes through each service.
  for (const s of services) {
    // Checks that it has only expected details.
    keys(s, [
      // Its short ID.
      "id",
      // Its name.
      "name",
      // The group it is shown in.
      "group",
      // What it does.
      "description",
      // Its web address, if it has one.
      "url",
      // How it is checked.
      "check",
      // The other services it relies on.
      "dependencies",
    ]);
    // The ID must use small letters, numbers and single dashes, and must not be used twice.
    if (!s || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s.id) || ids.has(s.id))
      // Stops if the ID is wrong or repeated.
      fail("Invalid or duplicate service id");
    // Remembers the ID.
    ids.add(s.id);
    // Looks at the three texts every service must have.
    for (const field of ["name", "group", "description"])
      // Stops if one is missing.
      if (!string(s[field])) fail(`Missing ${field}: ${s.id}`);
    // If the service has a web address, it must be safe.
    if (s.url !== undefined && !safe(s.url))
      // Stops if it is not.
      fail(`Unsafe service URL: ${s.id}`);
    // For services checked by opening a web page:
    if (s.check?.kind === "http") {
      // only these details may be given.
      keys(s.check, ["kind", "url", "expectedStatus", "contains"]);
      // The page address must be safe, and some words expected on the page must be named.
      if (!safe(s.check.url) || !string(s.check.contains))
        // Stops if either is wrong.
        fail(`HTTP check requires safe URL and content assertion: ${s.id}`);
      // Looks at the expected result code, if there is one.
      if (
        // It is optional.
        s.check.expectedStatus !== undefined &&
        // It must be a whole number.
        (!Number.isInteger(s.check.expectedStatus) ||
          // It must not be below 200.
          s.check.expectedStatus < 200 ||
          // It must not be above 299, since only that range means success.
          s.check.expectedStatus > 299)
      )
        // Stops if the code does not mean success.
        fail("Expected HTTP status must be successful");
    // For the editors' content system and the short links service:
    } else if (s.check?.kind === "cms" || s.check?.kind === "links") {
      // no further details may be given.
      keys(s.check, ["kind"]);
    // For checks of a platform area or of behind-the-scenes work:
    } else if (s.check?.kind === "platform" || s.check?.kind === "operations") {
      // only the area to check may be given.
      keys(s.check, ["kind", "target"]);
      // Works out which areas are allowed.
      const targets =
        // It depends on the kind of check.
        s.check.kind === "platform"
          // For a platform check, the areas come from the shared list.
          ? Object.keys(PLATFORM_TARGETS)
          // For behind-the-scenes work, they are the following.
          : [
              // Sending email.
              "email",
              // Messages to linked accounts.
              "linked-messaging",
              // Discord.
              "discord",
              // Telegram.
              "telegram",
              // Text messages.
              "sms",
              // Background jobs.
              "jobs",
              // Payments.
              "payments",
              // Links with other social networks.
              "federation",
              // The offline event system.
              "lan",
            ];
      // Checks that the named area is allowed.
      if (!targets.includes(s.check.target))
        // Stops if it is not.
        fail(`Invalid operational target: ${s.id}`);
    // For checks of pictures and files:
    } else if (s.check?.kind === "media") {
      // only the file's address may be given.
      keys(s.check, ["kind", "url"]);
      // Stops if that address is not safe.
      if (!safe(s.check.url)) fail(`Invalid media URL: ${s.id}`);
    // For checks of the outside companies' own measurements:
    } else if (s.check?.kind === "supabase" || s.check?.kind === "cloudflare" || s.check?.kind === "sanity") {
      // only the part to check may be given.
      keys(s.check, ["kind", "target"]);
      // Works out which parts are allowed.
      const targets =
        // For Supabase, the database provider:
        s.check.kind === "supabase"
          // the database, sign-in, capacity and limits.
          ? ["database", "auth", "capacity", "limits"]
          // For Cloudflare, the server provider:
          : s.check.kind === "cloudflare"
            // the programs and the requests they receive.
            ? ["workers", "requests"]
            // For Sanity, the content provider, only the media storage.
            : ["media-pools"];
      // Checks that the named part is allowed.
      if (!targets.includes(s.check.target))
        // Stops if it is not.
        fail(`Invalid provider target: ${s.id}`);
    // For checks that read an outside company's status page:
    } else if (s.check?.kind === "provider") {
      // only the company and the parts of interest may be given.
      keys(s.check, ["kind", "provider", "components"]);
      // Looks for any of these problems.
      if (
        // The company is not one of the two that are known.
        !["supabase", "cloudflare"].includes(s.check.provider) ||
        // The parts are not given as a list.
        !Array.isArray(s.check.components) ||
        // The list is empty.
        !s.check.components.length ||
        // One of the parts is blank.
        s.check.components.some((c) => !string(c))
      )
        // Stops if there is a problem.
        fail(`Invalid provider components: ${s.id}`);
    // For services that report in by themselves, called a heartbeat:
    } else if (s.check?.kind === "heartbeat") {
      // only the name of the signal may be given.
      keys(s.check, ["kind", "signal"]);
      // That name must match the service.
      if (s.check.signal !== s.id)
        // Stops if it does not.
        fail(`Heartbeat must match service: ${s.id}`);
    // For services that have no real check, such as ones not open yet:
    } else if (s.check?.kind === "lifecycle") {
      // only a reason may be given.
      keys(s.check, ["kind", "reason"]);
      // Stops if the reason is missing.
      if (!string(s.check.reason)) fail(`Lifecycle requires reason: ${s.id}`);
    // Stops if the kind of check is unknown.
    } else fail(`Invalid check: ${s.id}`);
  }
  // Goes through the services again to look at what each one relies on.
  for (const s of services)
    // Looks for any of these problems.
    if (
      // This matters only if the service lists something.
      s.dependencies !== undefined &&
      // It must be a list.
      (!Array.isArray(s.dependencies) ||
        // Nothing may be listed twice.
        new Set(s.dependencies).size !== s.dependencies.length ||
        // Each entry must be a known service and not the service itself.
        s.dependencies.some((id) => !ids.has(id) || id === s.id))
    )
      // Stops if there is a problem.
      fail("Invalid dependencies");
  // Keeps track of the services being looked at now.
  const visiting = new Set(),
    // Keeps track of the services already finished.
    visited = new Set();
  // Follows what a service relies on, step by step.
  const visit = (id) => {
    // Stops if the trail leads back to where it began, because services cannot rely on each other in a circle.
    if (visiting.has(id)) fail("Cyclic dependencies");
    // Skips services that are already finished.
    if (visited.has(id)) return;
    // Marks this service as being looked at.
    visiting.add(id);
    // Goes through everything it relies on.
    for (const dependency of services.find((s) => s.id === id).dependencies ??
      // Uses an empty list if it relies on nothing.
      [])
      // Follows each of those in the same way.
      visit(dependency);
    // Marks this service as no longer being looked at.
    visiting.delete(id);
    // Marks it as finished.
    visited.add(id);
  };
  // Does this for every service.
  for (const s of services) visit(s.id);
  // Gives back the checked list.
  return services;
}
// Checks the list of incidents, meaning problems and planned work announced to the public. It takes the incidents, the services and the current time.
export function validateIncidents(incidents, services, now = Date.now()) {
  // Stops if it is not a list. An empty list is fine.
  if (!Array.isArray(incidents)) fail("Incidents must be an array");
  // Keeps track of the incident IDs seen so far.
  const ids = new Set(),
    // Collects the known service IDs.
    serviceIds = new Set(services.map((s) => s.id));
  // Goes through each incident.
  for (const i of incidents) {
    // Checks that it has only expected details.
    keys(i, [
      // Its ID.
      "id",
      // Its title.
      "title",
      // How far along it is.
      "status",
      // How badly it affects people.
      "impact",
      // Which services it affects.
      "serviceIds",
      // When it began.
      "startedAt",
      // When it was solved.
      "resolvedAt",
      // When planned work should end.
      "endsAt",
      // The messages posted about it.
      "updates",
    ]);
    // It must have an ID that is not used twice, and a title.
    if (!i || !string(i.id) || ids.has(i.id) || !string(i.title))
      // Stops if it does not.
      fail("Invalid or duplicate incident");
    // Remembers the ID.
    ids.add(i.id);
    // Checks the stage and the impact.
    if (
      // The stage must be one of the following.
      ![
        // The cause is being looked for.
        "investigating",
        // The cause is known.
        "identified",
        // A fix is in place and being watched.
        "monitoring",
        // The problem is solved.
        "resolved",
        // The work is planned for later.
        "scheduled",
      // Finds a problem if the incident's stage is none of those five.
      ].includes(i.status) ||
       // The impact must be none, some problems, not working, or maintenance.
       !["operational", "degraded", "outage", "maintenance"].includes(i.impact)
    )
      // Stops if either is something else.
      fail(`Invalid incident state: ${i.id}`);
    // Checks the affected services.
    if (
      // They must be given as a list.
      !Array.isArray(i.serviceIds) ||
      // At least one must be named.
      !i.serviceIds.length ||
      // None may be named twice.
      new Set(i.serviceIds).size !== i.serviceIds.length ||
      // Each must be a known service.
      i.serviceIds.some((id) => !serviceIds.has(id))
    )
      // Stops if there is a problem.
      fail("Incident references invalid services");
    // Checks when it began.
    if (
      // It must be a real date and time.
      !date(i.startedAt) ||
      // It cannot be in the future, unless it is planned work.
      (i.status !== "scheduled" && Date.parse(i.startedAt) > now)
    )
      // Stops if the start is wrong.
      fail("Invalid incident start");
    // A solved incident must say when it was solved.
    if (i.status === "resolved" && !date(i.resolvedAt))
      // Stops if it does not.
      fail("Resolved incident requires resolvedAt");
    // Checks the time it was solved.
    if (
      // This matters only if a time is given.
      i.resolvedAt !== undefined &&
      // Only solved incidents may have one.
      (i.status !== "resolved" ||
        // It must be a real date and time.
        !date(i.resolvedAt) ||
        // It cannot be before the start.
        Date.parse(i.resolvedAt) < Date.parse(i.startedAt) ||
        // It cannot be in the future.
        Date.parse(i.resolvedAt) > now)
    )
      // Stops if there is a problem.
      fail("Invalid resolution timestamp");
    // Checks the planned end.
    if (
      // This matters only if an end is given.
      i.endsAt !== undefined &&
      // It must be a real date and time after the start.
      (!date(i.endsAt) || Date.parse(i.endsAt) <= Date.parse(i.startedAt))
    )
      // Stops if there is a problem.
      fail("Invalid maintenance end");
    // Checks planned work.
    if (
      // This matters only if the incident is planned.
      i.status === "scheduled" &&
      // It must be marked as maintenance and have an end.
      (i.impact !== "maintenance" || !date(i.endsAt))
    )
      // Stops if it does not.
      fail("Scheduled maintenance requires end");
    // Every incident needs at least one message.
    if (!Array.isArray(i.updates) || !i.updates.length)
      // Stops if there is none.
      fail("Incident requires updates");
    // Prepares to check that the messages are in time order.
    let previous = 0;
    // Goes through each message.
    for (const u of i.updates) {
      // It may hold only a time and a text.
      keys(u, ["at", "message"]);
      // Reads the time.
      const stamp = Date.parse(u.at);
      // Looks for any of these problems.
      if (
        // The time is not a real date and time.
        !date(u.at) ||
        // The text is blank.
        !string(u.message) ||
        // The message is not later than the one before.
        stamp <= previous ||
        // It is in the future.
        stamp > now ||
        // It is older than the incident, which only planned work may be.
        (i.status !== "scheduled" && stamp < Date.parse(i.startedAt)) ||
        // It is later than the moment the incident was solved.
        (i.resolvedAt && stamp > Date.parse(i.resolvedAt))
      )
        // Stops if there is a problem.
        fail("Invalid incident update");
      // Remembers this time for comparing the next message.
      previous = stamp;
    }
  }
  // Gives back the checked list.
  return incidents;
}
// Checks a whole status report before it is used. It takes the report and the list of services, and stops if the report could mislead people.
export function validateSnapshot(snapshot, services) {
  // Checks that it has only expected details.
  keys(snapshot, [
    // The version of its layout.
    "schemaVersion",
    // When it was made.
    "generatedAt",
    // The latest result for each service.
    "observations",
    // The daily results from the past.
    "history",
    // The incidents.
    "incidents",
  ]);
  // Checks its basic form.
  if (
    // It must exist.
    !snapshot ||
    // It must use layout version 2.
    snapshot.schemaVersion !== 2 ||
    // Its time must be a real date and time, or empty if no checks have run yet.
    (snapshot.generatedAt !== null && !date(snapshot.generatedAt)) ||
    // The latest results must be a list.
    !Array.isArray(snapshot.observations) ||
    // The daily results must be a list.
    !Array.isArray(snapshot.history)
  )
    // Stops if there is a problem.
    fail("Invalid snapshot");
  // Checks that it was not made in the future.
  if (
    // This matters only if it has a time.
    snapshot.generatedAt !== null &&
    // Compares that time with the present.
    Date.parse(snapshot.generatedAt) > Date.now()
  )
    // Stops if it lies ahead.
    fail("Snapshot generation cannot be in the future");
  // Collects the known service IDs.
  const ids = new Set(services.map((s) => s.id));
  // Checks that every service is covered.
  if (
    // There must be as many results as services.
    snapshot.observations.length !== ids.size ||
    // No service may appear twice.
    new Set(snapshot.observations.map((o) => o.serviceId)).size !== ids.size
  )
    // Stops if a service is missing or repeated.
    fail("Snapshot must cover every service exactly once");
  // Goes through each latest result.
  for (const o of snapshot.observations) {
    // Checks that it has only expected details.
    keys(o, [
      // Which service it is about.
      "serviceId",
      // The state it was found in.
      "status",
      // When it was checked.
      "checkedAt",
      // How long it took to answer.
      "latencyMs",
      // A short explanation.
      "message",
      // How it is known: seen directly, judged from another service, or not known because monitoring failed.
      "evidence",
    ]);
    // Looks for any of these problems.
    if (
      // The service is unknown.
      !ids.has(o.serviceId) ||
      // The state is not one of the allowed ones.
      !STATES.includes(o.status) ||
      // The time is not a real date and time.
      !date(o.checkedAt) ||
      // The explanation is blank.
      !string(o.message) ||
      // The kind of evidence, if given,
      (o.evidence !== undefined &&
        // is not one of the three allowed.
        !["direct", "dependency", "monitoring-gap"].includes(o.evidence)) ||
      // The answering time is wrong.
      !(
        // It may be empty.
        o.latencyMs === null ||
        // Otherwise it must be a number of 0 or more.
        (Number.isFinite(o.latencyMs) && o.latencyMs >= 0)
      )
    )
      // Stops if there is a problem.
      fail("Invalid observation");
    // Compares the times.
    if (
      // This matters only if the report has a time.
      snapshot.generatedAt !== null &&
      // A check cannot be later than the report that holds it.
      Date.parse(o.checkedAt) > Date.parse(snapshot.generatedAt)
    )
      // Stops if it is.
      fail("Observation cannot postdate snapshot");
    // Looks at reports made before any check has run.
    if (
      // Such a report has no time.
      snapshot.generatedAt === null &&
      // It may only say unknown, some problems, or not launched.
      !["unknown", "degraded", "not_launched"].includes(o.status)
    )
      // Stops if it claims anything more, because nothing was really checked.
      fail("Uninitialized snapshot cannot claim known health");
  }
  // Keeps track of the service and day pairs seen so far.
  const historyKeys = new Set();
  // Goes through each daily result.
  for (const day of snapshot.history) {
    // Checks that it has only expected details.
    keys(day, ["serviceId", "date", "status", "checks", "operationalChecks"]);
    // Builds a label from the service and the day.
    const key = `${day.serviceId}:${day.date}`;
    // Looks for any of these problems.
    if (
      // The service is unknown.
      !ids.has(day.serviceId) ||
      // The day is not written as year, month and day.
      !/^\d{4}-\d{2}-\d{2}$/.test(day.date) ||
      // The day does not exist on the calendar.
      !date(`${day.date}T00:00:00Z`) ||
      // The state is not one of the allowed ones.
      !STATES.includes(day.status) ||
      // The number of checks is not a whole number.
      !Number.isSafeInteger(day.checks) ||
      // There were no checks that day.
      day.checks < 1 ||
      // The number of good checks is not a whole number.
      !Number.isSafeInteger(day.operationalChecks) ||
      // The number of good checks is below zero.
      day.operationalChecks < 0 ||
      // There are more good checks than checks.
      day.operationalChecks > day.checks ||
      // The same service and day appear twice.
      historyKeys.has(key)
    )
      // Stops if there is a problem.
      fail("Invalid daily history");
    // Compares the day's state with its counts.
    if (
      // A day may be called "working normally"
      (day.status === "operational") !==
      // only if every check that day was good, and must be if they all were.
      (day.checks === day.operationalChecks)
    )
      // Stops if the two disagree.
      fail("Daily status contradicts counts");
    // Checks the day against the report.
    if (
      // A report with no time cannot have daily results.
      snapshot.generatedAt === null ||
      // A day cannot be later than the report.
      day.date > snapshot.generatedAt.slice(0, 10)
    )
      // Stops if there is a problem.
      fail("Daily history cannot postdate snapshot");
    // Remembers this service and day.
    historyKeys.add(key);
  }
  // Checks the incidents in the report too.
  validateIncidents(snapshot.incidents, services);
  // Gives back the checked report.
  return snapshot;
}
// Takes the daily results out of the previous report so they can be carried on. It drops services that are no longer monitored.
export function reconcilePrevious(snapshot, services) {
  // Brings an old-style report up to date first.
  snapshot = migrateLegacySnapshot(snapshot);
  // Validate the old snapshot against its own registry before filtering retired IDs.
  // A changed registry is expected; malformed history or incomplete old coverage is not.
  // The previous report must hold at least one result.
  if (!Array.isArray(snapshot?.observations) || !snapshot.observations.length)
    // Stops if it does not.
    fail("Previous snapshot requires observations");
  // Builds a list of the services that the old report covered.
  const previousServices = snapshot.observations.map((o) => {
    // Checks that each ID is written correctly.
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(o?.serviceId))
      // Stops if one is not.
      fail("Invalid previous service id");
    // Keeps only the ID.
    return { id: o.serviceId };
  });
  // Checks the old report against its own services.
  validateSnapshot(snapshot, previousServices);
  // Collects the services monitored today.
  const currentIds = new Set(services.map((s) => s.id));
  // Gives back the daily results for those services only.
  return snapshot.history.filter((o) => currentIds.has(o.serviceId));
}
// Changes a report from the first layout into the second. It takes any report and leaves newer ones alone.
export function migrateLegacySnapshot(snapshot) {
  // Does nothing if it is not an old one.
  if (snapshot?.schemaVersion !== 1) return snapshot;
  // Both lists must be there.
  if (!Array.isArray(snapshot.observations) || !Array.isArray(snapshot.history))
    // Stops if they are not.
    fail("Invalid legacy snapshot");
  // Preserve measured counts. Legacy unknown was unavailable monitoring, never successful uptime.
  // Gives back the report in the new layout.
  return {
    // Keeps everything it already had.
    ...snapshot,
    // Marks it as layout version 2.
    schemaVersion: 2,
    // Goes through each result.
    observations: snapshot.observations.map((o) =>
      // Looks for services whose state was unknown.
      o.status === "unknown"
        // Those get a clearer explanation.
        ? {
            // Keeps their other details.
            ...o,
            // The state stays unknown.
            status: "unknown",
            // Says that this is because monitoring had a gap.
            evidence: "monitoring-gap",
            // Adds a message.
            message:
              // The message says that monitoring was not available, so nobody mistakes it for good health.
              "Monitoring coverage was unavailable in this legacy observation.",
          }
        // All other results stay the same.
        : o,
    ),
    // Keeps the daily results exactly as they were counted.
    history: snapshot.history,
  };
}
// Checks the health of one service and gives back what was found.
export async function probe(
  // Takes the service to check.
  service,
  // Also takes settings, which tests can replace.
  {
    // The tool for visiting web addresses.
    fetchImpl = fetch,
    // The clock.
    now = () => new Date(),
    // How long to wait: ten seconds unless told otherwise.
    timeoutMs = 10000,
    // The script's own settings, such as access keys.
    env = process.env,
    // Signals that services have sent in by themselves.
    signals = [],
    // A status summary that several checks can share.
    summary,
    // The database provider's measurements, also shared.
    supabaseMetrics,
  // Uses the usual values if nothing is given.
  } = {},
// The steps of the check begin here.
) {
  // Gathers the settings to pass on.
  const options = {
    // The web tool.
    fetchImpl,
    // The clock.
    now,
    // The waiting time.
    timeoutMs,
    // The script's settings.
    env,
    // The signals.
    signals,
    // The shared summary.
    summary,
    // The shared measurements.
    supabaseMetrics,
  };
  // If this is the content system that editors use,
  if (service.check.kind === "cms")
    // loads and runs its own check.
    return (await import("./probes/cms.mjs")).probeCms(service, options);
  // If this is the short links service,
  if (service.check.kind === "links")
    // loads and runs its own check.
    return (await import("./probes/links.mjs")).probeLinks(service, options);
  // If this is a platform area,
  if (service.check.kind === "platform")
    // loads and runs the platform check.
    return (await import("./probes/platform.mjs")).probePlatform(
      // Says which service it is for.
      service,
      // Passes the settings on.
      options,
    );
  // If this is behind-the-scenes work, such as email or payments,
  if (service.check.kind === "operations")
    // loads and runs the operations check.
    return (await import("./probes/operations.mjs")).probeOperations(
      // Says which service it is for.
      service,
      // Passes the settings on.
      options,
    );
  // If this is about pictures and files,
  if (service.check.kind === "media")
    // loads and runs the media check.
    return (await import("./probes/media.mjs")).probeMedia(service, options);
  // If this is the database provider,
  if (service.check.kind === "supabase")
    // loads and runs the Supabase check.
    return (await import("./probes/supabase.mjs")).probeSupabase(
      // Says which service it is for.
      service,
      // Passes the settings on.
      options,
    );
  // If this is the server provider,
  if (service.check.kind === "cloudflare")
    // loads and runs the Cloudflare check.
    return (await import("./probes/cloudflare.mjs")).probeCloudflare(
      // Says which service it is for.
      service,
      // Passes the settings on.
      options,
    );
  // If this is the content provider,
  if (service.check.kind === "sanity")
    // loads and runs the Sanity check.
    return (await import("./probes/sanity.mjs")).probeSanity(service, options);
  // If this reads an outside company's status page,
  if (service.check.kind === "provider")
    // loads and runs that check.
    return (await import("./probes/provider.mjs")).probeProvider(
      // Says which service it is for.
      service,
      // Passes the settings on.
      options,
    );
  // If the service reports in by itself,
  if (service.check.kind === "heartbeat")
    // loads and runs the check for its signal.
    return (await import("./probes/heartbeat.mjs")).probeHeartbeat(
      // Says which service it is for.
      service,
      // Passes the settings on.
      options,
    );
  // Any other service is checked right here, starting with a cautious result.
  const observation = {
    // Notes which service it is.
    serviceId: service.id,
    // Assumes there are problems until the check shows otherwise.
    status: "degraded",
    // Notes the time of the check.
    checkedAt: now().toISOString(),
    // No answering time is known yet.
    latencyMs: null,
    // No explanation yet.
    message: "",
    // Says that this result was seen directly.
    evidence: "direct",
  };
  // Handles a service that is not open to the public yet, so there is nothing to test.
  if (service.check.kind === "lifecycle")
    // Gives a result straight away, without visiting anything.
    return {
      // Starts from the basic details of this check.
      ...observation,
      // Marks it as "not launched".
      status: "not_launched",
      // Adds the reason written in the service list.
      message: service.check.reason,
    };
  // Notes the start time, to measure how fast the service answers.
  const start = performance.now();
  // Tries to reach the service.
  try {
    // Visits the service's public address.
    const response = await fetchImpl(service.check.url, {
      // Does not follow if the service sends visitors to another address.
      redirect: "manual",
      // Gives up when the time limit is reached.
      signal: AbortSignal.timeout(timeoutMs),
      // Adds a few details to the visit.
      headers: {
        // Says that the visitor is the Furries PH status checker.
        "User-Agent": "FurriesPH-Status/1.0",
        // Asks for a web page or a data reply.
        Accept: "text/html, application/json",
      },
    });
    // Records how long the answer took, in thousandths of a second.
    observation.latencyMs = Math.round(performance.now() - start);
    // Checks whether the service answered "go to another address".
    if (response.status >= 300 && response.status < 400) {
      // Drops the rest of the answer.
      await response.body?.cancel();
      // Gives a result for this case.
      return {
        // Keeps the basic details.
        ...observation,
        // Marks the status as unknown.
        status: "unknown",
        // Says this is a gap in the checking, not proof of a fault.
        evidence: "monitoring-gap",
        // Adds an explanation.
        message:
          // A person has to look at it, because the other address was not visited.
          "Redirect requires operator review; destination was not followed.",
      };
    }
    // Checks whether the service said "too many requests" (429).
    if (response.status === 429) {
      // Reads how long it asks visitors to wait.
      const retry = response.headers.get("retry-after");
      // Drops the rest of the answer.
      await response.body?.cancel();
      // Gives a result for this case.
      return {
        // Keeps the basic details.
        ...observation,
        // Marks the service as having problems.
        status: "degraded",
        // Checks whether the wait is given as a plain number of seconds.
        message: /^\d{1,7}$/.test(retry ?? "")
          // If so, includes the wait in the message.
          ? `API request limit reached (HTTP 429); retry permitted after ${Number(retry)} seconds.`
          // If not, only says that requests are being limited.
          : "API request limit reached (HTTP 429). Requests are being throttled.",
      };
    }
    // Checks for any answer other than the expected one, which is normally 200, meaning "all good".
    if (response.status !== (service.check.expectedStatus ?? 200)) {
      // Drops the rest of the answer.
      await response.body?.cancel();
      // Gives a result for this case.
      return {
        // Keeps the basic details.
        ...observation,
        // Counts a server fault (500 or higher) as an outage and anything else as having problems.
        status: response.status >= 500 ? "outage" : "degraded",
        // Picks the message.
        message:
          // Numbers from 520 to 527 mean that Cloudflare, which carries the traffic, had trouble reaching the service.
          response.status >= 520 && response.status <= 527
            // Names that Cloudflare problem.
            ? `Cloudflare edge/origin failure (HTTP ${response.status}).`
            // Otherwise only gives the number that came back.
            : `Public endpoint returned HTTP ${response.status}.`,
      };
    }
    // Bound body consumption and retain timeout through content verification.
    // Gets ready to read the page's content piece by piece.
    const reader = response.body?.getReader();
    // Starts with no text.
    let text = "",
      // Starts the size count at zero.
      bytes = 0;
    // Prepares to turn the raw content into text.
    const decoder = new TextDecoder();
    // Goes on only if there is content.
    if (reader) {
      // Reads it, and always tidies up afterwards.
      try {
        // Repeats until the end.
        while (true) {
          // Reads the next piece.
          const { done, value } = await reader.read();
          // Stops when there is no more.
          if (done) break;
          // Adds the piece's size to the count.
          bytes += value.byteLength;
          // Checks whether the page is larger than 1 MB.
          if (bytes > 1048576)
            // If so, stops and gives a result.
            return {
              // Keeps the basic details.
              ...observation,
              // Marks the status as unknown.
              status: "unknown",
              // Says this is a gap in the checking.
              evidence: "monitoring-gap",
              // Explains that the page was too large to check.
              message: "Response exceeds content verification limit.",
            };
          // Adds the piece to the text.
          text += decoder.decode(value, { stream: true });
        }
        // Adds any last letters that were still waiting.
        text += decoder.decode();
      // Runs whether or not the reading worked.
      } finally {
        // Closes the connection and ignores any problem in doing so.
        await reader.cancel().catch(() => {});
      }
    }
    // Checks whether the page has the words it should have, ignoring capital letters.
    if (!text.toLowerCase().includes(service.check.contains.toLowerCase()))
      // If the words are missing, gives a result for that.
      return {
        // Keeps the basic details.
        ...observation,
        // Marks the service as having problems.
        status: "degraded",
        // Explains that the page did not show what was expected.
        message: "Public endpoint content assertion failed.",
      };
    // Looks for how many requests may still be made.
    const remainingHeader =
      // Tries the standard name for this detail first.
      response.headers.get("ratelimit-remaining") ??
      // Then tries an older name.
      response.headers.get("x-ratelimit-remaining");
    // Looks for the total number of requests allowed.
    const limitHeader =
      // Tries the standard name first.
      response.headers.get("ratelimit-limit") ??
      // Then tries the older name.
      response.headers.get("x-ratelimit-limit");
    // Turns the number left into a real number, or "not known" if it is missing.
    const remaining = remainingHeader === null ? NaN : Number(remainingHeader);
    // Does the same for the total.
    const limit = limitHeader === null ? NaN : Number(limitHeader);
    // Checks whether the service is close to its limit.
    if (
      // The number left must be known,
      Number.isFinite(remaining) &&
      // and it must not be below zero.
      remaining >= 0 &&
      // It counts as close when nothing is left,
      (remaining === 0 ||
        // or when 10 percent or less of the total is left.
        (Number.isFinite(limit) && limit > 0 && remaining / limit <= 0.1))
    )
      // Gives a result for this case.
      return {
        // Keeps the basic details.
        ...observation,
        // Marks the service as having problems.
        status: "degraded",
        // Adds an explanation.
        message:
          // Says that few or no requests are left.
          "API request-limit headroom is low or exhausted according to response headers.",
      };
    // Reads how slow is too slow: 3 seconds unless a setting says otherwise.
    const slowMs = Number(env.STATUS_SLOW_RESPONSE_MS ?? 3000);
    // Checks whether the answer was too slow.
    if (
      // The setting must be a real number,
      Number.isFinite(slowMs) &&
      // and above zero.
      slowMs > 0 &&
      // The time taken must be longer than the setting.
      performance.now() - start > slowMs
    )
      // Gives a result for this case.
      return {
        // Keeps the basic details.
        ...observation,
        // Marks the service as having problems.
        status: "degraded",
        // Adds an explanation.
        message:
          // Says that it answered, but too slowly.
          "Public endpoint responded slower than the configured latency threshold.",
      };
    // Everything passed, so gives a good result.
    return {
      // Keeps the basic details.
      ...observation,
      // Marks the service as working.
      status: "operational",
      // Adds an explanation.
      message:
        // Says that only the public page was checked, and that signed-in features are checked separately.
        "Public endpoint responded and matched expected content; authenticated workflows are monitored separately.",
    };
  // Runs if the service could not be reached at all.
  } catch {
    // Gives a result for this case.
    return {
      // Keeps the basic details.
      ...observation,
      // Marks it as an outage.
      status: "outage",
      // Records how long it tried.
      latencyMs: Math.round(performance.now() - start),
      // Adds an explanation.
      message:
        // Says that no answer came within the time limit.
        "Public endpoint could not be reached within the probe deadline.",
    };
  }
}
// Database capacity and product limits move slowly, so the privileged metrics
// scrape runs on the first scheduled run of each UTC hour (the :07 run). Other
// runs republish the previous observations unchanged, including checkedAt, so
// the page shows their true age.
// Database measurements may be used again for up to 75 minutes.
export const METRICS_REUSE_MAX_AGE_MS = 75 * 60_000;
// The two kinds of measurement this applies to: how full the database is, and the plan's limits.
const METRICS_TARGETS = new Set(["capacity", "limits"]);
// Decides whether the last database measurements can be used again. It gives them back, or nothing if fresh ones are needed.
export function reusableMetricsObservations(
  // The list of services.
  services,
  // The results of the previous run.
  previousObservations,
  // The settings and the current time.
  { env = process.env, at = new Date() } = {},
// Starts the steps that make this decision.
) {
  // Asks for fresh ones if a setting says "every run", or during the first ten minutes of an hour.
  if (env?.STATUS_METRICS_EVERY_RUN === "1" || at.getUTCMinutes() < 10)
    // Gives nothing, which means "measure again".
    return null;
  // Picks the services that use these measurements.
  const metricsServices = services.filter(
    // They are the database checks for capacity or limits.
    (s) => s.check?.kind === "supabase" && METRICS_TARGETS.has(s.check.target),
  );
  // Starts an empty list of results to use again.
  const reused = new Map();
  // Goes through those services.
  for (const service of metricsServices) {
    // Looks for the service's previous result.
    const previous = (previousObservations ?? []).find(
      // Matches it by the service's id.
      (o) => o?.serviceId === service.id,
    );
    // Works out how old that result is.
    const age = at.valueOf() - Date.parse(previous?.checkedAt);
    // Missing, too old, future-dated or gap evidence forces a fresh scrape.
    // Checks whether it can be trusted.
    if (
      // It must exist,
      !previous ||
      // it must have been measured directly,
      previous.evidence !== "direct" ||
      // and it must be no older than the limit and not dated in the future.
      !(age >= 0 && age <= METRICS_REUSE_MAX_AGE_MS)
    )
      // If one of them fails, measures all of them again.
      return null;
    // Keeps the result for use.
    reused.set(service.id, previous);
  }
  // Gives back all results that can be used again.
  return reused;
}
// Checks every service and gives back the full list of results for the status page.
export async function collect(services, options = {}) {
  // Finds out which database measurements can be used again.
  const reusedMetrics = reusableMetricsObservations(
    // Passes the services.
    services,
    // Passes the previous results.
    options.previousObservations,
    // Passes the settings and the time.
    { env: options.env ?? process.env, at: (options.now ?? (() => new Date()))() },
  );
  // Loaders are lazy: no request is sent unless a probe asks for the result.
  // Adds two shared helpers to the options.
  options = {
    // Keeps the options that were given.
    ...options,
    // Operations and platform probes share one status summary request per run.
    // Sets up one status summary that several checks can share.
    summary:
      // Uses the one given, if there is one.
      options.summary ??
      // Otherwise makes a new one.
      createStatusSummaryLoader({
        // Tells it how to visit addresses.
        fetchImpl: options.fetchImpl,
        // Gives it the settings.
        env: options.env,
        // Gives it the clock.
        now: options.now,
        // Gives it the time limit.
        timeoutMs: options.timeoutMs,
      }),
    // Capacity and product limits share one privileged metrics scrape per run.
    // Sets up one set of database measurements to share.
    supabaseMetrics:
      // Uses the one given, if there is one.
      options.supabaseMetrics ??
      // Otherwise makes a new one.
      createSupabaseMetricsLoader({
        // Tells it how to visit addresses.
        fetchImpl: options.fetchImpl,
        // Gives it the settings.
        env: options.env,
        // Gives it the time limit.
        timeoutMs: options.timeoutMs,
      }),
  };
  // Makes an empty place for each service's result.
  const results = new Array(services.length);
  // Starts with the first service.
  let next = 0;
  // Waits until all the checks are done.
  await Promise.all(
    // Works on up to four services at the same time.
    Array.from({ length: Math.min(4, services.length) }, async () => {
      // Each worker goes on while services are left.
      while (next < services.length) {
        // Takes the next service.
        const index = next++;
        // Looks for a result to use again.
        const kept = reusedMetrics?.get(services[index].id);
        // If there is one,
        if (kept) {
          // copies it, with its original time,
          results[index] = structuredClone(kept);
          // and moves on to the next service.
          continue;
        }
        // Otherwise checks the service.
        const result = await probe(services[index], options);
        // Looks for problems reported by an outside company we rely on.
        if (Array.isArray(result.providerIncidentSync))
          // If there is a list, passes it on.
          options.onProviderIncidents?.({
            // Says which service it belongs to.
            serviceId: result.serviceId,
            // Says that the list is complete.
            complete: true,
            // Adds the problems.
            incidents: result.providerIncidentSync,
          });
        // Takes that list out of the result, as it is not shown there.
        delete result.providerIncidentSync;
        // Puts the result in its place.
        results[index] = result;
      }
    }),
  );
  // Adds the effect that services have on each other, then gives back everything.
  return propagateDependencies(services, results);
}
// Lowers a service's status when something it depends on has a problem. For example, a site can suffer when the backend is down.
export function propagateDependencies(services, observations) {
  // Copies the results so they can be found by service.
  const byId = new Map(observations.map((o) => [o.serviceId, { ...o }]));
  // Ranks the statuses by how bad they are.
  const severity = {
    // Unknown does not count as bad.
    unknown: 0,
    // Neither does "not launched".
    not_launched: 0,
    // Working does not count as bad.
    operational: 0,
    // Maintenance is the mildest.
    maintenance: 1,
    // Having problems is worse.
    degraded: 2,
    // An outage is the worst.
    outage: 3,
  };
  // Keeps track of services already worked out.
  const done = new Set();
  // Works out one service, starting with what it depends on.
  const resolve = (id) => {
    // Gives the finished answer if it was done before.
    if (done.has(id)) return byId.get(id);
    // Finds the service in the list.
    const service = services.find((s) => s.id === id),
      // Finds its result.
      result = byId.get(id);
    // Stops if either is missing.
    if (!service || !result) return result;
    // Marks it as done, which also prevents going round in circles.
    done.add(id);
    // Goes through everything this service depends on.
    for (const depId of service.dependencies ?? []) {
      // Works that one out first.
      const dependency = resolve(depId);
      // Checks whether it can be ignored.
      if (
        // It can if it has no result,
        !dependency ||
        // if this service is not launched,
        result.status === "not_launched" ||
        // if the other one works,
        dependency.status === "operational" ||
        // if the other one is not launched,
        dependency.status === "not_launched" ||
        // if its status is unknown,
        dependency.status === "unknown" ||
        // or if it only has problems because of something else.
        dependency.evidence === "dependency"
      )
        // Then moves on to the next one.
        continue;
      // Provider-wide failures are risk signals, not proof of a project outage.
      // Decides how much this affects the service.
      const impact =
        // Looks at whether the problem is second hand
        dependency.evidence === "dependency" ||
        // or only a gap in the checking.
        dependency.evidence === "monitoring-gap"
          // If so, it counts only as "having problems".
          ? "degraded"
          // Otherwise it counts as fully as the other service's own status.
          : dependency.status;
      // Checks whether this makes the service look worse.
      if (
        // Yes, if the effect is worse than its current status,
        severity[impact] > severity[result.status] ||
        // or if it was working and now has problems.
        (result.status === "operational" && impact === "degraded")
      // If either is true, the next lines lower the service's status.
      ) {
        // Changes the status.
        result.status = impact;
        // Records why it changed.
        result.evidence =
          // Checks whether the cause was a gap in the checking.
          dependency.evidence === "monitoring-gap"
            // If so, says that.
            ? "monitoring-gap"
            // Otherwise says the cause is another service.
            : "dependency";
        // Writes a message that names the other service and its status.
        result.message = `Dependent ${services.find((s) => s.id === depId)?.name ?? "service"} reports ${dependency.status}. ${dependency.evidence === "monitoring-gap" ? "Monitoring evidence is incomplete." : "Inspect the dependency for scope and details."}`;
      }
    }
    // Gives back the finished result.
    return result;
  };
  // Does this for every service, in the original order.
  return services.map((s) => resolve(s.id));
}
// Updates the daily history that the status page shows for the last 30 days.
export function retainHistory(
  // The history so far.
  history,
  // The new results.
  observations,
  // The current time.
  now = Date.now(),
  // The results of the previous run.
  previousObservations = [],
// Starts the steps that build the updated history.
) {
  // Works out today's date in world time (UTC).
  const today = new Date(now).toISOString().slice(0, 10);
  // Works out the oldest day to keep, 29 days before today.
  const cutoff = new Date(Date.parse(`${today}T00:00:00Z`) - 29 * 86400000)
    // Writes it as a date,
    .toISOString()
    // without the time.
    .slice(0, 10);
  // Starts the new history.
  const days = new Map(
    // Uses the old one,
    history
      // without days that are too old or in the future.
      .filter((day) => day.date >= cutoff && day.date <= today)
      // Files each day under its service and date.
      .map((day) => [`${day.serviceId}:${day.date}`, { ...day }]),
  );
  // Remembers which checks were already counted.
  const seen = new Set(
    // Those are the ones from the previous run.
    previousObservations.map((o) => `${o.serviceId}:${o.checkedAt}`),
  );
  // Ranks the statuses, to find the worst of a day.
  const severity = {
    // Unknown is slightly worse than working.
    unknown: 1,
    // Working is the best.
    operational: 0,
    // "Not launched" counts the same as working.
    not_launched: 0,
    // Maintenance comes next.
    maintenance: 2,
    // Having problems is worse.
    degraded: 3,
    // An outage is the worst.
    outage: 4,
  };
  // Goes through the new results.
  for (const o of observations) {
    // Makes a label from the service and the time of the check.
    const sampleKey = `${o.serviceId}:${o.checkedAt}`,
      // Takes the day from that time.
      day = o.checkedAt.slice(0, 10);
    // Manual observations have no probe latency and do not create synthetic uptime samples.
    // Checks whether to leave this one out.
    if (
      // Leaves it out if it has no measured time, which means no real check was made,
      o.latencyMs === null ||
      // if it is too old,
      day < cutoff ||
      // if it is dated in the future,
      Date.parse(o.checkedAt) > now ||
      // or if it was already counted.
      seen.has(sampleKey)
    )
      // Moves on to the next one.
      continue;
    // Marks this check as counted.
    seen.add(sampleKey);
    // Makes the label for this service and day.
    const key = `${o.serviceId}:${day}`;
    // Finds that day's record, or starts a new one.
    const aggregate = days.get(key) ?? {
      // The service it is for.
      serviceId: o.serviceId,
      // The day.
      date: day,
      // Starts as working.
      status: "operational",
      // Starts with no checks.
      checks: 0,
      // Starts with no successful checks.
      operationalChecks: 0,
    };
    // Guards against a number too large to count correctly.
    if (aggregate.checks >= Number.MAX_SAFE_INTEGER)
      // Stops with an error if that happens.
      fail("Daily count overflow");
    // Counts one more check.
    aggregate.checks++;
    // Counts one more success if the service was working.
    aggregate.operationalChecks += Number(o.status === "operational");
    // Checks whether this is the worst status of the day so far.
    if (severity[o.status] > severity[aggregate.status])
      // If so, the day gets that status.
      aggregate.status = o.status;
    // Saves the day's record.
    days.set(key, aggregate);
  }
  // Gives back all days in order.
  return [...days.values()].sort(
    // Compares two records.
    (a, b) =>
      // Sorts by date first, then by service.
      a.date.localeCompare(b.date) || a.serviceId.localeCompare(b.serviceId),
  );
}
// Makes text safe to put in the news feed file.
const xml = (value) =>
  // Replaces characters that have a special meaning there.
  String(value).replace(
    // Looks for these five characters.
    /[<>&"']/g,
    // Swaps each one it finds.
    (c) =>
      // Uses this list of replacements.
      ({
        // The "less than" sign.
        "<": "&lt;",
        // The "greater than" sign.
        ">": "&gt;",
        // The "and" sign.
        "&": "&amp;",
        // The double quotation mark.
        '"': "&quot;",
        // The single quotation mark.
        "'": "&apos;",
      // Picks the replacement that belongs to the character.
      })[c],
  );
// Builds the status news feed (RSS), which people can follow in a feed reader.
export function renderFeed(incidents) {
  // Starts with the feed's title, link and description, then adds one entry for each update of each incident, with its title, status, link, date and message.
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>Furries PH status</title><link>https://status.furries.ph</link><description>Platform incidents and maintenance updates</description>${incidents.flatMap((i) => i.updates.map((u) => `<item><title>${xml(i.title)} - ${xml(i.status)}</title><guid isPermaLink="false">${xml(i.id)}:${xml(u.at)}</guid><link>https://status.furries.ph/#incident-${xml(encodeURIComponent(i.id))}</link><pubDate>${new Date(u.at).toUTCString()}</pubDate><description>${xml(u.message)}</description></item>`)).join("")}</channel></rss>\n`;
}
