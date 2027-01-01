// Tests that developers run on the part of the status page that checks whether Furries PH's services can still read their data.
// They use pretend answers instead of the real database and partners-api, so no live system or private data is touched. They are not part of the live site.

// Brings in the tool that runs the tests.
import test from "node:test";
// Brings in the tool that fails a test when something is not as expected.
import assert from "node:assert/strict";
// Brings in the two pieces being tested.
import {
  // The list of platform areas that can be checked, such as assets, surveys and staff records.
  PLATFORM_TARGETS,
  // The check itself.
  probePlatform,
} from "../scripts/probes/platform.mjs";
// Brings in the list of database tables that the check looks at.
import { PLATFORM_TABLES } from "../scripts/probes/platform-targets.mjs";
// Brings in helpers that make pretend database answers.
import { RPC_PATH, statementTimeout, summaryBody } from "./summary-fixture.mjs";
// Pretend settings used by all the tests.
const env = {
  // A made-up database address.
  SUPABASE_URL: "https://example.supabase.co",
  // A made-up key that contains the word "PRIVATE", so a leak would be easy to spot.
  SUPABASE_SECRET_KEY: "sb_secret_PRIVATE",
};
// A helper that makes a pretend service for one area of the platform.
const service = (target) => ({
  // Uses the area's name as the service's reference.
  id: target,
  // Says that it needs the platform data check.
  check: { kind: "platform", target },
});
// The wording expected when the check could not get a trustworthy answer.
const UNVERIFIED =
  // That wording: the request failed, took too long or returned bad data.
  /could not be verified; request failed, timed out, or returned invalid data/;
// Tests that every area is checked with the right requests and states clearly what was not tested.
test("all platform domains perform reviewed bounded data reads with explicit scope", async () => {
  // Goes through every area.
  for (const [target, config] of Object.entries(PLATFORM_TARGETS)) {
    // Counts the requests made.
    let count = 0;
    // Runs the check for this area.
    const result = await probePlatform(service(target), {
      // Uses the pretend settings.
      env,
      // Answers the check's requests here instead of sending them over the internet.
      fetchImpl: async (url, init) => {
        // Counts this request.
        count++;
        // Checks that the request refuses to be sent on to another address.
        assert.equal(init.redirect, "error");
        // Handles a request to the pretend database.
        if (url.hostname === "example.supabase.co") {
          // Checks that it is sent as a request with details attached.
          assert.equal(init.method, "POST");
          // Checks that it asks for the agreed summary and nothing else.
          assert.equal(url.pathname, RPC_PATH);
          // Checks that nothing extra is in the address.
          assert.equal(url.search, "");
          // Checks that it carries the database key.
          assert.equal(init.headers.apikey, env.SUPABASE_SECRET_KEY);
          // Reads the details of the request.
          const body = JSON.parse(init.body);
          // Checks that it asks about exactly the agreed tables.
          assert.deepEqual(body.p_tables, [...PLATFORM_TABLES]);
          // Goes through the tables this area needs.
          for (const table of config.tables)
            // Checks that each one is included.
            assert.ok(body.p_tables.includes(table), table);
          // Sends back a pretend answer.
          return Response.json(
            // The answer says all is well, but also holds a private-looking value that must not leak.
            summaryBody((s) => void (s.private = "PRIVATE-ROW")),
          );
        }
        // Any other request must be a simple request to read something.
        assert.equal(init.method, "GET");
        // It must go to partners-api's public address.
        assert.equal(url.hostname, "api.furries.ph");
        // It must not carry the database key.
        assert.equal(init.headers.apikey, undefined);
        // It must not carry any other sign-in details.
        assert.equal(init.headers.authorization, undefined);
        // Answers with an empty list in the form this area expects.
        return Response.json(config.listKey ? { [config.listKey]: [] } : []);
      },
    });
    // Checks that one request was made, plus one more if the area has a public list to check.
    assert.equal(count, 1 + Number(Boolean(config.publicPath)));
    // Checks that the area is reported as working.
    assert.equal(result.status, "operational");
    // Checks that the message admits what was not tested.
    assert.match(result.message, /not exercised/);
    // Checks that nothing private appears in the result.
    assert.ok(!JSON.stringify(result).includes("PRIVATE"));
  }
});
// Tests that a missing answer is reported as unknown, while errors and too many requests are reported as problems.
test("no evidence stays unknown; remote failures and throttling stay explicit", async () => {
  // Goes through several kinds of failure and what each should become.
  for (const [status, expected] of [
    // Access refused becomes unknown.
    [401, "unknown"],
    // Not found becomes unknown.
    [404, "unknown"],
    // Being sent to another address becomes unknown.
    [302, "unknown"],
    // Too many requests becomes degraded, meaning reduced service.
    [429, "degraded"],
    // A server that is not available becomes an outage.
    [503, "outage"],
  // Tries each of these failures in turn.
  ]) {
    // Runs the check for the assets area.
    const result = await probePlatform(service("assets"), {
      // Uses the pretend settings.
      env,
      // Gives the failing answer, with private-looking text inside.
      fetchImpl: async () => new Response("PRIVATE", { status }),
    });
    // Checks that the status is the expected one.
    assert.equal(result.status, expected);
    // Checks that the private text is not in the result.
    assert.ok(!JSON.stringify(result).includes("PRIVATE"));
  }
  // Checks what happens when the settings are missing.
  assert.equal(
    // Runs the check without any settings.
    (await probePlatform(service("assets"), { env: {} })).status,
    // The status must then be unknown.
    "unknown",
  );
  // Checks what happens with a strange area name.
  assert.equal(
    // Uses a name that has a special meaning inside the programming language.
    (await probePlatform(service("__proto__"), { env })).status,
    // It must be unknown too, not mistaken for a real area.
    "unknown",
  );
});
// Tests that a summary stopped by the database for taking too long counts as missing information, not as an outage.
test("a summary cancelled by the database statement timeout is a monitoring gap, not an outage", async () => {
  // Runs the check for the admin area.
  const result = await probePlatform(service("admin"), {
    // Uses the pretend settings.
    env,
    // Answers as a database does when a request takes too long.
    fetchImpl: async () => statementTimeout(),
  });
  // Checks that the status is unknown.
  assert.equal(result.status, "unknown");
  // Checks that it is marked as a gap in the monitoring.
  assert.equal(result.evidence, "monitoring-gap");
  // Checks that the message says the check could not be completed.
  assert.match(result.message, UNVERIFIED);
  // Checks that the database's own error details are not shown.
  assert.doesNotMatch(JSON.stringify(result), /57014|statement timeout/);
});
// Tests that each kind of failed table check leads to the right status and message.
test("a failed table read maps to the same result as the former table read", async () => {
  // Goes through each kind of failure.
  for (const [read, expected, message] of [
    // A table that is missing or set up differently becomes unknown, with a request to review the set-up.
    [{ ok: false, error: "schema" }, "unknown", /monitoring configuration or schema needs review/],
    // A database error becomes an outage.
    [{ ok: false, error: "server" }, "outage", /returned a server error/],
    // A busy table becomes unknown.
    [{ ok: false, error: "busy" }, "unknown", UNVERIFIED],
    // A check that ran out of its allowed time becomes unknown.
    [{ ok: false, error: "budget" }, "unknown", UNVERIFIED],
    // A kind of failure nobody has seen before becomes unknown, with a note that the answer was unexpected.
    [{ ok: false, error: "something-new" }, "unknown", /unexpected response/],
  // Tries each kind of failure in turn.
  ]) {
    // Runs the check for the staff area.
    const result = await probePlatform(service("hr"), {
      // Uses the pretend settings.
      env,
      // Answers the check's request.
      fetchImpl: async () =>
        // Sends back a pretend summary.
        Response.json(
          // Makes only the staff roster table fail in the chosen way.
          summaryBody((s) => void (s.tables.event_hr_roster_entries = read)),
        ),
    });
    // Checks that the status is the expected one.
    assert.equal(result.status, expected, read.error);
    // Checks that the message is the expected one.
    assert.match(result.message, message, read.error);
    // Checks that unknown results are marked as gaps in the monitoring.
    if (expected === "unknown") assert.equal(result.evidence, "monitoring-gap");
  }
});
// Tests that the check stops at the first table that fails.
test("table reads stop at the first failure in the former order", async () => {
  // Runs the check for the staff area.
  const result = await probePlatform(service("hr"), {
    // Uses the pretend settings.
    env,
    // Answers the check's request.
    fetchImpl: async () =>
      // Sends back a pretend summary.
      Response.json(
        // Changes two tables in it.
        summaryBody((s) => {
          // The first table is missing or set up differently.
          s.tables.event_hr_departments = { ok: false, error: "schema" };
          // The second one has a database error, which would be an outage on its own.
          s.tables.event_hr_roster_entries = { ok: false, error: "server" };
        }),
      ),
  });
  // Checks that the first failure decides the status.
  assert.equal(result.status, "unknown");
  // Checks that the message is about the first failure too.
  assert.match(result.message, /schema needs review/);
});
// Tests that one service's problem is not blamed on another.
test("a failure on another service's table does not affect this service", async () => {
  // Runs the check for the admin area.
  const result = await probePlatform(service("admin"), {
    // Uses the pretend settings.
    env,
    // Answers the check's request.
    fetchImpl: async () =>
      // Sends back a pretend summary.
      Response.json(
        // Changes parts that the admin area does not use.
        summaryBody((s) => {
          // Makes a staff table fail.
          s.tables.event_hr_roster_entries = { ok: false, error: "server" };
          // Makes the check of waiting planning messages run out of time.
          s.sections.planning_outbox = { ok: false, error: "budget" };
        }),
      ),
  });
  // Checks that the admin area is still reported as working.
  assert.equal(result.status, "operational");
});
// Tests that the public list from partners-api is also checked once the tables are fine.
test("public discovery is still checked after the table reads", async () => {
  // Goes through failures of that public list.
  for (const [status, expected] of [
    // Not available becomes an outage.
    [503, "outage"],
    // Too many requests becomes degraded.
    [429, "degraded"],
    // Not found becomes unknown.
    [404, "unknown"],
  // Tries each of these public list failures in turn.
  ]) {
    // Runs the check for the surveys area.
    const result = await probePlatform(service("surveys"), {
      // Uses the pretend settings.
      env,
      // Answers each request depending on where it goes.
      fetchImpl: async (url) =>
        // Checks whether the request is for partners-api.
        url.hostname === "api.furries.ph"
          // If so, gives the failing answer.
          ? new Response("PRIVATE", { status })
          // If it is for the database, answers that all is well.
          : Response.json(summaryBody()),
    });
    // Checks that the status is the expected one.
    assert.equal(result.status, expected);
    // Checks that nothing private appears in the result.
    assert.ok(!JSON.stringify(result).includes("PRIVATE"));
  }
  // Will record where requests were sent.
  const skipped = [];
  // Runs the surveys check again, this time with a broken table.
  const failedTable = await probePlatform(service("surveys"), {
    // Uses the pretend settings.
    env,
    // Answers the check's requests.
    fetchImpl: async (url) => {
      // Records where the request was sent.
      skipped.push(url.hostname);
      // Sends back a pretend summary.
      return Response.json(
        // Makes the surveys table missing or set up differently.
        summaryBody((s) => void (s.tables.surveys = { ok: false, error: "schema" })),
      );
    },
  });
  // Checks that the status is unknown.
  assert.equal(failedTable.status, "unknown");
  // Checks that only the database was asked; the public list is skipped once a table has failed.
  assert.deepEqual(skipped, ["example.supabase.co"]);
});
// Tests that broken or far too large answers never count as working.
test("malformed, excessive and unbounded data never passes", async () => {
  // Goes through a list of bad answers.
  for (const body of [
    // An empty answer.
    "{}",
    // A list where a summary was expected.
    "[{}]",
    // A summary with no table results.
    JSON.stringify({ version: 1, sections: {}, tables: {} }),
    // A summary whose table results have the wrong form.
    JSON.stringify({ version: 1, sections: {}, tables: [] }),
    // A summary in a version that is not supported.
    JSON.stringify(summaryBody((s) => void (s.version = 2))),
    // An empty result for a needed table.
    JSON.stringify(summaryBody((s) => void (s.tables.workspace_assets = {}))),
    // No result at all for a needed table.
    JSON.stringify(summaryBody((s) => void (s.tables.workspace_assets = null))),
    // Turns the next bad answer into text.
    JSON.stringify(
      // Starts from a healthy summary.
      summaryBody(
        // Says that the table's reference codes are not text, which is not what is expected.
        (s) => void (s.tables.workspace_assets = { ok: true, id_is_text: false }),
      ),
    ),
    // A web page instead of data.
    "<html>PRIVATE</html>",
    // An answer just over 256 kilobytes, larger than allowed.
    "x".repeat(256 * 1024 + 1),
  // Tries each of these bad answers in turn.
  ]) {
    // Runs the check for the assets area.
    const result = await probePlatform(service("assets"), {
      // Uses the pretend settings.
      env,
      // Gives the bad answer.
      fetchImpl: async () => new Response(body),
    });
    // Checks that the status is unknown.
    assert.equal(result.status, "unknown");
    // Checks that nothing private appears in the result.
    assert.ok(!JSON.stringify(result).includes("PRIVATE"));
  }
});
// Tests that connection failures and slow answers do not leak details.
test("network errors and deadlines are sanitized", async () => {
  // Runs the check for the assets area.
  const result = await probePlatform(service("assets"), {
    // Uses the pretend settings.
    env,
    // Acts as if the connection failed.
    fetchImpl: async () => {
      // Fails with a private-looking message.
      throw Error("PRIVATE");
    },
  });
  // Checks that the status is unknown.
  assert.equal(result.status, "unknown");
  // Checks that the private message is not in the result.
  assert.ok(!JSON.stringify(result).includes("PRIVATE"));
  // Runs the check again with an answer that never comes.
  const timed = await probePlatform(service("assets"), {
    // Uses the pretend settings.
    env,
    // Allows only 5 thousandths of a second.
    timeoutMs: 5,
    // Acts as a server that does not answer.
    fetchImpl: async (_, init) =>
      // Waits without ever giving an answer.
      new Promise((_, reject) =>
        // Ends with an error only when the check gives up waiting.
        init.signal.addEventListener("abort", () => reject(Error("PRIVATE"))),
      ),
  });
  // Checks that the status is unknown.
  assert.equal(timed.status, "unknown");
});
// Tests the measured response time when several checks share one database request.
test("shared summary duration counts toward latency without double-counting the wait", async () => {
  // Runs a check whose shared answer is ready at once.
  const quick = await probePlatform(service("admin"), {
    // Uses the pretend settings.
    env,
    // Says that the shared request itself took 300 thousandths of a second.
    summary: async () => ({ ok: true, data: summaryBody(), elapsedMs: 300 }),
  });
  // Checks that the area is reported as working.
  assert.equal(quick.status, "operational");
  // Checks that the 300 is counted and the total stays under a second.
  assert.ok(quick.latencyMs >= 300 && quick.latencyMs < 1000, String(quick.latencyMs));
  // Runs a check that must wait for the shared answer.
  const waited = await probePlatform(service("admin"), {
    // Uses the pretend settings.
    env,
    // Prepares the shared answer.
    summary: async () => {
      // Waits 60 thousandths of a second first.
      await new Promise((r) => setTimeout(r, 60));
      // Says that the request itself took only 5.
      return { ok: true, data: summaryBody(), elapsedMs: 5 };
    },
  });
  // Checks that the time spent waiting is not added to the measured time.
  assert.ok(waited.latencyMs < 50, String(waited.latencyMs));
});
