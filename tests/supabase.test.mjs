// Developer checks for the part of the status collector that asks whether Supabase, the company hosting the shared database, is working.
// They use made-up answers instead of the real service, and also prove that no secret keys or private data reach the public status page.

// Brings in the tool for writing tests.
import test from "node:test";
// Brings in a tool that fails the test when something is not as expected.
import assert from "node:assert/strict";
// Brings in the Supabase check that is being tested.
import { probeSupabase } from "../scripts/probes/supabase.mjs";

// Made-up settings for the tests.
const env = {
  // A pretend address for the database.
  SUPABASE_URL: "https://example.supabase.co",
  // A pretend secret key with the word PRIVATE in it, so that a leak is easy to spot.
  SUPABASE_SECRET_KEY: "sb_secret_PRIVATE",
};
// Builds a made-up service entry for the part being checked, such as the database or sign-in.
const service = (target) => ({
  // Names it after that part.
  id: `supabase-${target}`,
  // Says that it is a Supabase check of that part.
  check: { kind: "supabase", target },
});
// A shortcut that runs the check against a made-up answer and gives back the result.
const probe = (target, body, status = 200, options = {}) =>
  // Runs the real check code on the made-up service.
  probeSupabase(service(target), {
    // Gives it the made-up settings.
    env,
    // Replaces the internet with a prepared answer and answer code.
    fetchImpl: async () => new Response(body, { status }),
    // Lets a test change any of these.
    ...options,
  });
// Builds a made-up measurement report with a chosen number of connections in use and amount of free disk space.
const metrics = (connections = 20, available = 70) =>
  // The report allows 100 connections and a disk of size 100. It normally shows 20 in use and 70 free, and hides the word PRIVATE in a username.
  `max_connections_connection_count{server="db"} 100\nconnection_stats_connection_count{server="db",username="PRIVATE"} ${connections}\ndirect_connection_stats_connection_count{server="db"} 0\nnode_filesystem_size_bytes{mountpoint="/data"} 100\nnode_filesystem_avail_bytes{mountpoint="/data"} ${available}\n`;
// Builds a longer made-up report that also covers other product limits.
const productMetrics = () =>
  // Starts from the ordinary report and swaps some numbers.
  metrics().replace(
    // Finds the disk size and free space.
    'node_filesystem_size_bytes{mountpoint="/data"} 100\nnode_filesystem_avail_bytes{mountpoint="/data"} 70',
    // Makes them 100 KiB in size with 70 KiB free.
    'node_filesystem_size_bytes{mountpoint="/data"} 102400\nnode_filesystem_avail_bytes{mountpoint="/data"} 71680',
  // Adds more measurements to that.
  ) +
  // Adds 42 user accounts, 3 live subscriptions, and 7 out of 200 shared database connections in use.
  "auth_users_user_count 42\nrealtime_postgres_changes_total_subscriptions 3\npgbouncer_config_max_client_connections 200\npgbouncer_pools_client_active_connections 7\n";

// Checks that the database check reads as little as possible and sends its key in the right way.
test("bounded database read authenticates without redirect or secret bearer misuse", async () => {
  // Counts the requests made.
  let calls = 0;
  // Runs the database check with a pretend internet.
  const result = await probe("database", "", 200, {
    // Looks at each request it makes.
    fetchImpl: async (url, init) => {
      // Counts it.
      calls++;
      // Checks that it reads the list of partner organisations.
      assert.equal(url.pathname, "/rest/v1/partners");
      // Checks that it asks for only one entry.
      assert.equal(url.searchParams.get("limit"), "1");
      // Checks that it asks only for the entry's ID.
      assert.equal(url.searchParams.get("select"), "id");
      // Checks that it only reads and changes nothing.
      assert.equal(init.method, "GET");
      // Checks that it refuses to be sent on to another address.
      assert.equal(init.redirect, "error");
      // Checks that the key is sent in the place meant for it.
      assert.equal(init.headers.apikey, env.SUPABASE_SECRET_KEY);
      // Checks that this newer kind of key is not also sent as a bearer pass, which would be wrong for it.
      assert.equal(init.headers.authorization, undefined);
      // Answers with one made-up entry.
      return Response.json([{ id: "PRIVATE-ROW-ID" }]);
    },
  });
  // Checks that only one request was made.
  assert.equal(calls, 1);
  // Checks that the database is reported as working.
  assert.equal(result.status, "operational");
  // Checks that the result is marked as measured directly.
  assert.equal(result.evidence, "direct");
  // Checks that neither the key nor the entry's ID appears in the result.
  assert.ok(!JSON.stringify(result).includes("PRIVATE"));
});
// Checks that the older kind of key is sent in the right way for each part.
test("legacy key uses bearer for REST and Basic for capacity", async () => {
  // Made-up settings with an older key.
  const legacy = {
    // Uses the same pretend address.
    SUPABASE_URL: env.SUPABASE_URL,
    // Uses a pretend older key.
    SUPABASE_SERVICE_ROLE_KEY: "PRIVATE",
  };
  // Tries both the database check and the capacity check.
  for (const target of ["database", "capacity"])
    // Runs the check for that part.
    await probe(target, "", 200, {
      // Uses the older key.
      env: legacy,
      // Looks at each request.
      fetchImpl: async (_, init) => {
        // Checks how the key was sent.
        assert.equal(
          // Looks at the sign-in part of the request.
          init.headers.authorization,
          // The right form depends on which part is being checked.
          target === "capacity"
            // The capacity check must send it as a username and password.
            ? `Basic ${Buffer.from("service_role:PRIVATE").toString("base64")}`
            // The database check must send it as a bearer pass.
            : "Bearer PRIVATE",
        );
        // Answers with measurements for capacity, or an empty list for the database.
        return new Response(target === "capacity" ? metrics() : "[]");
      },
    });
});
// Checks that sign-in counts as working only when the real sign-in service answers.
test("auth requires actual GoTrue health response", async () => {
  // Compares the result with what is expected.
  assert.equal(
    // Runs the check with a proper answer from GoTrue, the name of Supabase's sign-in program.
    (await probe("auth", '{"name":"GoTrue","version":"v2"}')).status,
    // Expects it to be reported as working.
    "operational",
  );
  // Lists answers that do not prove anything.
  for (const body of [
    // An empty answer.
    "{}",
    // An empty list.
    "[]",
    // An answer from a different program.
    '{"name":"other","version":"v2"}',
    // A web page that only says "success".
    "<html>success</html>",
  // Tries each of them in turn.
  ])
    // Checks that each is reported as a failure to measure, not as working.
    assert.equal((await probe("auth", body)).evidence, "monitoring-gap");
});
// Checks that a nearly full database is noticed, and that missing measurements are not taken as good news.
test("capacity detects connection and disk saturation and missing metrics", async () => {
  // Checks that normal numbers are reported as working.
  assert.equal((await probe("capacity", metrics())).status, "operational");
  // Lists reports of a database that is getting full.
  for (const body of [
    // 80 of 100 connections in use.
    metrics(80),
    // 95 of 100 connections in use.
    metrics(95),
    // Only 20 of 100 disk space free.
    metrics(20, 20),
    // Only 5 of 100 disk space free.
    metrics(20, 5),
  // Tries each of them in turn.
  ])
    // Checks that each is reported as degraded.
    assert.equal((await probe("capacity", body)).status, "degraded");
  // Lists reports that cannot be used.
  for (const body of [
    // An empty report.
    "",
    // A report in the wrong form.
    "{}",
    // A report without the free disk space.
    metrics().replace("node_filesystem_avail_bytes", "missing_metric"),
    // A report where a number is not a number.
    metrics().replace(" 100", " NaN"),
  // Tries each of them in turn.
  ])
    // Checks that each is reported as a failure to measure.
    assert.equal((await probe("capacity", body)).evidence, "monitoring-gap");
});
// Checks that a measurement that Supabase did not send is named as missing and never shown as zero.
test("product limits never publish a missing measurement as zero", async () => {
  // Runs the limits check with the ordinary report, which has no live subscriptions and no shared connections in it.
  const result = await probe("limits", metrics());
  // Checks that the rest is still reported as working.
  assert.equal(result.status, "operational");
  // Checks that the message says that the live subscriptions are missing.
  assert.match(result.message, /active Realtime subscriptions not reported/);
  // Checks that the message says that the shared connections are missing.
  assert.match(result.message, /pooler client connections not reported/);
  // Checks that no made-up zero is in the message.
  assert.doesNotMatch(result.message, /\b0 active Realtime|0 \/ 0/);
});
// Checks that the limits result shows real use and does not make up what the paid plan allows.
test("product limits publish live product capacity without inventing billing allowances", async () => {
  // Runs the limits check with the longer report.
  const result = await probe("limits", productMetrics());
  // Checks that all is reported as working.
  assert.equal(result.status, "operational");
  // Checks that the message says that 30 of 100 KiB of disk are used.
  assert.match(result.message, /database disk 30 KiB \/ 100 KiB \(30%\)/);
  // Checks that the message says that 20 of 100 connections are used.
  assert.match(result.message, /20 \/ 100 \(20%\)/);
  // Checks that the number of user accounts is not made public.
  assert.doesNotMatch(result.message, /42|Auth users/);
  // Checks that the message gives the 3 live subscriptions.
  assert.match(result.message, /3 active Realtime subscriptions/);
  // Checks that the message gives 7 of 200 shared connections.
  assert.match(result.message, /7 \/ 200 pooler client connections/);
  // Checks that the message openly says that some usage is not collected.
  assert.match(result.message, /Management API request usage is not collected/);
  // Checks that nothing private is in the result.
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE/);
});
// Checks that recent request counts are included when an account key is set, and that sign-in limits are never made public.
test("product limits include verified Management API activity and never the sign-in limits", async () => {
  // Made-up settings with an extra account key.
  const management = {
    // Starts from the ordinary settings.
    ...env,
    // A pretend key for Supabase's account service.
    SUPABASE_MANAGEMENT_TOKEN: "MANAGEMENT_PRIVATE",
    // A pretend project name.
    SUPABASE_PROJECT_REF: "abcdefghijklmnopqrst",
  };
  // Runs the limits check with a pretend internet.
  const result = await probe("limits", productMetrics(), 200, {
    // Uses those settings.
    env: management,
    // Looks at each request.
    fetchImpl: async (url, init) => {
      // Reads the address it goes to.
      const endpoint = new URL(url);
      // Checks whether it is for the database's own address.
      if (endpoint.hostname === "example.supabase.co")
        // Answers with the measurement report.
        return new Response(productMetrics());
      // Checks that any other request goes to Supabase's account service.
      assert.equal(endpoint.hostname, "api.supabase.com");
      // Checks that it carries the account key.
      assert.equal(init.headers.authorization, "Bearer MANAGEMENT_PRIVATE");
      // Checks whether it asks for the request counts.
      if (endpoint.pathname.endsWith("/usage.api-counts"))
        // Answers with made-up counts.
        return Response.json({
          // Starts the list of results.
          result: [
            {
              // The minute that was counted.
              timestamp: "2026-09-12T00:00:00Z",
              // One sign-in request.
              total_auth_requests: 1,
              // Two live-update requests.
              total_realtime_requests: 2,
              // Three database requests.
              total_rest_requests: 3,
              // Four file storage requests.
              total_storage_requests: 4,
            },
          ],
        });
      // Fails the test if anything else is asked for.
      throw Error(`Unexpected Management API request: ${endpoint.pathname}`);
    },
  });
  // Checks that all is reported as working.
  assert.equal(result.status, "operational");
  // Checks that the message gives the four counts.
  assert.match(result.message, /latest 1 one-minute samples: Auth 1; Realtime 2; REST 3; Storage 4/);
  // Checks that the message says nothing about sign-in limits.
  assert.doesNotMatch(result.message, /rate limits per|per hour|OTP|verification attempts/i);
  // Checks that the account key is not in the result.
  assert.doesNotMatch(JSON.stringify(result), /MANAGEMENT_PRIVATE/);
});
// Checks that the limits check gives a warning at the same 80 percent level as the capacity check.
test("product limits degrade with the same 80% capacity threshold", async () => {
  // Runs it with 80 of 100 connections in use.
  const result = await probe("limits", productMetrics().replace(" 20\n", " 80\n"));
  // Checks that this is reported as degraded.
  assert.equal(result.status, "degraded");
});
// Checks that one full database server is not hidden by another that is nearly idle.
test("capacity does not average away a saturated database server", async () => {
  // Builds a report about two servers.
  const body =
    // The first has 99 of 100 connections in use.
    metrics(99) +
    // The second has 1 of 1,000 in use.
    'max_connections_connection_count{server="replica"} 1000\nconnection_stats_connection_count{server="replica"} 1\ndirect_connection_stats_connection_count{server="replica"} 0\n';
  // Checks that the result is still degraded.
  assert.equal((await probe("capacity", body)).status, "degraded");
});
// Checks that only the disk that holds the data is counted.
test("capacity excludes root images, virtual mounts and read-only auxiliary volumes", async () => {
  // A helper that adds a completely full disk with a given name.
  const extra = (labels, readonly = 0) =>
    // Gives it a size of 100, nothing free, and says whether it can only be read.
    `node_filesystem_size_bytes{${labels}} 100\nnode_filesystem_avail_bytes{${labels}} 0\nnode_filesystem_readonly{${labels}} ${readonly}\n`;
  // Builds a report with several disks.
  const body =
    // Starts with the healthy data disk.
    metrics() +
    // Adds the full system disk.
    extra('mountpoint="/",fstype="ext4"') +
    // Adds a full temporary disk that exists only in memory.
    extra('mountpoint="/data/cache",fstype="tmpfs"') +
    // Adds a full disk that can only be read.
    extra('mountpoint="/data/image",fstype="ext4"', 1);
  // Checks that these are ignored and the result is still working.
  assert.equal((await probe("capacity", body)).status, "operational");
  // Compares the next result with what is expected.
  assert.equal(
    // Runs the check with a report that has no data disk at all.
    (await probe("capacity", metrics().replaceAll("/data", "/"))).evidence,
    // Expects a failure to measure.
    "monitoring-gap",
  );
  // Compares the next result with what is expected.
  assert.equal(
    (
      // Runs the check once more.
      await probe(
        // Checks capacity.
        "capacity",
        // Uses a report where the data disk can only be read.
        metrics() + 'node_filesystem_readonly{mountpoint="/data"} 1\n',
      )
    // Looks at how the result was found.
    ).evidence,
    // Expects a failure to measure.
    "monitoring-gap",
  );
});
// Checks that direct connections to the database are watched too, and must be in the report.
test("capacity checks direct Postgres connection headroom and requires its metrics", async () => {
  // Compares the result with what is expected.
  assert.equal(
    (
      // Runs the check.
      await probe(
        // Checks capacity.
        "capacity",
        // Changes one number in the report.
        metrics().replace(
          // Finds the direct connections, normally none.
          'direct_connection_stats_connection_count{server="db"} 0',
          // Makes them 95 of 100.
          'direct_connection_stats_connection_count{server="db"} 95',
        ),
      )
    // Looks at the status.
    ).status,
    // Expects it to be degraded.
    "degraded",
  );
  // Compares the next result with what is expected.
  assert.equal(
    (
      // Runs the check.
      await probe(
        // Checks capacity.
        "capacity",
        // Removes one measurement from the report.
        metrics().replace(
          // Finds the direct connections.
          "direct_connection_stats_connection_count",
          // Renames them so that the check cannot find them.
          "missing_metric",
        ),
      )
    // Looks at how the result was found.
    ).evidence,
    // Expects a failure to measure.
    "monitoring-gap",
  );
});
// Checks that a busy or broken service is reported as a real problem, without copying its answer.
test("rate limits and server errors are direct evidence without response leakage", async () => {
  // Lists answer codes with the status each should give.
  for (const [http, status] of [
    // Too many requests means degraded.
    [429, "degraded"],
    // A server error means an outage.
    [500, "outage"],
    // Service unavailable means an outage.
    [503, "outage"],
  // Tries each of them in turn.
  ]) {
    // Runs the check with that answer code and private text in the answer.
    const result = await probe("database", "PRIVATE", http);
    // Checks that the status is right.
    assert.equal(result.status, status);
    // Checks that the result is marked as measured directly.
    assert.equal(result.evidence, "direct");
    // Checks that the private text is not in the result.
    assert.ok(!JSON.stringify(result).includes("PRIVATE"));
  }
});
// Checks that wrong settings and strange answers are reported as unknown, never as working or down.
test("configuration, auth failures, redirects, invalid rows and malformed responses remain unknown", async () => {
  // Lists the cases to try.
  const cases = [
    // No settings at all.
    probe("database", "[]", 200, { env: {} }),
    // A wrong address.
    probe("database", "[]", 200, {
      // An address that is not secure.
      env: { ...env, SUPABASE_URL: "http://example.com" },
    }),
    // The key is refused.
    probe("database", "PRIVATE", 401),
    // The service sends the check to another address.
    probe("database", "PRIVATE", 302),
    // An answer that is not a list.
    probe("database", "{}"),
    // A list with an entry that has no ID.
    probe("database", "[{}]"),
    // An answer that cannot be read.
    probe("database", "PRIVATE"),
    // An answer that is one character over 2 MB, which is too long.
    probe("database", "x".repeat(2 * 1024 * 1024 + 1)),
  ];
  // Waits for all of them and looks at each result.
  for (const result of await Promise.all(cases)) {
    // Checks that the status is unknown.
    assert.equal(result.status, "unknown");
    // Checks that it is marked as a failure to measure.
    assert.equal(result.evidence, "monitoring-gap");
    // Checks that nothing private is in the result.
    assert.ok(!JSON.stringify(result).includes("PRIVATE"));
  }
});
// Checks that error messages are cleaned, and that a check that takes too long is stopped.
test("failed requests sanitize errors and timeout aborts fetch", async () => {
  // Runs the check with a connection that fails.
  const result = await probe("database", "", 200, {
    // Replaces the internet with one that always fails.
    fetchImpl: async () => {
      // Fails with a private message.
      throw Error("PRIVATE");
    },
  });
  // Checks that this is a failure to measure.
  assert.equal(result.evidence, "monitoring-gap");
  // Checks that the private message is not in the result.
  assert.ok(!JSON.stringify(result).includes("PRIVATE"));
  // Runs the check with a service that never answers.
  const timed = await probe("database", "", 200, {
    // Allows only 5 thousandths of a second.
    timeoutMs: 5,
    // Replaces the internet with one that just waits.
    fetchImpl: async (_, init) =>
      // Never answers by itself.
      new Promise((_, reject) =>
        // Fails only when the check gives up and stops the request.
        init.signal.addEventListener("abort", () => reject(Error("PRIVATE"))),
      ),
  });
  // Checks that the status is unknown.
  assert.equal(timed.status, "unknown");
});
