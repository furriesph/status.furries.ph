// Checks developers run on the part of status.furries.ph that looks at behind-the-scenes work: email, text messages, payments, Discord, Telegram, background jobs and offline LAN events.
// It gives the checker pretend answers from the shared database and makes sure it reports "working", "degraded" or "unknown" honestly, without leaking private details. It is not part of the live site.

// Brings in the test runner, which names each check and reports pass or fail.
import test from "node:test";
// Brings in the tool that compares what happened with what should have happened, and fails the check if they differ.
import assert from "node:assert/strict";
// Brings in the code being checked:
import {
  // the piece that looks at one kind of behind-the-scenes work,
  probeOperations,
  // and the list of all the kinds it can look at.
  operationTargets,
} from "../scripts/probes/operations.mjs";
// Brings in the list of database tables that the status page may count.
import { PLATFORM_TABLES } from "../scripts/probes/platform-targets.mjs";
// Brings in helpers that build pretend database answers:
import {
  // the address where the database gives its summary,
  RPC_PATH,
  // a way to recognise a request for that summary,
  isSummaryRequest,
  // a pretend answer saying the database took too long,
  statementTimeout,
  // and a complete pretend summary, which each check can change.
  summaryBody,
} from "./summary-fixture.mjs";
// A fixed time, so that results are always the same.
const now = () => new Date("2026-09-10T00:00:00Z");
// Made-up settings in place of the real ones.
const env = {
  // A made-up database address.
  SUPABASE_URL: "https://example.supabase.co",
  // A made-up key.
  SUPABASE_SECRET_KEY: "sb_secret_test",
};
// One aggregate POST per probe run; never HEAD counts, row reads or bodies.
// Builds a pretend database that gives a summary, changed as each check needs, and checks every request made to it.
function fixture(patch) {
  // Keeps a list of the requests.
  const calls = [];
  // Hands back that list and the pretend connection.
  return {
    // The list of requests.
    calls,
    // Replaces the real connection to the database.
    fetchImpl: async (url, options) => {
      // The request should be the one allowed kind.
      assert.equal(options.method, "POST");
      // It should refuse to be sent on to a different address, so the key cannot travel elsewhere.
      assert.equal(options.redirect, "error");
      // It should go to the summary address only.
      assert.equal(new URL(url).pathname, RPC_PATH);
      // It should carry the key.
      assert.equal(options.headers.apikey, env.SUPABASE_SECRET_KEY);
      // It should not send the key in a second place.
      assert.equal(options.headers.authorization, undefined);
      // It should say that its content is in the usual data format.
      assert.equal(options.headers["content-type"], "application/json");
      // Writes down the request for later.
      calls.push({ url: new URL(url), body: JSON.parse(options.body) });
      // Answers with the pretend summary.
      return Response.json(summaryBody(patch));
    },
  };
}
// A shortcut that looks at one kind of work with the made-up settings.
const run = (target, options = {}) =>
  // Calls the code being checked.
  probeOperations(
    // Says which kind of work to look at.
    { id: target, check: { kind: "operations", target } },
    // Uses the fixed time and settings, unless a check gives others.
    { now, env, ...options },
  );
// Check: hearing nothing about a service counts as "unknown", unless an empty queue proves all is well. A queue is a list of work waiting to be done.
test("quiet telemetry remains unknown unless the read establishes an idle queue state", async () => {
  // Goes through every kind of work,
  for (const target of operationTargets.filter(
    // leaving out those whose empty queue or missing equipment does tell something.
    (t) => !["email", "sms", "payments", "jobs", "federation", "lan"].includes(t),
  // Runs the steps below for each kind that is left.
  )) {
    // Starts with a quiet pretend database.
    const f = fixture();
    // Looks at this kind of work.
    const result = await run(target, f);
    // It should be reported as unknown.
    assert.equal(result.status, "unknown", target);
    // The reason should be that the status page could not see enough, not that something failed.
    assert.equal(result.evidence, "monitoring-gap");
    // The database should have been asked only once.
    assert.equal(f.calls.length, 1);
  }
});
// Check: an empty queue, or no LAN event running, counts as working normally.
test("idle queues and inactive LAN sessions are known operational states", async () => {
  // Tries email, background jobs, federation (links with other social networks) and LAN events.
  for (const target of ["email", "jobs", "federation", "lan"]) {
    // Looks at each with a quiet database.
    const result = await run(target, fixture());
    // It should be reported as working.
    assert.equal(result.status, "operational", target);
    // The status page should say that it saw this directly.
    assert.equal(result.evidence, "direct", target);
    // The message should say that it is idle, or mention what is currently active.
    assert.match(result.message, /idle|currently active/i, target);
  }
});
// Check: email health comes from the platform's own records of sent mail.
test("email reports what the platform's own mail sender recorded", async () => {
  // Keeps a list of the places contacted.
  const requests = [];
  // Prepares a summary with some successful mail.
  const f = fixture((s) => {
    // Four account emails, such as sign-in messages, were sent.
    s.sections.auth_email_outbox.successes = 4;
    // One pay-in-parts (BNPL) email was sent.
    s.sections.bnpl_email_outbox.successes = 1;
    // One group email was sent.
    s.sections.email_blast_messages.successes = 1;
    // One planning email was sent.
    s.sections.planning_outbox.email.successes = 1;
  });
  // Looks at email.
  const result = await run("email", {
    // Adds the setting of an old mail service that is no longer used.
    env: { ...env, GAS_EMAIL_WEBHOOK_URL: "https://script.google.com/macros/s/retired/exec" },
    // Watches every connection made.
    fetchImpl: async (url, options) => {
      // Writes down which place was contacted.
      requests.push(new URL(url).hostname);
      // Passes the request on to the pretend database.
      return f.fetchImpl(url, options);
    },
  });
  // Email should be reported as working.
  assert.equal(result.status, "operational");
  // The message should add up all seven emails, with none failed or late.
  assert.match(result.message, /Last 15 min: 7 successful, 0 failed; 0 overdue\/stalled\./);
  // The message should say that this does not prove the mail reached anyone's inbox.
  assert.match(result.message, /not inbox delivery/);
  // Only the database should have been contacted, not the old mail service.
  assert.deepEqual(requests, [new URL(env.SUPABASE_URL).hostname]);
});
// Check: trouble in any one of the mail queues marks email as degraded.
test("refused or stuck mail in any queue degrades email", async () => {
  // Tries each kind of trouble in turn:
  for (const patch of [
    // an account email failed,
    (s) => void (s.sections.auth_email_outbox.failures = 1),
    // an account email is late,
    (s) => void (s.sections.auth_email_outbox.overdue = 1),
    // a pay-in-parts email failed,
    (s) => void (s.sections.bnpl_email_outbox.failures = 1),
    // a pay-in-parts email is stuck,
    (s) => void (s.sections.bnpl_email_outbox.stalled = 1),
    // a group email failed,
    (s) => void (s.sections.email_blast_messages.failures = 1),
    // and a planning email is late.
    (s) => void (s.sections.planning_outbox.email.overdue = 1),
  ])
    // Each one alone should mark email as degraded.
    assert.equal((await run("email", fixture(patch))).status, "degraded");
});
// Check: quiet mail queues are "idle", but a queue that cannot be seen is "unknown".
test("quiet mail queues are reported as idle, and a missing queue as a gap", async () => {
  // Looks at email with nothing waiting and nothing sent.
  const idle = await run("email", fixture());
  // It should be reported as working.
  assert.equal(idle.status, "operational");
  // The message should say that the queues are idle and can be read.
  assert.match(idle.message, /currently idle and readable/);
  // Looks at email again,
  const recent = await run(
    // still email,
    "email",
    // this time with one account email sent recently.
    fixture((s) => void (s.sections.auth_email_outbox.successes = 1)),
  );
  // It should be reported as working.
  assert.equal(recent.status, "operational");
  // The message should no longer say idle.
  assert.doesNotMatch(recent.message, /idle/);
  // Looks at email once more,
  const missing = await run(
    // still email,
    "email",
    // this time with the account email queue missing from the answer.
    fixture((s) => void delete s.sections.auth_email_outbox),
  );
  // It should be reported as unknown.
  assert.equal(missing.status, "unknown");
  // The reason should be that the status page could not see enough.
  assert.equal(missing.evidence, "monitoring-gap");
});
// Check: failed or late messages count even when others went out fine.
test("failure and overdue work overrides recent queue successes", async () => {
  // Tries each kind of trouble in turn:
  for (const patch of [
    // a Discord message failed,
    (s) => void (s.sections.planning_outbox.discord.failures = 1),
    // a Telegram message is late,
    (s) => void (s.sections.planning_outbox.telegram.overdue = 1),
    // and a Discord message is stuck.
    (s) => void (s.sections.planning_outbox.discord.stalled = 1),
  ])
    // Each should mark linked messaging, meaning Discord and Telegram together, as degraded.
    assert.equal((await run("linked-messaging", fixture(patch))).status, "degraded");
});
// Check: Discord is judged only on Discord messages, not on Telegram's trouble.
test("each provider reads its own outbox queue", async () => {
  // Looks at Discord,
  const result = await run(
    // with this pretend situation:
    "discord",
    // Changes the pretend summary.
    fixture((s) => {
      // Five Telegram messages failed,
      s.sections.planning_outbox.telegram.failures = 5;
      // so the overall count shows five failures too.
      s.sections.planning_outbox.all.failures = 5;
    }),
  );
  // Discord should not be marked as degraded.
  assert.notEqual(result.status, "degraded");
  // Its message should show no failures.
  assert.match(result.message, /0 failed/);
});
// Check: the status page asks about the same last 15 minutes that it tells visitors about.
test("the summary window is the same 15 minutes the counts used", async () => {
  // Starts with a quiet pretend database.
  const f = fixture();
  // Looks at email.
  await run("email", f);
  // The request should contain:
  assert.deepEqual(f.calls[0].body, {
    // a start 15 minutes before the fixed time,
    p_since: "2026-09-09T23:45:00.000Z",
    // the fixed time as the end,
    p_now: "2026-09-10T00:00:00.000Z",
    // and the full list of allowed tables.
    p_tables: [...PLATFORM_TABLES],
  });
});
// Check: late work and stuck work are added together in the message.
test("overdue and stalled work are reported together as before", async () => {
  // Looks at background jobs,
  const result = await run(
    // still background jobs,
    "jobs",
    // with this pretend situation:
    fixture((s) => {
      // two late tasks,
      s.sections.planning_outbox.all.overdue = 2;
      // and one stuck message to an outside service about files.
      s.sections.workspace_asset_webhook_deliveries.stalled = 1;
    }),
  );
  // Jobs should be marked as degraded.
  assert.equal(result.status, "degraded");
  // The message should show three late or stuck.
  assert.match(result.message, /0 successful, 0 failed; 3 overdue\/stalled\./);
});
// Check: with no phone ready to send text messages, SMS is degraded rather than unknown.
test("SMS missing live readiness is a measured degradation, not an unknown queue", async () => {
  // Looks at SMS with a quiet database.
  const result = await run("sms", fixture());
  // It should be marked as degraded.
  assert.equal(result.status, "degraded");
  // The message should say that no allowed phone is online.
  assert.match(result.message, /0 fresh permitted online/);
});
// Check: with a phone and SIM card ready, SMS reports how many messages were delivered.
test("SMS with a ready device and SIM reports its delivery receipts", async () => {
  // Looks at SMS,
  const result = await run(
    // still SMS,
    "sms",
    // with this pretend situation:
    fixture((s) => {
      // one phone is ready,
      s.sections.sms_devices.ready = 1;
      // two SIM cards are ready,
      s.sections.sms_device_sims.ready = 2;
      // and three messages were delivered.
      s.sections.sms_messages.successes = 3;
    }),
  );
  // SMS should be reported as working.
  assert.equal(result.status, "operational");
  // The message should show the three delivered messages.
  assert.match(result.message, /SMS delivery\. Last 15 min: 3 successful/);
});
// Check: if an offline event is running but its computer has gone quiet, that is degraded.
test("LAN missing heartbeat on an active unexpired session is degraded", async () => {
  // One LAN event is running, but it has not been heard from.
  const f = fixture((s) => void (s.sections.lan_sessions.active = 1));
  // LAN events should be marked as degraded.
  assert.equal((await run("lan", f)).status, "degraded");
});
// Check: failed updates from an offline event are degraded, while an event that reports in and passes on its updates is fine.
test("LAN conflicts are degraded and a seen, projecting session is operational", async () => {
  // Compares the result for a failed update.
  assert.equal(
    // One update from an offline event failed.
    (await run("lan", fixture((s) => void (s.sections.lan_operations.failed = 1))))
      // Takes only the status from the result.
      .status,
    // It should be degraded.
    "degraded",
  );
  // Now looks at a healthy event,
  const healthy = await run(
    // again for LAN events,
    "lan",
    // with this pretend situation:
    fixture((s) => {
      // one event is running and has been heard from,
      s.sections.lan_sessions = { ok: true, active: 1, seen: 1 };
      // and two of its updates were passed on.
      s.sections.lan_operations.projected = 2;
    }),
  );
  // It should be reported as working.
  assert.equal(healthy.status, "operational");
  // The message should mention that it reports in and that its updates arrived.
  assert.match(healthy.message, /heartbeats and successfully projected/);
});
// Check: payments that people confirm by hand count as working, even without an outside payment company.
test("manual payment reconciliation remains operational without an external checkout provider", async () => {
  // Looks at payments,
  const result = await run(
    // still payments,
    "payments",
    // with this pretend situation:
    fixture((s) => {
      // one registration payment was confirmed,
      s.sections.rego_payments.confirmed = 1;
      // and one shop payment was confirmed.
      s.sections.shop_payments.confirmed = 1;
    }),
  );
  // Payments should be reported as working.
  assert.equal(result.status, "operational");
  // The message should not reveal how many payments there were.
  assert.doesNotMatch(result.message, /\d+ (?:registrations|shop payments)/);
  // The message should say that no outside payment page is set up.
  assert.match(result.message, /No hosted external checkout provider is configured/);
});
// Check: if the database refuses, answers nonsense or misses a part, the result is "unknown" and shows nothing private.
test("missing credentials, denied, malformed and failed sections remain unknown and sanitized", async () => {
  // With no settings at all, email should be unknown.
  assert.equal((await run("email", { env: {} })).status, "unknown");
  // Tries each kind of bad answer in turn:
  for (const response of [
    // access refused,
    () => new Response(null, { status: 403 }),
    // address not found,
    () => new Response(null, { status: 404 }),
    // something that is not data at all,
    () => new Response("not json"),
    // an empty list instead of a summary,
    () => Response.json([]),
    // a summary in a version that is not known,
    () => Response.json(summaryBody((s) => void (s.version = 2))),
    // the next bad answer:
    () =>
      // a reply holding
      Response.json(
        // a count written as text instead of a number,
        summaryBody((s) => void (s.sections.email_blast_messages.successes = "1")),
      ),
    // the next bad answer:
    () =>
      // a reply holding
      Response.json(
        // a count below zero,
        summaryBody((s) => void (s.sections.email_blast_messages.failures = -1)),
      ),
    // the next bad answer:
    () =>
      // a reply holding
      Response.json(
        // a changed summary
        summaryBody((s) => {
          // whose planning part could not be read,
          s.sections.planning_outbox = { ok: false, error: "schema" };
        }),
      ),
    // and the last bad answer:
    () =>
      // a reply holding
      Response.json(
        // a changed summary
        summaryBody((s) => {
          // with the group email part missing.
          delete s.sections.email_blast_messages;
        }),
      ),
  // Runs the steps below for each bad answer.
  ]) {
    // Looks at email with that bad answer.
    const result = await run("email", { fetchImpl: async () => response() });
    // It should be reported as unknown.
    assert.equal(result.status, "unknown");
    // The reason should be that the status page could not see enough.
    assert.equal(result.evidence, "monitoring-gap");
    // The message should say that the information could not be read.
    assert.match(result.message, /unavailable, denied, timed out or invalid/);
    // Makes sure something does not appear:
    assert.doesNotMatch(
      // the whole result
      JSON.stringify(result),
      // should not contain the key or the database address.
      /sb_secret_test|example.supabase/,
    );
  }
});
// Check: a busy or slow database means "we could not look", never "the service failed".
test("lock waits, the database time budget and server errors are gaps, never failures", async () => {
  // Tries each kind of trouble in turn:
  for (const response of [
    // the first trouble:
    () =>
      // a reply holding
      Response.json(
        // a changed summary
        summaryBody((s) => {
          // where the planning part was busy,
          s.sections.planning_outbox = { ok: false, error: "busy" };
        }),
      ),
    // the next trouble:
    () =>
      // a reply holding
      Response.json(
        // a changed summary
        summaryBody((s) => {
          // where the part about messages to outside services
          s.sections.workspace_asset_webhook_deliveries = {
            // could not be read
            ok: false,
            // because the time allowed ran out,
            error: "budget",
          };
        }),
      ),
    // the next trouble:
    () =>
      // the next trouble:
      Response.json(
        // a reply holding
        summaryBody((s) => {
          // a changed summary
          s.sections.planning_outbox = { ok: false, error: "server" };
        // where the planning part had a server error,
        }),
      ),
    // the database stopping because the request took too long,
    statementTimeout,
    // and the database being unavailable, with a private text in its answer.
    () => new Response("PRIVATE", { status: 503 }),
  // Runs the steps below for each trouble.
  ]) {
    // Looks at background jobs with that trouble.
    const result = await run("jobs", { fetchImpl: async () => response() });
    // They should be reported as unknown.
    assert.equal(result.status, "unknown");
    // The reason should be that the status page could not see enough.
    assert.equal(result.evidence, "monitoring-gap");
    // The message should say that the information could not be read.
    assert.match(result.message, /unavailable, denied, timed out or invalid/);
    // The result should show neither the private text nor the database's internal error number.
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE|57014/);
  }
});
// Check: if the database says it was asked too often, the message says so.
test("a rate-limited summary is reported as database API rate limiting", async () => {
  // Looks at background jobs,
  const result = await run("jobs", {
    // with an answer that means "too many requests".
    fetchImpl: async () => new Response(null, { status: 429 }),
  });
  // They should be reported as unknown.
  assert.equal(result.status, "unknown");
  // The message should mention the limit.
  assert.match(result.message, /rate limited by the database API/);
});
// Check: when a summary was already fetched for another check, it is used again, and the time it took still counts.
test("a shared summary is used without another request and its duration counts toward latency", async () => {
  // Counts how often the shared summary is used.
  let calls = 0;
  // A summary shared between checks.
  const shared = async () => {
    // Adds one to the count.
    calls++;
    // Gives a good summary that took a quarter of a second to fetch.
    return { ok: true, data: summaryBody(), elapsedMs: 250 };
  };
  // Looks at background jobs,
  const result = await run("jobs", {
    // with the shared summary,
    summary: shared,
    // and fails the check if anything else is requested.
    fetchImpl: async () => assert.fail("unexpected request"),
  });
  // The shared summary should be used once.
  assert.equal(calls, 1);
  // Jobs should be reported as working.
  assert.equal(result.status, "operational");
  // The reported time should include that quarter second, but stay under one second.
  assert.ok(result.latencyMs >= 250 && result.latencyMs < 1000, String(result.latencyMs));
});
// Check: waiting for another check's request does not make this one look slow.
test("time spent waiting on another probe's shared request is not counted twice", async () => {
  // Looks at federation, the links with other social networks,
  const result = await run("federation", {
    // with a shared summary
    summary: async () => {
      // that arrives after a short wait,
      await new Promise((r) => setTimeout(r, 60));
      // although fetching it took only 5 thousandths of a second.
      return { ok: true, data: summaryBody(), elapsedMs: 5 };
    },
  });
  // The reported time should leave out that wait.
  assert.ok(result.latencyMs < 50, String(result.latencyMs));
});

// Check: when no messages are waiting, the status page may ask Discord and Telegram whether the bots (automatic accounts) are recognised, without sending anything.
test("idle queues can use read-only bot identity readiness without sending", async () => {
  // Keeps a list of the kinds of request made.
  const calls = [];
  // Looks at Discord and Telegram together,
  const result = await run("linked-messaging", {
    // with these settings:
    env: {
      // the usual made-up ones,
      ...env,
      // a made-up Telegram bot key,
      TELEGRAM_BOT_TOKEN: "secret-telegram",
      // and a made-up Discord bot key.
      DISCORD_BOT_TOKEN: "secret-discord",
    },
    // Watches every connection made.
    fetchImpl: async (url, options) => {
      // Writes down the kind of request.
      calls.push(options.method);
      // Answers the database request with a quiet summary.
      if (isSummaryRequest(url, options)) return Response.json(summaryBody());
      // Any other request should only read, never send.
      assert.equal(options.method, "GET");
      // Picks the pretend answer for the service asked:
      const body = String(url).includes("telegram.org")
        // Telegram recognises its bot,
        ? { ok: true, result: { is_bot: true, id: 123 } }
        // and Discord recognises its bot.
        : { id: "private-bot-id", bot: true };
      // Sends that answer.
      return Response.json(body);
    },
  });
  // Messaging should be reported as working.
  assert.equal(result.status, "operational");
  // Exactly two such questions should be asked, one to each service.
  assert.equal(calls.filter((method) => method === "GET").length, 2);
  // Makes sure something does not appear:
  assert.doesNotMatch(
    // the whole result
    JSON.stringify(result),
    // should not contain the bot keys or the bot's ID.
    /secret-telegram|secret-discord|private-bot-id/,
  );
  // The message should say that actually delivering a message was not tested.
  assert.match(result.message, /not tested/);
});
// Check: Discord and Telegram each get their own result.
test("Discord and Telegram readiness are reported independently", async () => {
  // Tries two situations:
  for (const [target, body, expected] of [
    // Discord recognises its bot, so it is working,
    ["discord", { id: "private-bot-id", bot: true }, "operational"],
    // and Telegram refuses, so it is unknown.
    ["telegram", null, "unknown"],
  // Runs the steps below for both situations.
  ]) {
    // Looks at that service,
    const result = await run(target, {
      // with these settings:
      env: {
        // the usual made-up ones,
        ...env,
        // a made-up Discord bot key,
        DISCORD_BOT_TOKEN: "secret-discord",
        // and a made-up Telegram bot key.
        TELEGRAM_BOT_TOKEN: "secret-telegram",
      },
      // Replaces the real connections.
      fetchImpl: async (url, options) => {
        // Answers the database request with a quiet summary.
        if (isSummaryRequest(url, options)) return Response.json(summaryBody());
        // Answers the bot question as this situation says, or refuses it.
        return body ? Response.json(body) : new Response(null, { status: 401 });
      },
    });
    // The result should be the expected one.
    assert.equal(result.status, expected);
    // The result should not contain any key or bot ID.
    assert.doesNotMatch(JSON.stringify(result), /secret|private-bot-id/);
  }
});
// Check: if Discord and Telegram say they are asked too often, that is degraded even when no messages are waiting.
test("provider readiness rate limit remains degraded even when queues are idle", async () => {
  // Looks at Discord and Telegram together,
  const result = await run("linked-messaging", {
    // with made-up bot keys.
    env: { ...env, TELEGRAM_BOT_TOKEN: "secret", DISCORD_BOT_TOKEN: "secret" },
    // Replaces the real connections:
    fetchImpl: async (url, options) =>
      // if the request is for the database summary,
      isSummaryRequest(url, options)
        // gives a quiet summary,
        ? Response.json(summaryBody())
        // otherwise answers "too many requests".
        : new Response(null, { status: 429 }),
  });
  // Messaging should be marked as degraded.
  assert.equal(result.status, "degraded");
});
// Check: the bots are only asked about after the database has answered properly.
test("readiness is only checked after the queue counts succeed", async () => {
  // Keeps a list of the kinds of request made.
  const calls = [];
  // Looks at Telegram,
  const result = await run("telegram", {
    // with a made-up bot key.
    env: { ...env, TELEGRAM_BOT_TOKEN: "secret" },
    // Replaces the real connections.
    fetchImpl: async (url, options) => {
      // Writes down the kind of request.
      calls.push(options.method);
      // Refuses every request.
      return new Response(null, { status: 403 });
    },
  });
  // Telegram should be reported as unknown.
  assert.equal(result.status, "unknown");
  // Only the database should have been asked.
  assert.deepEqual(calls, ["POST"]);
});

// Check: if Discord or Telegram refuses the status page's key, the result is unknown, even when messages went out fine.
test("denied collector credentials remain unknown despite successful receipt history", async () => {
  // Tries the two kinds of refusal: "not signed in" and "not allowed".
  for (const status of [401, 403]) {
    // Looks at Discord and Telegram together,
    const result = await run("linked-messaging", {
      // with these settings:
      env: {
        // the usual made-up ones,
        ...env,
        // a made-up Telegram bot key,
        TELEGRAM_BOT_TOKEN: "secret",
        // and a made-up Discord bot key.
        DISCORD_BOT_TOKEN: "secret",
      },
      // Replaces the real connections.
      fetchImpl: async (url, options) => {
        // Refuses the questions about the bots.
        if (options.method === "GET") return new Response(null, { status });
        // Answers the database request with
        return Response.json(
          // a changed summary
          summaryBody((s) => {
            // where two Discord messages
            s.sections.planning_outbox.discord.successes = 2;
            // and two Telegram messages went out.
            s.sections.planning_outbox.telegram.successes = 2;
          }),
        );
      },
    });
    // Messaging should be reported as unknown.
    assert.equal(result.status, "unknown");
    // The reason should be that the status page could not see enough.
    assert.equal(result.evidence, "monitoring-gap");
    // The message should say that neither bot could be checked.
    assert.match(result.message, /discord readiness could not be verified\. telegram readiness could not be verified\./);
    // The public page never says why the collector could not look.
    // The message should not reveal the reason, such as a refused key.
    assert.doesNotMatch(result.message, /denied|credential|HTTP \d/);
    // The message should still count the four messages that went out.
    assert.match(result.message, /4 successful/);
  }
});
