// The main page of status.furries.ph, which shows visitors whether each part of the Furries PH platform is working.
// It combines a fixed list of services with the latest results published by the automatic checks. It has three views: services, incident history and an explanation of the checks.

// Brings in the tools that let the page remember things and react to changes.
import { useEffect, useState } from "react";
// Brings in the small icons used on the page.
import { Check, CircleHelp, RefreshCw, Search, AlertTriangle } from "lucide-react";
// Brings in the fixed list of services to show.
import catalog from "../../config/services.json";
// Brings in the part that draws one service.
import { ServiceRow } from "../components/service-row";
// Brings in the parts that show incidents and recent updates.
import { IncidentEntry, UpdatesPanel } from "../components/incidents";
// Brings in the helpers that judge how things are going, listed below.
import {
  // Checks whether information is recent enough to trust.
  isFresh,
  // Holds the words shown for each status, such as "Outage".
  labels,
  // Checks whether a service lacks usable check results.
  monitoringGap,
  // Works out one service's current status.
  serviceStatus,
  // Ranks the statuses from least to most serious.
  severity,
} from "../lib/status";
// Brings in the part that downloads the latest results and keeps them up to date.
import { useStatus } from "../lib/use-status";
// Brings in the descriptions of a service and a status.
import type { Service, Status } from "../lib/types";

// Remembers the list of services.
const services = catalog as Service[];
// Makes a list of the service categories, each named once.
const groups = [...new Set(services.map((service) => service.group))];
// Gives browsers and search engines the page's title and description.
export function meta() {
  // Starts that information.
  return [
    // The title shown in the browser tab.
    { title: "Furries PH - Platform status" },
    {
      // Says that the next part is the page's description.
      name: "description",
      // Starts the description's text.
      content:
        // The description that search engines may show.
        "Current service availability, incidents, maintenance and observed history across the Furries PH platform.",
    },
  ];
}
// Draws the whole status page for a visitor.
export default function StatusPage() {
  // Gets the latest results, whether they are loading, any problem, the current time and a way to load them again.
  const { snapshot, loading, error, now, refresh } = useStatus(services);
  // Remembers which view is open, starting with the list of services.
  const [tab, setTab] = useState("Services");
  // Remembers what the visitor typed in the search box.
  const [query, setQuery] = useState("");
  // Remembers which category the visitor picked, starting with all.
  const [group, setGroup] = useState("All services");
  // Handles links that point straight to one incident.
  useEffect(() => {
    // A helper that looks at the end of the page's address.
    const sync = () => {
      // Checks whether it points to an incident.
      if (window.location.hash.startsWith("#incident-"))
        // If so, opens the incident history.
        setTab("Incident history");
    };
    // Does this once when the page opens.
    sync();
    // Does it again whenever that part of the address changes.
    window.addEventListener("hashchange", sync);
    // Stops watching when the visitor leaves the page.
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  // Moves the screen to the linked incident once it can be seen.
  useEffect(() => {
    // Checks whether there is anything to move to.
    if (
      // Not needed if another view is open.
      tab !== "Incident history" ||
      // Not needed if the address does not point to an incident.
      !window.location.hash.startsWith("#incident-")
    )
      // Stops here in those cases.
      return;
    // Will hold the name of the incident's place on the page.
    let id: string;
    // Tries to read it, because an address can be badly written.
    try {
      // Reads the name from the address.
      id = decodeURIComponent(window.location.hash.slice(1));
    // Comes here if it could not be read.
    } catch {
      // Leaves the screen where it is.
      return;
    }
    // Moves the screen so that the incident is at the top, if it is on the page.
    document.getElementById(id)?.scrollIntoView({ block: "start" });
  // Does this again when the view changes or new results arrive.
  }, [tab, snapshot]);
  // Decides whether the results are too old.
  const stale =
    // That is so when results have arrived but were made too long ago.
    snapshot.generatedAt !== null && !isFresh(snapshot.generatedAt, now);
  // Treats the results as unusable if loading failed or they are too old.
  const unavailable = !!error || stale;
  // Works out the current status of every service.
  const statuses = services.map((service) =>
    // Uses the latest results, the time and whether those results can be trusted.
    serviceStatus(service, snapshot, now, unavailable),
  );
  // Finds the overall status of the platform.
  const overall = statuses.reduce<Status>(
    // Keeps the most serious status found among all services.
    (worst, s) => (severity[s] > severity[worst] ? s : worst),
    // Starts from "operational", so that stays the answer if nothing is worse.
    "operational",
  );
  // Lists the services whose checks are missing or out of date.
  const gaps = services.filter((service) =>
    // Judges each service by the same results and time.
    monitoringGap(service, snapshot, now, unavailable),
  );
  // Lists the services that have a real problem.
  const affected = services.filter(
    // Looks at each service and its status.
    (service, index) =>
      // Counts reduced service, outages and maintenance.
      ["degraded", "outage", "maintenance"].includes(statuses[index]),
  );
  // Chooses the headline at the top, starting with whether the results could be loaded.
  const title = error
    // Says that updates are not available if loading failed.
    ? "Monitoring failure: status updates unavailable"
    // Otherwise checks whether the results are too old or have never arrived.
    : stale || !snapshot.generatedAt
      // Says that fresh checks are needed.
      ? "Monitoring failure: fresh checks needed"
      // Otherwise checks whether the overall status is fine.
      : overall === "operational"
        // Says that all monitored services are working.
        ? "All monitored services operational"
        // Otherwise checks whether maintenance is the most serious thing going on.
        : overall === "maintenance"
          // Says that maintenance is in progress.
          ? "Scheduled maintenance in progress"
          // Otherwise checks whether checks are missing but no service has a known problem.
          : gaps.length && !affected.length
            // Says that the monitoring itself needs attention.
            ? "Monitoring coverage needs attention"
            // In all other cases, says that some services need attention.
            : "Some services need attention";
  // Chooses the sentence under the headline.
  const subtitle =
    // Shows the loading problem if there is one.
    error ??
    // Otherwise checks whether the results are too old or missing.
    (stale || !snapshot.generatedAt
      // Says that the health of services is not known until there are fresh checks.
      ? "Service health is unknown until fresh monitoring evidence is available."
      // Otherwise counts how many services are working, have issues, are unknown or have not launched yet.
      : `${statuses.filter((status) => status === "operational").length} operational | ${affected.length} service issues | ${statuses.filter((status) => status === "unknown").length} unknown (${gaps.length} monitoring gaps) | ${statuses.filter((status) => status === "not_launched").length} not launched`);
  // Works out which services to list.
  const visible = services.filter(
    // Tests each service against the visitor's choices.
    (service) =>
      // It must be in the chosen category, unless all are shown.
      (group === "All services" || service.group === group) &&
      // Its name, description and category are searched together.
      `${service.name} ${service.description} ${service.group}`
        // Ignores the difference between capital and small letters.
        .toLowerCase()
        // Keeps it if the visitor's search words appear there.
        .includes(query.toLowerCase()),
  );
  // Starts drawing the page.
  return (
    // The main area of the page.
    <main className="shell" id="main">
      {/* The row at the top with the title and the refresh button. */}
      <div className="page-heading">
        {/* Groups the title with its short explanation. */}
        <div>
          {/* The page's title. */}
          <h1>Platform status</h1>
          {/* A short line saying what the page is about. */}
          <p>Availability across the Furries PH platform.</p>
        </div>
        {/* The button that gets the latest results. */}
        <button
          // Gives it the look of a refresh button.
          className="refresh"
          // Loads the results again when pressed.
          onClick={() => void refresh()}
          // Cannot be pressed while results are already loading.
          disabled={loading}
        >
          {/* Shows a round arrow that turns while loading. */}
          <RefreshCw size={18} className={loading ? "spin" : ""} />
          {/* Changes the button's words while loading. */}
          {loading ? "Refreshing…" : "Refresh"}
        </button>
      </div>
      {/* The large summary box, coloured by overall status; screen readers announce it when it changes. */}
      <section className={`summary-banner ${overall}`} aria-live="polite">
        {/* The place for the summary's icon. */}
        <div className="summary-icon">
          {/* Shows a tick when all is well, a question mark when things are unknown, and a warning sign otherwise. */}
          {overall === "operational" ? <Check /> : overall === "unknown" ? <CircleHelp /> : <AlertTriangle />}
        </div>
        {/* Groups the summary's words. */}
        <div className="summary-copy">
          {/* Shows the headline chosen above. */}
          <h2>{title}</h2>
          {/* Shows the sentence chosen above. */}
          <p>{subtitle}</p>
        </div>
        {/* A short list of facts beside the summary. */}
        <dl className="summary-stats">
          {/* The first fact. */}
          <div>
            {/* Its label: when the services were last checked. */}
            <dt>Last checked</dt>
            {/* Its value. */}
            <dd
              // Adds more detail when the visitor points at the time.
              title={
                // Checks whether there are any results yet.
                snapshot.generatedAt
                  // If so, gives the full date and time in the visitor's own time zone.
                  ? new Date(snapshot.generatedAt).toLocaleString()
                  // If not, adds nothing.
                  : undefined
              }
            >
              {/* Checks again for results before showing the time itself. */}
              {snapshot.generatedAt
                // Shows the time in the visitor's own time zone.
                ? new Date(snapshot.generatedAt).toLocaleTimeString([], {
                    // Uses two digits for the hour.
                    hour: "2-digit",
                    // Uses two digits for the minutes.
                    minute: "2-digit",
                  })
                // Shows a dash if there are no results yet.
                : " - "}
            </dd>
          </div>
          {/* The second fact. */}
          <div>
            {/* Its label: how far back the history goes. */}
            <dt>History</dt>
            {/* Its value: 30 days. */}
            <dd>30 days</dd>
          </div>
          {/* The third fact. */}
          <div>
            {/* Its label: how often this page gets new results by itself. */}
            <dt>Page refresh</dt>
            {/* Its value: every 10 minutes. */}
            <dd>10 min</dd>
          </div>
        </dl>
      </section>
      {/* The row of buttons that switches between the three views. */}
      <nav className="section-nav" aria-label="Status views">
        {/* Makes one button for each view. */}
        {["Services", "Incident history", "About monitoring"].map((item) => (
          // One of those buttons.
          <button
            // Gives each button its own name so the page can keep track of it.
            key={item}
            // Marks the button of the open view, also for screen readers.
            aria-pressed={tab === item}
            // Opens that view when pressed.
            onClick={() => setTab(item)}
          >
            {/* Shows the view's name on the button. */}
            {item}
          </button>
        ))}
      </nav>
      {/* Shows the following part when the services view is open. */}
      {tab === "Services" ? (
        // Puts the services and the updates panel next to each other.
        <div className="status-layout">
          {/* The part that lists the services. */}
          <section aria-label="Platform services">
            {/* The row with the list's heading. */}
            <div className="section-title">
              {/* The heading of the list. */}
              <h2>Services</h2>
              {/* The place for the count. */}
              <span>
                {/* Says how many services are listed out of the total. */}
                {visible.length} of {services.length}
              </span>
            </div>
            {/* The search box and its icon. */}
            <label className="search">
              {/* A magnifying glass icon. */}
              <Search size={18} />
              {/* The box to type in. */}
              <input
                // Tells the browser that this is a search box.
                type="search"
                // Shows what the visitor has typed.
                value={query}
                // Updates the list with every letter typed.
                onChange={(event) => setQuery(event.target.value)}
                // The hint shown while the box is empty.
                placeholder="Find a service"
                // The name of the box for screen readers.
                aria-label="Find a service"
              />
            </label>
            {/* The row of category buttons. */}
            <div className="filters" aria-label="Service categories">
              {/* Makes a button for all services and one for each category. */}
              {["All services", ...groups].map((item) => (
                // One category button.
                <button
                  // Gives each button its own name so the page can keep track of it.
                  key={item}
                  // Marks the category that is chosen.
                  aria-pressed={group === item}
                  // Chooses this category when pressed.
                  onClick={() => setGroup(item)}
                >
                  {/* Shows the category's name. */}
                  {item}
                </button>
              ))}
            </div>
            {/* Goes through the categories to show their services. */}
            {groups.map((name) => {
              // Takes the services in this category that match the visitor's search.
              const rows = visible.filter((service) => service.group === name);
              // Shows the category only if any are left.
              return rows.length ? (
                // The box for one category.
                <section className="service-group panel" key={name}>
                  {/* The category's name as a heading. */}
                  <h2>{name}</h2>
                  {/* Goes through its services. */}
                  {rows.map((service) => (
                    // Draws one service with its status and history.
                    <ServiceRow
                      // Uses the service's reference so the page can keep track of it.
                      key={service.id}
                      // Hands over the service's details.
                      service={service}
                      // Hands over the latest results.
                      snapshot={snapshot}
                      // Hands over the current time.
                      now={now}
                      // Tells it whether the results can be trusted.
                      unavailable={unavailable}
                    />
                  ))}
                </section>
              // Shows nothing for a category without matching services.
              ) : null;
            })}
            {/* Shows the next part when no service matches at all. */}
            {!visible.length && (
              // The box for that message.
              <div className="panel no-results">
                {/* Says that nothing matched. */}
                <h3>No matching services</h3>
                {/* Suggests trying something else. */}
                <p>Try a different name or category.</p>
                {/* A button to start again. */}
                <button
                  // Gives it the same look as the refresh button.
                  className="refresh"
                  // Says what happens when it is pressed.
                  onClick={() => {
                    // Empties the search box.
                    setQuery("");
                    // Goes back to showing all categories.
                    setGroup("All services");
                  }}
                >
                  {/* The words on that button. */}
                  Clear filters
                </button>
              </div>
            )}
          </section>
          {/* Shows the panel with current incidents and planned maintenance. */}
          <UpdatesPanel
            // Hands over the published incidents.
            incidents={snapshot.incidents}
            // Hands over the list of services, so that affected ones can be named.
            services={services}
            // Hands over the current time.
            now={now}
            // Tells it whether the results can be trusted.
            unavailable={unavailable}
          />
        </div>
      // Shows the following part when the incident history is open.
      ) : tab === "Incident history" ? (
        // The box that holds the history.
        <section className="panel reading">
          {/* Its heading. */}
          <h2>Incident history</h2>
          {/* A short line saying what is listed. */}
          <p>Published updates and maintenance across the platform.</p>
          {/* Checks whether the results failed to load or are too old. */}
          {unavailable && (
            // If so, warns that the list may be out of date.
            <p className="notice">The incident feed may be out of date.</p>
          )}
          {/* Checks whether there are any incidents. */}
          {snapshot.incidents.length ? (
            // Starts from all published incidents.
            snapshot.incidents
              // Makes a copy, so that sorting does not disturb the original list.
              .slice()
              // Puts the most recently started incident first.
              .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
              // Goes through them one by one.
              .map((incident) => (
                // Draws one incident with its updates.
                <IncidentEntry
                  // Uses the incident's reference so the page can keep track of it.
                  key={incident.id}
                  // Hands over the incident's details.
                  incident={incident}
                  // Hands over the list of services, so that affected ones can be named.
                  services={services}
                />
              ))
          // Otherwise, when there are no incidents to list, shows the message below instead.
          ) : (
            // The box shown when there are no incidents.
            <div className="empty">
              {/* Says that none have been published. */}
              <h3>No published incidents</h3>
              {/* Starts an honest explanation of what that means. */}
              <p>
                {/* Says that no records are available, and that this does not prove there were no interruptions. */}
                No incident records are available in this feed. This does not
                confirm uninterrupted service.
              </p>
            </div>
          )}
        </section>
      // When neither of the first two views is open, the visitor chose the explanation of monitoring.
      ) : (
        // Otherwise shows the explanation of how monitoring works.
        <section className="panel reading">
          {/* Its heading. */}
          <h2>About monitoring</h2>
          {/* The heading of the first topic: what the checks prove. */}
          <h3>What these checks tell you</h3>
          {/* Starts the text of that topic. */}
          <p>
            {/* Explains that a website check only shows that the site answers. */}
            {/* It does not prove that sign-in, registration, payments, moderation or messages work; those have their own entries and show "Unknown" without results. */}
            Public website checks confirm an expected HTTP response. They do not
            prove that sign-in, registrations, payments, moderation actions, or
            message delivery work. Those capabilities have separate entries and
            remain Unknown when their monitoring evidence is missing.
          </p>
          {/* The heading of the topic on the database and the services Furries PH runs on. */}
          <h3>Database, infrastructure, and limits</h3>
          {/* Starts the text of that topic. */}
          <p>
            {/* Explains that the database is tested for answering, sign-in readiness and room left, and that Cloudflare is checked for errors and request limits. */}
            {/* Adds that a provider's own incident news covers its shared systems, not the Furries PH account in particular, and that opening a service shows what its status is based on. */}
            Database checks test a dedicated Supabase query, authentication
            readiness, and database capacity. Cloudflare checks inspect Worker
            errors and request-limit signals. Provider incident feeds describe
            shared infrastructure incidents; they do not certify a particular
            Furries PH account. Expand any service to see the scope and evidence
            behind its status.
          </p>
          {/* The heading of the topic on how recent the information is. */}
          <h3>Fresh information matters</h3>
          {/* Starts the text of that topic. */}
          <p>
            {/* Explains that checks run every 10 minutes but may arrive late, and that this page also refreshes every 10 minutes. */}
            {/* Adds that results older than 30 minutes, or that could not be loaded, are shown as "Unknown" with a reason. */}
            The collector runs every 10 minutes. Scheduling and feed caching
            can delay updates. This page refreshes every 10 minutes;
            observations older than 30 minutes become Unknown with a
            monitoring-failure explanation. A failed feed request does the same.
          </p>
          {/* The heading of the topic on history. */}
          <h3>History without guesswork</h3>
          {/* Starts the text of that topic. */}
          <p>
            {/* Explains that each bar is one day in universal time, coloured by the worst status seen, and that a gray pattern means no checks were made. */}
            {/* Adds that the percentage counts successful checks and does not promise the service worked between them. */}
            Each bar represents one UTC day and shows the most severe observed
            status. Gray patterned bars mean no samples. Expand a service for
            daily counts. Successful-check percentages describe observations,
            not continuous uptime; gaps between checks are unobserved.
          </p>
          {/* The heading of the topic on incidents and maintenance. */}
          <h3>Incidents and maintenance</h3>
          {/* Starts the text of that topic. */}
          <p>
            {/* Explains that an active incident overrides the check results of the services it affects. */}
            {/* Adds that planned maintenance is announced early but only changes the status when it starts, and that staff updates arrive with the incident news. */}
            Published incidents override check results for affected services
            while active. Upcoming maintenance is announced separately and
            starts affecting status at its scheduled time. Operator updates are
            published through the incident feed.
          </p>
          {/* The heading of the topic on what is covered. */}
          <h3>Coverage</h3>
          {/* Starts the text of that topic. */}
          <p>
            {/* Says how many services are listed, and that those which cannot be checked safely from outside still appear as "Unknown" with a reason. */}
            {/* Adds that outside connections and local event systems need their own recent results, and that services not yet launched are marked as such. */}
            All {services.length} listed services and capabilities are included
            in the overview. Entries without a safe public probe remain visible
            as Unknown with a monitoring-gap explanation. Provider integrations and local event
            systems need their own fresh evidence. Services explicitly not
            launched are labeled separately.
          </p>
        </section>
      )}
      {/* The bottom of the page. */}
      <footer className="page-footer">
        {/* The key that explains the status colours. */}
        <div className="legend">
          {/* Goes through every possible status. */}
          {(Object.keys(labels) as Status[]).map((status) => (
            // One entry in the key, in that status's colour.
            <span key={status} className={`status-label ${status}`}>
              {/* The small coloured mark. */}
              <i />
              {/* The status's name in words. */}
              {labels[status]}
            </span>
          ))}
        </div>
        {/* Says that times are in the visitor's own time zone, while history days follow universal time. */}
        <p>Times shown in your local timezone. History days use UTC.</p>
      </footer>
    </main>
  );
}
