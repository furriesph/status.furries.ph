// Makes sample database summaries for the status site's tests.
// The real summary is made by a function in the shared database. These copies let tests run without that database.

// Test helper (not a test file): builds status_operations_summary responses
// in the contract of partners.furries.ph migrations 20261217040000 and
// 20261224160000.
// Brings in the names of the tables the summary covers.
import { PLATFORM_TABLES } from "../scripts/probes/platform-targets.mjs";

// The address at which the database gives its summary.
export const RPC_PATH = "/rest/v1/rpc/status_operations_summary";
// Makes an empty line of jobs: none sent, failed, late or stuck.
const queue = () => ({ successes: 0, failures: 0, overdue: 0, stalled: 0 });

// patch(summary) mutates a fresh all-idle summary and may return a replacement.
// Makes a complete sample summary in which nothing is happening. A test may pass in a change to make to it.
export function summaryBody(patch = () => {}) {
  // Prepares the summary.
  const summary = {
    // Marks it as the first form.
    version: 1,
    // Starts the list of sections.
    sections: {
      // Messages waiting to be sent by the planning tools.
      planning_outbox: {
        // The section was read without trouble.
        ok: true,
        // All of these messages together.
        all: queue(),
        // Those sent by email.
        email: queue(),
        // Those sent by Discord.
        discord: queue(),
        // Those sent by Telegram.
        telegram: queue(),
      },
      // Emails about signing in.
      auth_email_outbox: { ok: true, ...queue() },
      // Emails about paying in instalments.
      bnpl_email_outbox: { ok: true, ...queue() },
      // Emails sent to many people at once.
      email_blast_messages: { ok: true, ...queue() },
      // Text messages.
      sms_messages: { ok: true, ...queue() },
      // Updates about assets sent to other systems.
      workspace_asset_webhook_deliveries: { ok: true, ...queue() },
      // Posts for social media.
      social_post_variants: { ok: true, ...queue() },
      // Phones that send text messages, with none ready.
      sms_devices: { ok: true, ready: 0 },
      // SIM cards in those phones, with none ready.
      sms_device_sims: { ok: true, ready: 0 },
      // Payments for event registrations, with none confirmed.
      rego_payments: { ok: true, confirmed: 0 },
      // Payments for shop orders, with none confirmed.
      shop_payments: { ok: true, confirmed: 0 },
      // Offline event sessions, with none active or seen.
      lan_sessions: { ok: true, active: 0, seen: 0 },
      // Records sent from offline events, with none failed or processed.
      lan_operations: { ok: true, failed: 0, projected: 0 },
    },
    // Makes an entry for every table.
    tables: Object.fromEntries(
      // Marks each table as readable, with IDs stored as text.
      PLATFORM_TABLES.map((table) => [table, { ok: true, id_is_text: true }]),
    ),
  };
  // Applies the test's change, and gives back the changed summary or a replacement.
  return patch(summary) ?? summary;
}

// Tells whether a request is one for the summary.
export const isSummaryRequest = (url, init) =>
  // It must be a sending request to the summary's address.
  init?.method === "POST" && new URL(url).pathname === RPC_PATH;

// PostgREST's error body for a statement cancelled by statement_timeout.
// Makes the answer a database gives when it stops a request that took too long.
export const statementTimeout = () =>
  // Packs the answer as data.
  Response.json(
    {
      // The database's own code for a request that was cancelled.
      code: "57014",
      // No further details.
      details: null,
      // No advice.
      hint: null,
      // The message that explains the time-out.
      message: "canceling statement due to statement timeout",
    },
    // Marks the whole answer as a failure.
    { status: 500 },
  );
