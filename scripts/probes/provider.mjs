// This file reads the public status pages of Supabase (the database company) and Cloudflare (the hosting company), which Furries PH depends on.
// It turns their news into results and incident records for status.furries.ph, and makes clear that a provider's problem does not always affect Furries PH.

// The addresses of the providers' public status reports.
const urls = {
  // Supabase's report.
  supabase: "https://status.supabase.com/api/v2/summary.json",
  // Cloudflare's report.
  cloudflare: "https://www.cloudflarestatus.com/api/v2/summary.json",
};
// Translates the providers' words for a part's condition into the words used on this site.
const map = {
  // Working normally stays "operational".
  operational: "operational",
  // Slow or weak service becomes "degraded".
  degraded_performance: "degraded",
  // Partly down also becomes "degraded".
  partial_outage: "degraded",
  // Mostly or fully down becomes "outage".
  major_outage: "outage",
  // Being worked on becomes "maintenance".
  under_maintenance: "maintenance",
};
// Translates the providers' words for how serious an incident is.
const providerImpact = {
  // No effect counts as working normally.
  none: "operational",
  // A small effect counts as "degraded".
  minor: "degraded",
  // A major effect counts as "outage".
  major: "outage",
  // A critical effect also counts as "outage".
  critical: "outage",
  // Planned work counts as "maintenance".
  maintenance: "maintenance",
};
// Ranks the conditions from best to worst, so that the worst one can be picked.
const severity = { operational: 0, maintenance: 1, degraded: 2, outage: 3 };
// The stages of an incident that this site knows.
const incidentStatus = new Set([
  // The provider is looking into it.
  "investigating",
  // The cause has been found.
  "identified",
  // A fix is in place and is being watched.
  "monitoring",
  // The problem is over.
  "resolved",
  // The work is planned for later.
  "scheduled",
]);

// Public text on this site uses plain hyphens, also in names a provider wrote.
// Replaces long dashes in a text with plain hyphens.
const plainHyphens = (text) => text.replace(/[\u2013\u2014]/g, "-");

// Cleans a provider's text before it is shown to the public.
function publicText(value, fallback) {
  // Uses the stand-in text if what came is not text.
  if (typeof value !== "string") return fallback;
  // Replaces long dashes and hidden control characters, and trims the ends.
  const text = plainHyphens(value).replace(/[\u0000-\u001F\u007F]/g, " ").trim();
  // Uses the text if it is not empty and at most 180 characters long, otherwise the stand-in.
  return text && text.length <= 180 ? text : fallback;
}

// Reads a date and time from the provider.
function timestamp(value, fallback) {
  // Tries to understand it.
  const parsed = Date.parse(String(value));
  // Writes it in a standard form, or uses the stand-in if it is not a real date.
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : fallback;
}

// Works out which stage an incident is in.
function currentStatus(value) {
  // Keeps the stage if this site knows it.
  if (incidentStatus.has(value)) return value;
  // A "postmortem", a report written afterwards, counts as resolved; anything unknown counts as being looked into.
  return value === "postmortem" ? "resolved" : "investigating";
}

// Works out how serious an incident is.
function incidentImpact(incident) {
  // Tries these in turn and takes the first that is known.
  const value =
    // The provider's stated seriousness.
    providerImpact[incident.impact] ??
    // The same word, read as a condition.
    map[incident.impact] ??
    // The incident's stage, read as a condition.
    map[incident.status];
  // Uses it if one was found.
  if (value) return value;
  // Otherwise a finished incident counts as working normally, and an open one as "degraded".
  return currentStatus(incident.status) === "resolved" ? "operational" : "degraded";
}

// Turns a provider's list of incidents into records for this site.
export function providerIncidents(service, data, checkedAt) {
  // Gives an empty list if the provider sent no list.
  if (!Array.isArray(data.incidents)) return [];
  // Notes which provider it is.
  const provider = service.check.provider;
  // Picks the provider's proper name.
  const providerName = provider === "supabase" ? "Supabase" : "Cloudflare";
  // Goes through each incident and skips the ones that cannot be used.
  return data.incidents.flatMap((incident) => {
    // Skips anything that is not a proper record.
    if (!incident || typeof incident !== "object") return [];
    // Works out how serious it is.
    const impact = incidentImpact(incident);
    // Makes a clean id from the provider's own id.
    const id = publicText(incident.id, "")
      // Uses small letters only.
      .toLowerCase()
      // Replaces everything except letters and numbers with hyphens.
      .replace(/[^a-z0-9]+/g, "-")
      // Removes hyphens at the start and end.
      .replace(/(^-|-$)/g, "");
    // Skips the incident if no id is left.
    if (!id) return [];
    // Finds when it started, or when it was first recorded, or else uses the time of this check.
    const startedAt = timestamp(incident.started_at ?? incident.created_at, checkedAt);
    // Finds when it was last updated, or uses the start time.
    const updatedAt = timestamp(incident.updated_at, startedAt);
    // Works out its stage.
    const status = currentStatus(incident.status);
    // Finds when it ended, but only for a finished incident that has an end time.
    const resolvedAt = status === "resolved" && incident.resolved_at
      // Uses the provider's end time, or the time of this check if that cannot be read.
      ? timestamp(incident.resolved_at, checkedAt)
      // Otherwise there is no end time.
      : undefined;
    // Creates the record for this site.
    return [{
      // An id that says which provider it came from.
      id: `provider-${provider}-${id}`,
      // A title with the provider's name and the incident's name.
      title: `${providerName} provider incident: ${publicText(incident.name, "Provider-reported service impact")}`,
      // Its stage.
      status,
      // How serious it is.
      impact,
      // The service on this site that it belongs to.
      serviceIds: [service.id],
      // When it started.
      startedAt,
      // Adds the end time if there is one.
      ...(resolvedAt ? { resolvedAt } : {}),
      // Adds one update for readers.
      updates: [{
        // Dated by the end time, or else the last update.
        at: resolvedAt ?? updatedAt,
        // Says what the provider reports, and that this alone does not prove that Furries PH was affected.
        message: `${providerName}'s public status feed reports ${impact} provider-wide impact. This is automated provider evidence and does not by itself confirm impact to every Furries PH workflow.`,
      }],
    }];
  });
}

// Checks whether a stored incident was made by this file and not written by staff.
function isGeneratedProviderIncident(incident) {
  // Looks for the special beginning of its id.
  return /^provider-(supabase|cloudflare)-[a-z0-9]/.test(incident?.id ?? "");
}

// Resolved provider records leave the public snapshot after this long, so the
// file stays well below the 1 MB that GitHub's contents API can return.
// How long finished provider incidents are kept: 90 days.
export const PROVIDER_HISTORY_MS = 90 * 86_400_000;

/**
 * Preserve provider-reported incident history. A missing record resolves only
 * after a successful feed read for its provider service, never after a timeout.
 */
// Combines the stored incidents with the newest reports from the providers.
export function reconcileProviderIncidents(previous, syncs, nowIso) {
  // Lists the services whose provider report was read successfully this time.
  const successfulServices = new Set(
    // Keeps only the complete reads and notes their services.
    syncs.filter((sync) => sync.complete).map((sync) => sync.serviceId),
  );
  // Lists the newest incidents by id, so that they are easy to look up.
  const current = new Map(
    // Takes them only from complete reads.
    syncs.flatMap((sync) => (sync.complete ? sync.incidents : []))
      // Files each one under its id.
      .map((incident) => [incident.id, incident]),
  );
  // Collects the final list.
  const output = [];
  // Works out the oldest date to keep.
  const oldest = Date.parse(nowIso) - PROVIDER_HISTORY_MS;
  // Goes through the stored incidents that came from providers.
  for (const stored of previous.filter(isGeneratedProviderIncident)) {
    // A resolved record is no longer in the feed, so its stored title is corrected here.
    // Copies the stored record and tidies its title.
    const incident = { ...stored, title: plainHyphens(stored.title) };
    // Looks for a newer version of the same incident.
    const replacement = current.get(incident.id);
    // If there is one, uses it.
    if (replacement) {
      // Adds the newer version to the final list.
      output.push(replacement);
      // Takes it off the list of new ones, so that it is not added twice.
      current.delete(incident.id);
      // Goes on to the next stored incident.
      continue;
    }
    // Checks whether the incident should now be closed.
    if (
      // It must still be open.
      incident.status !== "resolved" &&
      // The provider's report must have been read successfully, so that a failed read never closes an incident.
      successfulServices.has(incident.serviceIds[0])
    // When both are true, the stored incident is closed as follows.
    ) {
      // Adds it to the final list as finished.
      output.push({
        // Keeps everything already known about it.
        ...incident,
        // Marks it as resolved.
        status: "resolved",
        // Uses the current time as its end.
        resolvedAt: nowIso,
        // Adds to its list of updates.
        updates: [
          // Keeps the earlier updates.
          ...incident.updates,
          // Adds a new update at the end.
          {
            // Dated now.
            at: nowIso,
            // Says that the provider no longer lists the incident and that it is kept as history.
            message: "The provider's public status feed no longer lists this incident. It is retained as resolved provider history; direct application impact remains separately monitored.",
          },
        ],
      });
    // Otherwise keeps the stored incident as it is.
    } else output.push(incident);
  }
  // Adds the incidents that are completely new.
  output.push(...current.values());
  // Leaves out the ones that are too old.
  return output.filter(
    // Decides for each incident.
    (incident) =>
      // Open incidents always stay.
      incident.status !== "resolved" ||
      // Finished ones stay unless they ended more than 90 days ago.
      !(Date.parse(incident.resolvedAt ?? incident.updates.at(-1)?.at) < oldest),
  // Puts the newest incidents first.
  ).sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
}

// Checks one provider's status page and returns a result for this site.
export async function probeProvider(
  // The service to check.
  service,
  // The request tool, the clock and the time limit of 10 seconds, which tests can swap.
  { fetchImpl = fetch, now = () => new Date(), timeoutMs = 10000 } = {},
// With those settings in hand, carries out the check below.
) {
  // Starts with a "we do not know" result, to be filled in below.
  const observation = {
    // Says which service it is about.
    serviceId: service.id,
    // Not known yet.
    status: "unknown",
    // When it was checked.
    checkedAt: now().toISOString(),
    // How long it took; not known yet.
    latencyMs: null,
    // The message used if nothing better is found.
    message: "Provider monitoring is unavailable.",
    // Marks it as a gap in the checking.
    evidence: "monitoring-gap",
  };
  // Remembers when the request started.
  const start = performance.now();
  // Begins the check.
  try {
    // Stops here if this provider is not one of the two known ones.
    if (!urls[service.check.provider]) return observation;
    // Asks the provider for its status report.
    const response = await fetchImpl(urls[service.check.provider], {
      // Treats being sent to another address as a failure.
      redirect: "error",
      // Gives up when the time limit is reached.
      signal: AbortSignal.timeout(timeoutMs),
      // Asks for the answer as data.
      headers: { Accept: "application/json" },
    });
    // Notes how long the answer took.
    observation.latencyMs = Math.round(performance.now() - start);
    // Checks whether the request failed.
    if (!response.ok) {
      // Drops the rest of the answer.
      await response.body?.cancel();
      // Returns the "not known" result with a better message.
      return {
        // Keeps the details so far.
        ...observation,
        // Picks the message.
        message:
          // Checks whether too many requests had been sent.
          response.status === 429
            // Says that the provider is limiting requests.
            ? "Provider status feed is rate limited; incident visibility is degraded."
            // Says that the provider did not answer properly.
            : "Provider status feed did not return a successful response.",
      };
    }
    // Gets ready to read the answer piece by piece.
    const reader = response.body?.getReader();
    // Stops here if there is nothing to read.
    if (!reader) return observation;
    // Collects the text of the answer.
    let text = "",
      // Counts how much has been read.
      bytes = 0;
    // Prepares the tool that turns raw data into text.
    const decoder = new TextDecoder();
    // Starts reading, making sure that the connection is closed at the end.
    try {
      // Keeps going until told to stop.
      while (true) {
        // Gets the next piece.
        const { done, value } = await reader.read();
        // Stops when there are no more pieces.
        if (done) break;
        // Adds the size of this piece to the count.
        bytes += value.byteLength;
        // Checks whether the answer is larger than about 2 MB.
        if (bytes > 2_000_000)
          // If so, gives up and returns a "not known" result.
          return {
            // Keeps the details so far.
            ...observation,
            // Says that the answer was too large.
            message: "Provider monitoring returned an oversized response.",
          };
        // Adds this piece to the text.
        text += decoder.decode(value, { stream: true });
      }
      // Adds whatever text was left over.
      text += decoder.decode();
    // Runs at the end in every case.
    } finally {
      // Closes the connection and ignores any trouble in doing so.
      await reader.cancel().catch(() => {});
    }
    // Turns the text into data.
    const data = JSON.parse(text);
    // Checks whether the report has a list of incidents.
    const providerIncidentSync = Array.isArray(data.incidents)
      // If so, turns them into records for this site.
      ? providerIncidents(service, data, observation.checkedAt)
      // Otherwise leaves them out.
      : undefined;
    // Checks that the report lists the provider's parts, and that this service names the parts it needs.
    if (!Array.isArray(data.components) || !service.check.components?.length)
      // If not, the status stays "not known".
      return providerIncidentSync
        // Still passes on the incidents if there were any.
        ? { ...observation, providerIncidentSync }
        // Otherwise returns the plain "not known" result.
        : observation;
    // Collects the parts that were found.
    const selected = [];
    // Collects the parts that were not found.
    const missing = [];
    // Goes through each part that Furries PH needs.
    for (const name of service.check.components) {
      // Looks for it by name in the report.
      const component = data.components.find((item) => item?.name === name);
      // Checks that it was found and that its condition is one this site knows.
      if (component && Object.hasOwn(map, component.status))
        // Keeps it.
        selected.push(component);
      // Otherwise notes it as missing.
      else missing.push(name);
    }
    // Checks whether nothing at all was found.
    if (!selected.length)
      // If so, returns a "not known" result.
      return {
        // Keeps the details so far.
        ...observation,
        // Adds the incidents if there were any.
        ...(providerIncidentSync ? { providerIncidentSync } : {}),
        // Gives the reason.
        message:
          // Says that none of the expected parts could be read.
          "Provider monitoring lists none of the expected components in a supported state.",
      };
    // Finds the worst condition among the parts.
    const status = selected.reduce(
      // Compares each part with the worst so far.
      (worst, component) =>
        // Checks whether this part is worse.
        severity[map[component.status]] > severity[worst]
          // If so, takes its condition.
          ? map[component.status]
          // If not, keeps the worst so far.
          : worst,
      // Starts out as "working normally".
      "operational",
    );
    // Prepares a sentence about missing parts, if any.
    const gaps = missing.length
      // Names the parts with no usable status.
      ? ` No usable provider status for ${missing.join(", ")}.`
      // Otherwise says nothing.
      : "";
    // Lists the parts that have a problem.
    const affected = selected
      // Keeps those not working normally.
      .filter((component) => component.status !== "operational")
      // Takes their names.
      .map((component) => component.name);
    // Returns the finished result.
    return {
      // Keeps the details so far.
      ...observation,
      // The worst condition found.
      status,
      // Says that this is about a provider Furries PH depends on, not a direct check.
      evidence: "dependency",
      // Adds the incidents if there were any.
      ...(providerIncidentSync ? { providerIncidentSync } : {}),
      // Picks the message by whether any part has a problem.
      message: affected.length
        // Names the parts with a problem and says that this does not confirm an effect on Furries PH.
        ? `Provider reports ${status} for ${affected.join(", ")}. This is provider-wide evidence, not confirmation of project impact.${gaps}`
        // Says that all the parts work normally and that Furries PH's own checks are separate.
        : `Provider components ${selected.map((component) => component.name).join(", ")} report operational. Project-specific checks are evaluated separately.${gaps}`,
    };
  // Handles a failed, late or unreadable answer.
  } catch {
    // Returns a "not known" result.
    return {
      // Keeps the details so far.
      ...observation,
      // Notes how long it took before failing.
      latencyMs: Math.round(performance.now() - start),
      // Says that the provider's status could not be read in time.
      message: "Provider monitoring could not be read within its deadline.",
    };
  }
}
