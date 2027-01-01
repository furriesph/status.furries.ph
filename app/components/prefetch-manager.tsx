// This file makes the status site feel faster by quietly loading the pages a visitor is likely to open next, before they click.
// It is part of status.furries.ph and runs in the visitor's browser. It looks at the links on the current page and uses the rules in the prefetch learning file to decide which come first.

// React's tools for effects, state, references and shared context.
import { useContext, useEffect, useRef, useState } from 'react'
// React Router's tools for finding pages and loading them early.
import { matchRoutes, PrefetchPageLinks, UNSAFE_DataRouterContext, useLocation, useNavigation, useNavigationType } from 'react-router'
// The rules and the learning that this component uses, from prefetch-learning.ts.
import {
  // The addresses that are never loaded early.
  BASE_DENYLIST,
  // The storage key that turns prefetching off.
  PREFETCH_KILL_KEY,
  // The storage key for what was learned.
  PREFETCH_STORAGE_KEY,
  // Checks an address against the rules.
  isDeniedPath,
  // Checks whether the connection is good enough.
  networkAllowsPrefetch,
  // Turns an address into its general pattern.
  normalisePath,
  // Reads what was learned from its stored text.
  parseStore,
  // Puts the most likely links first.
  rankCandidates,
  // Records a move from one page to another.
  recordTransition,
  // The type of a rule.
  type DenyRule,
  // The type of the options for patterns.
  type NormaliseOptions,
// These pieces come from the site's own prefetch learning file, which holds the rules for what to load early and how to rank links.
// The description below first says what is loaded early: the code and styling for every link to this same site, without asking the backend for anything.
// It then says that a page may also supply its own ways to load extra code for every link, and to load real information only for the three likeliest links or one the visitor is pointing at.
// It ends with the ranking order: links this browser has learned are popular, then links visible on screen, then their order on the page. What is learned stays in the browser, and a saved setting can turn the whole feature off.
} from '../lib/prefetch-learning'

/**
 * Prefetches every same-origin link one level down from the current page.
 *
 * - Route code and CSS for every link, through PrefetchPageLinks. In this
 *   SPA build (ssr: false) PrefetchPageLinks only emits modulepreload and
 *   stylesheet links: there are no server loaders, and clientLoaders are
 *   never prefetched by React Router, so this path never calls the API.
 * - App-specific code warmers (lazy page chunks) for every link.
 * - App-specific data warmers only for the top 3 ranked links and for a link
 *   the pointer or focus rests on.
 *
 * Links are ranked by what this browser has learned (see prefetch-learning),
 * then by being in view, then by document order. Nothing leaves the browser.
 * Turn it all off with localStorage['fph-prefetch-off'] = '1'.
 */

// The settings that an app gives to this component.
export type PrefetchManagerProps = NormaliseOptions & {
  /** Extra path globs or patterns that must never be prefetched. */
  // Extra addresses this website never wants loaded ahead of time, added to the built-in list of blocked ones.
  denylist?: readonly DenyRule[]
  /** Warms page code that PrefetchPageLinks cannot see, such as lazy chunks. */
  // An optional job, supplied by the website using this piece, that downloads the code of a page before the visitor opens it.
  warmCode?: (pattern: string, href: string) => Promise<unknown> | void
  /** Warms page data. Called only for the top ranked links and on intent. */
  // An optional job that fetches a page's information early. It runs only for the likeliest links and for a link the visitor is pointing at.
  warmData?: (pattern: string, href: string) => Promise<unknown> | void
  /** Adds Speculation Rules document prefetch, for apps that serve real documents per route. */
  // An optional switch that also asks the browser itself to load likely pages early. It is off unless the website turns it on.
  speculationRules?: boolean
}

// A link that could be loaded early: its address, its pattern, whether it is on screen, and its place on the page.
type Candidate = { href: string; pattern: string; inView: boolean; order: number }
// The type of React Router's list of routes.
type Routes = Parameters<typeof matchRoutes>[0]

// The most jobs that run at the same time.
const MAX_CONCURRENT = 6
// The number of links whose data is loaded early.
const TOP_DATA_LINKS = 3
// The wait after a page change before looking for links, in milliseconds.
const SCAN_DEBOUNCE_MS = 200
// How long the pointer must rest on a link before it counts as interest.
const INTENT_DELAY_MS = 80
// After data fails to load, that pattern is left alone for 5 minutes.
const DATA_FAILURE_BACKOFF_MS = 5 * 60 * 1000
// Data that was loaded in the last 30 seconds is not loaded again.
const DATA_FRESH_MS = 30 * 1000

// Shared across navigations so a page reached next never repeats work.
// Patterns whose extra code has been loaded.
const warmedCode = new Set<string>()
// Routes whose code has been loaded.
const warmedPageLinks = new Set<string>()
// When the data for each address was last loaded.
const warmedData = new Map<string, number>()
// When the data for each pattern last failed.
const failedData = new Map<string, number>()
// Jobs that are waiting to start.
const queue: Array<() => Promise<unknown>> = []
// The number of jobs running now.
let active = 0

// Starts waiting jobs while there is room.
function pump() {
  // Goes on until the limit is reached or nothing is waiting.
  while (active < MAX_CONCURRENT && queue.length) {
    // Takes the oldest job.
    const task = queue.shift()!
    // Counts it as running.
    active += 1
    // Runs it, ignores a failure, then frees its place and starts the next one.
    void task().catch(() => undefined).finally(() => { active -= 1; pump() })
  }
}

// Adds a job to the list.
function enqueue(task: () => Promise<unknown>) {
  // Puts it at the end.
  queue.push(task)
  // Starts it now if there is room.
  pump()
}

// Checks whether prefetching is off for this visitor.
function prefetchDisabled(): boolean {
  // Reading storage can fail when the browser blocks it.
  try {
    // The off switch is set.
    if (window.localStorage.getItem(PREFETCH_KILL_KEY) === '1') return true
  // If the browser blocks saved storage, carries on without the off switch and without learning.
  } catch { /* storage blocked: keep going without learning */ }
  // Reads the connection details, which only some browsers give.
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
  // A slow or data-saving connection also turns it off.
  return !networkAllowsPrefetch(connection)
}

// Reads what this browser has learned.
function readStore() {
  // Starts with nothing learned when storage can't be read.
  try { return parseStore(window.localStorage.getItem(PREFETCH_STORAGE_KEY), Date.now()) } catch { return parseStore(null, Date.now()) }
}

// Saves that someone went from one page to another.
function learn(from: string, to: string) {
  // Saving can fail when storage is full or blocked.
  try {
    // Adds the move to what was learned.
    const next = recordTransition(readStore(), from, to, Date.now())
    // Saves the result.
    window.localStorage.setItem(PREFETCH_STORAGE_KEY, JSON.stringify(next))
  // If storage is full or blocked, the visit is simply not remembered and the visitor notices nothing.
  } catch { /* storage full or blocked */ }
}

// Returns a link's address if it may be loaded early, or null.
function linkTarget(anchor: HTMLAnchorElement, rules: readonly DenyRule[]): URL | null {
  // Skips downloads and links that opt out.
  if (anchor.hasAttribute('download') || anchor.closest('[data-no-prefetch]')) return null
  // Where the link opens.
  const target = anchor.getAttribute('target')
  // Skips links that open in another tab or frame.
  if (target && target !== '_self') return null
  // The address as written in the page.
  const raw = anchor.getAttribute('href')
  // Skips empty links and links within the page.
  if (!raw || raw.startsWith('#')) return null
  // Will hold the full address.
  let url: URL
  // Turns it into a full address, and skips it when that fails.
  try { url = new URL(anchor.href, window.location.href) } catch { return null }
  // Skips other sites.
  if (url.origin !== window.location.origin) return null
  // Skips the page that is already open.
  if (url.pathname === window.location.pathname && url.search === window.location.search) return null
  // Skips addresses that the rules forbid.
  if (isDeniedPath(url.pathname, url.search, rules)) return null
  // The link may be loaded early.
  return url
}

// Checks whether an element is on screen.
function inViewport(element: Element): boolean {
  // Its position and size.
  const rect = element.getBoundingClientRect()
  // Some part of it must be inside the window, and it must have a size.
  return rect.bottom > 0 && rect.right > 0 && rect.top < window.innerHeight && rect.left < window.innerWidth && (rect.width > 0 || rect.height > 0)
}

// The component. It shows nothing and only loads things early.
export function PrefetchManager({ patterns, idPrefixes, denylist = [], warmCode, warmData, speculationRules = false }: PrefetchManagerProps) {
  // The current address.
  const location = useLocation()
  // Whether a page change is happening.
  const navigation = useNavigation()
  // How the current page was reached, such as by a link or the back button.
  const navigationType = useNavigationType()
  // The addresses whose code is being loaded early.
  const [pageLinks, setPageLinks] = useState<string[]>([])
  // Keeps the pattern options where the effects can read them.
  const optionsRef = useRef({ patterns, idPrefixes })
  // Updates them on every render, without starting the effects again.
  optionsRef.current = { patterns, idPrefixes }
  // The shared rules together with this app's own.
  const rulesRef = useRef<readonly DenyRule[]>([...BASE_DENYLIST, ...denylist])
  // Keeps the rules up to date in the same way.
  rulesRef.current = [...BASE_DENYLIST, ...denylist]
  // The app's own loading functions.
  const warmRef = useRef({ warmCode, warmData })
  // Keeps them up to date in the same way.
  warmRef.current = { warmCode, warmData }
  // The pattern of the page before this one.
  const previousPattern = useRef<string | null>(null)
  // React Router's internal data, which holds the list of routes.
  const dataRouter = useContext(UNSAFE_DataRouterContext)
  // Keeps the routes where the effects can read them.
  const routesRef = useRef<Routes | null>(null)
  // Updates them on every render.
  routesRef.current = (dataRouter?.router.routes ?? null) as Routes | null
  // True when no page change is happening.
  const idle = navigation.state === 'idle'

  // Turns an address into its pattern with this app's options.
  const patternOf = (pathname: string) => normalisePath(pathname, optionsRef.current)
  // Route modules behind a path. Several paths can share one module (admin
  // renders every page from one route), so code is fetched once per module set.
  // Names the code files behind an address, so that pages with the same files are loaded once.
  const routeKeyOf = (pathname: string, pattern: string) => {
    // The app's routes.
    const routes = routesRef.current
    // The routes that match the address.
    const matches = routes ? matchRoutes(routes, pathname) : null
    // React Router's list of the file for each route.
    const manifest = (window as Window & { __reactRouterManifest?: { routes?: Record<string, { module?: string }> } }).__reactRouterManifest
    // Joins the file names, or uses the pattern when no route matches.
    return matches ? matches.map((match) => (match.route.id ? manifest?.routes?.[match.route.id]?.module : undefined) ?? match.route.id ?? pattern).join('>') : pattern
  }

  // Learning: record real link navigations as pattern to pattern.
  // Runs after each page change.
  useEffect(() => {
    // Waits until the change is finished.
    if (!idle) return
    // The pattern of this page.
    const current = patternOf(location.pathname)
    // The pattern of the page before it.
    const previous = previousPattern.current
    // Remembers this page for next time.
    previousPattern.current = current
    // Learns nothing while prefetching is off.
    if (prefetchDisabled()) return
    // This is the first page in this tab.
    if (previous === null) {
      // First page of this tab: learn from a same-origin referrer, such as a
      // full page load from another part of this site.
      // Reading the previous address can fail when it is malformed.
      try {
        // The page that led here, if the browser says so.
        const referrer = document.referrer ? new URL(document.referrer) : null
        // Learns from it only when it is on this site.
        if (referrer && referrer.origin === window.location.origin) learn(patternOf(referrer.pathname), current)
      // If the address of the previous page cannot be read, ignores it and learns nothing from it.
      } catch { /* ignore malformed referrers */ }
      // There is no earlier page in this tab to learn from.
      return
    }
    // Learns from links, but not from the back and forward buttons.
    if (navigationType === 'PUSH') learn(previous, current)
    // patternOf reads refs only, so it is not a dependency.
  // Runs again when a page change ends or the address changes.
  }, [idle, location.key])

  // Scanning: one level down, re-run after every navigation and DOM change.
  // Looks for links and loads them early.
  useEffect(() => {
    // Loads nothing during a page change or while prefetching is off.
    if (!idle || prefetchDisabled()) { setPageLinks([]); return }
    // True once this page is no longer showing.
    let cancelled = false
    // The timer for the next look at the page.
    let timer: number | undefined
    // The timer for the next group of links.
    let releaseTimer: number | undefined
    // The pattern of this page.
    const from = patternOf(location.pathname)

    // Loads a link's data early.
    const warmDataFor = (candidate: Candidate) => {
      // The app's function for loading data.
      const warm = warmRef.current.warmData
      // This app does not load data early.
      if (!warm) return
      // When this pattern last failed.
      const failedAt = failedData.get(candidate.pattern)
      // Skips it if that was in the last 5 minutes.
      if (failedAt && Date.now() - failedAt < DATA_FAILURE_BACKOFF_MS) return
      // When this address was last loaded.
      const warmedAt = warmedData.get(candidate.href)
      // Skips it if that was in the last 30 seconds.
      if (warmedAt && Date.now() - warmedAt < DATA_FRESH_MS) return
      // Marks it as loaded now, so it is not started twice.
      warmedData.set(candidate.href, Date.now())
      // Adds the job to the list.
      enqueue(async () => {
        // Loads the data. A failure starts the 5-minute wait and removes the mark.
        try { await warm(candidate.pattern, candidate.href) } catch (error) { failedData.set(candidate.pattern, Date.now()); warmedData.delete(candidate.href); throw error }
      })
    }

    // Loads a link's extra code early.
    const warmCodeFor = (candidate: Candidate) => {
      // The app's function for loading code.
      const warm = warmRef.current.warmCode
      // Skips it when the app has none or this pattern is done.
      if (!warm || warmedCode.has(candidate.pattern)) return
      // Marks the pattern as done.
      warmedCode.add(candidate.pattern)
      // Adds the job to the list.
      enqueue(async () => { await warm(candidate.pattern, candidate.href) })
    }

    // Finds every link on the page that may be loaded early, best first.
    const collect = (): Candidate[] => {
      // Addresses found so far.
      const seen = new Set<string>()
      // The links to return.
      const out: Candidate[] = []
      // Looks at every link in the page.
      document.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((anchor) => {
        // Checks the link against the rules.
        const url = linkTarget(anchor, rulesRef.current)
        // Skips links that are not allowed.
        if (!url) return
        // The address without the site's name.
        const href = url.pathname + url.search
        // Skips an address that was already found.
        if (seen.has(href)) return
        // Remembers the address.
        seen.add(href)
        // Adds the link with the details used for sorting.
        out.push({ href, pattern: patternOf(url.pathname), inView: inViewport(anchor), order: out.length })
      })
      // Sorts by what was learned, then by what is on screen, then by order on the page.
      return rankCandidates(readStore(), from, out)
    }

    // Finds links and starts loading them.
    const scan = () => {
      // Stops when the page has changed or prefetching is off.
      if (cancelled || prefetchDisabled()) return
      // The links, best first.
      const ranked = collect()
      // Route code: one representative link per pattern, released in waves of
      // at most six so the browser never gets a burst.
      // One link for each pattern.
      const byPattern: Candidate[] = []
      // Patterns found so far.
      const patternsSeen = new Set<string>()
      // Goes through the links in order.
      for (const candidate of ranked) {
        // Skips a pattern that already has a link.
        if (patternsSeen.has(candidate.pattern)) continue
        // Remembers the pattern.
        patternsSeen.add(candidate.pattern)
        // Keeps this link for it.
        byPattern.push(candidate)
      }
      // The code files of the current page, which are already loaded.
      const currentRoutes = routeKeyOf(location.pathname, from)
      // Code files that need no more work.
      const routeKeysSeen = new Set<string>([currentRoutes])
      // The links whose code is still needed.
      const fresh: Array<Candidate & { routeKey: string }> = []
      // Goes through one link for each pattern.
      for (const candidate of byPattern) {
        // The code files behind this link, ignoring its parameters.
        const routeKey = routeKeyOf(candidate.href.split('?')[0], candidate.pattern)
        // Skips files that are loaded or already planned.
        if (routeKeysSeen.has(routeKey) || warmedPageLinks.has(routeKey)) continue
        // Marks the files as planned.
        routeKeysSeen.add(routeKey)
        // Adds the link to the list.
        fresh.push({ ...candidate, routeKey })
      }
      // Stops an earlier run that was still releasing groups.
      window.clearTimeout(releaseTimer)
      // Starts one group of links, then plans the next.
      const release = (offset: number) => {
        // Stops when the page has changed.
        if (cancelled) return
        // The next six links.
        const wave = fresh.slice(offset, offset + MAX_CONCURRENT)
        // Stops when no links are left.
        if (!wave.length) return
        // Marks their files as loaded.
        wave.forEach((candidate) => warmedPageLinks.add(candidate.routeKey))
        // Adds them to the page, which starts the loading.
        setPageLinks((current) => [...new Set([...current, ...wave.map((candidate) => candidate.href)])])
        // Starts the next group after a quarter of a second.
        releaseTimer = window.setTimeout(() => release(offset + MAX_CONCURRENT), 250)
      }
      // Starts the first group.
      release(0)
      // Loads the extra code for every pattern.
      byPattern.forEach(warmCodeFor)
      // Loads the data for the three best links.
      ranked.slice(0, TOP_DATA_LINKS).forEach(warmDataFor)
      // Also asks the browser to fetch whole pages, when the app allows it.
      if (speculationRules) writeSpeculationRules(ranked)
    }

    // Plans a new look at the page.
    const schedule = () => {
      // Cancels the look that was planned before.
      window.clearTimeout(timer)
      // Waits a moment, so that many changes lead to one look.
      timer = window.setTimeout(() => {
        // The browser's way to run work when it is not busy. Some browsers don't have it.
        const idleCallback = (window as Window & { requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number }).requestIdleCallback
        // Looks when the browser is free, or after one second at the latest.
        if (idleCallback) idleCallback(scan, { timeout: 1000 })
        // Looks straight away in other browsers.
        else scan()
      // Waits 200 milliseconds (a fifth of a second) after the latest change, so a burst of page changes causes only one look at the links.
      }, SCAN_DEBOUNCE_MS)
    }

    // The timer for a link that the pointer rests on.
    let intentTimer: number | undefined
    // Runs when the pointer or keyboard focus moves to something.
    const onIntent = (event: Event) => {
      // The link at that place, if there is one.
      const anchor = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      // Forgets the previous link.
      window.clearTimeout(intentTimer)
      // Stops when it is not a link.
      if (!anchor) return
      // Waits a moment to see whether the pointer stays.
      intentTimer = window.setTimeout(() => {
        // Checks the link against the rules.
        const url = linkTarget(anchor, rulesRef.current)
        // Stops when it is not allowed or no longer useful.
        if (!url || cancelled || prefetchDisabled()) return
        // Describes the link in the same way as the others.
        const candidate: Candidate = { href: url.pathname + url.search, pattern: patternOf(url.pathname), inView: true, order: 0 }
        // The code files behind the link.
        const routeKey = routeKeyOf(url.pathname, candidate.pattern)
        // Continues only if the files are needed and are not the current page's.
        if (!warmedPageLinks.has(routeKey) && routeKey !== routeKeyOf(window.location.pathname, from)) {
          // Marks the files as loaded.
          warmedPageLinks.add(routeKey)
          // Adds the link to the page, which starts the loading.
          setPageLinks((current) => (current.includes(candidate.href) ? current : [...current, candidate.href]))
        }
        // Loads its extra code.
        warmCodeFor(candidate)
        // Loads its data.
        warmDataFor(candidate)
      // Waits 80 milliseconds first, so a pointer that only passes over a link does not trigger any loading.
      }, INTENT_DELAY_MS)
    }

    // Ignore the prefetch links this component adds, or it would rescan itself.
    // True for the kinds of tags that this component adds.
    const ownNode = (node: Node) => node.nodeName === 'LINK' || node.nodeName === 'SCRIPT'
    // Watches the page for changes.
    const observer = new MutationObserver((records) => {
      // Plans a new look when a link's address or any other part of the page changes.
      if (records.some((record) => record.type === 'attributes' || [...record.addedNodes, ...record.removedNodes].some((node) => !ownNode(node)))) schedule()
    })
    // Watches the whole page for added and removed parts and for changed link addresses.
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] })
    // Notices the pointer, without slowing down scrolling.
    document.addEventListener('pointerover', onIntent, { passive: true })
    // Notices keyboard focus.
    document.addEventListener('focusin', onIntent)
    // Plans the first look.
    schedule()
    // Cleans up when the page changes.
    return () => {
      // Tells everything that is still running to stop.
      cancelled = true
      // Stops watching the page.
      observer.disconnect()
      // Stops noticing the pointer.
      document.removeEventListener('pointerover', onIntent)
      // Stops noticing keyboard focus.
      document.removeEventListener('focusin', onIntent)
      // Cancels the planned look.
      window.clearTimeout(timer)
      // Cancels the next group.
      window.clearTimeout(releaseTimer)
      // Cancels the link that the pointer was on.
      window.clearTimeout(intentTimer)
      // Removes the early-loading tags.
      setPageLinks([])
    }
    // patternOf reads refs only, so it is not a dependency.
  // Runs again after a page change or when the setting changes.
  }, [idle, location.key, speculationRules])

  // Adds React Router's early-loading tags for each chosen address.
  return <>{pageLinks.map((href) => <PrefetchPageLinks key={href} page={href} />)}</>
}

// Tells the browser which whole pages to fetch early.
function writeSpeculationRules(ranked: Candidate[]) {
  // The browser's check for kinds of script it understands.
  const supports = (HTMLScriptElement as unknown as { supports?: (type: string) => boolean }).supports
  // Stops in browsers that don't know this feature.
  if (!supports?.('speculationrules')) return
  // Removes the earlier list.
  document.querySelectorAll('script[data-fph-prefetch-rules]').forEach((node) => node.remove())
  // Stops when there are no links.
  if (!ranked.length) return
  // The three best addresses.
  const top = ranked.slice(0, TOP_DATA_LINKS).map((candidate) => candidate.href)
  // All other addresses.
  const rest = ranked.slice(TOP_DATA_LINKS).map((candidate) => candidate.href)
  // Asks for the best ones straight away.
  const prefetch: Array<{ source: 'list'; urls: string[]; eagerness: string }> = [{ source: 'list', urls: top, eagerness: 'eager' }]
  // Asks for the others only when the visitor seems about to open them.
  if (rest.length) prefetch.push({ source: 'list', urls: rest, eagerness: 'moderate' })
  // Makes a script tag.
  const script = document.createElement('script')
  // Marks it as a list of rules, not code.
  script.type = 'speculationrules'
  // Marks it, so that it can be found and removed later.
  script.dataset.fphPrefetchRules = ''
  // Writes the rules as JSON.
  script.textContent = JSON.stringify({ prefetch })
  // Adds it to the page.
  document.head.append(script)
}
