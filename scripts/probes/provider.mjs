const urls = {
  supabase: "https://status.supabase.com/api/v2/summary.json",
  cloudflare: "https://www.cloudflarestatus.com/api/v2/summary.json",
};
const map = {
  operational: "operational",
  degraded_performance: "degraded",
  partial_outage: "degraded",
  major_outage: "outage",
  under_maintenance: "maintenance",
};
const providerImpact = {
  none: "operational",
  minor: "degraded",
  major: "outage",
  critical: "outage",
  maintenance: "maintenance",
};
const severity = { operational: 0, maintenance: 1, degraded: 2, outage: 3 };
const incidentStatus = new Set([
  "investigating",
  "identified",
  "monitoring",
  "resolved",
  "scheduled",
]);

// Public text on this site uses plain hyphens, also in names a provider wrote.
const plainHyphens = (text) => text.replace(/[\u2013\u2014]/g, "-");

function publicText(value, fallback) {
  if (typeof value !== "string") return fallback;
  const text = plainHyphens(value).replace(/[\u0000-\u001F\u007F]/g, " ").trim();
  return text && text.length <= 180 ? text : fallback;
}

function timestamp(value, fallback) {
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : fallback;
}

function currentStatus(value) {
  if (incidentStatus.has(value)) return value;
  return value === "postmortem" ? "resolved" : "investigating";
}

function incidentImpact(incident) {
  const value =
    providerImpact[incident.impact] ??
    map[incident.impact] ??
    map[incident.status];
  if (value) return value;
  return currentStatus(incident.status) === "resolved" ? "operational" : "degraded";
}

export function providerIncidents(service, data, checkedAt) {
  if (!Array.isArray(data.incidents)) return [];
  const provider = service.check.provider;
  const providerName = provider === "supabase" ? "Supabase" : "Cloudflare";
  return data.incidents.flatMap((incident) => {
    if (!incident || typeof incident !== "object") return [];
    const impact = incidentImpact(incident);
    const id = publicText(incident.id, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");
    if (!id) return [];
    const startedAt = timestamp(incident.started_at ?? incident.created_at, checkedAt);
    const updatedAt = timestamp(incident.updated_at, startedAt);
    const status = currentStatus(incident.status);
    const resolvedAt = status === "resolved" && incident.resolved_at
      ? timestamp(incident.resolved_at, checkedAt)
      : undefined;
    return [{
      id: `provider-${provider}-${id}`,
      title: `${providerName} provider incident: ${publicText(incident.name, "Provider-reported service impact")}`,
      status,
      impact,
      serviceIds: [service.id],
      startedAt,
      ...(resolvedAt ? { resolvedAt } : {}),
      updates: [{
        at: resolvedAt ?? updatedAt,
        message: `${providerName}'s public status feed reports ${impact} provider-wide impact. This is automated provider evidence and does not by itself confirm impact to every Furries PH workflow.`,
      }],
    }];
  });
}

function isGeneratedProviderIncident(incident) {
  return /^provider-(supabase|cloudflare)-[a-z0-9]/.test(incident?.id ?? "");
}

// Resolved provider records leave the public snapshot after this long, so the
// file stays well below the 1 MB that GitHub's contents API can return.
export const PROVIDER_HISTORY_MS = 90 * 86_400_000;

/**
 * Preserve provider-reported incident history. A missing record resolves only
 * after a successful feed read for its provider service, never after a timeout.
 */
export function reconcileProviderIncidents(previous, syncs, nowIso) {
  const successfulServices = new Set(
    syncs.filter((sync) => sync.complete).map((sync) => sync.serviceId),
  );
  const current = new Map(
    syncs.flatMap((sync) => (sync.complete ? sync.incidents : []))
      .map((incident) => [incident.id, incident]),
  );
  const output = [];
  const oldest = Date.parse(nowIso) - PROVIDER_HISTORY_MS;
  for (const stored of previous.filter(isGeneratedProviderIncident)) {
    // A resolved record is no longer in the feed, so its stored title is corrected here.
    const incident = { ...stored, title: plainHyphens(stored.title) };
    const replacement = current.get(incident.id);
    if (replacement) {
      output.push(replacement);
      current.delete(incident.id);
      continue;
    }
    if (
      incident.status !== "resolved" &&
      successfulServices.has(incident.serviceIds[0])
    ) {
      output.push({
        ...incident,
        status: "resolved",
        resolvedAt: nowIso,
        updates: [
          ...incident.updates,
          {
            at: nowIso,
            message: "The provider's public status feed no longer lists this incident. It is retained as resolved provider history; direct application impact remains separately monitored.",
          },
        ],
      });
    } else output.push(incident);
  }
  output.push(...current.values());
  return output.filter(
    (incident) =>
      incident.status !== "resolved" ||
      !(Date.parse(incident.resolvedAt ?? incident.updates.at(-1)?.at) < oldest),
  ).sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
}

export async function probeProvider(
  service,
  { fetchImpl = fetch, now = () => new Date(), timeoutMs = 10000 } = {},
) {
  const observation = {
    serviceId: service.id,
    status: "unknown",
    checkedAt: now().toISOString(),
    latencyMs: null,
    message: "Provider monitoring is unavailable.",
    evidence: "monitoring-gap",
  };
  const start = performance.now();
  try {
    if (!urls[service.check.provider]) return observation;
    const response = await fetchImpl(urls[service.check.provider], {
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: "application/json" },
    });
    observation.latencyMs = Math.round(performance.now() - start);
    if (!response.ok) {
      await response.body?.cancel();
      return {
        ...observation,
        message:
          response.status === 429
            ? "Provider status feed is rate limited; incident visibility is degraded."
            : "Provider status feed did not return a successful response.",
      };
    }
    const reader = response.body?.getReader();
    if (!reader) return observation;
    let text = "",
      bytes = 0;
    const decoder = new TextDecoder();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > 2_000_000)
          return {
            ...observation,
            message: "Provider monitoring returned an oversized response.",
          };
        text += decoder.decode(value, { stream: true });
      }
      text += decoder.decode();
    } finally {
      await reader.cancel().catch(() => {});
    }
    const data = JSON.parse(text);
    const providerIncidentSync = Array.isArray(data.incidents)
      ? providerIncidents(service, data, observation.checkedAt)
      : undefined;
    if (!Array.isArray(data.components) || !service.check.components?.length)
      return providerIncidentSync
        ? { ...observation, providerIncidentSync }
        : observation;
    const selected = [];
    const missing = [];
    for (const name of service.check.components) {
      const component = data.components.find((item) => item?.name === name);
      if (component && Object.hasOwn(map, component.status))
        selected.push(component);
      else missing.push(name);
    }
    if (!selected.length)
      return {
        ...observation,
        ...(providerIncidentSync ? { providerIncidentSync } : {}),
        message:
          "Provider monitoring lists none of the expected components in a supported state.",
      };
    const status = selected.reduce(
      (worst, component) =>
        severity[map[component.status]] > severity[worst]
          ? map[component.status]
          : worst,
      "operational",
    );
    const gaps = missing.length
      ? ` No usable provider status for ${missing.join(", ")}.`
      : "";
    const affected = selected
      .filter((component) => component.status !== "operational")
      .map((component) => component.name);
    return {
      ...observation,
      status,
      evidence: "dependency",
      ...(providerIncidentSync ? { providerIncidentSync } : {}),
      message: affected.length
        ? `Provider reports ${status} for ${affected.join(", ")}. This is provider-wide evidence, not confirmation of project impact.${gaps}`
        : `Provider components ${selected.map((component) => component.name).join(", ")} report operational. Project-specific checks are evaluated separately.${gaps}`,
    };
  } catch {
    return {
      ...observation,
      latencyMs: Math.round(performance.now() - start),
      message: "Provider monitoring could not be read within its deadline.",
    };
  }
}
