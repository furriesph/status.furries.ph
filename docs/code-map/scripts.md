# Code map: scripts

[Back to the list](README.md)

### [scripts/cloudflare-local-auth.mjs](../../scripts/cloudflare-local-auth.mjs)

This helper lets a developer run the status checks on their own computer using the Cloudflare sign-in they already have. The status collector uses it only when the developer asks for it. It is refused on automatic build systems.

- **Function** `resolveCloudflareLocalAuth()` ([line 13](../../scripts/cloudflare-local-auth.mjs#L13)): Explicit local opt-in only. Never opens a login page and never writes a token to a file. Finds the developer's Cloudflare sign-in and returns the settings with a token (a kind of digital pass) added. The values below can be replaced in tests.

### [scripts/collect-status.mjs](../../scripts/collect-status.mjs)

This is the program that checks every Furries PH service and writes the results shown on status.furries.ph. It combines the automatic checks with incident notes written by staff and incidents reported by outside providers, then saves a data file and a news feed.

- **Function** `read()` ([line 32](../../scripts/collect-status.mjs#L32)): A helper that reads a data file from the project.

### [scripts/collection-age.mjs](../../scripts/collection-age.mjs)

This holds the one rule that decides whether the published service status is too old and needs a new check. Two backups share it: the GitHub job and the small Cloudflare program. Both step in when the normal ten-minute start is missed.

- **Function** `collectionDue()` ([line 12](../../scripts/collection-age.mjs#L12)): True when the last published result is old, missing or unreadable. Answers yes if a new check is needed. It is given the text of the last published result and the current time.

### [scripts/collection-due.mjs](../../scripts/collection-due.mjs)

This tiny program tells an automatic job whether the service status needs checking again. The GitHub backup job can run it on the last published result and read the "due" answer it prints.

### [scripts/incident-markdown.mjs](../../scripts/incident-markdown.mjs)

This reads the incident notes that staff write as simple text files and turns them into data for status.furries.ph. Each file begins with a block of details, such as the title and affected services, followed by dated updates. Mistakes are reported clearly so that a badly written notice is not published.

- **Function** `fail()` ([line 36](../../scripts/incident-markdown.mjs#L36)): A helper that stops the work with a clear message.
- **Function** `parseFrontMatter()` ([line 42](../../scripts/incident-markdown.mjs#L42)): Reads the block of details at the top of a note. It returns the details and the text that follows.
- **Function** `parseUpdates()` ([line 77](../../scripts/incident-markdown.mjs#L77)): Reads the list of dated updates from the text of a note.
- **Function** `parseIncidentMarkdown()` ([line 112](../../scripts/incident-markdown.mjs#L112)): Turns the text of one incident note into data. It is given the file's text and returns the finished incident.
- **Function** `loadIncidentMarkdown()` ([line 176](../../scripts/incident-markdown.mjs#L176)): Loads every incident note in a folder. The status collector uses this.
- **Function** `extension()` ([line 216](../../scripts/incident-markdown.mjs#L216)): A helper that finds a file name's ending.

### [scripts/status-core.mjs](../../scripts/status-core.mjs)

The heart of the health checks behind status.furries.ph. It tests each Furries PH service and makes sure that the lists and reports it works with are correct. It runs as a script, not in a visitor's browser. The public status page shows the report that these checks lead to.

- **Function** `fail()` ([line 28](../../scripts/status-core.mjs#L28)): A helper that stops everything when something is wrong.
- **Function** `string()` ([line 33](../../scripts/status-core.mjs#L33)): Checks that something is real text and not blank.
- **Function** `date()` ([line 35](../../scripts/status-core.mjs#L35)): Checks that something is a real date and time written in one exact form.
- **Function** `keys()` ([line 45](../../scripts/status-core.mjs#L45)): Checks that a record holds only details that are expected.
- **Function** `safe()` ([line 61](../../scripts/status-core.mjs#L61)): Checks that a web address is safe to visit and to publish.
- **Function** `validateServices()` ([line 94](../../scripts/status-core.mjs#L94)): Checks the list of services to monitor. It takes the list and gives it back if all is well, or stops with a reason.
- **Function** `visit()` ([line 274](../../scripts/status-core.mjs#L274)): Follows what a service relies on, step by step.
- **Function** `validateIncidents()` ([line 298](../../scripts/status-core.mjs#L298)): Checks the list of incidents, meaning problems and planned work announced to the public. It takes the incidents, the services and the current time.
- **Function** `validateSnapshot()` ([line 451](../../scripts/status-core.mjs#L451)): Checks a whole status report before it is used. It takes the report and the list of services, and stops if the report could mislead people.
- **Function** `reconcilePrevious()` ([line 620](../../scripts/status-core.mjs#L620)): Takes the daily results out of the previous report so they can be carried on. It drops services that are no longer monitored.
- **Function** `migrateLegacySnapshot()` ([line 646](../../scripts/status-core.mjs#L646)): Changes a report from the first layout into the second. It takes any report and leaves newer ones alone.
- **Function** `probe()` ([line 685](../../scripts/status-core.mjs#L685)): Checks the health of one service and gives back what was found.
- **Function** `reusableMetricsObservations()` ([line 1052](../../scripts/status-core.mjs#L1052)): Decides whether the last database measurements can be used again. It gives them back, or nothing if fresh ones are needed.
- **Function** `collect()` ([line 1100](../../scripts/status-core.mjs#L1100)): Checks every service and gives back the full list of results for the status page.
- **Function** `propagateDependencies()` ([line 1191](../../scripts/status-core.mjs#L1191)): Lowers a service's status when something it depends on has a problem. For example, a site can suffer when the backend is down.
- **Function** `resolve()` ([line 1212](../../scripts/status-core.mjs#L1212)): Works out one service, starting with what it depends on.
- **Function** `retainHistory()` ([line 1284](../../scripts/status-core.mjs#L1284)): Updates the daily history that the status page shows for the last 30 days.
- **Function** `xml()` ([line 1393](../../scripts/status-core.mjs#L1393)): Makes text safe to put in the news feed file.
- **Function** `renderFeed()` ([line 1416](../../scripts/status-core.mjs#L1416)): Builds the status news feed (RSS), which people can follow in a feed reader.

### [scripts/validate-status.mjs](../../scripts/validate-status.mjs)

Checks that the status site's own files are correct: its list of services, its incident reports and its latest results. It is a check that runs for status.furries.ph, the page that shows whether Furries PH services are up. It stops with an error if something is wrong.

- **Function** `readText()` ([line 21](../../scripts/validate-status.mjs#L21)): A helper that reads one of the project's files as text.
- **Function** `read()` ([line 23](../../scripts/validate-status.mjs#L23)): A helper that reads a file and turns it into organised data.

### [scripts/watch-status.mjs](../../scripts/watch-status.mjs)

Keeps checking the Furries PH services over and over on a developer's computer, so that a local copy of the status page stays fresh. The live status.furries.ph does not use this; its results are collected by a separate scheduled job.
