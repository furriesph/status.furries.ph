// Checks whether the platform's behind-the-scenes work is healthy, such as email, Discord, Telegram, text messages, payments and offline event syncing.
// status.furries.ph uses the results to show whether each service is up. This check reads only counts, never private messages or payment details.

// Explains the rules: only counts are read, never message text, addresses, payment details or secret keys, and a quiet queue does not prove that messages arrive.
// Server-only, count-only telemetry. Never fetch message bodies, destinations,
// payment details, tokens, or LAN payloads. A quiet queue is not proof of delivery.
// Counts come from the shared per-run status summary (one database request).
// Brings in tools for reading the shared summary of counts, which is asked for once and used by several checks.
import {
  // Asks the database for that summary.
  createStatusSummaryLoader,
  // Picks plain counts out of it.
  summaryCounts,
  // Picks out how many tasks in a waiting line succeeded, failed or are late.
  summaryQueue,
// The three tools come from the neighbouring summary file.
} from "./status-summary.mjs";
// Lists the kinds of work this check can look at.
export const operationTargets = [
  // Emails sent by the platform.
  "email",
  // Discord and Telegram messages together.
  "linked-messaging",
  // Discord messages alone.
  "discord",
  // Telegram messages alone.
  "telegram",
  // Text messages.
  "sms",
  // Background jobs.
  "jobs",
  // Payment records.
  "payments",
  // Publishing to social networks.
  "federation",
  // Offline event systems that sync with the platform.
  "lan",
];
// Checks one service and reports whether it is working, struggling, down or unknown.
export async function probeOperations(
  // The service to check, as listed on the status site.
  service,
  // Optional settings, which tests can replace with pretend versions.
  {
    // The tool used for contacting other services.
    fetchImpl = fetch,
    // The private settings, such as keys.
    env = process.env,
    // The clock.
    now = () => new Date(),
    // The longest wait, ten seconds unless changed.
    timeoutMs = 10000,
    // A summary loader shared with other checks, if there is one.
    summary,
  // If no settings are given, uses the normal ones.
  } = {},
// Ends the list of settings and begins the steps of the check.
) {
  // Remembers the time of this check.
  const date = now();
  // Starts a stopwatch.
  const started = performance.now();
  // Explains that the reported time leaves out waiting for a request that another check already started, but counts how long that request itself took.
  // Latency = this probe's own work plus the shared summary request duration,
  // excluding time spent waiting on a request another probe already started.
  // Will hold the time spent waiting for the shared summary.
  let sharedWaitMs = 0;
  // Will hold how long the shared summary request took.
  let sharedElapsedMs = 0;
  // A helper that writes the result of a check in the form the status site needs.
  const result = (status, message, evidence = "direct") => ({
    // Says which service the result is about.
    serviceId: service.id,
    // Says how the service is doing.
    status,
    // Says when it was checked.
    checkedAt: date.toISOString(),
    // Works out how long the check took, in thousandths of a second.
    latencyMs: Math.max(
      // Never reports less than zero.
      0,
      // Takes the full time, removes the waiting and adds the shared request's own time.
      Math.round(performance.now() - started - sharedWaitMs + sharedElapsedMs),
    ),
    // Adds a sentence for people to read.
    message,
    // Says how strong the evidence is. Unless stated otherwise, it was observed directly.
    evidence,
  });
  // A helper for cases where the check cannot tell. It reports "unknown" and not a failure.
  const gap = (message) => result("unknown", message, "monitoring-gap");
  // Reads which kind of work to check.
  const target = service.check?.target;
  // Checks that it is one of the kinds listed above.
  if (!operationTargets.includes(target))
    // Reports that the check is set up wrongly if not.
    return gap("Operational telemetry target is invalid.");
  // Finds the secret key that lets this check read the database summary.
  const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  // Will hold the database's web address.
  let origin;
  // Tries to read that address from the settings.
  try {
    // Breaks the address into its parts.
    origin = new URL(env.SUPABASE_URL);
    // Rejects the address if any of the following is true.
    if (
      // It does not use a secure connection.
      origin.protocol !== "https:" ||
      // It contains a username.
      origin.username ||
      // It contains a password.
      origin.password ||
      // It contains extra search text.
      origin.search ||
      // It contains a page marker.
      origin.hash ||
      // It points to a particular page and not to the main address.
      !["", "/"].includes(origin.pathname) ||
      // It does not belong to Supabase, the company that hosts the database.
      !origin.hostname.endsWith(".supabase.co")
    )
      // Treats a rejected address as an error.
      throw new Error();
  // Handles a missing or rejected address.
  } catch {
    // Reports that the check cannot tell.
    return gap(
      // Explains that the database address needs to be set up.
      "Operational telemetry requires a configured hosted database origin.",
    );
  }
  // Reports the same kind of gap if the secret key is missing.
  if (!key) return gap("Operational telemetry credentials are not configured.");
  // Prepares a way to cancel requests that take too long.
  const controller = new AbortController();
  // Starts a countdown that cancels them when the time limit is reached.
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  // Chooses how to get the summary of counts.
  const loadSummary =
    // Uses the shared one if it was given.
    summary ??
    // Otherwise prepares its own.
    createStatusSummaryLoader({ fetchImpl, env, now: () => date, timeoutMs });
  // Explains that a failed request or a failed part of the summary is reported as "cannot tell".
  // A failed request or a failed section ({ ok: false, error: "schema" |
  // "busy" | "budget" | "server" }) throws; the catch below reports the same
  // monitoring gaps as the former count requests.
  // Gets the parts of the summary and records how long that took.
  async function sections() {
    // Notes when the waiting starts.
    const waitStarted = performance.now();
    // Waits for the summary.
    const loaded = await loadSummary();
    // Records how long this check waited.
    sharedWaitMs = performance.now() - waitStarted;
    // Records how long the request itself took.
    sharedElapsedMs = loaded.elapsedMs;
    // Checks whether the summary failed to load.
    if (!loaded.ok)
      // Stops with an error so the check reports a gap.
      throw new Error(
        // Keeps apart "asked too often" and every other failure.
        loaded.reason === "rate-limit" ? "rate-limit" : "unavailable",
      );
    // Hands back the parts of the summary, one for each kind of record.
    return loaded.data.sections;
  }
  // Writes a short sentence that adds up the counts of one or more waiting lines.
  function totals(samples) {
    // Says how many tasks succeeded, failed, or are late or stuck. Successes and failures cover the last 15 minutes.
    return `Last 15 min: ${samples.reduce((n, s) => n + s.successes, 0)} successful, ${samples.reduce((n, s) => n + s.failures, 0)} failed; ${samples.reduce((n, s) => n + s.overdue, 0)} overdue/stalled.`;
  }
  // Turns the counts into a final verdict. It takes a name, the counts, a note on their limits, and whether other evidence shows the service is ready or idle.
  function summarize(name, samples, caveat = "", ready = false, idleKnown = false) {
    // Puts the name, counts and note together.
    const summary = `${name}. ${totals(samples)} ${caveat}`.trim();
    // Checks for any failure or late task.
    if (samples.some((s) => s.failures || s.overdue))
      // Reports the service as struggling if there is one.
      return result("degraded", summary);
    // Checks for good evidence: the service is known to be ready, or every waiting line had a success.
    if (ready || samples.every((s) => s.successes > 0))
      // Reports it as working.
      return result("operational", summary);
    // Checks whether quiet waiting lines are normal for this service.
    if (idleKnown)
      // Starts the result for a quiet service.
      return result(
        // Reports it as working.
        "operational",
        // Adds that nothing is waiting, so real activity was not tested.
        `${summary} The monitored queues are currently idle and readable; active execution is not being exercised.`,
      );
    // Otherwise says there is not enough evidence to tell.
    return gap(`${summary} Current execution evidence is incomplete.`);
  }
  // Explains that the next part only asks Telegram and Discord who the bot is. It sends no messages and changes nothing.
  // Read-only provider identity/readiness endpoints. No sends, charges or OAuth changes.
  // https://core.telegram.org/bots/api#getme
  // https://docs.discord.com/developers/resources/user#get-current-user
  // Asks Telegram or Discord whether the Furries PH bot can still sign in.
  async function readiness(provider) {
    // Finds the bot's secret key.
    const token =
      // Uses the Telegram key for Telegram and the Discord key for Discord.
      env[provider === "telegram" ? "TELEGRAM_BOT_TOKEN" : "DISCORD_BOT_TOKEN"];
    // Checks whether the key is missing.
    if (!token)
      // Gives back an answer without contacting anyone.
      return {
        // Says the bot's state is unknown.
        status: "unknown",
        // Explains that it was not measured.
        message: `${provider} readiness is not measured.`,
      };
    // Tries to contact the provider.
    try {
      // Sends the question and waits for the answer.
      const response = await fetchImpl(
        // Picks the address for the right provider.
        provider === "telegram"
          // Telegram's address for asking about the bot.
          ? `https://api.telegram.org/bot${encodeURIComponent(token)}/getMe`
          // Discord's address for asking about the bot.
          : "https://discord.com/api/v10/users/@me",
        // Settings for the request.
        {
          // Only reads information.
          method: "GET",
          // Adds sign-in details where needed.
          headers:
            // Discord wants the bot's key sent alongside the request. Telegram already has it in the address.
            provider === "discord" ? { authorization: `Bot ${token}` } : {},
          // Does not follow the answer to a different address, which protects the key.
          redirect: "manual",
          // Cancels the request if time runs out.
          signal: controller.signal,
        },
      );
      // Checks whether the provider tried to send the request elsewhere.
      if (response.status >= 300 && response.status < 400) {
        // Throws away the rest of the answer.
        await response.body?.cancel();
        // Treats that as a failure.
        throw new Error();
      }
      // Checks whether the provider says it was asked too often.
      if (response.status === 429) {
        // Throws away the rest of the answer.
        await response.body?.cancel();
        // Gives back this finding.
        return {
          // Says the bot is struggling.
          status: "degraded",
          // Explains that the provider is limiting requests.
          message: `${provider} readiness is rate limited.`,
        };
      }
      // Checks whether the provider itself has a fault.
      if (response.status >= 500) {
        // Throws away the rest of the answer.
        await response.body?.cancel();
        // Gives back this finding.
        return {
          // Says that the service is down.
          status: "outage",
          // Explains that the provider returned a server error.
          message: `${provider} readiness returned a server error.`,
        };
      }
      // Checks for any other refusal, such as a rejected key.
      if (!response.ok) {
        // Throws away the rest of the answer.
        await response.body?.cancel();
        // Gives back this finding.
        return {
          // Says that the bot's state is unknown.
          status: "unknown",
          // Marks that the provider refused, which matters later when the verdict is made.
          denied: true,
          // Explains that the bot could not be verified.
          message: `${provider} readiness could not be verified.`,
        };
      }
      // Prepares to read the answer piece by piece.
      const reader = response.body?.getReader();
      // Treats an answer with no content as a failure.
      if (!reader) throw new Error();
      // Starts counting its size.
      let size = 0;
      // Starts an empty list of pieces.
      const chunks = [];
      // Reads the answer in a way that always closes it afterwards.
      try {
        // Keeps reading until told to stop.
        for (;;) {
          // Takes the next piece.
          const { done, value } = await reader.read();
          // Stops when there is nothing left.
          if (done) break;
          // Adds the piece to the size so far.
          size += value.byteLength;
          // Gives up if the answer is larger than 64 kilobytes, far more than expected.
          if (size > 65536) throw new Error();
          // Keeps the piece.
          chunks.push(value);
        }
      // Runs this whether or not the reading worked.
      } finally {
        // Closes the answer, ignoring any problem in doing so.
        await reader.cancel().catch(() => {});
      }
      // Joins the pieces and turns them into usable information.
      const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      // Checks that the answer really describes a bot.
      const valid =
        // Uses the rule for the right provider.
        provider === "telegram"
          // Telegram must say that all is well and that this account is a bot.
          ? data.ok === true && data.result?.is_bot === true
          // Discord must give an ID and say that this account is a bot.
          : typeof data.id === "string" && data.bot === true;
      // Treats any other answer as a failure.
      if (!valid) throw new Error();
      // Gives back a good result.
      return {
        // Says that the bot is working.
        status: "operational",
        // Explains that signing in worked, but that sending messages was not tested.
        message: `${provider} bot authentication passed; destination permissions and message delivery are not tested.`,
      };
    // Handles any failure above, including running out of time.
    } catch {
      // Gives back a cautious result.
      return {
        // Says that the bot's state is unknown.
        status: "unknown",
        // Explains that it could not be verified.
        message: `${provider} readiness could not be verified.`,
      };
    }
  }
  // Combines the bot check with the message counts to reach one verdict.
  function withReadiness(name, samples, providers) {
    // Looks for the worst problem first.
    const unhealthy =
      // A provider that is down comes first.
      providers.find((p) => p.status === "outage") ||
      // Then a provider that is struggling.
      providers.find((p) => p.status === "degraded");
    // Checks whether any problem was found.
    if (unhealthy)
      // Reports that problem.
      return result(
        // Uses the state of the provider with the problem.
        unhealthy.status,
        // Adds its explanation and the message counts.
        `${unhealthy.message} ${totals(samples)}`,
      );
    // Checks whether a provider refused the question.
    if (providers.some((p) => p.denied))
      // Reports that the check cannot tell.
      return gap(
        // Builds the explanation from the providers.
        `${providers
          // Takes only the ones that refused.
          .filter((p) => p.denied)
          // Takes their explanations.
          .map((p) => p.message)
          // Joins these and adds the message counts.
          .join(" ")} ${totals(samples)}`,
      );
    // With no such problem, judges by the message counts.
    return summarize(
      // Passes on the service's name.
      name,
      // Passes on the counts.
      samples,
      // Adds what each bot check found.
      providers.map((p) => p.message).join(" ") +
        // Adds a reminder that a sent message is not proof that someone received it.
        " Recorded sends are not inbox delivery proof.",
      // Counts the service as ready only if every bot check passed.
      providers.every((p) => p.status === "operational"),
    );
  }
  // Starts the actual check for the chosen kind of work.
  try {
    // Handles email.
    if (target === "email") {
      // Gets the summary of counts.
      const s = await sections();
      // Explains that these counts cover sign-in and account mail, payment plan notices, campaigns and reminders.
      // What the platform's own mail sender recorded: sign-in and account mail,
      // payment plan notices, campaigns and reminders.
      // Gathers the counts from each email waiting line.
      const samples = [
        // Sign-in and account emails.
        summaryQueue(s.auth_email_outbox),
        // Emails about instalment payment plans.
        summaryQueue(s.bnpl_email_outbox),
        // Bulk emails sent by organisers.
        summaryQueue(s.email_blast_messages),
        // Planning reminders sent by email.
        summaryQueue(s.planning_outbox, "email"),
      ];
      // Turns the counts into a verdict.
      return summarize(
        // Names it "Email dispatch".
        "Email dispatch",
        // Passes on the four sets of counts.
        samples,
        // Explains what is counted, what is not, and that a sent email is not proof of arrival.
        "Counts sign-in, payment plan, campaign and reminder mail that the mail provider accepted or refused. Other confirmations use the same sender without a counted record. Recorded sends are not inbox delivery proof.",
        // Counts email as ready if any of the lines had a recent success.
        samples.some((sample) => sample.successes > 0),
        // Treats a quiet period as normal.
        true,
      );
    }
    // Handles Discord, Telegram or both.
    if (["linked-messaging", "discord", "telegram"].includes(target)) {
      // Decides which providers to check.
      const providers =
        // Uses both for the combined service, or just the one named.
        target === "linked-messaging" ? ["discord", "telegram"] : [target];
      // Gets the summary of counts.
      const s = await sections();
      // Gathers counts for each provider.
      const samples = providers.map((provider) =>
        // Reads that provider's planning messages.
        summaryQueue(s.planning_outbox, provider),
      );
      // Combines the counts with the bot checks.
      return withReadiness(
        // Chooses the name to show.
        target === "linked-messaging"
          // The name for both together.
          ? "Discord and Telegram dispatch"
          // The name for one provider, starting with a capital letter.
          : `${target[0].toUpperCase()}${target.slice(1)} dispatch`,
        // Passes on the counts.
        samples,
        // Checks the bots at the same time and waits for all the answers.
        await Promise.all(providers.map(readiness)),
      );
    }
    // Handles text messages, which are sent through phones.
    if (target === "sms") {
      // Gets the summary of counts.
      const s = await sections();
      // Explains that phones and SIM cards are checked separately, and that being ready does not prove delivery.
      // Devices and SIMs are checked separately; readiness alone is never delivery proof.
      // Counts the phones that are ready to send.
      const [ready] = summaryCounts(s.sms_devices, ["ready"]);
      // Counts the SIM cards that are ready.
      const [sims] = summaryCounts(s.sms_device_sims, ["ready"]);
      // Reads the counts of text messages.
      const sample = summaryQueue(s.sms_messages);
      // Checks whether there is no ready phone or no ready SIM card.
      if (!ready || !sims)
        // Reports text messaging as struggling.
        return result(
          // Uses the "struggling" state.
          "degraded",
          // Says how many phones and SIM cards are ready, adds the message counts, and notes that no text was sent by this check.
          `SMS readiness: ${ready} fresh permitted online devices, ${sims} fresh verified active SIMs. ${totals([sample])} No message was sent by this check.`,
        );
      // Otherwise judges by the message counts.
      return summarize(
        // Names it "SMS delivery".
        "SMS delivery",
        // Passes on the counts.
        [sample],
        // Explains that the phone network itself is not tested.
        "Device readiness and recorded delivery receipts only; carrier reachability is not actively tested.",
      );
    }
    // Handles background jobs.
    if (target === "jobs") {
      // Gets the summary of counts.
      const s = await sections();
      // Gathers the counts from two waiting lines.
      const samples = [
        // Automatic notices about equipment sent to other systems.
        summaryQueue(s.workspace_asset_webhook_deliveries),
        // All planning messages, however they are sent.
        summaryQueue(s.planning_outbox, "all"),
      ];
      // Turns the counts into a verdict.
      return summarize(
        // Names it "Background dispatch".
        "Background dispatch",
        // Passes on the counts.
        samples,
        // Explains that other scheduled jobs are not covered.
        "Evidence covers asset webhooks and planning outbox only; other scheduled jobs need separate telemetry.",
        // Has no separate proof that the service is ready.
        false,
        // Treats a quiet period as normal.
        true,
      );
    }
    // Handles publishing to social networks.
    if (target === "federation") {
      // Gets the counts of posts sent out.
      const sample = summaryQueue((await sections()).social_post_variants);
      // Turns the counts into a verdict.
      return summarize(
        // Names it "Social publishing".
        "Social publishing",
        // Passes on the counts.
        [sample],
        // Explains that delivery to other connected social networks is not tested.
        "Evidence covers recorded provider publishing; federation inbox delivery is not tested.",
        // Has no separate proof that the service is ready.
        false,
        // Treats a quiet period as normal.
        true,
      );
    }
    // Handles payments.
    if (target === "payments") {
      // Gets the summary of counts.
      const s = await sections();
      // Explains that the check only confirms that records can be read, and that the number of payments is not made public.
      // Checked for readability only: how many payments arrive is not published.
      // Confirms that registration payment records can be read.
      summaryCounts(s.rego_payments, ["confirmed"]);
      // Confirms that shop payment records can be read.
      summaryCounts(s.shop_payments, ["confirmed"]);
      // Explains that having no recent payments does not mean that payments are broken.
      // Covers recorded confirmation and reconciliation, not hosted checkout.
      // Empty recent confirmations do not make that workflow unavailable.
      // Reports payments as working.
      return result(
        // Uses the "working" state.
        "operational",
        // Says that manually confirmed payments can be read, and that no outside online checkout is set up.
        `Manual payment confirmation and reconciliation records for registrations and shop orders are readable. No hosted external checkout provider is configured; that separate prelaunch capability is not inferred.`,
      );
    }
    // The only kind left is the offline event system, so gets the counts for that.
    const s = await sections();
    // Counts its open sessions, and those that made contact recently.
    const [active, seen] = summaryCounts(s.lan_sessions, ["active", "seen"]);
    // Counts the synced actions that failed and those that were applied.
    const [failed, projected] = summaryCounts(s.lan_operations, [
      // Names the count of failed actions.
      "failed",
      // Names the count of applied actions.
      "projected",
    ]);
    // Checks for any failed action.
    if (failed)
      // Reports a problem.
      return result(
        // Uses the "struggling" state.
        "degraded",
        // Explains that some offline changes were refused, set aside or clashed, and need someone to look at them.
        "LAN synchronization recorded recent rejected, quarantined or conflicting operations; operator review is needed.",
      );
    // Checks whether some open sessions have gone quiet.
    if (active > seen)
      // Reports a problem.
      return result(
        // Uses the "struggling" state.
        "degraded",
        // Explains that a device has not made contact for 15 minutes.
        "An unexpired LAN session has no heartbeat in the last 15 minutes. Device connectivity needs review.",
      );
    // Checks for both recent contact and applied changes.
    if (seen && projected)
      // Reports a good result.
      return result(
        // Uses the "working" state.
        "operational",
        // Explains that syncing was seen working, but that features on the devices themselves were not tested.
        "Recent active LAN session heartbeats and successfully projected synchronization operations were observed. Local device functions are not exercised.",
      );
    // Checks whether no event is running offline at present.
    if (!active)
      // Reports a good result.
      return result(
        // Uses the "working" state.
        "operational",
        // Explains that nothing is syncing because no session is open.
        `LAN telemetry is readable: 0 active unexpired sessions, ${projected} recent projected operations, ${failed} recent conflicts/rejections. No LAN session is currently active, so synchronization is idle and not being exercised.`,
      );
    // Otherwise reports that the check cannot tell.
    return gap(
      // Lists the counts and explains that an open session has not yet shown that syncing works.
      `LAN telemetry: ${active} active unexpired sessions, ${seen} fresh heartbeats, ${projected} recent projected operations, ${failed} recent conflicts/rejections. An active session lacks the evidence needed to establish synchronization availability.`,
    );
  // Handles any failure during the check.
  } catch (error) {
    // Reports that the check cannot tell, without calling the service down.
    return gap(
      // Checks whether the database was asked too often.
      error.message === "rate-limit"
        // Says so if that was the reason.
        ? "Operational telemetry is rate limited by the database API."
        // Otherwise says the information was unavailable, refused, too slow or not valid.
        : "Operational telemetry is unavailable, denied, timed out or invalid.",
    );
  // Runs this however the check ended.
  } finally {
    // Stops the countdown.
    clearTimeout(timer);
  }
}
