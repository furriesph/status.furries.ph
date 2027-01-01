// Shows one service on the status page, with its current state, its last 30 days and details that open when clicked.
// status.furries.ph uses this to tell people whether each Furries PH service is up. It only shows results that were already collected, and does not test the services itself.

// Brings in the small icons used on this row.
import { Activity, ChevronDown, ExternalLink, Gauge, Stethoscope } from "lucide-react";
// Brings in shared helpers that work out a service's state.
import {
  // Checks whether an incident is going on right now.
  activeIncident,
  // Sums up past checks into days.
  dailyHistory,
  // The words shown for each state, such as "Operational".
  labels,
  // How long the slower, once-an-hour measurements stay current.
  METRICS_STALE_MS,
  // Explains when a service has no recent check.
  monitoringGap,
  // Says how long a service's results count as recent.
  observationStaleMs,
  // Decides the state to show for a service.
  serviceStatus,
} from "../lib/status";
// Brings in the descriptions of a service and of the collected status information.
import type { Service, Snapshot } from "../lib/types";
// Brings in helpers that read how much of an allowance is used, as a level and not an exact number.
import { readUsageLevel, readZoneShares, type UsageLevel } from "../lib/usage-level";

// Results older than 15 minutes count as out of date for most services.
const FRESHNESS_WINDOW_MS = 15 * 60_000;
// A reply that takes three seconds or longer counts as slow.
const SLOW_RESPONSE_MS = 3_000;

// Describes one measurement on the page.
type Metric = {
  // Its name.
  label: string;
  // The value shown to visitors.
  value: string;
  // How full its bar is, or nothing when no limit is known.
  percent: number | null;
  // A short explanation shown under it.
  note: string;
  // Its mood, which sets the colour: good, worth watching, bad or neutral.
  tone?: "good" | "watch" | "bad" | "neutral";
};

// The row for one service. It is given the service and all collected results, and produces what the visitor sees.
export function ServiceRow({
  // The service to show.
  service,
  // All the collected status information.
  snapshot,
  // The current time.
  now,
  // Whether the status information could not be loaded.
  unavailable,
// Ends the list of what the row is given. The lines below say what kind of information each piece must be.
}: {
  // The kind of information expected for the service.
  service: Service;
  // The kind of information expected for the results.
  snapshot: Snapshot;
  // The time is given as a number.
  now: number;
  // This is a yes or no value.
  unavailable: boolean;
// Ends that list. The work of building the row starts here.
}) {
  // Works out the state to show, such as working, slow or down.
  const status = serviceStatus(service, snapshot, now, unavailable);
  // Finds the latest check of this service.
  const observation = snapshot.observations.find(
    // Matches it by the service's ID.
    (o) => o.serviceId === service.id,
  );
  // Works out whether a notice is needed about missing or old checks.
  const gap = monitoringGap(service, snapshot, now, unavailable);
  // Finds incidents and maintenance for this service.
  const incidents = snapshot.incidents.filter(
    // Looks at each incident in turn.
    (incident) =>
      // Keeps it if it names this service and is going on now.
      incident.serviceIds.includes(service.id) && activeIncident(incident, now),
  );
  // Gets a sentence that says what is measured for this service.
  const scope = checkScope(service);
  // Gets the last 30 days, one entry for each day.
  const days = dailyHistory(snapshot.history, service.id, now);
  // Counts all checks made in those days.
  const sampleCount = days.reduce((sum, day) => sum + day.samples, 0);
  // Works out the share of checks that went well, if there were any.
  const success = sampleCount
    // Adds up the checks that went well.
    ? (days.reduce((sum, day) => sum + day.operationalChecks, 0) /
        // Divides that by the number of checks.
        sampleCount) *
      // Turns it into a percentage.
      100
    // Gives no figure if there were no checks.
    : null;
  // Prepares the list of measurements to show.
  const metrics = serviceMetrics(service, observation, success, now);
  // Prepares a short explanation of possible causes and what to check next.
  const diagnosis = diagnose(service, observation?.message, status, gap);
  // From here on, builds what the visitor sees.
  return (
    // The whole row, which opens and closes when clicked.
    <details className="service-row">
      {/* The part that is always visible. */}
      <summary>
        {/* Holds the name and description. */}
        <div className="service-copy">
          {/* The service's name. */}
          <h3>{service.name}</h3>
          {/* A short description of what it does. */}
          <p>{service.description}</p>
        </div>
        {/* The state label, coloured to match the state. */}
        <span className={`status-label ${status}`}>
          {/* A small coloured dot. */}
          <i />
          {/* The state in words. */}
          {labels[status]}
        </span>
        {/* The small chart of the last 30 days. */}
        <div
          // The style name that sets how the chart looks.
          className="history-mini"
          // Tells people who use a screen reader what the chart is.
          aria-label="30 days of observed status; expand for details"
        >
          {/* Holds the bars. */}
          <div className="bars">
            {/* Draws one bar for each day. */}
            {days.map((day) => (
              // The bar itself.
              <span
                // Uses the date to tell the bars apart.
                key={day.date}
                // Colours the bar by that day's state, or shows it as having no data.
                className={`bar ${day.status ?? "no-data"}`}
                // Shows the date, state and number of checks when the mouse rests on the bar.
                title={`${day.date} UTC: ${day.status ? labels[day.status] : "No data"}, ${day.samples} checks`}
              />
            ))}
          </div>
          {/* The labels under the chart. */}
          <div className="history-axis">
            {/* Marks the oldest day. */}
            <span>30 days ago</span>
            {/* Marks the newest day. */}
            <span>Today</span>
          </div>
        </div>
        {/* A small arrow that hints the row can be opened. */}
        <ChevronDown className="disclosure" size={16} aria-hidden="true" />
      </summary>
      {/* The details that show when the row is open. */}
      <div className="service-detail">
        {/* The first section, about what is measured. */}
        <section className="diagnostic-intro">
          {/* Its heading, with an icon. */}
          <span className="diagnostic-kicker"><Activity size={14} /> What is measured</span>
          {/* The sentence that says what is measured. */}
          <p>{scope}</p>
        </section>
        {/* Shows a notice if checks are missing or too old. */}
        {gap && <p className="notice">{gap}</p>}
        {/* Shows a notice for each current incident. */}
        {incidents.map((incident) => (
          // The notice box.
          <p className="notice" key={incident.id}>
            {/* Says that it is active now. */}
            Active{" "}
            {/* Calls it "maintenance" if it was planned, and "incident" if not. */}
            {incident.status === "scheduled" ? "maintenance" : "incident"}:{" "}
            {/* The incident's title. */}
            {incident.title}
          </p>
        ))}
        {/* The section with live measurements, named for screen readers. */}
        <section className="signal-panel" aria-label={`${service.name} live signals`}>
          {/* Its heading area. */}
          <div className="signal-panel-heading">
            {/* Keeps the title and explanation together. */}
            <div>
              {/* The title, with an icon. */}
              <span className="diagnostic-kicker"><Gauge size={14} /> Live signals</span>
              {/* Explains that bars use only real limits, and that unknown limits are never guessed. */}
              <p>Progress uses observed limits and windows only; an unavailable quota is never estimated.</p>
            </div>
            {/* Says how long ago the last check was, or "never". */}
            <span>Updated {observation ? formatAge(now - Date.parse(observation.checkedAt)) : "never"}</span>
          </div>
          {/* The list of measurements. */}
          <div className="metric-list">
            {/* Goes through each measurement. */}
            {metrics.map((metric) => (
              // Shows it with its bar.
              <MetricBar key={metric.label} metric={metric} />
            ))}
          </div>
        </section>
        {/* The section that helps explain a problem, named for screen readers. */}
        <section className="diagnosis-panel" aria-label={`${service.name} diagnosis`}>
          {/* Its heading, with an icon. */}
          <span className="diagnostic-kicker"><Stethoscope size={14} /> Diagnosis</span>
          {/* A short list of questions and answers. */}
          <dl>
            {/* The first pair. */}
            <div>
              {/* The label "Possible causes". */}
              <dt>Possible causes</dt>
              {/* The causes that were worked out above. */}
              <dd>{diagnosis.causes}</dd>
            </div>
            {/* The second pair. */}
            <div>
              {/* The label "Next check". */}
              <dt>Next check</dt>
              {/* The suggested next step. */}
              <dd>{diagnosis.next}</dd>
            </div>
          </dl>
        </section>
        {/* A small print note. */}
        <p className="fine">
          {/* Explains that the success figure counts checks and not time, that nobody was looking between checks, and that days follow UTC, the world's standard time. */}
          Sample success is not time-based uptime. Gaps between checks are
          unobserved. History days use UTC.
        </p>
        {/* Shows a link only if the service has a web address. */}
        {service.url && (
          // Opens the service in a new tab, without telling it which page the visitor came from.
          <a href={service.url} target="_blank" rel="noreferrer">
            {/* The link's text and icon. */}
            Open service <ExternalLink size={13} />
          </a>
        )}
        {/* A second part that opens separately, with the day-by-day record. */}
        <details className="daily-details">
          {/* Its title. */}
          <summary>Daily check history</summary>
          {/* Holds the list of days. */}
          <div className="daily-grid">
            {/* Starts from the 30 days. */}
            {days
              // Works on a copy, so that the chart above keeps its order.
              .slice()
              // Puts the newest day first.
              .reverse()
              // Goes through each day.
              .map((day) => (
                // One line for one day.
                <div key={day.date}>
                  {/* The date. */}
                  <time>{day.date}</time>
                  {/* The day's state, coloured to match. */}
                  <span className={day.status ?? "no-data"}>
                    {/* The state in words, or "No data". */}
                    {day.status ? labels[day.status] : "No data"}
                  </span>
                  {/* How many checks were made that day. */}
                  <span>{day.samples} checks</span>
                </div>
              ))}
          </div>
        </details>
      </div>
    </details>
  );
}

// Shows one measurement with a bar. It is given the measurement and is used in the live section above.
function MetricBar({ metric }: { metric: Metric }) {
  // Rounds the percentage to a whole number, if there is one.
  const percent = metric.percent === null ? null : Math.round(metric.percent);
  // From here on, builds what the visitor sees.
  return (
    // The box, coloured by the measurement's mood.
    <div className={`metric-bar ${metric.tone ?? "neutral"}`}>
      {/* Holds the name and value. */}
      <div className="metric-copy">
        {/* The measurement's name. */}
        <strong>{metric.label}</strong>
        {/* Its value. */}
        <span>{metric.value}</span>
      </div>
      {/* Checks whether there is a percentage to draw. */}
      {percent === null ? (
        // If there is none, shows an empty bar with the value for screen readers.
        <div className="metric-track unavailable" aria-label={`${metric.label}: ${metric.value}`}>
          {/* The plain inside of the empty bar. */}
          <i />
        </div>
      // Otherwise, when there is a percentage, draws the bar below.
      ) : (
        // If there is one, shows a real progress bar.
        <div
          // The style name that sets how the bar looks.
          className="metric-track"
          // Tells screen readers that this is a progress bar.
          role="progressbar"
          // Gives the bar's name to screen readers.
          aria-label={metric.label}
          // The lowest possible value.
          aria-valuemin={0}
          // The highest possible value.
          aria-valuemax={100}
          // The current value, kept between 0 and 100.
          aria-valuenow={Math.min(100, Math.max(0, percent))}
          // The value in words for screen readers.
          aria-valuetext={metric.value}
        >
          {/* The filled part, never thinner than 1 percent so that it can be seen, and never wider than the bar. */}
          <i style={{ width: `${Math.min(100, Math.max(1, percent))}%` }} />
        </div>
      )}
      {/* The short explanation under the bar. */}
      <p>{metric.note}</p>
    </div>
  );
}

// Builds the list of measurements for one service, for the row above to show.
function serviceMetrics(
  // The service.
  service: Service,
  // Its latest check, if there is one.
  observation: Snapshot["observations"][number] | undefined,
  // Its success percentage, if there is one.
  success: number | null,
  // The current time.
  now: number,
// Hands back a list of measurements.
): Metric[] {
  // Starts with an empty list.
  const metrics: Metric[] = [];
  // Adds these only if the service has been checked.
  if (observation) {
    // Works out how old the check is, never less than zero.
    const age = Math.max(0, now - Date.parse(observation.checkedAt));
    // Hourly metrics components use their 75-minute stale window here too.
    // Decides how long the check counts as fresh.
    const windowMs =
      // Services measured once an hour get the longer time, and all others get 15 minutes.
      observationStaleMs(service) === METRICS_STALE_MS ? METRICS_STALE_MS : FRESHNESS_WINDOW_MS;
    // Adds the measurement about how fresh the check is.
    metrics.push({
      // Its name.
      label: "Freshness window",
      // Shows the age next to the allowed time in minutes.
      value: `${formatAge(age)} of ${Math.round(windowMs / 60_000)} min`,
      // Fills the bar as the check gets older.
      percent: (age / windowMs) * 100,
      // Says whether the check is fresh or too old to rely on.
      note: age < windowMs ? "Fresh observation." : "Observation is stale; health is no longer current.",
      // Good until 80 percent of the allowed time has passed, and worth watching after that.
      tone: age < windowMs * 0.8 ? "good" : "watch",
    });
    // Adds the next one only if the reply time was measured.
    if (observation.latencyMs != null) {
      // Adds the measurement about how fast the service answered.
      metrics.push({
        // Its name.
        label: "Response-time budget",
        // Shows the time next to the three-second limit, in thousandths of a second.
        value: `${Math.round(observation.latencyMs).toLocaleString()} ms of ${SLOW_RESPONSE_MS.toLocaleString()} ms`,
        // Fills the bar as the reply gets slower.
        percent: (observation.latencyMs / SLOW_RESPONSE_MS) * 100,
        // Says whether the reply was under the limit for "slow".
        note: observation.latencyMs < SLOW_RESPONSE_MS ? "Within the collector slow-response threshold." : "At or beyond the collector slow-response threshold.",
        // Good below 80 percent of the limit, worth watching up to the limit, and bad from the limit on.
        tone: observation.latencyMs < SLOW_RESPONSE_MS * 0.8 ? "good" : observation.latencyMs < SLOW_RESPONSE_MS ? "watch" : "bad",
      });
    }
  }
  // Adds the next one only if there is a success figure.
  if (success !== null)
    // Adds the measurement about how often checks went well.
    metrics.push({
      // Its name.
      label: "Observed success · 30 days",
      // Shows the percentage with two decimal places.
      value: `${success.toFixed(2)}%`,
      // Fills the bar to that percentage.
      percent: success,
      // Reminds the visitor that this counts checks and is not a full measure of time.
      note: "Recorded checks only; this is not continuous uptime.",
      // Good from 99 percent, worth watching from 95 percent, and bad below that.
      tone: success >= 99 ? "good" : success >= 95 ? "watch" : "bad",
    });
  // Gets extra measurements that only some services have, taken from the check's message.
  const products = productMetrics(service, observation?.message ?? "");
  // Adds them to the list.
  metrics.push(...products);
  // If the service was checked but has no extra measurements, shows the check's own message.
  if (observation && products.length === 0)
    // Adds that as a measurement.
    metrics.push({
      // Its name.
      label: "Observed evidence",
      // The state in words.
      value: labels[observation.status],
      // There is no bar, as there is no number to show.
      percent: null,
      // The message from the check.
      note: observation.message,
      // Chooses its colour.
      tone:
        // Looks at whether the service is working.
        observation.status === "operational"
          // Good if it is.
          ? "good"
          // Looks at whether it is slow, partly working or down.
          : observation.status === "degraded" || observation.status === "outage"
            // Bad if so.
            ? "bad"
            // Neutral for any other state.
            : "neutral",
    });
  // Hands back the finished list.
  return metrics;
}

// Reads figures from the check's message for the few services that have them, and turns them into measurements.
function productMetrics(service: Service, message: string): Metric[] {
  // Handles Sanity, the service that stores images, files and documents.
  if (service.id === "sanity-media-pools") {
    // Looks in the message for the number and size of images and files, and the number of documents.
    const pools = /Live Sanity Content Lake media pools:\s*(\d+) image assets \/ ([^;]+);\s*(\d+) file assets \/ ([^;]+);\s*(\d+) documents/i.exec(message);
    // Gives nothing extra if the message does not have them.
    if (!pools) return [];
    // Looks for how much of the storage and document allowances is used.
    const quotas = /Live media-pool quotas:\s*shared assets (\d+) B \/ (?:(\d+) B \((\d+)%\)|unavailable);\s*documents (\d+) \/ (?:(\d+) \((\d+)%\)|unavailable)/i.exec(message);
    // Looks for how many requests were used in Sanity's current time window.
    const rateWindow = /Direct Content Lake API rate window:\s*(\d+) \/ (\d+) used \((\d+)%\);\s*(\d+) remaining/i.exec(message);
    // Turns the size of the images into a number.
    const imageBytes = parseByteLabel(pools[2]);
    // Turns the size of the files into a number.
    const fileBytes = parseByteLabel(pools[4]);
    // Starts the list for Sanity.
    const metrics: Metric[] = [];
    // Adds the storage total only if allowance details were found.
    if (quotas) {
      // The storage used.
      const assetUsage = Number(quotas[1]);
      // The storage allowed, if it is known.
      const assetLimit = quotas[2] ? Number(quotas[2]) : null;
      // Adds the measurement for shared storage.
      metrics.push({
        // Its name.
        label: "Shared asset storage pool",
        // Shows used and allowed storage, or says that the limit is unavailable.
        value: assetLimit ? `${formatBytes(assetUsage)} / ${formatBytes(assetLimit)}` : `${formatBytes(assetUsage)} / unavailable`,
        // Fills the bar if the percentage is known.
        percent: quotas[3] ? Number(quotas[3]) : null,
        // Picks the explanation that fits.
        note: assetLimit
          // Used when the limit is known.
          ? "Live combined image-and-file storage against the configured account allowance."
          // Used when the limit is not known.
          : "Live combined image-and-file storage; the account allowance is not configured for the collector.",
        // Colours it by how full the storage is, or neutral if that is not known.
        tone: quotas[3] ? capacityTone(Number(quotas[3])) : "neutral",
      });
    }
    // Adds the other Sanity measurements.
    metrics.push(
      {
        // Images: the name of this measurement.
        label: "Image assets",
        // The number of images and their total size.
        value: `${Number(pools[1]).toLocaleString()} · ${pools[2]}`,
        // The share of the storage allowance taken by images, if the limit is known.
        percent: imageBytes !== null && quotas?.[2] ? (imageBytes / Number(quotas[2])) * 100 : null,
        // Explains that images count towards the shared storage.
        note: "Live aggregate from Sanity Content Lake. This contributes to the shared asset storage pool.",
        // Always neutral, as it is for information only.
        tone: "neutral",
      },
      {
        // Files: the name of this measurement.
        label: "File assets",
        // The number of files and their total size.
        value: `${Number(pools[3]).toLocaleString()} · ${pools[4]}`,
        // The share of the storage allowance taken by files, if the limit is known.
        percent: fileBytes !== null && quotas?.[2] ? (fileBytes / Number(quotas[2])) * 100 : null,
        // Explains that files count towards the shared storage.
        note: "Live aggregate from Sanity Content Lake. This contributes to the shared asset storage pool.",
        // Always neutral.
        tone: "neutral",
      },
      {
        // Documents: the name of this measurement.
        label: "Document pool",
        // The number of documents next to the number allowed, or "unavailable" if there is no known limit.
        value: quotas?.[5] ? `${Number(quotas[4]).toLocaleString()} / ${Number(quotas[5]).toLocaleString()}` : `${Number(pools[5]).toLocaleString()} / unavailable`,
        // Fills the bar if the percentage is known.
        percent: quotas?.[6] ? Number(quotas[6]) : null,
        // Picks the explanation that fits.
        note: quotas?.[5]
          // Used when the limit is known.
          ? "Live Content Lake document count against the configured account allowance."
          // Used when the limit is not known.
          : "Live Content Lake document count; the account allowance is not configured for the collector.",
        // Colours it by how full the allowance is.
        tone: quotas?.[6] ? capacityTone(Number(quotas[6])) : "neutral",
      },
      {
        // Requests: the name of this measurement.
        label: "Direct API rate window",
        // How many requests were used out of those allowed, or "Unavailable".
        value: rateWindow ? `${Number(rateWindow[1]).toLocaleString()} / ${Number(rateWindow[2]).toLocaleString()} used` : "Unavailable",
        // Fills the bar if that is known.
        percent: rateWindow ? Number(rateWindow[3]) : null,
        // Picks the explanation that fits.
        note: rateWindow
          // Says how many requests were left.
          ? `${Number(rateWindow[4]).toLocaleString()} requests remained in the rate window returned by Sanity.`
          // Says that Sanity gave no figure this time.
          : "Sanity did not return a verified request-window counter for this collection.",
        // Colours it by how much was used.
        tone: rateWindow ? capacityTone(Number(rateWindow[3])) : "neutral",
      },
    );
    // Hands back the Sanity measurements.
    return metrics;
  }
  // Handles Supabase, the service that holds the database.
  if (service.id === "supabase-product-limits") {
    // Looks in the message for how full the database disk is.
    const disk = /database disk [^()]+\((\d+)%\)/i.exec(message);
    // Looks for how many database connections are in use.
    const connections = /connection pool (\d+)\s*\/\s*(\d+)\s*\((\d+)%\)/i.exec(message);
    // Looks for how many programs use the shared connection helper, called the pooler.
    const pooler = /(\d+)\s*\/\s*(\d+) pooler client connections/i.exec(message);
    // Looks for how many live-update subscriptions are active.
    const realtime = /(\d+) active Realtime subscriptions/i.exec(message);
    // Looks for recent numbers of requests to each part of Supabase.
    const requests = /latest (\d+) one-minute samples:\s*Auth (\d+);\s*Realtime (\d+);\s*REST (\d+);\s*Storage (\d+)/i.exec(message);
    // Builds the list, using only what was found.
    return [
      // Adds disk use if it was found.
      disk && {
        // Its name.
        label: "Database disk",
        // The figures from the message, without the words at the start.
        value: disk[0].replace(/^database disk /i, ""),
        // Fills the bar to that percentage.
        percent: Number(disk[1]),
        // Explains what is measured.
        note: "Live database filesystem capacity.",
        // Colours it by how full the disk is.
        tone: capacityTone(Number(disk[1])),
      },
      // Adds connections if they were found.
      connections && {
        // Its name.
        label: "Database connections",
        // Connections in use and allowed.
        value: `${connections[1]} / ${connections[2]}`,
        // Fills the bar to that percentage.
        percent: Number(connections[3]),
        // Explains that this is the busiest group of connections seen.
        note: "Busiest observed database connection pool.",
        // Colours it by how full the group is.
        tone: capacityTone(Number(connections[3])),
      },
      // Adds the pooler if it was found with a real limit, because a share of zero can't be worked out.
      pooler && Number(pooler[2]) > 0 && {
        // Its name.
        label: "Pooler clients",
        // Programs connected and allowed.
        value: `${pooler[1]} / ${pooler[2]}`,
        // Works out the percentage for the bar.
        percent: (Number(pooler[1]) / Number(pooler[2])) * 100,
        // Explains what is measured.
        note: "Live client connections through the database pooler.",
        // Colours it by how full it is.
        tone: capacityTone((Number(pooler[1]) / Number(pooler[2])) * 100),
      },
      // Adds live-update subscriptions if they were found.
      realtime && {
        // Its name.
        label: "Realtime subscriptions",
        // How many are active.
        value: realtime[1],
        // There is no bar, as the limit is not known.
        percent: null,
        // Explains that the limit is not available.
        note: "Live active subscriptions. A plan allowance is unavailable to the collector.",
        // Always neutral.
        tone: "neutral" as const,
      },
      // Adds recent activity if it was found.
      requests && {
        // Its name.
        label: "API activity · latest minute samples",
        // How many one-minute samples were counted.
        value: `${requests[1]} samples`,
        // There is no bar, as there is no limit to compare with.
        percent: null,
        // Lists the requests for sign-in, live updates, database and file storage, and says that these are not limits.
        note: `Auth ${Number(requests[2]).toLocaleString()} · Realtime ${Number(requests[3]).toLocaleString()} · REST ${Number(requests[4]).toLocaleString()} · Storage ${Number(requests[5]).toLocaleString()} requests. These are observed activity totals, not plan allowances.`,
        // Always neutral.
        tone: "neutral" as const,
      },
    // Leaves out everything that was not found.
    ].filter(Boolean) as Metric[];
  }
  // Handles the limits at Cloudflare, the company whose servers run the sites and partners-api.
  if (service.id === "request-limits") {
    // Reads how much of the daily request allowance is used, as a level.
    const daily = readUsageLevel(message, "Worker requests");
    // Reads how much of the daily allowance for log events is used, as a level.
    const observability = readUsageLevel(message, "Observability events");
    // Checks whether the limit for log events is known but today's use is not.
    const observabilityGap = /Cloudflare dashboard Observability events today:\s*unavailable\s*\/\s*(\d+)/i.exec(message);
    // Checks whether the limit for build minutes is known but this month's use is not.
    const buildMinutes = /Cloudflare dashboard Workers build minutes this month:\s*unavailable\s*\/\s*(\d+)/i.exec(message);
    // Reads the share of visits that were refused or failed.
    const zone = readZoneShares(message);
    // Reads how many products of each kind the Cloudflare account has.
    const inventory = /Live Cloudflare account inventory:\s*(\d+) Worker scripts,\s*(\d+) Pages projects,\s*(\d+) KV namespaces,\s*(\d+) R2 buckets and\s*(\d+) Durable Object namespaces;\s*(\d+) D1 databases and\s*(\d+) Queues/i.exec(message);
    // Builds the list, using only what was found.
    return [
      // Adds today's requests if they were found.
      daily && {
        // Its name.
        label: "Worker requests today",
        // The level in words.
        value: levelLabels[daily],
        // Shows a full bar when the limit is reached, and otherwise no bar.
        percent: daily === "limit reached" ? 100 : null,
        // Explains what is measured.
        note: "Level of the daily Workers allowance, from live account-wide analytics.",
        // Colours it by the level.
        tone: levelTone(daily),
      },
      // Adds today's log events if they were found.
      observability && {
        // Its name.
        label: "Observability events today",
        // The level in words.
        value: levelLabels[observability],
        // Shows a full bar when the limit is reached, and otherwise no bar.
        percent: observability === "limit reached" ? 100 : null,
        // Explains what is measured.
        note: "Level of the daily event allowance, from live account telemetry.",
        // Colours it by the level.
        tone: levelTone(observability),
      },
      // Adds this when only the limit for log events is known.
      observabilityGap && {
        // Its name.
        label: "Observability events today",
        // Says "Unavailable" next to the limit.
        value: `Unavailable / ${Number(observabilityGap[1]).toLocaleString()}`,
        // There is no bar.
        percent: null,
        // Explains that no reliable total was received this time.
        note: "The account allowance is known, but this collection did not receive a verified telemetry event total.",
        // Always neutral.
        tone: "neutral" as const,
      },
      // Adds this when only the limit for build minutes is known.
      buildMinutes && {
        // Its name.
        label: "Workers build minutes this month",
        // Says "Unavailable" next to the limit.
        value: `Unavailable / ${Number(buildMinutes[1]).toLocaleString()}`,
        // There is no bar.
        percent: null,
        // Explains that current use is not measured.
        note: "The account allowance is known. Current build-minute use is not measured.",
        // Always neutral.
        tone: "neutral" as const,
      },
      // Adds the share of refused visits if it was found.
      zone && {
        // Its name.
        label: "Rate-limited responses · 15 min",
        // The share in words.
        value: zone.throttled.label,
        // Fills the bar to that share.
        percent: zone.throttled.percent,
        // Explains that these visits were turned away for making too many requests.
        note: "Share of HTTP 429 responses observed by Cloudflare across the monitored zone.",
        // Bad if there were any, and good if not.
        tone: zone.throttled.percent ? "bad" as const : "good" as const,
      },
      // Adds the share of failed visits if it was found.
      zone && {
        // Its name.
        label: "Server errors · 15 min",
        // The share in words.
        value: zone.failed.label,
        // Fills the bar to that share.
        percent: zone.failed.percent,
        // Explains that these visits failed because of a problem on the server.
        note: "Share of HTTP 5xx responses observed by Cloudflare across the monitored zone.",
        // Bad if there were any, and good if not.
        tone: zone.failed.percent ? "bad" as const : "good" as const,
      },
      // Adds the list of Cloudflare products if it was found.
      inventory && {
        // Its name.
        label: "Account products",
        // The number of each kind, such as programs, sites, stores, databases and queues.
        value: `${inventory[1]} Workers · ${inventory[2]} Pages · ${inventory[3]} KV · ${inventory[4]} R2 · ${inventory[5]} DO · ${inventory[6]} D1 · ${inventory[7]} Queues`,
        // There is no bar, as this is only a count.
        percent: null,
        // Explains that this figure is a count of what exists in the Cloudflare account, not a bill.
        note: "Live account inventory. Product billing totals are not measured.",
        // Shows it in a plain colour, because a count is neither good nor bad.
        tone: "neutral" as const,
      },
    // Drops any figure that was not found in the message.
    ].filter(Boolean) as Metric[];
  }
  // For any other service, looks in the monitor's message for how many jobs succeeded, failed or ran late in the last 15 minutes.
  const window = /Last 15 min:\s*(\d+) successful,\s*(\d+) failed;\s*(\d+) overdue\/stalled/i.exec(message);
  // Goes on only if the message has those numbers.
  if (window) {
    // Takes the three counts out as numbers.
    const [successes, failures, overdue] = window.slice(1).map(Number);
    // Adds them up.
    const total = successes + failures + overdue;
    // Gives back a single figure to show.
    return [{
      // Names the figure.
      label: "15-minute workflow outcomes",
      // Shows the three counts, or says that nothing was finished in that time.
      value: total ? `${successes} successful · ${failures} failed · ${overdue} overdue` : "No completed work in this window",
      // Works out the share that succeeded, or shows no bar when there was nothing to count.
      percent: total ? (successes / total) * 100 : null,
      // Explains the figure, and warns that a quiet period does not prove that delivery works.
      note: total ? "Recorded delivery outcomes in the latest 15-minute window." : "No activity does not establish delivery health.",
      // Shows bad if anything failed or is late, good if everything succeeded, and plain if nothing happened.
      tone: total ? (failures || overdue ? "bad" : "good") : "neutral",
    }];
  }
  // Shows no extra figures for a service whose message has none.
  return [];
}

// The words shown for how much of an allowance has been used.
const levelLabels: Record<UsageLevel, string> = {
  // Shown when use is normal.
  normal: "Normal",
  // Shown when use is high.
  high: "High",
  // Shown when use is very high.
  "very high": "Very high",
  // Shown when the allowance is used up.
  "limit reached": "Limit reached",
};

// Picks the colour for an amount of use.
function levelTone(level: UsageLevel): Metric["tone"] {
  // Bad when the limit is reached, good when use is normal, and "watch" in between.
  return level === "limit reached" ? "bad" : level === "normal" ? "good" : "watch";
}

// Picks the colour for how full something is, such as a disk.
function capacityTone(percent: number): Metric["tone"] {
  // Bad from 95 percent, "watch" from 80 percent, and good below that.
  return percent >= 95 ? "bad" : percent >= 80 ? "watch" : "good";
}

// Turns a file size in bytes into something easy to read.
function formatBytes(bytes: number): string {
  // Shows small sizes in bytes.
  if (bytes < 1024) return `${bytes} B`;
  // Shows larger ones in kibibytes (1,024 bytes each), with one decimal.
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KiB`;
  // Shows larger ones still in mebibytes (1,024 kibibytes each), with two decimals.
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(2)} MiB`;
  // Shows anything bigger in gibibytes (1,024 mebibytes each), with two decimals.
  return `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
}

// Does the opposite: turns a readable size back into a number of bytes.
function parseByteLabel(value: string): number | null {
  // Reads the number and its unit.
  const match = /^(\d+(?:\.\d+)?)\s*(B|KiB|MiB|GiB)$/.exec(value.trim());
  // Gives nothing back if the text is not a size that it knows.
  if (!match) return null;
  // Lists how many bytes each unit stands for.
  const factors = { B: 1, KiB: 1024, MiB: 1024 ** 2, GiB: 1024 ** 3 } as const;
  // Multiplies the number by its unit.
  return Number(match[1]) * factors[match[2] as keyof typeof factors];
}

// Writes the "Diagnosis" part of a service's details: what was seen, possible causes and what to check next.
// The service row above shows the causes and the next check to visitors of status.furries.ph.
function diagnose(
  // Receives the service being explained.
  service: Service,
  // Receives the monitor's latest message, if there is one.
  message: string | undefined,
  // Receives the service's current status.
  status: string,
  // Receives the reason why monitoring is incomplete, if it is.
  gap: string | null,
// Ends the list of what the diagnosis needs and starts working it out.
) {
  // Uses the monitor's message as evidence, or says that nothing has been recorded.
  const evidence = message || "No observation has been recorded for this service.";
  // Handles a service whose real state is not known.
  if (gap || status === "unknown")
    // Gives the explanation for that case.
    return {
      // Includes the evidence.
      evidence,
      // Says that the monitor lacks fresh information, and lists what can cause that.
      causes: "The collector lacks sufficient current evidence for this capability. This can be caused by denied credentials, an unavailable upstream API, a missing active workflow, or incomplete analytics.",
      // Advises restoring the monitor's access, and warns against trusting an old success.
      next: "Restore the stated monitoring access or obtain a fresh service-owned observation. Do not treat an older success as current health.",
    };
  // Handles a service that is partly or fully down.
  if (["degraded", "outage"].includes(status))
    // Gives the explanation for that case.
    return {
      // Includes the evidence.
      evidence,
      // Suggests causes based on the words in the message.
      causes: issueCauses(message || "", service),
      // Lists what to look at before telling the public about an incident.
      next: "Review the live signal above, provider incident feed, recent deployment activity and affected dependency health before publishing an incident update.",
    };
  // Handles a service that has not been launched yet.
  if (status === "not_launched")
    // Gives the explanation for that case.
    return {
      // Includes the evidence.
      evidence,
      // Says that it is switched off on purpose and is not broken.
      causes: "This capability is intentionally not configured or deployed, rather than failing at runtime.",
      // Says what to finish before real checks can begin.
      next: "Complete the documented launch configuration, then replace this lifecycle entry with a real check.",
    };
  // Handles everything else, where no problem was found.
  return {
    // Includes the evidence.
    evidence,
    // Says that no failure was seen, but only for the things that were measured.
    causes: "No observed failure or capacity threshold breach in this sample. This result applies only to the measured scope.",
    // Advises to keep watching for changes.
    next: "Keep watching the live signals and investigate if a threshold, failure count, provider incident, or freshness window changes.",
  };
}

// Suggests likely causes by looking for certain words in the monitor's message. The first match wins.
function issueCauses(message: string, service: Service) {
  // For server errors, points to a recent release, a broken service it relies on, overload or a bad reply.
  if (/5xx|server error|execution failures/i.test(message)) return "The affected provider or application runtime returned server-side failures. A recent deployment, dependency outage, resource saturation, or malformed upstream response may be involved.";
  // For "too many requests", points to limits being hit or an app that retries too often.
  if (/429|rate.limit/i.test(message)) return "The upstream service or edge may be throttling requests, a client may be retrying aggressively, or the configured request budget may be under pressure.";
  // For capacity problems, points to a database that is running out of connections or disk space.
  if (/capacity|disk|connections/i.test(message)) return "Database connections or disk capacity are nearing the observed threshold. Increased traffic, connection leaks, long-running queries, or storage growth may contribute.";
  // For text message problems, points to the phone or SIM card that sends them.
  if (/SMS/i.test(message)) return "No eligible online SMS device or verified SIM was observed. Device connectivity, permissions, SIM state, or the permitted-gateway configuration may need attention.";
  // For anything else, gives a general explanation with the service's name.
  return `${service.name} has an observed degraded signal. The recorded evidence identifies the affected check; related dependencies and recent operational changes may be contributing.`;
}

// Turns a length of time into short words, such as "5 min".
function formatAge(milliseconds: number) {
  // Says "unknown age" when the time could not be worked out.
  if (!Number.isFinite(milliseconds)) return "unknown age";
  // Shows anything under a minute in seconds, and never below zero.
  if (milliseconds < 60_000) return `${Math.max(0, Math.round(milliseconds / 1000))} sec`;
  // Shows anything longer in whole minutes.
  return `${Math.round(milliseconds / 60_000)} min`;
}

// Says in plain words what a service's check covers and what it leaves out. It is shown under "What is measured".
function checkScope(service: Service): string {
  // Chooses the wording by the kind of check.
  switch (service.check.kind) {
    // A check that opens a public page.
    case "http":
      // Says that it only looks at the page's answer, and that sign-in, payments and messages are checked separately.
      return "Checks the expected public HTTP response. Sign-in, transactions, and message delivery have separate checks.";
    // A check of the main platform.
    case "platform":
      // Says that it reads live data but does not try to change anything.
      return "Exercises live service data reads and applicable public discovery routes. Protected actions and writes are not exercised.";
    // A check of background work, such as queues.
    case "operations":
      // Says that it looks at backlogs and recent results without sending test messages.
      return "Inspects live operational readiness, queue backlog and recent receipts. Idle activity is reported explicitly; no synthetic deliveries are created.";
    // A check of images.
    case "media":
      // Says that it downloads one existing public image, but does not try uploads or private files.
      return "Downloads an existing public image through the platform proxy and verifies its format. Uploads and protected files are not exercised.";
    // A check of the editors' website, the CMS.
    case "cms":
      // Says that it checks that signed-out visitors are sent elsewhere and that the editor loads, but does not sign in.
      return "Validates the expected signed-out redirect without following it, then independently checks the Sanity shell. Authenticated editing and SSO are not exercised.";
    // A check of short links.
    case "links":
      // Says that it looks up a link that does not exist and expects the "not found" page.
      return "Looks up a short link that does not exist and expects the page that says so. Creating links and opening a real link are not exercised.";
    // A check of Supabase, the company that hosts the database.
    case "supabase":
      // Checks whether this one is about reaching the database.
      return service.check.target === "database"
        // Says that it runs a small query that only reads.
        ? "Tests database connectivity through a dedicated read-only query. Query errors, timeouts, and rate limits affect this result."
        // Checks whether this one is about the database's limits.
        : service.check.target === "limits"
          // Says that it shows disk space, connection limits and live subscriptions, but not the plan's billing allowances.
          ? "Publishes live database disk, database and pooler connection ceilings and Realtime subscription count. Plan-based billing allowances require separate management access."
        // Checks whether this one is about signing in.
        : service.check.target === "auth"
          // Says that it tests whether the sign-in service is ready, without signing in as anyone.
          ? "Tests Supabase authentication service readiness; this does not sign in as a user."
          // Any other Supabase check says that it compares the database's use with set limits.
          : "Checks database capacity against configured thresholds. Missing capacity evidence is a monitoring failure.";
    // A check of Cloudflare, the company that runs the sites' servers.
    case "cloudflare":
      // Checks whether this one is about Workers, the programs that run there.
      return service.check.target === "workers"
        // Says that it looks for recent errors and used-up limits in the API's programs.
        ? "Checks recent Cloudflare Worker execution errors and quota outcomes for configured API Workers."
        // Any other Cloudflare check says that it compares traffic with the account's limits.
        : "Checks Cloudflare request volume and limit signals against configured account thresholds. Missing account analytics is a monitoring failure.";
    // A check of Sanity, the company that stores the images and files.
    case "sanity":
      // Says that it only reads totals, without showing any single file.
      return "Reads aggregate Sanity Content Lake image, file and document counts with asset-byte totals. Individual assets and plan allowance are not exposed.";
    // A check of a company's own incident announcements.
    case "provider":
      // Names Supabase or Cloudflare, and warns that good news for everyone does not prove that this account is fine.
      return `Checks the ${service.check.provider === "supabase" ? "Supabase" : "Cloudflare"} provider incident feed for relevant infrastructure. Shared provider health does not prove account-specific health.`;
    // A check where the service itself reports that it is alive.
    case "heartbeat":
      // Says that a missing or old report counts as a monitoring failure.
      return "Uses a recent service-owned health signal. The result applies only to the capabilities reported by that signal; absent or expired evidence is a monitoring failure.";
    // A service that is not live yet.
    case "lifecycle":
      // Shows the reason written in the service's settings.
      return service.check.reason;
  }
}
