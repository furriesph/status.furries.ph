// Checks for the part of the status page that asks Cloudflare, the company that runs our servers' code, whether the Furries PH backend is healthy and within its daily limits.
// Developers run it; it is not part of the live site. It tests the monitoring code behind status.furries.ph with invented answers, so Cloudflare itself is never contacted.

// Brings in the tool that runs the checks.
import test from "node:test";
// Brings in the tool that compares what happened with what should have happened.
import assert from "node:assert/strict";
// Brings in the tool for reading files.
import fs from "node:fs";
// Brings in the monitoring code that is being tested.
import { probeCloudflare } from "../scripts/probes/cloudflare.mjs";
// Brings in the code that finds a developer's own Cloudflare sign-in.
import { resolveCloudflareLocalAuth } from "../scripts/cloudflare-local-auth.mjs";
// Brings in the code with which the status page reads the published sentences.
import { readUsageLevel, readZoneShares } from "../app/lib/usage-level.ts";
// Sets up invented settings for the checks.
const env = {
  // An invented access key. The word "private" makes it easy to spot if it leaks.
  CLOUDFLARE_API_TOKEN: "private-token",
  // An invented Cloudflare account name.
  CLOUDFLARE_ACCOUNT_ID: "private-account",
  // An invented name for the backend program (a Worker, which is code that runs on Cloudflare).
  CLOUDFLARE_WORKER_NAME: "private-worker",
};
// Fixes the time, so the results are the same on every run.
const now = () => new Date("2026-09-10T12:00:00Z");
// Describes the service being checked.
const service = {
  // Its identifier is "worker".
  id: "worker",
  // Says that it is checked by asking Cloudflare about the Worker.
  check: { kind: "cloudflare", target: "workers" },
};
// Makes one invented line of Cloudflare statistics, with the outcome, the number of calls, the errors and the computing time.
const row = (status = "success", requests = 100, errors = 0, cpuTimeUs = 50_000) => ({
  // The outcome of these calls, such as success.
  dimensions: { status },
  // The totals for these calls.
  sum: { requests, errors, subrequests: 200, cpuTimeUs },
});
// Wraps such lines in the form that Cloudflare uses for its answers.
const response = (rows) =>
  // Sends them as an ordinary data answer.
  Response.json({
    // Puts the lines where Cloudflare would put them.
    data: { viewer: { accounts: [{ workersInvocationsAdaptive: rows }] } },
    // Says that there were no errors.
    errors: null,
  });
// Makes an invented answer to questions about how many of each kind of resource the account has.
const inventoryResponse = (url) => {
  // Lists the invented amounts.
  const counts = new Map([
    // Six Workers, the programs on Cloudflare.
    ["workers/scripts", 6],
    // Ten Pages projects, which are websites.
    ["pages/projects", 10],
    // One key-value store, a simple store for small pieces of data.
    ["storage/kv/namespaces", 1],
    // One bucket, a place for files.
    ["r2/buckets", 1],
    // Four kinds of Durable Objects, small programs with their own memory.
    ["workers/durable_objects/namespaces", 4],
    // No Cloudflare databases.
    ["d1/database", 0],
    // No queues of waiting work.
    ["queues", 0],
  ]);
  // Finds which amount belongs to the address that was asked for.
  const entry = [...counts].find(([path]) => String(url).includes(path));
  // Fails the check if the monitoring code asks for an address nobody expected.
  assert.ok(entry, `unexpected account endpoint ${url}`);
  // Builds the answer.
  const body = {
    // Says that the request worked.
    success: true,
    // Gives as many empty items as there are resources.
    result: Array(entry[1]).fill({}),
    // Also states the total.
    result_info: { total_count: entry[1] },
  };
  // The answer about file buckets has a slightly different form.
  if (String(url).includes("r2/buckets"))
    // Puts those items one level deeper, as Cloudflare does.
    body.result = { buckets: Array(entry[1]).fill({}) };
  // Sends the answer.
  return Response.json(body);
};
// Checks that missing access details are reported openly, without contacting Cloudflare or giving anything private away.
test("Cloudflare missing credentials fails visibly without network or private details", async () => {
  // Runs the check of the service.
  const result = await probeCloudflare(service, {
    // Gives it no settings at all.
    env: {},
    // Uses the fixed time.
    now,
    // Fails if it tries to contact Cloudflare.
    fetchImpl: () => assert.fail(),
  });
  // The status must be "unknown", not "fine".
  assert.equal(result.status, "unknown");
  // The reason must be that the monitoring itself is incomplete.
  assert.equal(result.evidence, "monitoring-gap");
});
// Checks that normal running, program errors and running out of resources each get their own status.
test("Worker runtime success, exceptions and resource limits are distinguished", async () => {
  // Goes through three cases, each with the status and wording expected.
  for (const [rows, status, pattern] of [
    // Only successful calls count as working normally.
    [[row()], "operational", /no execution/],
    [
      // Some calls ended in a program error.
      [row(), row("scriptThrewException", 2, 2)],
      // That must be shown as "degraded", meaning partly working.
      "degraded",
      // The message must mention execution failures.
      /execution failures/,
    ],
    // If every call ran out of resources, it must be shown as an outage.
    [[row("exceededResources", 2, 2)], "outage", /resource-limit/],
  // Tries each of these three cases in turn.
  ]) {
    // Runs the check for this case.
    const result = await probeCloudflare(service, {
      // Uses the invented settings.
      env,
      // Uses the fixed time.
      now,
      // Answers with this case's statistics.
      fetchImpl: async () => response(rows),
    });
    // The status must be the expected one.
    assert.equal(result.status, status);
    // The message must contain the expected words.
    assert.match(result.message, pattern);
    // Nothing private may appear anywhere in the result.
    assert.doesNotMatch(JSON.stringify(result), /private-/);
    // A healthy result must not mention any numbers.
    if (status === "operational") assert.doesNotMatch(result.message, /\d/);
  }
});
// Checks that failures are published as a percentage and that the real number of calls stays unpublished.
test("Worker failures are published as a share, never with the number of calls", async () => {
  // Goes through four cases, each with the expected sentence.
  for (const [rows, published] of [
    // Three failures among about 4,000 calls must read "less than 1 percent".
    [[row("success", 3998), row("exceededResources", 3, 3)], "Worker resource-limit failures: less than 1 percent; execution failures: less than 1 percent of the calls"],
    // Forty calls out of memory and 960 program errors must read 1 percent and 25 percent.
    [[row("success", 3000), row("exceededMemory", 40, 40), row("scriptThrewException", 960, 960)], "Worker resource-limit failures: 1 percent; execution failures: 25 percent of the calls"],
    // Almost every call failing must read 99 percent, because one call still worked.
    [[row("success", 1), row("scriptThrewException", 3999, 3999)], "Worker execution failures: 99 percent of the calls"],
    // Only when every call failed may it say 100 percent.
    [[row("scriptThrewException", 4001, 4001)], "Worker execution failures: 100 percent of the calls"],
  // Tries each of these four cases in turn.
  ]) {
    // Runs the check and takes its message.
    const { message } = await probeCloudflare(service, {
      // Uses the invented settings.
      env,
      // Uses the fixed time.
      now,
      // Answers with this case's statistics.
      fetchImpl: async () => response(rows),
    });
    // The message must be exactly the expected sentence, including the 15 minute period.
    assert.equal(message, `${published} in the last 15 minutes (analytics estimates).`);
  }
});
// Checks that a missing, broken or refused answer is never shown as healthy.
test("Empty, partial, malformed, denied and rate-limited analytics cannot be healthy", async () => {
  // Goes through seven kinds of bad answer.
  for (const make of [
    // An answer with no statistics.
    () => response([]),
    // Statistics that count no calls at all.
    () => response([row("success", 0)]),
    // Statistics with parts missing.
    () => response([{ sum: { requests: 10 } }]),
    // An answer that reports an error.
    () =>
      // Sends it as an ordinary data answer.
      Response.json({
        // The error text contains the invented access key, to see whether it leaks.
        errors: [{ message: "private-token" }],
        // The answer contains no account data.
        data: { viewer: {} },
      }),
    // A refusal because access is not allowed.
    () => new Response("", { status: 403 }),
    // A refusal because too many questions were asked.
    () => new Response("", { status: 429 }),
    // An answer with 100 lines, which may have been cut short.
    () => response(Array(100).fill(row())),
  // Tries each of these bad answers in turn.
  ]) {
    // Runs the check for this bad answer.
    const result = await probeCloudflare(service, {
      // Uses the invented settings.
      env,
      // Uses the fixed time.
      now,
      // Gives the bad answer.
      fetchImpl: async () => make(),
    });
    // The status must be "unknown".
    assert.equal(result.status, "unknown");
    // The reason must be that the monitoring is incomplete.
    assert.equal(result.evidence, "monitoring-gap");
    // The access key must not appear in the result.
    assert.doesNotMatch(JSON.stringify(result), /private-token/);
  }
});
// Checks that daily calls are counted for the whole account, and that refused visitors on the website are noticed.
test("Request budget scope is account-wide and zone 429 detects throttling", async () => {
  // Will collect the questions sent to Cloudflare.
  const calls = [];
  // Runs the check of the limits.
  const result = await probeCloudflare(
    // Describes the check: the number of calls compared with the daily limit.
    { id: "limits", check: { kind: "cloudflare", target: "requests" } },
    // The settings for this run.
    {
      // Starts from the invented settings.
      env: {
        // Adds more settings.
        ...env,
        // Sets a daily limit of 100 calls.
        CLOUDFLARE_DAILY_REQUEST_LIMIT: "100",
        // Names the zone, which is Cloudflare's word for a website address it looks after.
        CLOUDFLARE_ZONE_ID: "zone",
      },
      // Uses the fixed time.
      now,
      // Answers in place of Cloudflare.
      fetchImpl: async (_, options) => {
        // Answers questions about the amount of resources.
        if (options.method === "GET") return inventoryResponse(_);
        // Reads the question that was sent.
        const body = JSON.parse(options.body);
        // Keeps it for the checks below.
        calls.push(body);
        // Sees whether the question is about the website or about the Worker.
        return body.query.includes("MonitorZone")
          // For the website, answers with invented visits.
          ? Response.json({
              // The data of the answer.
              data: {
                // The part about the person asking.
                viewer: {
                  // The websites in the answer.
                  zones: [
                    {
                      // The visits, grouped by how they were answered.
                      httpRequestsAdaptiveGroups: [
                        // Two visits were refused with code 429, "too many requests".
                        { count: 2, dimensions: { edgeResponseStatus: 429 } },
                        // Six visits went well, with code 200.
                        { count: 6, dimensions: { edgeResponseStatus: 200 } },
                      ],
                    },
                  ],
                },
              },
            })
          // For the Worker, says that 90 calls were made.
          : response([row("success", 90)]);
      },
    },
  );
  // With 90 of 100 calls used, the status must be "degraded".
  assert.equal(result.status, "degraded");
  // The message must say that the limit is getting close.
  assert.match(result.message, /approaching/);
  // It must mention code 429.
  assert.match(result.message, /429/);
  // It must describe today's use as "very high".
  assert.match(result.message, /Worker requests today: very high \(/);
  // It must not give the real numbers, 90 and 100.
  assert.doesNotMatch(result.message, /\b90\b|\b100\b/);
  // Two of eight visits refused must read 25 percent, with no server errors.
  assert.match(result.message, /25 percent HTTP 429, 0 percent HTTP 5xx/);
  // It must not mention computing time.
  assert.doesNotMatch(result.message, /CPU/);
  // The first question must not be limited to one Worker.
  assert.equal(calls[0].variables.script, undefined);
  // Its text must not mention a Worker's name either.
  assert.doesNotMatch(calls[0].query, /scriptName/);
});

// Checks that a developer's Cloudflare sign-in is read without opening a sign-in window and without reusing an old key.
test("Local auth asks Wrangler without an interactive login or an inherited token", async () => {
  // Asks for the sign-in details.
  const resolved = await resolveCloudflareLocalAuth({
    // Starts with an expired key and an account name.
    env: { CLOUDFLARE_API_TOKEN: "expired", CLOUDFLARE_ACCOUNT_ID: "scope" },
    // Stands in for Wrangler, Cloudflare's own command program.
    execFileImpl: async (_, args, options) => {
      // The command must be the one that prints the sign-in key.
      assert.deepEqual(args.slice(1), ["auth", "token", "--json"]);
      // It must run in the mode that never asks the user anything.
      assert.equal(options.env.CI, "true");
      // The old key must have been emptied first.
      assert.equal(options.env.CLOUDFLARE_API_TOKEN, "");
      // No extra window may open on Windows.
      assert.equal(options.windowsHide, true);
      // Gives back an invented result.
      return {
        // The result holds a new invented key.
        stdout: JSON.stringify({ type: "oauth", token: "fresh-private" }),
      };
    },
  });
  // The new key must be the one that is used.
  assert.equal(resolved.CLOUDFLARE_API_TOKEN, "fresh-private");
  // The account name must stay the same.
  assert.equal(resolved.CLOUDFLARE_ACCOUNT_ID, "scope");
});

// Checks that this way of signing in is refused on automatic build machines, and that error messages reveal nothing private.
test("Local auth rejects CI and sanitizes subprocess failures", async () => {
  // The next attempt must fail.
  await assert.rejects(
    // Asks for the sign-in details.
    resolveCloudflareLocalAuth({
      // Pretends to be on an automatic build machine.
      env: { CI: "true" },
      // Fails if the Cloudflare program is started at all.
      execFileImpl: () => assert.fail(),
    }),
    // The error must say that this is disabled there.
    /disabled in CI/,
  );
  // This attempt must fail too.
  await assert.rejects(
    // Asks for the sign-in details.
    resolveCloudflareLocalAuth({
      // Has no settings.
      env: {},
      // Stands in for the Cloudflare program.
      execFileImpl: () => {
        // Makes it fail with the invented key in its error text.
        throw Error("private-token");
      },
    }),
    // Looks at the error that comes out.
    (error) =>
      // The key must not be in the message.
      !error.message.includes("private-token") &&
      // The message must only say that the sign-in could not be read.
      error.message.includes("could not be read"),
  );
});
// Checks that daily use is still reported when no website was set up for monitoring.
test("Daily usage remains known when the optional zone sample is not configured", async () => {
  // Will collect the details of the questions sent.
  const windows = [];
  // Runs the check of the limits.
  const result = await probeCloudflare(
    // Describes the check: calls compared with the daily limit.
    { id: "limits", check: { kind: "cloudflare", target: "requests" } },
    // The settings for this run.
    {
      // Sets a daily limit of 10,000 calls and names no website.
      env: { ...env, CLOUDFLARE_DAILY_REQUEST_LIMIT: "10000" },
      // Uses the fixed time.
      now,
      // Answers in place of Cloudflare.
      fetchImpl: async (_, options) => {
        // Answers questions about the amount of resources.
        if (options.method === "GET") return inventoryResponse(_);
        // Takes the details out of the question.
        const { variables } = JSON.parse(options.body);
        // Keeps them for the check below.
        windows.push(variables);
        // Answers with 100 successful calls.
        return response([row()]);
      },
    },
  );
  // Only one question may have been sent, since there is no website to ask about.
  assert.equal(windows.length, 1);
  // The status must be "operational".
  assert.equal(result.status, "operational");
  // The result must count as measured directly.
  assert.equal(result.evidence, "direct");
  // The message must say that website monitoring is not set up.
  assert.match(result.message, /Zone response-code monitoring is not configured/);
  // Today's use must still be described as "normal".
  assert.match(result.message, /Cloudflare dashboard Worker requests today: normal \(/);
});
// Checks that use of a daily allowance is described in words, never as a number.
test("The use of a daily allowance is published as a level, never as a count", async () => {
  // Makes a helper that runs the check with a given number of calls and log events.
  const probe = (requests, events) =>
    // Runs the check of the limits.
    probeCloudflare(
      // Describes the check: calls compared with the daily limit.
      { id: "limits", check: { kind: "cloudflare", target: "requests" } },
      // The settings for this run.
      {
        // Adds two limits to the invented settings.
        env: {
          // Starts from the invented settings.
          ...env,
          // Allows 100,000 calls a day.
          CLOUDFLARE_DAILY_REQUEST_LIMIT: "100000",
          // Allows 200,000 log events a day.
          CLOUDFLARE_DAILY_OBSERVABILITY_LIMIT: "200000",
        },
        // Uses the fixed time.
        now,
        // Answers in place of Cloudflare.
        fetchImpl: async (url, options) => {
          // Answers questions about the amount of resources.
          if (options.method === "GET") return inventoryResponse(url);
          // Sees whether the question is about log events.
          if (String(url).includes("observability/telemetry/query"))
            // Answers with the given number of events.
            return Response.json({
              // Says that the request worked.
              success: true,
              // Puts the number where Cloudflare would put it.
              result: { calculations: [{ aggregates: [{ value: events }] }] },
            });
          // For other questions, answers with the given number of calls and a recognisable computing time.
          return response([row("success", requests, 0, 7_654_321)]);
        },
      },
    );
  // Goes through amounts around each boundary, with the expected level and status.
  for (const [requests, level, status] of [
    // One call is normal.
    [1, "normal", "operational"],
    // Just under 60 percent is still normal.
    [59_999, "normal", "operational"],
    // From 60 percent it is high, but the status stays fine.
    [60_000, "high", "operational"],
    // Just under 85 percent is still high.
    [84_999, "high", "operational"],
    // From 85 percent it is very high and the status becomes "degraded".
    [85_000, "very high", "degraded"],
    // Just under the limit is still very high.
    [99_999, "very high", "degraded"],
    // At the limit it says so.
    [100_000, "limit reached", "degraded"],
    // Above the limit it says the same.
    [123_456, "limit reached", "degraded"],
  // Tries each of these amounts in turn.
  ]) {
    // Runs the check with this amount and 11,662 log events.
    const { message, status: published } = await probe(requests, 11_662);
    // The status must be the expected one.
    assert.equal(published, status, `${requests}`);
    // The status page and the platform API read this sentence. Change all of them together.
    // The sentence must state the expected level.
    assert.match(message, new RegExp(`Cloudflare dashboard Worker requests today: ${level} \\(`));
    // The status page must be able to read that level from the sentence.
    assert.equal(readUsageLevel(message, "Worker requests"), level);
    // It must read the use of log events as normal.
    assert.equal(readUsageLevel(message, "Observability events"), "normal");
    // The number of calls must not appear in the message.
    if (requests > 1) assert.ok(!message.includes(String(requests)), message);
    // No other number may appear either: no events, limits, computing time or percentages.
    assert.doesNotMatch(message, /11662|100000|200000|7654|CPU|\d ?%/);
  }
  // Runs the check with 170,000 events, which is 85 percent of the limit.
  const events = await probe(1, 170_000);
  // The status must be "degraded".
  assert.equal(events.status, "degraded");
  // The level for log events must be "very high".
  assert.equal(readUsageLevel(events.message, "Observability events"), "very high");
  // The status page must not read a level from the old kind of sentence with numbers.
  assert.equal(readUsageLevel("Cloudflare dashboard Worker requests today: 61000 / 100000 (", "Worker requests"), null);
});
// Checks that the website's answers to visitors are published as percentages, never as numbers.
test("Zone responses are published as shares, never as a number of responses", async () => {
  // Makes a helper that runs the check with given numbers of answers.
  const probe = async (counts) => {
    // Runs the check and takes its message.
    const { message } = await probeCloudflare(
      // Describes the check: calls compared with the daily limit.
      { id: "limits", check: { kind: "cloudflare", target: "requests" } },
      // The settings for this run.
      {
        // Sets the daily limit and names the website.
        env: { ...env, CLOUDFLARE_DAILY_REQUEST_LIMIT: "100000", CLOUDFLARE_ZONE_ID: "zone" },
        // Uses the fixed time.
        now,
        // Answers in place of Cloudflare.
        fetchImpl: async (url, options) => {
          // Answers questions about the amount of resources.
          if (options.method === "GET") return inventoryResponse(url);
          // Sees whether the question is about the website.
          return JSON.parse(options.body).query.includes("MonitorZone")
            // If so, answers with the given numbers.
            ? Response.json({
                // The data of the answer.
                data: {
                  // The part about the person asking.
                  viewer: {
                    // The websites in the answer.
                    zones: [
                      {
                        // Turns each given number into one group of visits.
                        httpRequestsAdaptiveGroups: Object.entries(counts).map(
                          // Takes the result code and the number of visits.
                          ([status, count]) => ({
                            // Sets the number of visits.
                            count,
                            // Sets the result code they got.
                            dimensions: { edgeResponseStatus: Number(status) },
                          }),
                        ),
                      },
                    ],
                  },
                },
              })
            // Otherwise answers with 100 successful calls.
            : response([row()]);
        },
      },
    );
    // Gives back the message.
    return message;
  };
  // Tries 4,321 good answers, 7 refused visits and 135 server errors.
  const some = await probe({ 200: 4321, 429: 7, 503: 135 });
  // These must read as less than 1 percent and 3 percent.
  assert.match(some, /Last 15 minutes across the zone: less than 1 percent HTTP 429, 3 percent HTTP 5xx \(/);
  // None of the real numbers may appear.
  assert.doesNotMatch(some, /4321|4463|\b7\b|135|\d responses/);
  // The status page reads this sentence. Change both together.
  // The status page must read the same shares from the sentence.
  assert.deepEqual(readZoneShares(some), {
    // Refused visits show as "Less than 1%" and are drawn as 1 percent.
    throttled: { percent: 1, label: "Less than 1%" },
    // Server errors show as 3 percent.
    failed: { percent: 3, label: "3%" },
  });
  // Tries only good answers.
  const none = await probe({ 200: 4321 });
  // The number must not appear.
  assert.doesNotMatch(none, /4321/);
  // The status page must read no problems.
  assert.deepEqual(readZoneShares(none), {
    // Refused visits show as 0 percent.
    throttled: { percent: 0, label: "0%" },
    // Server errors show as 0 percent.
    failed: { percent: 0, label: "0%" },
  });
  // The status page must not read shares from the old kind of sentence with numbers.
  assert.equal(readZoneShares("Last 15 minutes across the zone: 4463 responses, 7 HTTP 429, 135 HTTP 5xx (analytics estimates)."), null);
});
// Checks that the saved status file in the project also shows levels and not numbers.
test("The snapshot in the repository shows levels, not counts", () => {
  // Reads the saved status file.
  const snapshot = fs.readFileSync(new URL("../public/status.json", import.meta.url), "utf8");
  // It must not contain numbers of calls, events or answers, or computing time.
  assert.doesNotMatch(snapshot, /(?:requests|events) today: \d|CPU time today|\d+ recent Worker invocations|\d+ responses|observed requests/);
  // It must not contain messages about access details.
  assert.doesNotMatch(snapshot, /access was denied|credential parity/);
});
// Checks that the use of log events is asked for the whole account with a limited question.
test("Observability event usage uses a bounded account telemetry query", async () => {
  // Runs the check of the limits.
  const result = await probeCloudflare(
    // Describes the check: calls compared with the daily limit.
    { id: "limits", check: { kind: "cloudflare", target: "requests" } },
    // The settings for this run.
    {
      // Adds three settings.
      env: {
        // Starts from the invented settings.
        ...env,
        // Allows 10,000 calls a day.
        CLOUDFLARE_DAILY_REQUEST_LIMIT: "10000",
        // Allows 200,000 log events a day.
        CLOUDFLARE_DAILY_OBSERVABILITY_LIMIT: "200000",
        // Names the website.
        CLOUDFLARE_ZONE_ID: "zone",
      },
      // Uses the fixed time.
      now,
      // Answers in place of Cloudflare.
      fetchImpl: async (url, options) => {
        // Answers questions about the amount of resources.
        if (options.method === "GET") return inventoryResponse(url);
        // Sees whether the question is about log events.
        if (String(url).includes("observability/telemetry/query"))
          // Answers that question.
          return Response.json({
            // Says that the request worked.
            success: true,
            // Reports 11,662 events.
            result: { calculations: [{ aggregates: [{ value: 11662 }] }] },
          });
        // Sees whether the question is about the website.
        return JSON.parse(options.body).query.includes("MonitorZone")
          // If so, answers with invented visits.
          ? Response.json({
              // The data of the answer.
              data: {
                // The part about the person asking.
                viewer: {
                  // The websites in the answer.
                  zones: [
                    {
                      // The visits, grouped by result.
                      httpRequestsAdaptiveGroups: [
                        // Twenty visits, all good.
                        { count: 20, dimensions: { edgeResponseStatus: 200 } },
                      ],
                    },
                  ],
                },
              },
            })
          // Otherwise answers with 100 successful calls.
          : response([row("success", 100)]);
      },
    },
  );
  // The status must be "operational".
  assert.equal(result.status, "operational");
  // The use of log events must be described as normal.
  assert.match(result.message, /Observability events today: normal \(/);
  // The message must say that this came from a live question to Cloudflare.
  assert.match(result.message, /live telemetry query/);
});

// Checks that limits only count as healthy when they were set and fresh website data is available.
test("Healthy quotas need configured budgets and recent valid zone data", async () => {
  // Runs the check of the limits.
  const result = await probeCloudflare(
    // Describes the check: calls compared with the daily limit.
    { id: "limits", check: { kind: "cloudflare", target: "requests" } },
    // The settings for this run.
    {
      // Adds two settings.
      env: {
        // Starts from the invented settings.
        ...env,
        // Allows 10,000 calls a day.
        CLOUDFLARE_DAILY_REQUEST_LIMIT: "10000",
        // Names the website.
        CLOUDFLARE_ZONE_ID: "zone",
      },
      // Uses the fixed time.
      now,
      // Answers in place of Cloudflare.
      fetchImpl: async (_, options) =>
        // Sees whether the question is about the amount of resources.
        options.method === "GET"
          // If so, answers with the invented amounts.
          ? inventoryResponse(_)
          // Otherwise sees whether it is about the website.
          : JSON.parse(options.body).query.includes("MonitorZone")
          // If so, answers with invented visits.
          ? Response.json({
              // The data of the answer.
              data: {
                // The part about the person asking.
                viewer: {
                  // The websites in the answer.
                  zones: [
                    {
                      // The visits, grouped by result.
                      httpRequestsAdaptiveGroups: [
                        // Twenty visits, all good.
                        { count: 20, dimensions: { edgeResponseStatus: 200 } },
                      ],
                    },
                  ],
                },
              },
            })
          // Otherwise answers with 100 successful calls.
          : response([row()]),
    },
  );
  // The final result should say the service is working normally.
  assert.equal(result.status, "operational");
});
// Check: when nobody has told the status page how much the account may use, it says so instead of guessing.
test("Unconfigured quotas remain explicitly unavailable instead of inferred", async () => {
  // Runs the Cloudflare health check with pretend answers. Cloudflare is the company that hosts the Furries PH services.
  const result = await probeCloudflare(
    // Asks for the check on usage limits, counting requests.
    { id: "limits", check: { kind: "cloudflare", target: "requests" } },
    // Gives it the pretend surroundings below.
    {
      // Uses the sample settings plus a sample website zone (Cloudflare's name for one website address).
      env: { ...env, CLOUDFLARE_ZONE_ID: "zone" },
      // Uses a fixed time, so the result is always the same.
      now,
      // Replaces the real connection to Cloudflare with pretend answers.
      fetchImpl: async (url, options) => {
        // When asked what the account contains, gives the sample inventory.
        if (options.method === "GET") return inventoryResponse(url);
        // Checks whether the question is about visits to the website.
        return JSON.parse(options.body).query.includes("MonitorZone")
          // If so, gives a pretend answer about website visits.
          ? Response.json({
              // The information inside that answer.
              data: {
                // What the account's owner is allowed to see.
                viewer: {
                  // The list of websites.
                  zones: [
                    // The one sample website.
                    {
                      // Its visits, grouped by how the server answered.
                      httpRequestsAdaptiveGroups: [
                        // Twenty visits, all answered successfully.
                        { count: 20, dimensions: { edgeResponseStatus: 200 } },
                      ],
                    },
                  ],
                },
              },
            })
          // For any other question, answers that 100 runs of the backend code succeeded.
          : response([row("success", 100)]);
      },
    },
  );
  // The result should say the service is working normally.
  assert.equal(result.status, "operational");
  // The message should say plainly that the account's limit has not been set up.
  assert.match(result.message, /account quota is not configured/);
  // The message should show no usage level for today's requests, because there is no limit to compare with.
  assert.match(result.message, /Cloudflare Worker requests today: no level;/);
  // The message should not claim that usage is below a warning level, because nothing was compared.
  assert.doesNotMatch(result.message, /below configured warning levels/);
});

// Check: the status page tells how many things the account runs, without making up limits it does not know.
test("Live account inventory is published without inventing product billing limits", async () => {
  // Runs the Cloudflare health check with pretend answers.
  const result = await probeCloudflare(
    // Asks for the check on usage limits, counting requests.
    { id: "limits", check: { kind: "cloudflare", target: "requests" } },
    // Gives it the pretend surroundings below.
    {
      // Uses the sample settings plus a sample website zone.
      env: { ...env, CLOUDFLARE_ZONE_ID: "zone" },
      // Uses a fixed time, so the result is always the same.
      now,
      // Replaces the real connection to Cloudflare with pretend answers.
      fetchImpl: async (url, options) => {
        // When asked what the account contains, gives the sample inventory.
        if (options.method === "GET") return inventoryResponse(url);
        // Checks whether the question is about visits to the website.
        return JSON.parse(options.body).query.includes("MonitorZone")
          // If so, gives a pretend answer about website visits.
          ? Response.json({
              // The information inside that answer.
              data: {
                // What the account's owner is allowed to see.
                viewer: {
                  // The list of websites.
                  zones: [
                    // The one sample website.
                    {
                      // Its visits, grouped by how the server answered.
                      httpRequestsAdaptiveGroups: [
                        // Twenty visits, all answered successfully.
                        { count: 20, dimensions: { edgeResponseStatus: 200 } },
                      ],
                    },
                  ],
                },
              },
            })
          // For any other question, answers that 100 runs of the backend code succeeded.
          : response([row("success", 100)]);
      },
    },
  );
  // The result should say the service is working normally.
  assert.equal(result.status, "operational");
  // The message should count each kind of thing in the account, such as backend programs, websites, file stores and databases, matching the sample inventory.
  assert.match(result.message, /6 Worker scripts, 10 Pages projects, 1 KV namespaces, 1 R2 buckets and 4 Durable Object namespaces; 0 D1 databases and 0 Queues/);
  // The message should mention that plain website files are free without a limit.
  assert.match(result.message, /static Pages assets are free and unlimited/);
  // The names of private things in the account should never appear in the result.
  assert.doesNotMatch(JSON.stringify(result), /private-/);
});
