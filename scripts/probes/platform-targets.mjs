// Reviewed platform data-availability targets. Shared by the platform probe and
// the per-run status summary request, which reads every listed table once.
// The partners database migration's pgTAP test lists the same 20 tables.
export const PLATFORM_TARGETS = Object.freeze({
  admin: { tables: ["partners", "partner_memberships"] },
  ems: { tables: ["events", "event_check_in_records"] },
  eps: { tables: ["planning_projects", "planning_meetings"] },
  finance: {
    tables: ["partner_finance_accounts", "partner_finance_journal_entries"],
  },
  assets: { tables: ["workspace_assets"] },
  hr: { tables: ["event_hr_departments", "event_hr_roster_entries"] },
  pawsports: { tables: ["pawsports", "pawsport_bindings"] },
  reports: { tables: ["incident_reports"] },
  registration: {
    tables: ["regos"],
    publicPath: "/api/rego/events",
    listKey: null,
  },
  dealers: { tables: ["dealers_den_applications", "dealers_den_regos"] },
  "social-workflows": {
    tables: ["social_local_posts"],
    publicPath: "/api/social/public/events?limit=1",
    listKey: "events",
  },
  surveys: {
    tables: ["surveys", "survey_responses"],
    publicPath: "/api/surveys/public-paths",
    listKey: "paths",
  },
});

export const PLATFORM_TABLES = Object.freeze([
  ...new Set(Object.values(PLATFORM_TARGETS).flatMap((target) => target.tables)),
]);
