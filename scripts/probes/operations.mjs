// Server-only, count-only telemetry. Never fetch message bodies, destinations,
// payment details, tokens, or LAN payloads. A quiet queue is not proof of delivery.
// Counts come from the shared per-run status summary (one database request).
import {
  createStatusSummaryLoader,
  summaryCounts,
  summaryQueue,
} from "./status-summary.mjs";
export const operationTargets = [
  "email",
  "linked-messaging",
  "discord",
  "telegram",
  "sms",
  "jobs",
  "payments",
  "federation",
  "lan",
];
export async function probeOperations(
  service,
  {
    fetchImpl = fetch,
    env = process.env,
    now = () => new Date(),
    timeoutMs = 10000,
    summary,
  } = {},
) {
  const date = now();
  const started = performance.now();
  // Latency = this probe's own work plus the shared summary request duration,
  // excluding time spent waiting on a request another probe already started.
  let sharedWaitMs = 0;
  let sharedElapsedMs = 0;
  const result = (status, message, evidence = "direct") => ({
    serviceId: service.id,
    status,
    checkedAt: date.toISOString(),
    latencyMs: Math.max(
      0,
      Math.round(performance.now() - started - sharedWaitMs + sharedElapsedMs),
    ),
    message,
    evidence,
  });
  const gap = (message) => result("unknown", message, "monitoring-gap");
  const target = service.check?.target;
  if (!operationTargets.includes(target))
    return gap("Operational telemetry target is invalid.");
  const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  let origin;
  try {
    origin = new URL(env.SUPABASE_URL);
    if (
      origin.protocol !== "https:" ||
      origin.username ||
      origin.password ||
      origin.search ||
      origin.hash ||
      !["", "/"].includes(origin.pathname) ||
      !origin.hostname.endsWith(".supabase.co")
    )
      throw new Error();
  } catch {
    return gap(
      "Operational telemetry requires a configured hosted database origin.",
    );
  }
  if (!key) return gap("Operational telemetry credentials are not configured.");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const loadSummary =
    summary ??
    createStatusSummaryLoader({ fetchImpl, env, now: () => date, timeoutMs });
  // A failed request or a failed section ({ ok: false, error: "schema" |
  // "busy" | "budget" | "server" }) throws; the catch below reports the same
  // monitoring gaps as the former count requests.
  async function sections() {
    const waitStarted = performance.now();
    const loaded = await loadSummary();
    sharedWaitMs = performance.now() - waitStarted;
    sharedElapsedMs = loaded.elapsedMs;
    if (!loaded.ok)
      throw new Error(
        loaded.reason === "rate-limit" ? "rate-limit" : "unavailable",
      );
    return loaded.data.sections;
  }
  function totals(samples) {
    return `Last 15 min: ${samples.reduce((n, s) => n + s.successes, 0)} successful, ${samples.reduce((n, s) => n + s.failures, 0)} failed; ${samples.reduce((n, s) => n + s.overdue, 0)} overdue/stalled.`;
  }
  function summarize(name, samples, caveat = "", ready = false, idleKnown = false) {
    const summary = `${name}. ${totals(samples)} ${caveat}`.trim();
    if (samples.some((s) => s.failures || s.overdue))
      return result("degraded", summary);
    if (ready || samples.every((s) => s.successes > 0))
      return result("operational", summary);
    if (idleKnown)
      return result(
        "operational",
        `${summary} The monitored queues are currently idle and readable; active execution is not being exercised.`,
      );
    return gap(`${summary} Current execution evidence is incomplete.`);
  }
  // Read-only provider identity/readiness endpoints. No sends, charges or OAuth changes.
  // https://core.telegram.org/bots/api#getme
  // https://docs.discord.com/developers/resources/user#get-current-user
  async function readiness(provider) {
    const token =
      env[provider === "telegram" ? "TELEGRAM_BOT_TOKEN" : "DISCORD_BOT_TOKEN"];
    if (provider !== "email" && !token)
      return {
        status: "unknown",
        message: `${provider} readiness credentials are absent.`,
      };
    let url;
    const headers =
      provider === "discord" ? { authorization: `Bot ${token}` } : {};
    try {
      url = new URL(
        provider === "telegram"
          ? `https://api.telegram.org/bot${encodeURIComponent(token)}/getMe`
          : provider === "discord"
            ? "https://discord.com/api/v10/users/@me"
            : env.GAS_EMAIL_WEBHOOK_URL,
      );
      if (
        provider === "email" &&
        (url.protocol !== "https:" ||
          url.hostname !== "script.google.com" ||
          !/^\/macros\/s\/[^/]+\/exec$/.test(url.pathname) ||
          url.search ||
          url.hash ||
          url.username ||
          url.password)
      )
        throw new Error();
    } catch {
      return {
        status: "unknown",
        message: "Email gateway readiness URL is absent or invalid.",
      };
    }
    try {
      let response;
      for (let hop = 0; hop < 3; hop++) {
        response = await fetchImpl(url, {
          method: "GET",
          headers,
          redirect: "manual",
          signal: controller.signal,
        });
        if (response.status < 300 || response.status >= 400) break;
        await response.body?.cancel();
        if (provider !== "email" || !response.headers.get("location"))
          throw new Error();
        url = new URL(response.headers.get("location"), url);
        if (
          url.protocol !== "https:" ||
          !["script.google.com", "script.googleusercontent.com"].includes(
            url.hostname,
          ) ||
          url.username ||
          url.password
        )
          throw new Error();
      }
      if (response.status === 429) {
        await response.body?.cancel();
        return {
          status: "degraded",
          message: `${provider} readiness is rate limited.`,
        };
      }
      if (response.status >= 500) {
        await response.body?.cancel();
        return {
          status: "outage",
          message: `${provider} readiness returned a server error.`,
        };
      }
      if (!response.ok) {
        await response.body?.cancel();
        return {
          status: "unknown",
          denied: true,
          message: `${provider} collector readiness access was denied (HTTP ${response.status}); production credential parity is unverified.`,
        };
      }
      const reader = response.body?.getReader();
      if (!reader) throw new Error();
      let size = 0;
      const chunks = [];
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > 65536) throw new Error();
          chunks.push(value);
        }
      } finally {
        await reader.cancel().catch(() => {});
      }
      const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const valid =
        provider === "email"
          ? data.ok === true && data.service === "furries-ph-email-webhook"
          : provider === "telegram"
            ? data.ok === true && data.result?.is_bot === true
            : typeof data.id === "string" && data.bot === true;
      if (!valid) throw new Error();
      return {
        status: "operational",
        message:
          provider === "email"
            ? "Email gateway GET readiness passed; send authorization, quotas and inbox delivery are not tested."
            : `${provider} bot authentication passed; destination permissions and message delivery are not tested.`,
      };
    } catch {
      return {
        status: "unknown",
        message: `${provider} readiness could not be verified.`,
      };
    }
  }
  function withReadiness(name, samples, providers) {
    const unhealthy =
      providers.find((p) => p.status === "outage") ||
      providers.find((p) => p.status === "degraded");
    if (unhealthy)
      return result(
        unhealthy.status,
        `${unhealthy.message} ${totals(samples)}`,
      );
    if (providers.some((p) => p.denied))
      return gap(
        `${providers
          .filter((p) => p.denied)
          .map((p) => p.message)
          .join(" ")} ${totals(samples)}`,
      );
    return summarize(
      name,
      samples,
      providers.map((p) => p.message).join(" ") +
        " Recorded sends are not inbox delivery proof.",
      providers.every((p) => p.status === "operational"),
    );
  }
  try {
    if (target === "email") {
      const s = await sections();
      const samples = [
        summaryQueue(s.email_blast_messages),
        summaryQueue(s.planning_outbox, "email"),
      ];
      return withReadiness("Email dispatch", samples, [
        await readiness("email"),
      ]);
    }
    if (["linked-messaging", "discord", "telegram"].includes(target)) {
      const providers =
        target === "linked-messaging" ? ["discord", "telegram"] : [target];
      const s = await sections();
      const samples = providers.map((provider) =>
        summaryQueue(s.planning_outbox, provider),
      );
      return withReadiness(
        target === "linked-messaging"
          ? "Discord and Telegram dispatch"
          : `${target[0].toUpperCase()}${target.slice(1)} dispatch`,
        samples,
        await Promise.all(providers.map(readiness)),
      );
    }
    if (target === "sms") {
      const s = await sections();
      // Devices and SIMs are checked separately; readiness alone is never delivery proof.
      const [ready] = summaryCounts(s.sms_devices, ["ready"]);
      const [sims] = summaryCounts(s.sms_device_sims, ["ready"]);
      const sample = summaryQueue(s.sms_messages);
      if (!ready || !sims)
        return result(
          "degraded",
          `SMS readiness: ${ready} fresh permitted online devices, ${sims} fresh verified active SIMs. ${totals([sample])} No message was sent by this check.`,
        );
      return summarize(
        "SMS delivery",
        [sample],
        "Device readiness and recorded delivery receipts only; carrier reachability is not actively tested.",
      );
    }
    if (target === "jobs") {
      const s = await sections();
      const samples = [
        summaryQueue(s.workspace_asset_webhook_deliveries),
        summaryQueue(s.planning_outbox, "all"),
      ];
      return summarize(
        "Background dispatch",
        samples,
        "Evidence covers asset webhooks and planning outbox only; other scheduled jobs need separate telemetry.",
        false,
        true,
      );
    }
    if (target === "federation") {
      const sample = summaryQueue((await sections()).social_post_variants);
      return summarize(
        "Social publishing",
        [sample],
        "Evidence covers recorded provider publishing; federation inbox delivery is not tested.",
        false,
        true,
      );
    }
    if (target === "payments") {
      const s = await sections();
      const [registration] = summaryCounts(s.rego_payments, ["confirmed"]);
      const [shop] = summaryCounts(s.shop_payments, ["confirmed"]);
      // The platform has manual confirmation and reconciliation, not a configured
      // hosted payment-provider integration. Empty recent confirmations do not
      // make that internal workflow unavailable.
      return result(
        "operational",
        `Manual payment confirmation and reconciliation records are readable: ${registration} registrations, ${shop} shop payments confirmed in the last 15 minutes. No hosted external checkout provider is configured; that separate prelaunch capability is not inferred.`,
      );
    }
    const s = await sections();
    const [active, seen] = summaryCounts(s.lan_sessions, ["active", "seen"]);
    const [failed, projected] = summaryCounts(s.lan_operations, [
      "failed",
      "projected",
    ]);
    if (failed)
      return result(
        "degraded",
        "LAN synchronization recorded recent rejected, quarantined or conflicting operations; operator review is needed.",
      );
    if (active > seen)
      return result(
        "degraded",
        "An unexpired LAN session has no heartbeat in the last 15 minutes. Device connectivity needs review.",
      );
    if (seen && projected)
      return result(
        "operational",
        "Recent active LAN session heartbeats and successfully projected synchronization operations were observed. Local device functions are not exercised.",
      );
    if (!active)
      return result(
        "operational",
        `LAN telemetry is readable: 0 active unexpired sessions, ${projected} recent projected operations, ${failed} recent conflicts/rejections. No LAN session is currently active, so synchronization is idle and not being exercised.`,
      );
    return gap(
      `LAN telemetry: ${active} active unexpired sessions, ${seen} fresh heartbeats, ${projected} recent projected operations, ${failed} recent conflicts/rejections. An active session lacks the evidence needed to establish synchronization availability.`,
    );
  } catch (error) {
    return gap(
      error.message === "rate-limit"
        ? "Operational telemetry is rate limited by the database API."
        : "Operational telemetry is unavailable, denied, timed out or invalid.",
    );
  } finally {
    clearTimeout(timer);
  }
}
