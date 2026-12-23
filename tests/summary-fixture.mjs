// Test helper (not a test file): builds status_operations_summary responses
// in the contract of partners.furries.ph migrations 20261217040000 and
// 20261224160000.
import { PLATFORM_TABLES } from "../scripts/probes/platform-targets.mjs";

export const RPC_PATH = "/rest/v1/rpc/status_operations_summary";
const queue = () => ({ successes: 0, failures: 0, overdue: 0, stalled: 0 });

// patch(summary) mutates a fresh all-idle summary and may return a replacement.
export function summaryBody(patch = () => {}) {
  const summary = {
    version: 1,
    sections: {
      planning_outbox: {
        ok: true,
        all: queue(),
        email: queue(),
        discord: queue(),
        telegram: queue(),
      },
      auth_email_outbox: { ok: true, ...queue() },
      bnpl_email_outbox: { ok: true, ...queue() },
      email_blast_messages: { ok: true, ...queue() },
      sms_messages: { ok: true, ...queue() },
      workspace_asset_webhook_deliveries: { ok: true, ...queue() },
      social_post_variants: { ok: true, ...queue() },
      sms_devices: { ok: true, ready: 0 },
      sms_device_sims: { ok: true, ready: 0 },
      rego_payments: { ok: true, confirmed: 0 },
      shop_payments: { ok: true, confirmed: 0 },
      lan_sessions: { ok: true, active: 0, seen: 0 },
      lan_operations: { ok: true, failed: 0, projected: 0 },
    },
    tables: Object.fromEntries(
      PLATFORM_TABLES.map((table) => [table, { ok: true, id_is_text: true }]),
    ),
  };
  return patch(summary) ?? summary;
}

export const isSummaryRequest = (url, init) =>
  init?.method === "POST" && new URL(url).pathname === RPC_PATH;

// PostgREST's error body for a statement cancelled by statement_timeout.
export const statementTimeout = () =>
  Response.json(
    {
      code: "57014",
      details: null,
      hint: null,
      message: "canceling statement due to statement timeout",
    },
    { status: 500 },
  );
