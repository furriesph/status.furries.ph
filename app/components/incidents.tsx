// Draws the incident reports and planned maintenance on status.furries.ph, so visitors can see what is wrong and what is being done.
// The entries come from the published status results. This file only displays them.

// Brings in small pictures for the calendar, page and feed symbols.
import { CalendarDays, FileText, Rss } from "lucide-react";
// Brings in the tool that turns simply formatted text into a web page.
import ReactMarkdown from "react-markdown";
// Brings in an add-on that keeps line breaks as they were typed.
import remarkBreaks from "remark-breaks";
// Brings in an add-on for extra formatting such as tables and lists of tasks.
import remarkGfm from "remark-gfm";
// Brings in the address of the feed of incident updates.
import { feedUrl } from "../lib/status";
// Brings in the descriptions of what an incident and a service contain.
import type { Incident, Service } from "../lib/types";

// Finds when an incident was last updated, so the most recent can be shown first.
function latestIncidentUpdateAt(incident: Incident) {
  // Goes through all of the incident's updates.
  return incident.updates.reduce(
    // Keeps the later of two times at each step.
    (latest, update) => Math.max(latest, Date.parse(update.at)),
    // Starts from the time the incident began, in case there are no updates.
    Date.parse(incident.startedAt),
  );
}

// Tells whether an incident is still going on.
function isActiveIncident(incident: Incident) {
  // Anything not marked as resolved counts as still going on.
  return incident.status !== "resolved";
}

// Shows one incident or maintenance entry. It needs the entry and the list of services, to show service names.
export function IncidentEntry({
  // The entry to show.
  incident,
  // The list of all services.
  services,
// Next comes the description of what each piece must be.
}: {
  // Says that the entry must be an incident.
  incident: Incident;
  // Says that the services must be a list of services.
  services: Service[];
// Ends the list of what is needed, and starts the work of drawing the entry.
}) {
  // Starts the entry's layout.
  return (
    // Gives the entry its own address on the page, so that people can link straight to it.
    <article className="incident-entry" id={`incident-${incident.id}`}>
      {/* A line for the status and the start time. */}
      <div className="incident-meta">
        {/* Colours the status label by how serious the incident is. */}
        <span className={`status-label ${incident.impact}`}>
          {/* Shows the current status, such as resolved or scheduled. */}
          {incident.status}
        </span>
        {/* Marks the start time so that computers can read it too. */}
        <time dateTime={incident.startedAt}>
          {/* Shows the start time in the visitor's own time zone and style. */}
          {new Date(incident.startedAt).toLocaleString()}
        </time>
      </div>
      {/* Shows the incident's title. */}
      <h3>{incident.title}</h3>
      {/* A line of small text for the affected services. */}
      <p className="fine">
        {/* Goes through the affected services. */}
        {incident.serviceIds
          // Uses each service's name, or its ID if no name is found.
          .map((id) => services.find((s) => s.id === id)?.name ?? id)
          // Joins the names with dots between them.
          .join(" · ")}
      </p>
      {/* Shows the next part only if a planned end time is set. */}
      {incident.endsAt && (
        // A line of small text for the end time.
        <p className="fine">
          {/* Shows the planned end in the visitor's own time zone and style. */}
          Planned end: {new Date(incident.endsAt).toLocaleString()}
        </p>
      )}
      {/* Starts the list of updates. */}
      <ol className="updates">
        {/* Takes the incident's updates. */}
        {incident.updates
          // Works on a copy, so that the original order is left alone.
          .slice()
          // Puts the newest update first.
          .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
          // Shows each update in turn.
          .map((update, index) => (
            // Gives each update its own label, so the page can keep track of it.
            <li key={`${update.at}-${index}`}>
              {/* Marks the update's time so that computers can read it too. */}
              <time dateTime={update.at}>
                {/* Shows the time in the visitor's own time zone and style. */}
                {new Date(update.at).toLocaleString()}
              </time>
              {/* A box that styles the message. */}
              <div className="public-markdown">
                {/* Turns the message into formatted text and ignores any web code inside it. */}
                <ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]} skipHtml>
                  {/* The message written by the team. */}
                  {update.message}
                </ReactMarkdown>
              </div>
            </li>
          ))}
      </ol>
    </article>
  );
}
// Shows the side panel with recent incidents, planned maintenance and a feed link.
export function UpdatesPanel({
  // All published incidents and maintenance entries.
  incidents,
  // The list of services, for their names.
  services,
  // The current time.
  now,
  // Whether the latest results could not be loaded.
  unavailable,
// Next comes the description of what each piece must be.
}: {
  // Says that the incidents must be a list of incidents.
  incidents: Incident[];
  // Says that the services must be a list of services.
  services: Service[];
  // Says that the time must be a number.
  now: number;
  // Says that this must be yes or no.
  unavailable: boolean;
// Ends the list of what is needed, and starts the work of building the panel.
}) {
  // Chooses the incidents to show.
  const recent = incidents
    // Leaves out planned maintenance, which has its own part below.
    .filter((i) => i.status !== "scheduled")
    // Puts them in order.
    .sort(
      // Compares two incidents at a time.
      (a, b) =>
        // Incidents still going on come first.
        Number(isActiveIncident(b)) - Number(isActiveIncident(a)) ||
        // After that, the most recently updated comes first.
        latestIncidentUpdateAt(b) - latestIncidentUpdateAt(a),
    )
    // Keeps only the first three.
    .slice(0, 3);
  // Chooses the maintenance to show.
  const upcoming = incidents.filter(
    // Looks at each entry.
    (i) =>
      // Keeps planned entries that have no end time or have not ended yet.
      i.status === "scheduled" && (!i.endsAt || Date.parse(i.endsAt) > now),
  );
  // Starts the panel's layout.
  return (
    // The panel at the side of the page.
    <aside className="updates-panel panel">
      {/* The panel's heading. */}
      <h2>Latest updates</h2>
      {/* Warns visitors that the updates may be old if the latest results could not be loaded. */}
      {unavailable && <p className="notice">Updates may be out of date.</p>}
      {/* Checks whether there are any incidents. */}
      {recent.length ? (
        // Shows each one.
        recent.map((incident) => (
          // Uses the incident entry described above.
          <IncidentEntry
            // Labels it with the incident's ID.
            key={incident.id}
            // Passes in the incident.
            incident={incident}
            // Passes in the services.
            services={services}
          />
        ))
      // The part below is used when there are no incidents.
      ) : (
        // If there are none, shows a friendly empty message instead.
        <div className="empty">
          {/* A page symbol, which screen readers skip. */}
          <FileText aria-hidden="true" />
          {/* Says that no incidents have been published. */}
          <h3>No published incidents</h3>
          {/* Explains what will appear here. */}
          <p>Incident updates will appear here.</p>
        </div>
      )}
      {/* The part for planned maintenance. */}
      <div className="maintenance">
        {/* Its heading. */}
        <h2>Scheduled maintenance</h2>
        {/* Checks whether any maintenance is coming up. */}
        {upcoming.length ? (
          // Shows each planned entry.
          upcoming.map((incident) => (
            // Uses the same incident entry as above.
            <IncidentEntry
              // Labels it with the entry's ID.
              key={incident.id}
              // Passes in the entry.
              incident={incident}
              // Passes in the services.
              services={services}
            />
          ))
        // The part below is used when no maintenance is planned.
        ) : (
          // If there is none, shows an empty message instead.
          <div className="empty">
            {/* A calendar symbol, which screen readers skip. */}
            <CalendarDays aria-hidden="true" />
            {/* Says that no maintenance is planned. */}
            <h3>No maintenance scheduled</h3>
            {/* Explains what will appear here. */}
            <p>We’ll post details here when maintenance is planned.</p>
          </div>
        )}
      </div>
      {/* A link to the feed of incident updates. */}
      <a className="feed-link" href={feedUrl}>
        {/* Shows a feed symbol and the link's words. */}
        <Rss size={15} /> Subscribe via RSS
      </a>
    </aside>
  );
}
