# Code map: scripts/probes

[Back to the list](README.md)

### [scripts/probes/cloudflare.mjs](../../scripts/probes/cloudflare.mjs)

Checks on the health of Furries PH's Cloudflare services and prepares the result shown on status.furries.ph. It asks Cloudflare for recent error and usage figures. The public result describes daily use only in words and shares, never as exact amounts. It runs in the background collector, not in visitors' browsers.

- **Function** `number()` ([line 14](../../scripts/probes/cloudflare.mjs#L14)): Defines a check that a value is a real, usable number.
- **Function** `usageLevel()` ([line 20](../../scripts/probes/cloudflare.mjs#L20)): The result is public: the use of a daily allowance is a level in words, never a count. app/lib/usage-level.ts and the platform API read these words. Turns the use of a daily allowance into a public description. It takes the amount used and the limit.
- **Function** `share()` ([line 37](../../scripts/probes/cloudflare.mjs#L37)): A share of the traffic, never its amount: amounts add up to the daily use. Describes a part of the traffic as a percentage, so that the real amounts stay private.
- **Function** `usageWarning()` ([line 48](../../scripts/probes/cloudflare.mjs#L48)): Writes a warning when usage is very high. It takes the name of the allowance and its level.
- **Function** `probeCloudflare()` ([line 61](../../scripts/probes/cloudflare.mjs#L61)): The main check, which runs one Cloudflare check and gives back a status, a message and the time taken.
- **Function** `result()` ([line 82](../../scripts/probes/cloudflare.mjs#L82)): Defines how a result is put together from a status, a message and how it was found out.
- **Function** `gap()` ([line 97](../../scripts/probes/cloudflare.mjs#L97)): Defines the result for when the service could not be measured, which is not the same as being broken.
- **Function** `query()` ([line 121](../../scripts/probes/cloudflare.mjs#L121)): Asks Cloudflare a question about traffic and errors. It takes the question and its details, and gives back the figures.
- **Function** `telemetryEvents()` ([line 191](../../scripts/probes/cloudflare.mjs#L191)): Asks Cloudflare how many log events were recorded between two times, and gives back the total.
- **Call** `POST {API}/accounts/{env.CLOUDFLARE_ACCOUNT_ID}/workers/observability/telemetry/query` ([line 193](../../scripts/probes/cloudflare.mjs#L193)): Sends the request.
- **Function** `liveAccountInventory()` ([line 291](../../scripts/probes/cloudflare.mjs#L291)): Counts what exists in the Cloudflare account, such as programs, sites and stores.
- **Function** `read()` ([line 310](../../scripts/probes/cloudflare.mjs#L310)): Defines how one of these is counted.
- **Call** `GET {API}/accounts/{env.CLOUDFLARE_ACCOUNT_ID}/{path}` ([line 312](../../scripts/probes/cloudflare.mjs#L312)): Sends the request.
- **Function** `workers()` ([line 389](../../scripts/probes/cloudflare.mjs#L389)): Adds up calls and failures for our programs between two times, either for one program or for the whole account.
- **Function** `count()` ([line 589](../../scripts/probes/cloudflare.mjs#L589)): Defines a short way to look up one count by name.

### [scripts/probes/cms.mjs](../../scripts/probes/cms.mjs)

Checks whether cms.furries.ph, the site where editors write content, is working. status.furries.ph uses the result to show people whether the service is up. The check visits as someone who is not signed in.

- **Function** `probeCms()` ([line 6](../../scripts/probes/cms.mjs#L6)): CMS deliberately redirects signed-out HTML requests. Check that contract, not the destination page. Runs the check and gives back a result with a status and a message.
- **Function** `result()` ([line 18](../../scripts/probes/cms.mjs#L18)): Builds every result in the same shape. The evidence is "direct" when the service itself was really tested.
- **Call** `https://cms.furries.ph/` ([line 35](../../scripts/probes/cms.mjs#L35)): Opens the CMS address the way a browser would.
- **Call** `https://cms.furries.ph/` ([line 74](../../scripts/probes/cms.mjs#L74)): Makes a second request to the same address, this time for the CMS program itself.

### [scripts/probes/heartbeat.mjs](../../scripts/probes/heartbeat.mjs)

Checks services that report on their own health, instead of being visited like a website. status.furries.ph uses it to turn such a report into a status. A missing, old or odd report is shown as "unknown".

- **Function** `probeHeartbeat()` ([line 7](../../scripts/probes/heartbeat.mjs#L7)): Reads a service's latest report and gives back a result for the status page.

### [scripts/probes/links.mjs](../../scripts/probes/links.mjs)

Checks whether links.furries.ph, the short link service, is working. status.furries.ph uses the result. It asks for a link that was never made and expects the "does not work" page.

- **Function** `probeLinks()` ([line 13](../../scripts/probes/links.mjs#L13)): Runs the check and gives back a result with a status and a message.
- **Function** `result()` ([line 23](../../scripts/probes/links.mjs#L23)): Builds every result in the same shape, marked as really tested unless said otherwise.

### [scripts/probes/media.mjs](../../scripts/probes/media.mjs)

Checks whether public pictures on Furries PH sites can be loaded. status.furries.ph uses the result. It asks partners-api for one real picture and makes sure a proper image comes back.

- **Function** `probeMedia()` ([line 6](../../scripts/probes/media.mjs#L6)): Exercises an existing public image through the platform proxy, never the storage origin. Runs the check and gives back a result with a status and a message.
- **Function** `result()` ([line 16](../../scripts/probes/media.mjs#L16)): Builds every result in the same shape, marked as really tested unless said otherwise.

### [scripts/probes/operations.mjs](../../scripts/probes/operations.mjs)

Checks whether the platform's behind-the-scenes work is healthy, such as email, Discord, Telegram, text messages, payments and offline event syncing. status.furries.ph uses the results to show whether each service is up. This check reads only counts, never private messages or payment details.

- **Function** `probeOperations()` ([line 40](../../scripts/probes/operations.mjs#L40)): Checks one service and reports whether it is working, struggling, down or unknown.
- **Function** `result()` ([line 71](../../scripts/probes/operations.mjs#L71)): A helper that writes the result of a check in the form the status site needs.
- **Function** `gap()` ([line 91](../../scripts/probes/operations.mjs#L91)): A helper for cases where the check cannot tell. It reports "unknown" and not a failure.
- **Function** `sections()` ([line 150](../../scripts/probes/operations.mjs#L150)): "busy" \| "budget" \| "server" }) throws; the catch below reports the same monitoring gaps as the former count requests. Gets the parts of the summary and records how long that took.
- **Function** `totals()` ([line 170](../../scripts/probes/operations.mjs#L170)): Writes a short sentence that adds up the counts of one or more waiting lines.
- **Function** `summarize()` ([line 175](../../scripts/probes/operations.mjs#L175)): Turns the counts into a final verdict. It takes a name, the counts, a note on their limits, and whether other evidence shows the service is ready or idle.
- **Function** `readiness()` ([line 203](../../scripts/probes/operations.mjs#L203)): https://core.telegram.org/bots/api#getme https://docs.discord.com/developers/resources/user#get-current-user Asks Telegram or Discord whether the Furries PH bot can still sign in.
- **Function** `withReadiness()` ([line 345](../../scripts/probes/operations.mjs#L345)): Combines the bot check with the message counts to reach one verdict.

### [scripts/probes/platform-targets.mjs](../../scripts/probes/platform-targets.mjs)

Lists which database tables, or sets of records, must be readable for each part of the platform to count as available. status.furries.ph uses the list in its platform check and in its single summary request to the database.

### [scripts/probes/platform.mjs](../../scripts/probes/platform.mjs)

This file checks whether one part of the Furries PH platform can read its data, so that status.furries.ph can say whether it is up. It only reads; it uses a shared summary of the database and, for some services, one public address on partners-api, the shared backend.

- **Function** `readJson()` ([line 14](../../scripts/probes/platform.mjs#L14)): Reads an answer from the web safely and turns it into usable data.
- **Function** `probePlatform()` ([line 48](../../scripts/probes/platform.mjs#L48)): Checks one service and returns a result: its status, when it was checked, how long it took and a message.
- **Function** `result()` ([line 76](../../scripts/probes/platform.mjs#L76)): Builds the result in the shape that the status site expects.
- **Function** `gap()` ([line 96](../../scripts/probes/platform.mjs#L96)): Builds a "we do not know" result, for when the checking itself has a problem and nothing is known about the service.
- **Function** `serverError()` ([line 136](../../scripts/probes/platform.mjs#L136)): A ready-made result for when a read failed because of a server fault.
- **Function** `accessGap()` ([line 145](../../scripts/probes/platform.mjs#L145)): A ready-made result for when the check was not allowed to read, or the data was not where expected.
- **Function** `unexpected()` ([line 152](../../scripts/probes/platform.mjs#L152)): A ready-made result for an answer that does not make sense.
- **Function** `unverified()` ([line 156](../../scripts/probes/platform.mjs#L156)): A ready-made result for when the check could not be finished.

### [scripts/probes/provider.mjs](../../scripts/probes/provider.mjs)

This file reads the public status pages of Supabase (the database company) and Cloudflare (the hosting company), which Furries PH depends on. It turns their news into results and incident records for status.furries.ph, and makes clear that a provider's problem does not always affect Furries PH.

- **Function** `plainHyphens()` ([line 55](../../scripts/probes/provider.mjs#L55)): Public text on this site uses plain hyphens, also in names a provider wrote. Replaces long dashes in a text with plain hyphens.
- **Function** `publicText()` ([line 58](../../scripts/probes/provider.mjs#L58)): Cleans a provider's text before it is shown to the public.
- **Function** `timestamp()` ([line 68](../../scripts/probes/provider.mjs#L68)): Reads a date and time from the provider.
- **Function** `currentStatus()` ([line 76](../../scripts/probes/provider.mjs#L76)): Works out which stage an incident is in.
- **Function** `incidentImpact()` ([line 84](../../scripts/probes/provider.mjs#L84)): Works out how serious an incident is.
- **Function** `providerIncidents()` ([line 100](../../scripts/probes/provider.mjs#L100)): Turns a provider's list of incidents into records for this site.
- **Function** `isGeneratedProviderIncident()` ([line 163](../../scripts/probes/provider.mjs#L163)): Checks whether a stored incident was made by this file and not written by staff.
- **Function** `reconcileProviderIncidents()` ([line 178](../../scripts/probes/provider.mjs#L178)): Combines the stored incidents with the newest reports from the providers.
- **Function** `probeProvider()` ([line 258](../../scripts/probes/provider.mjs#L258)): Checks one provider's status page and returns a result for this site.

### [scripts/probes/sanity.mjs](../../scripts/probes/sanity.mjs)

A check that asks Sanity, the service that stores Furries PH's editor content and images, whether it is working and how full it is. It runs for status.furries.ph, the page that shows whether services are up. It gathers only totals, never names or contents.

- **Function** `settings()` ([line 10](../../scripts/probes/sanity.mjs#L10)): Reads and checks the settings that say which Sanity store to ask.
- **Function** `boundedJson()` ([line 39](../../scripts/probes/sanity.mjs#L39)): Reads an answer as structured data, but refuses one that is too large.
- **Function** `whole()` ([line 73](../../scripts/probes/sanity.mjs#L73)): Checks that a value is a whole number of zero or more.
- **Function** `positiveWhole()` ([line 75](../../scripts/probes/sanity.mjs#L75)): Checks that a value is a whole number above zero.
- **Function** `formatBytes()` ([line 77](../../scripts/probes/sanity.mjs#L77)): Turns a size into words people can read.
- **Function** `configuredPoolLimits()` ([line 89](../../scripts/probes/sanity.mjs#L89)): Reads the storage limits that Furries PH has entered in the settings.
- **Function** `rateWindow()` ([line 104](../../scripts/probes/sanity.mjs#L104)): Reads from Sanity's answer how many requests are allowed and how many are left for now.
- **Function** `probeSanity()` ([line 122](../../scripts/probes/sanity.mjs#L122)): Runs the check on Sanity and gives back a result for the status page.
- **Function** `result()` ([line 132](../../scripts/probes/sanity.mjs#L132)): Prepares a result with a status, a message and how the evidence was gathered.

### [scripts/probes/status-summary.mjs](../../scripts/probes/status-summary.mjs)

Gets one summary of how the platform is running from the shared Furries PH database, for status.furries.ph. Several checks share the same summary, so the database is asked only once each time. The summary has only counts and yes or no answers, never people's data.

- **Function** `isObject()` ([line 30](../../scripts/probes/status-summary.mjs#L30)): A small check that something is a set of named values.
- **Function** `isCount()` ([line 34](../../scripts/probes/status-summary.mjs#L34)): Checks that a value is a whole number of zero or more.
- **Function** `summaryQueue()` ([line 40](../../scripts/probes/status-summary.mjs#L40)): ({ ok: false, error }) or malformed sections throw, and the caller reports a monitoring gap, never health. Takes the counts for one queue, a line of jobs waiting to be done, out of the summary.
- **Function** `summaryCounts()` ([line 56](../../scripts/probes/status-summary.mjs#L56)): Takes a chosen set of counts out of one section.
- **Function** `boundedText()` ([line 68](../../scripts/probes/status-summary.mjs#L68)): Reads an answer as text, but refuses one over the given size.
- **Function** `errorCode()` ([line 103](../../scripts/probes/status-summary.mjs#L103)): Reads only the error code of a failed response; the body is never kept. Finds the short error code in a failed answer and drops the rest.
- **Function** `createStatusSummaryLoader()` ([line 122](../../scripts/probes/status-summary.mjs#L122)): { ok: false, reason: "config" \| "credentials" \| "rate-limit" \| "server" \| "timeout" \| "denied" \| "invalid" \| "failed", elapsedMs }. Prepares a function that fetches the summary. However many checks call it, it asks the database only once.
- **Function** `load()` ([line 140](../../scripts/probes/status-summary.mjs#L140)): Does the actual fetching.
- **Function** `finish()` ([line 144](../../scripts/probes/status-summary.mjs#L144)): Prepares the way every result is given back.

### [scripts/probes/supabase.mjs](../../scripts/probes/supabase.mjs)

Checks the health of Supabase, the company that hosts the shared Furries PH database, for the status page at status.furries.ph. It runs on the monitor's side, never in a visitor's browser. It only reads: whether the database answers, whether sign-in is ready, and how full things are.

- **Function** `boundedText()` ([line 8](../../scripts/probes/supabase.mjs#L8)): Reads an answer as text, but gives up if it is too big. This protects the monitor from running out of memory.
- **Function** `capacity()` ([line 42](../../scripts/probes/supabase.mjs#L42)): Works out how full the database is from Supabase's list of measurements. It gives back connection and disk use, or nothing if any needed measurement is missing.
- **Function** `serverKey()` ([line 94](../../scripts/probes/supabase.mjs#L94)): Each server has its own connection budget; never average saturation away. Works out which server a measurement belongs to.
- **Function** `labelsKey()` ([line 129](../../scripts/probes/supabase.mjs#L129)): Turns all of a measurement's details into one label, so that two measurements of the same disk can be matched.
- **Function** `metricTotal()` ([line 202](../../scripts/probes/supabase.mjs#L202)): Adds up every measurement with a given name.
- **Function** `managementProjectRef()` ([line 225](../../scripts/probes/supabase.mjs#L225)): Finds the project's ID on Supabase.
- **Function** `managementUsage()` ([line 233](../../scripts/probes/supabase.mjs#L233)): Adds up how many requests Supabase handled recently. It gives nothing back if the figures look wrong.
- **Function** `createSupabaseMetricsLoader()` ([line 271](../../scripts/probes/supabase.mjs#L271)): { failed: true, elapsedMs } for a network error, timeout or oversized body. The caller validates the origin and key before the first call. Prepares a shared way to fetch Supabase's measurements, so that two checks can use one fetch in the same run.
- **Function** `load()` ([line 285](../../scripts/probes/supabase.mjs#L285)): Does the actual fetching.
- **Function** `probeSupabase()` ([line 338](../../scripts/probes/supabase.mjs#L338)): Runs one Supabase check and gives back a result for the status page: the status, a short message and the time taken.
- **Function** `result()` ([line 365](../../scripts/probes/supabase.mjs#L365)): Builds a result in the form that the status page expects.
- **Function** `gap()` ([line 385](../../scripts/probes/supabase.mjs#L385)): Builds a result for "we could not check this", which is shown as unknown and not as a failure.
- **Function** `management()` ([line 458](../../scripts/probes/supabase.mjs#L458)): Asks Supabase's management service, which has figures about the whole project.
- **Call** `GET https://api.supabase.com/v1/projects/{projectRef}{path}` ([line 466](../../scripts/probes/supabase.mjs#L466)): Sends the request.
- **Function** `formatBytes()` ([line 573](../../scripts/probes/supabase.mjs#L573)): Turns a size into readable units.
