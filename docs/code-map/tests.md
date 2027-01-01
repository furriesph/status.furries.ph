# Code map: tests

[Back to the list](README.md)

### [tests/backup-worker.test.mjs](../../tests/backup-worker.test.mjs)

Automatic tests for the backup timer that restarts status checks when the latest results are too old. The backup is a small program on Cloudflare that asks GitHub to run the collecting job for status.furries.ph. These tests use a stand-in for GitHub, so nothing real is started.

- **Function** `aged()` ([line 29](../../tests/backup-worker.test.mjs#L29)): Makes a pretend answer whose results are a chosen number of minutes old.
- **Function** `refused()` ([line 33](../../tests/backup-worker.test.mjs#L33)): Makes a pretend empty answer with a chosen result number.
- **Function** `github()` ([line 37](../../tests/backup-worker.test.mjs#L37)): Answers in place of GitHub and records what the Worker asks for. Stands in for GitHub during a test and keeps a list of every request.
- **Function** `token()` ([line 69](../../tests/backup-worker.test.mjs#L69)): Otherwise signing in works and starting the job works.
- **Function** `names()` ([line 77](../../tests/backup-worker.test.mjs#L77)): A helper that lists only the names of the requests, in order.
- **Function** `offline()` ([line 142](../../tests/backup-worker.test.mjs#L142)): A pretend answer that acts as if there were no connection.

### [tests/cloudflare.test.mjs](../../tests/cloudflare.test.mjs)

Checks for the part of the status page that asks Cloudflare, the company that runs our servers' code, whether the Furries PH backend is healthy and within its daily limits. Developers run it; it is not part of the live site. It tests the monitoring code behind status.furries.ph with invented answers, so Cloudflare itself is never contacted.

- **Function** `now()` ([line 26](../../tests/cloudflare.test.mjs#L26)): Fixes the time, so the results are the same on every run.
- **Function** `row()` ([line 35](../../tests/cloudflare.test.mjs#L35)): Makes one invented line of Cloudflare statistics, with the outcome, the number of calls, the errors and the computing time.
- **Function** `response()` ([line 42](../../tests/cloudflare.test.mjs#L42)): Wraps such lines in the form that Cloudflare uses for its answers.
- **Function** `inventoryResponse()` ([line 51](../../tests/cloudflare.test.mjs#L51)): Makes an invented answer to questions about how many of each kind of resource the account has.
- **Function** `probe()` ([line 394](../../tests/cloudflare.test.mjs#L394)): Makes a helper that runs the check with a given number of calls and log events.
- **Function** `probe()` ([line 478](../../tests/cloudflare.test.mjs#L478)): Makes a helper that runs the check with given numbers of answers.

### [tests/cms.test.mjs](../../tests/cms.test.mjs)

Checks that status.furries.ph reports the health of cms.furries.ph, the content editing site, correctly. Developers run it with made-up replies, so no real site is contacted. It is not part of the live site.

- **Function** `fetchImpl()` ([line 15](../../tests/cms.test.mjs#L15)): Makes a stand-in for the internet that gives made-up replies.

### [tests/incident-markdown.test.mjs](../../tests/incident-markdown.test.mjs)

Checks that incident reports, the notices about service problems on status.furries.ph, are read correctly from text files. Staff write these reports in Markdown, a simple way to format text. Developers run this test; it is not part of the live site.

### [tests/links.test.mjs](../../tests/links.test.mjs)

Checks that status.furries.ph reports the health of links.furries.ph, the short link service, correctly. Developers run it with made-up replies, so the real service is not contacted. It is not part of the live site.

- **Function** `run()` ([line 30](../../tests/links.test.mjs#L30)): A helper that runs the health check with made-up replies.

### [tests/media.test.mjs](../../tests/media.test.mjs)

Checks that status.furries.ph reports the health of the image service, which delivers pictures to the sites, correctly. Developers run it with made-up replies, so the real service is not contacted. It is not part of the live site.

- **Function** `valid()` ([line 20](../../tests/media.test.mjs#L20)): A helper that makes a good reply.

### [tests/metrics-stale-window.test.mjs](../../tests/metrics-stale-window.test.mjs)

Checks how old a health result may be before status.furries.ph stops trusting it and shows "Unknown". Two database measurements are taken only about once an hour, so they get longer than the rest. Developers run this test; it is not part of the live site.

- **Function** `byId()` ([line 31](../../tests/metrics-stale-window.test.mjs#L31)): A helper that finds a service by its short ID.
- **Function** `minutesAgo()` ([line 35](../../tests/metrics-stale-window.test.mjs#L35)): A helper that gives the time a number of minutes before that.
- **Function** `snapshot()` ([line 37](../../tests/metrics-stale-window.test.mjs#L37)): A helper that makes a set of results holding one service, checked a given number of minutes ago.

### [tests/monitor-workflow.test.mjs](../../tests/monitor-workflow.test.mjs)

Checks the automatic jobs on GitHub that collect the health results shown on status.furries.ph: the main collector, and a backup that starts it when results get old. Developers run this test. It reads the job descriptions as text and tries the small helper programs; it is not part of the live site.

- **Function** `packagesUsedBy()` ([line 40](../../tests/monitor-workflow.test.mjs#L40)): The collector workflow installs no packages, so everything it runs must work with Node alone. A helper that lists every outside package a program needs, including through the files it uses.
- **Function** `published()` ([line 113](../../tests/monitor-workflow.test.mjs#L113)): A helper that makes a results file from a given number of minutes ago.
- **Function** `run()` ([line 135](../../tests/monitor-workflow.test.mjs#L135)): A helper that runs the program on a file in that folder and reads its answer.

### [tests/monitor.test.mjs](../../tests/monitor.test.mjs)

Developer checks for the part of status.furries.ph that tests each service and prepares the published results. They use made-up services and pretend replies, so no real service is contacted. They are not part of the live site.

- **Function** `start()` ([line 147](../../tests/monitor.test.mjs#L147)): Runs when the page starts to arrive.

### [tests/operations.test.mjs](../../tests/operations.test.mjs)

Checks developers run on the part of status.furries.ph that looks at behind-the-scenes work: email, text messages, payments, Discord, Telegram, background jobs and offline LAN events. It gives the checker pretend answers from the shared database and makes sure it reports "working", "degraded" or "unknown" honestly, without leaking private details. It is not part of the live site.

- **Function** `now()` ([line 29](../../tests/operations.test.mjs#L29)): A fixed time, so that results are always the same.
- **Function** `fixture()` ([line 39](../../tests/operations.test.mjs#L39)): One aggregate POST per probe run; never HEAD counts, row reads or bodies. Builds a pretend database that gives a summary, changed as each check needs, and checks every request made to it.
- **Function** `fetchImpl()` ([line 47](../../tests/operations.test.mjs#L47)): Replaces the real connection to the database.
- **Function** `run()` ([line 68](../../tests/operations.test.mjs#L68)): A shortcut that looks at one kind of work with the made-up settings.
- **Function** `shared()` ([line 495](../../tests/operations.test.mjs#L495)): A summary shared between checks.

### [tests/overall-status.test.mjs](../../tests/overall-status.test.mjs)

Checks how the status page picks the one status shown in the large summary at the top. Developers run this test; it is not part of the live site. Brings in the tool for writing tests.

### [tests/platform.test.mjs](../../tests/platform.test.mjs)

Tests that developers run on the part of the status page that checks whether Furries PH's services can still read their data. They use pretend answers instead of the real database and partners-api, so no live system or private data is touched. They are not part of the live site.

- **Function** `service()` ([line 27](../../tests/platform.test.mjs#L27)): A helper that makes a pretend service for one area of the platform.

### [tests/prefetch-learning.test.mjs](../../tests/prefetch-learning.test.mjs)

Checks for the part of the status site that learns which page a visitor is likely to open next, so that page can be loaded early. Developers run this file; it is not part of the live site. It tests app/lib/prefetch-learning.ts directly, without opening a browser.

### [tests/provider.test.mjs](../../tests/provider.test.mjs)

Checks how the status page reads the health reports of outside companies the platform depends on, and of services that send in their own health signal. A developer check for status.furries.ph; it uses made-up reports and never contacts the real companies.

- **Function** `listed()` ([line 69](../../tests/provider.test.mjs#L69)): Shortcut that gives a made-up reply in which one of the watched parts is missing.
- **Function** `incident()` ([line 296](../../tests/provider.test.mjs#L296)): Shortcut that makes a sample problem with a given ID, stage and dates.
- **Function** `now()` ([line 342](../../tests/provider.test.mjs#L342)): A fixed time treated as now.

### [tests/sanity.test.mjs](../../tests/sanity.test.mjs)

Checks how the status page measures Sanity, the service that stores the platform's content, images and files. A developer check for status.furries.ph; it uses made-up replies and never contacts Sanity.

- **Function** `now()` ([line 16](../../tests/sanity.test.mjs#L16)): A fixed time treated as now.
- **Function** `fetchImpl()` ([line 77](../../tests/sanity.test.mjs#L77)): No settings at all; nothing may be requested in that case.
- **Function** `fetchImpl()` ([line 79](../../tests/sanity.test.mjs#L79)): Sanity refuses access.
- **Function** `fetchImpl()` ([line 81](../../tests/sanity.test.mjs#L81)): The reply holds an impossible negative count.
- **Function** `fetchImpl()` ([line 83](../../tests/sanity.test.mjs#L83)): The reply is one letter larger than 128 KiB, which is too large.

### [tests/status-feed.test.mjs](../../tests/status-feed.test.mjs)

Checks how the status page fetches its published report from GitHub, including the backup copy. A developer check for status.furries.ph; it uses made-up replies and never contacts GitHub.

- **Function** `parse()` ([line 20](../../tests/status-feed.test.mjs#L20)): A simple stand-in for the check that a report is in the right layout.
- **Function** `contents()` ([line 27](../../tests/status-feed.test.mjs#L27)): Shortcut that wraps a report the way GitHub sends files.
- **Function** `load()` ([line 36](../../tests/status-feed.test.mjs#L36)): Shortcut that loads the report using made-up replies and notes which addresses were asked.
- **Function** `fetchImpl()` ([line 40](../../tests/status-feed.test.mjs#L40)): Stands in for the real internet request.

### [tests/status-integration.test.mjs](../../tests/status-integration.test.mjs)

Checks that the program behind status.furries.ph judges services honestly: real problems show, and missing proof is never called healthy. Developers run these tests with pretend answers, so no real service is contacted.

### [tests/status-summary.test.mjs](../../tests/status-summary.test.mjs)

Checks the single database summary that status.furries.ph uses to judge 19 of its services in one go. Developers run these tests with a pretend database. They make sure that a slow or broken summary shows as unknown, not as a failure.

- **Function** `database()` ([line 46](../../tests/status-summary.test.mjs#L46)): Makes a pretend database. Unless told otherwise, it answers with a summary in which all is quiet.
- **Function** `fetchImpl()` ([line 54](../../tests/status-summary.test.mjs#L54)): Answers one request.

### [tests/summary-fixture.mjs](../../tests/summary-fixture.mjs)

Makes sample database summaries for the status site's tests. The real summary is made by a function in the shared database. These copies let tests run without that database.

- **Function** `queue()` ([line 13](../../tests/summary-fixture.mjs#L13)): Makes an empty line of jobs: none sent, failed, late or stuck.
- **Function** `summaryBody()` ([line 17](../../tests/summary-fixture.mjs#L17)): patch(summary) mutates a fresh all-idle summary and may return a replacement. Makes a complete sample summary in which nothing is happening. A test may pass in a change to make to it.
- **Function** `isSummaryRequest()` ([line 73](../../tests/summary-fixture.mjs#L73)): Tells whether a request is one for the summary.
- **Function** `statementTimeout()` ([line 79](../../tests/summary-fixture.mjs#L79)): PostgREST's error body for a statement cancelled by statement\_timeout. Makes the answer a database gives when it stops a request that took too long.

### [tests/supabase-metrics-hourly.test.mjs](../../tests/supabase-metrics-hourly.test.mjs)

Automatic tests that the status checker asks the database host for its detailed figures only when needed, about once an hour. Those figures, such as how full the disk is, feed two entries on status.furries.ph. The tests use a stand-in for the database host, so nothing real is contacted.

- **Function** `run()` ([line 89](../../tests/supabase-metrics-hourly.test.mjs#L89)): Runs the whole checker at a chosen time and counts how often it asks for the detailed figures.
- **Function** `pick()` ([line 129](../../tests/supabase-metrics-hourly.test.mjs#L129)): A helper that finds the result for one status entry.
- **Function** `assertFresh()` ([line 134](../../tests/supabase-metrics-hourly.test.mjs#L134)): A helper that checks both entries were freshly checked at a given time.

### [tests/supabase-metrics-sharing.test.mjs](../../tests/supabase-metrics-sharing.test.mjs)

Automatic tests that two entries on the status page share one request for the database's detailed figures instead of asking twice. They test the checker behind status.furries.ph with a stand-in for the database host, so nothing real is contacted.

- **Function** `service()` ([line 53](../../tests/supabase-metrics-sharing.test.mjs#L53)): A helper that describes one database check in the form the checker expects.
- **Function** `fetchImpl()` ([line 120](../../tests/supabase-metrics-sharing.test.mjs#L120)): Stands in for the database host.

### [tests/supabase.test.mjs](../../tests/supabase.test.mjs)

Developer checks for the part of the status collector that asks whether Supabase, the company hosting the shared database, is working. They use made-up answers instead of the real service, and also prove that no secret keys or private data reach the public status page.

- **Function** `service()` ([line 19](../../tests/supabase.test.mjs#L19)): Builds a made-up service entry for the part being checked, such as the database or sign-in.
- **Function** `probe()` ([line 26](../../tests/supabase.test.mjs#L26)): A shortcut that runs the check against a made-up answer and gives back the result.
- **Function** `metrics()` ([line 37](../../tests/supabase.test.mjs#L37)): Builds a made-up measurement report with a chosen number of connections in use and amount of free disk space.
- **Function** `productMetrics()` ([line 41](../../tests/supabase.test.mjs#L41)): Builds a longer made-up report that also covers other product limits.
- **Function** `extra()` ([line 295](../../tests/supabase.test.mjs#L295)): A helper that adds a completely full disk with a given name.
