// The agreed shapes of the data on the status page, so that every part of the site describes services and problems in the same way.
// These are only descriptions that help developers. They do nothing by themselves on the live page.

// The six things a service's status can be.
export type Status =
  // Working normally.
  | "operational"
  // Not known, for example because checks are missing.
  | "unknown"
  // Working badly.
  | "degraded"
  // Not working.
  | "outage"
  // Closed for planned work.
  | "maintenance"
  // Not open to the public yet.
  | "not_launched";
// Describes one service that is watched.
export interface Service {
  // Its unique short name in the system.
  id: string;
  // The name visitors see.
  name: string;
  // The group it is listed under.
  group: string;
  // A short explanation of what it does.
  description: string;
  // Its web address, if it has one.
  url?: string;
  // Other services it needs in order to work, if any.
  dependencies?: string[];
  // How it is checked, which is one of the kinds below.
  check:
    // Opens a web address, and can also expect a certain answer code or certain text.
    | { kind: "http"; url: string; expectedStatus?: number; contains?: string }
    // Looks at the database, sign-in, capacity or limits at Supabase, which hosts the database.
    | { kind: "supabase"; target: "database" | "auth" | "capacity" | "limits" }
    // Looks at Cloudflare, which runs the backend: either its programs or its requests.
    | { kind: "cloudflare"; target: "workers" | "requests" }
    // Looks at the image storage at Sanity, the content system.
    | { kind: "sanity"; target: "media-pools" }
    // Checks an image or other media file at an address.
    | { kind: "media"; url: string }
    // Checks the system where editors write content.
    | { kind: "cms" }
    // Checks the short links service.
    | { kind: "links" }
    // Checks a named part of the platform or its daily operations.
    | { kind: "platform" | "operations"; target: string }
    // Reads what an outside company says about its own service.
    | {
        // Marks this kind of check.
        kind: "provider";
        // That company is Supabase or Cloudflare.
        provider: "supabase" | "cloudflare";
        // Names which of its parts matter here.
        components: string[];
      }
    // Waits for a regular "still alive" signal with a given name.
    | { kind: "heartbeat"; signal: string }
    // Does not measure anything, and instead gives a reason, for example for a service that is not open yet.
    | { kind: "lifecycle"; reason: string };
}
// Describes the result of one check.
export interface Observation {
  // The service that was checked.
  serviceId: string;
  // The status that was found.
  status: Status;
  // When it was checked.
  checkedAt: string;
  // How long the answer took, in thousandths of a second, if known.
  latencyMs: number | null;
  // A short explanation of the result.
  message: string;
  // Whether the service was checked directly, through something it depends on, or could not be measured.
  evidence?: "direct" | "dependency" | "monitoring-gap";
}
// Describes a problem or planned work.
export interface Incident {
  // Its unique ID.
  id: string;
  // Its title.
  title: string;
  // The stage it is in, which is one of the following.
  status:
    // Staff are looking into it.
    | "investigating"
    // The cause is known.
    | "identified"
    // A fix is in place and being watched.
    | "monitoring"
    // It is over.
    | "resolved"
    // It is planned for a set time.
    | "scheduled";
  // How badly it affects services.
  impact: "operational" | "degraded" | "outage" | "maintenance";
  // The services it affects.
  serviceIds: string[];
  // When it started.
  startedAt: string;
  // When it was resolved, if it was.
  resolvedAt?: string;
  // When it ends, if known.
  endsAt?: string;
  // The news posted about it, each with a time and a message.
  updates: { at: string; message: string }[];
}
// Describes one service's results for one day.
export interface DailyHistory {
  // The service.
  serviceId: string;
  // The day.
  date: string;
  // The status for that day.
  status: Status;
  // How many checks were made.
  checks: number;
  // How many of them went well.
  operationalChecks: number;
}
// Describes the whole published status report.
export interface Snapshot {
  // The version of the report's layout, which is always 2.
  schemaVersion: 2;
  // When it was made, or nothing if that is not known.
  generatedAt: string | null;
  // The latest check results.
  observations: Observation[];
  // The daily history.
  history: DailyHistory[];
  // The problems and planned work.
  incidents: Incident[];
}
