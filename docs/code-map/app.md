# Code map: app

[Back to the list](README.md)

### [app/components/incidents.tsx](../../app/components/incidents.tsx)

Draws the incident reports and planned maintenance on status.furries.ph, so visitors can see what is wrong and what is being done. The entries come from the published status results. This file only displays them.

- **Function** `latestIncidentUpdateAt()` ([line 18](../../app/components/incidents.tsx#L18)): Finds when an incident was last updated, so the most recent can be shown first.
- **Function** `isActiveIncident()` ([line 29](../../app/components/incidents.tsx#L29)): Tells whether an incident is still going on.
- **Function** `IncidentEntry()` ([line 35](../../app/components/incidents.tsx#L35)): Shows one incident or maintenance entry. It needs the entry and the list of services, to show service names.
- **Function** `UpdatesPanel()` ([line 116](../../app/components/incidents.tsx#L116)): Shows the side panel with recent incidents, planned maintenance and a feed link.

### [app/components/prefetch-manager.tsx](../../app/components/prefetch-manager.tsx)

This file makes the status site feel faster by quietly loading the pages a visitor is likely to open next, before they click. It is part of status.furries.ph and runs in the visitor's browser. It looks at the links on the current page and uses the rules in the prefetch learning file to decide which come first.

- **Function** `pump()` ([line 103](../../app/components/prefetch-manager.tsx#L103)): Starts waiting jobs while there is room.
- **Function** `enqueue()` ([line 116](../../app/components/prefetch-manager.tsx#L116)): Adds a job to the list.
- **Function** `prefetchDisabled()` ([line 124](../../app/components/prefetch-manager.tsx#L124)): Checks whether prefetching is off for this visitor.
- **Function** `readStore()` ([line 138](../../app/components/prefetch-manager.tsx#L138)): Reads what this browser has learned.
- **Function** `learn()` ([line 144](../../app/components/prefetch-manager.tsx#L144)): Saves that someone went from one page to another.
- **Function** `linkTarget()` ([line 156](../../app/components/prefetch-manager.tsx#L156)): Returns a link's address if it may be loaded early, or null.
- **Function** `inViewport()` ([line 182](../../app/components/prefetch-manager.tsx#L182)): Checks whether an element is on screen.
- **Function** `PrefetchManager()` ([line 190](../../app/components/prefetch-manager.tsx#L190)): The component. It shows nothing and only loads things early.
- **Function** `patternOf()` ([line 223](../../app/components/prefetch-manager.tsx#L223)): Turns an address into its pattern with this app's options.
- **Function** `routeKeyOf()` ([line 227](../../app/components/prefetch-manager.tsx#L227)): Route modules behind a path. Several paths can share one module (admin renders every page from one route), so code is fetched once per module set. Names the code files behind an address, so that pages with the same files are loaded once.
- **Function** `warmDataFor()` ([line 287](../../app/components/prefetch-manager.tsx#L287)): Loads a link's data early.
- **Function** `warmCodeFor()` ([line 310](../../app/components/prefetch-manager.tsx#L310)): Loads a link's extra code early.
- **Function** `collect()` ([line 322](../../app/components/prefetch-manager.tsx#L322)): Finds every link on the page that may be loaded early, best first.
- **Function** `scan()` ([line 347](../../app/components/prefetch-manager.tsx#L347)): Finds links and starts loading them.
- **Function** `release()` ([line 387](../../app/components/prefetch-manager.tsx#L387)): Starts one group of links, then plans the next.
- **Function** `schedule()` ([line 412](../../app/components/prefetch-manager.tsx#L412)): Plans a new look at the page.
- **Function** `onIntent()` ([line 430](../../app/components/prefetch-manager.tsx#L430)): Runs when the pointer or keyboard focus moves to something.
- **Function** `ownNode()` ([line 464](../../app/components/prefetch-manager.tsx#L464)): Ignore the prefetch links this component adds, or it would rescan itself. True for the kinds of tags that this component adds.
- **Function** `writeSpeculationRules()` ([line 506](../../app/components/prefetch-manager.tsx#L506)): Tells the browser which whole pages to fetch early.

### [app/components/service-row.tsx](../../app/components/service-row.tsx)

Shows one service on the status page, with its current state, its last 30 days and details that open when clicked. status.furries.ph uses this to tell people whether each Furries PH service is up. It only shows results that were already collected, and does not test the services itself.

- **Function** `ServiceRow()` ([line 48](../../app/components/service-row.tsx#L48)): The row for one service. It is given the service and all collected results, and produces what the visitor sees.
- **Function** `MetricBar()` ([line 275](../../app/components/service-row.tsx#L275)): Shows one measurement with a bar. It is given the measurement and is used in the live section above.
- **Function** `serviceMetrics()` ([line 326](../../app/components/service-row.tsx#L326)): Builds the list of measurements for one service, for the row above to show.
- **Function** `productMetrics()` ([line 427](../../app/components/service-row.tsx#L427)): Reads figures from the check's message for the few services that have them, and turns them into measurements.
- **Function** `levelTone()` ([line 761](../../app/components/service-row.tsx#L761)): Picks the colour for an amount of use.
- **Function** `capacityTone()` ([line 767](../../app/components/service-row.tsx#L767)): Picks the colour for how full something is, such as a disk.
- **Function** `formatBytes()` ([line 773](../../app/components/service-row.tsx#L773)): Turns a file size in bytes into something easy to read.
- **Function** `parseByteLabel()` ([line 785](../../app/components/service-row.tsx#L785)): Does the opposite: turns a readable size back into a number of bytes.
- **Function** `diagnose()` ([line 798](../../app/components/service-row.tsx#L798)): Writes the "Diagnosis" part of a service's details: what was seen, possible causes and what to check next. The service row above shows the causes and the next check to visitors of status.furries.ph.
- **Function** `issueCauses()` ([line 856](../../app/components/service-row.tsx#L856)): Suggests likely causes by looking for certain words in the monitor's message. The first match wins.
- **Function** `formatAge()` ([line 870](../../app/components/service-row.tsx#L870)): Turns a length of time into short words, such as "5 min".
- **Function** `checkScope()` ([line 880](../../app/components/service-row.tsx#L880)): Says in plain words what a service's check covers and what it leaves out. It is shown under "What is measured".

### [app/components/theme-switcher.tsx](../../app/components/theme-switcher.tsx)

The small button and drop-down menu that let a visitor choose how the status page looks: match my device, light, midnight or AMOLED black. It is part of status.furries.ph, and it relies on the shared theme code in app/lib/theme.ts to remember the choice across Furries PH sites.

- **Function** `ThemeSwitcher()` ([line 28](../../app/components/theme-switcher.tsx#L28)): Builds the theme button and its menu. The page may pass extra style names to adjust its placement. What comes out is the visible control, and using it changes the look of the site.
- **Function** `sync()` ([line 49](../../app/components/theme-switcher.tsx#L49)): A small task that reads the saved choice, then updates both the picked option and the look being shown.
- **Function** `onPointerDown()` ([line 67](../../app/components/theme-switcher.tsx#L67)): A small task that closes the menu when the person presses anywhere outside it.
- **Function** `close()` ([line 77](../../app/components/theme-switcher.tsx#L77)): Closes the menu and, when asked, puts the keyboard position back on the button.
- **Function** `choose()` ([line 79](../../app/components/theme-switcher.tsx#L79)): Saves the look the person picked, then closes the menu and returns to the button.
- **Function** `onMenuKeyDown()` ([line 82](../../app/components/theme-switcher.tsx#L82)): Handles key presses inside the open menu, so it can be used without a mouse.
- **Function** `onTriggerKeyDown()` ([line 106](../../app/components/theme-switcher.tsx#L106)): Handles key presses on the button while the person is on it.

### [app/lib/prefetch-learning.ts](../../app/lib/prefetch-learning.ts)

Works out which page a visitor is likely to open next, so the site can load it early and make it feel faster. It learns only from counts kept in the visitor's own browser, strips personal ids out of addresses first, and sends nothing to any server. Each Furries PH app keeps its own copy of this file.

- **Function** `splitPath()` ([line 63](../../app/lib/prefetch-learning.ts#L63)): Splits an address into its parts.
- **Function** `isIdSegment()` ([line 73](../../app/lib/prefetch-learning.ts#L73)): Checks whether a part looks like an ID.
- **Function** `matchPattern()` ([line 82](../../app/lib/prefetch-learning.ts#L82)): Compares an address with one pattern, and returns null when they differ.
- **Function** `normalisePath()` ([line 116](../../app/lib/prefetch-learning.ts#L116)): Turns a page address into its general shape, such as "/post/:id", so habits can be learned without keeping identifiers. It takes the address plus optional known page shapes, and gives back the shape as text.
- **Function** `emptyStore()` ([line 150](../../app/lib/prefetch-learning.ts#L150)): Makes a store with nothing learned.
- **Function** `parseStore()` ([line 156](../../app/lib/prefetch-learning.ts#L156)): Reads the store from its saved text.
- **Function** `decayStore()` ([line 174](../../app/lib/prefetch-learning.ts#L174)): Applies half-life decay and drops counts that have faded out. Fades old habits so recent visits count more. It takes the saved habits and the current time, and gives back a faded copy. By default a habit loses half its strength every 14 days.
- **Function** `total()` ([line 202](../../app/lib/prefetch-learning.ts#L202)): Adds up all the counts for one page.
- **Function** `recordTransition()` ([line 214](../../app/lib/prefetch-learning.ts#L214)): Records one real navigation, then caps the store size. Adds one real move from one page type to another to the saved habits, and gives back the updated habits. It is what lets the app learn which page a visitor is likely to open next.
- **Function** `learnedScore()` ([line 241](../../app/lib/prefetch-learning.ts#L241)): How often this move was made, counting recent ones more.
- **Function** `rankCandidates()` ([line 252](../../app/lib/prefetch-learning.ts#L252)): Learned score first, then links in view, then document order. Puts the links on a page in order of how likely they are to be opened, so the best ones can be loaded early. It takes the learned habits, the current page type and the links, and gives back a newly ordered list without changing the original.
- **Function** `globToRegExp()` ([line 267](../../app/lib/prefetch-learning.ts#L267)): Turns text with stars into a regular expression.
- **Function** `isDeniedPath()` ([line 294](../../app/lib/prefetch-learning.ts#L294)): Checks whether an address must not be loaded early.
- **Function** `networkAllowsPrefetch()` ([line 306](../../app/lib/prefetch-learning.ts#L306)): False on Save-Data or very slow connections. Decides whether the visitor's connection is good enough to load pages early, answering yes or no.

### [app/lib/service-status.ts](../../app/lib/service-status.ts)

The rules that decide what each service on the status page is called: working, slow, down, under maintenance or unknown. It combines the latest automatic checks with incidents, and says "unknown" rather than guess when the checks are old or missing.

- **Function** `observationStaleMs()` ([line 21](../../app/lib/service-status.ts#L21)): Says how long a service's result stays current. It takes a service and gives back a length of time.
- **Function** `overallStatus()` ([line 47](../../app/lib/service-status.ts#L47)): Finds the one status for the whole platform. It takes the status of every service and gives back the worst of them.
- **Function** `isFresh()` ([line 59](../../app/lib/service-status.ts#L59)): Says whether a result is recent enough to trust.
- **Function** `activeIncident()` ([line 77](../../app/lib/service-status.ts#L77)): Says whether an incident is going on right now.
- **Function** `serviceStatus()` ([line 93](../../app/lib/service-status.ts#L93)): Works out the one status to show for a service.
- **Function** `monitoringGap()` ([line 144](../../app/lib/service-status.ts#L144)): Explains, in words for the page, why a service cannot be checked properly.

### [app/lib/status-feed.ts](../../app/lib/status-feed.ts)

Downloads the published status report that the status page shows. It tries several places in turn, so the page still works when one of them is slow, busy or broken.

- **Function** `decodeGitHubContents()` ([line 12](../../app/lib/status-feed.ts#L12)): Unpacks the report from the special wrapping that GitHub, the site that stores it, puts around files.
- **Function** `readSource()` ([line 39](../../app/lib/status-feed.ts#L39)): Tries to read the report from one place.
- **Function** `abort()` ([line 56](../../app/lib/status-feed.ts#L56)): Prepares the action that presses it.
- **Function** `loadSnapshot()` ([line 125](../../app/lib/status-feed.ts#L125)): Gets the report from the first place that gives a valid one.

### [app/lib/status.ts](../../app/lib/status.ts)

Shared tools for the status page: where the status report is found, what the statuses are called, and a strict check that a downloaded report is sound. It also prepares the 30-day history that is shown for each service.

- **Function** `publicUrl()` ([line 58](../../app/lib/status.ts#L58)): Accepts a web address from the settings only if it is safe to use, and otherwise gives back a spare one.
- **Function** `isDate()` ([line 126](../../app/lib/status.ts#L126)): Checks whether something is a real date.
- **Function** `isObject()` ([line 130](../../app/lib/status.ts#L130)): Checks whether something is a set of named values.
- **Function** `parseSnapshot()` ([line 134](../../app/lib/status.ts#L134)): Checks a downloaded report completely before the page trusts it. It takes the raw data and the known services, and gives back the report or an error.
- **Function** `observation()` ([line 138](../../app/lib/status.ts#L138)): Checks one result.
- **Function** `incident()` ([line 170](../../app/lib/status.ts#L170)): Checks one incident.
- **Function** `daily()` ([line 225](../../app/lib/status.ts#L225)): Checks one service's results for one day.
- **Function** `dailyHistory()` ([line 297](../../app/lib/status.ts#L297)): Prepares the last 30 days of one service, for the history shown on the page.

### [app/lib/theme.ts](../../app/lib/theme.ts)

The shared code that decides, applies and remembers the colour theme for the status page. The choice is kept in a cookie (a small note the browser stores) that every furries.ph site can read, so picking a theme on one site carries over to the others.

- **Function** `isThemePref()` ([line 26](../../app/lib/theme.ts#L26)): Checks whether a value is one of the allowed theme choices.
- **Function** `readThemePref()` ([line 32](../../app/lib/theme.ts#L32)): Reads the saved choice.
- **Function** `resolveTheme()` ([line 47](../../app/lib/theme.ts#L47)): Works out the theme to show in this browser.
- **Function** `applyTheme()` ([line 55](../../app/lib/theme.ts#L55)): Applies a choice to the page.
- **Function** `setThemePref()` ([line 75](../../app/lib/theme.ts#L75)): Saves a new choice and applies it.
- **Function** `watchSystemTheme()` ([line 93](../../app/lib/theme.ts#L93)): Keeps a \`system\` preference in step with the device setting. Safe to call repeatedly. Starts watching the device's light or dark setting, so the site changes along with it for people who chose "system".

### [app/lib/types.ts](../../app/lib/types.ts)

The agreed shapes of the data on the status page, so that every part of the site describes services and problems in the same way. These are only descriptions that help developers. They do nothing by themselves on the live page.

### [app/lib/usage-level.ts](../../app/lib/usage-level.ts)

Reads how busy the platform is from the messages in the status report. The report gives this in words and percentages, never as exact counts, and this file turns those words back into values the page can show.

- **Function** `readUsageLevel()` ([line 12](../../app/lib/usage-level.ts#L12)): The published level of one daily allowance, or null when the message has none. Finds the level of one daily allowance in a message.
- **Function** `readZoneShares()` ([line 34](../../app/lib/usage-level.ts#L34)): The published shares of refused and failed zone responses, or null when the message has none. Finds the share of requests that were refused or failed in the last 15 minutes.
- **Function** `read()` ([line 49](../../app/lib/usage-level.ts#L49)): A helper that prepares one share.

### [app/lib/use-status.ts](../../app/lib/use-status.ts)

Fetches the latest health of Furries PH services for status.furries.ph and keeps it up to date while the page is open. The status page uses it to know what to show: the services' state, whether it is loading, any error, and the current time.

- **Function** `useStatus()` ([line 23](../../app/lib/use-status.ts#L23)): Keeps the status information current. It takes the list of services to show and gives back the latest report plus a way to refresh it.
- **Function** `refresh()` ([line 35](../../app/lib/use-status.ts#L35)): Downloads the newest report. It runs when the page opens, every ten minutes, and whenever the page asks for it.

### [app/root.tsx](../../app/root.tsx)

The outer frame of status.furries.ph, the public page that shows whether Furries PH services are working. It provides the page's top bar, fonts, theme and icons, plus what to show while loading or when something goes wrong. The status information itself is on a separate page inside this frame.

- **Function** `Layout()` ([line 29](../../app/root.tsx#L29)): The HTML around every page.
- **Function** `App()` ([line 105](../../app/root.tsx#L105)): The app itself, shown inside the frame above.
- **Function** `HydrateFallback()` ([line 117](../../app/root.tsx#L117)): Shows a waiting message while the site's code is still starting up, so people do not see a blank page.
- **Function** `ErrorBoundary()` ([line 135](../../app/root.tsx#L135)): Shown when a page fails or does not exist.

### [app/routes.ts](../../app/routes.ts)

The list of pages on status.furries.ph. There is only one: the platform status page. The site's framework reads this list to know which file to show for each web address.

- **Page** `/ (home), file routes/status.tsx` ([line 7](../../app/routes.ts#L7)): Opens the status page at the site's start address.

### [app/routes/status.tsx](../../app/routes/status.tsx)

The main page of status.furries.ph, which shows visitors whether each part of the Furries PH platform is working. It combines a fixed list of services with the latest results published by the automatic checks. It has three views: services, incident history and an explanation of the checks.

- **Function** `meta()` ([line 37](../../app/routes/status.tsx#L37)): Gives browsers and search engines the page's title and description.
- **Function** `StatusPage()` ([line 53](../../app/routes/status.tsx#L53)): Draws the whole status page for a visitor.
- **Function** `sync()` ([line 65](../../app/routes/status.tsx#L65)): A helper that looks at the end of the page's address.

### [app/styles.css](../../app/styles.css)

The look of status.furries.ph, the public page that shows whether Furries PH services are working. This part styles the service history bars, the service details, the incident updates, the footer and the layout on small screens.
