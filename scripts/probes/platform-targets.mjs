// Lists which database tables, or sets of records, must be readable for each part of the platform to count as available.
// status.furries.ph uses the list in its platform check and in its single summary request to the database.

// Explains that the list is shared, that each table is read once per run, and that a test in the Partners database project lists the same 20 tables.
// Reviewed platform data-availability targets. Shared by the platform probe and
// the per-run status summary request, which reads every listed table once.
// The partners database migration's pgTAP test lists the same 20 tables.
// Starts the list, which cannot be changed while the program runs.
export const PLATFORM_TARGETS = Object.freeze({
  // Administration depends on the organisations and their members.
  admin: { tables: ["partners", "partner_memberships"] },
  // Event management depends on the events and check-in records.
  ems: { tables: ["events", "event_check_in_records"] },
  // Event planning depends on the planning projects and meetings.
  eps: { tables: ["planning_projects", "planning_meetings"] },
  // Finance depends on two tables.
  finance: {
    // These are the organisations' finance accounts and the entries in their books.
    tables: ["partner_finance_accounts", "partner_finance_journal_entries"],
  },
  // Equipment tracking depends on the organisations' equipment records.
  assets: { tables: ["workspace_assets"] },
  // Event staffing depends on departments and staff schedules.
  hr: { tables: ["event_hr_departments", "event_hr_roster_entries"] },
  // Pawsports depends on the Pawsports and on their links to people.
  pawsports: { tables: ["pawsports", "pawsport_bindings"] },
  // Safety reports depend on the incident records.
  reports: { tables: ["incident_reports"] },
  // Registration has a table and a public address to check.
  registration: {
    // It depends on the regos, the event registrations.
    tables: ["regos"],
    // This public address lists events that people can register for.
    publicPath: "/api/rego/events",
    // Its answer is the list itself, with no name around it.
    listKey: null,
  },
  // Dealers depends on dealer applications and dealer registrations.
  dealers: { tables: ["dealers_den_applications", "dealers_den_regos"] },
  // The social network also has a table and a public address.
  "social-workflows": {
    // It depends on the posts written there.
    tables: ["social_local_posts"],
    // This public address is asked for just one event.
    publicPath: "/api/social/public/events?limit=1",
    // The list sits under the name "events" in the answer.
    listKey: "events",
  },
  // Surveys has two tables and a public address.
  surveys: {
    // It depends on the surveys and the answers people sent.
    tables: ["surveys", "survey_responses"],
    // This public address lists the surveys that are open to the public.
    publicPath: "/api/surveys/public-paths",
    // The list sits under the name "paths" in the answer.
    listKey: "paths",
  },
});

// Makes one list of all the tables named above.
export const PLATFORM_TABLES = Object.freeze([
  // Takes the tables of every part and removes repeats, so none is read twice.
  ...new Set(Object.values(PLATFORM_TARGETS).flatMap((target) => target.tables)),
]);
