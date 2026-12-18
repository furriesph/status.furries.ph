import { useContext, useEffect, useRef, useState } from 'react'
import { matchRoutes, PrefetchPageLinks, UNSAFE_DataRouterContext, useLocation, useNavigation, useNavigationType } from 'react-router'
import {
  BASE_DENYLIST,
  PREFETCH_KILL_KEY,
  PREFETCH_STORAGE_KEY,
  isDeniedPath,
  networkAllowsPrefetch,
  normalisePath,
  parseStore,
  rankCandidates,
  recordTransition,
  type DenyRule,
  type NormaliseOptions,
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

export type PrefetchManagerProps = NormaliseOptions & {
  /** Extra path globs or patterns that must never be prefetched. */
  denylist?: readonly DenyRule[]
  /** Warms page code that PrefetchPageLinks cannot see, such as lazy chunks. */
  warmCode?: (pattern: string, href: string) => Promise<unknown> | void
  /** Warms page data. Called only for the top ranked links and on intent. */
  warmData?: (pattern: string, href: string) => Promise<unknown> | void
  /** Adds Speculation Rules document prefetch, for apps that serve real documents per route. */
  speculationRules?: boolean
}

type Candidate = { href: string; pattern: string; inView: boolean; order: number }
type Routes = Parameters<typeof matchRoutes>[0]

const MAX_CONCURRENT = 6
const TOP_DATA_LINKS = 3
const SCAN_DEBOUNCE_MS = 200
const INTENT_DELAY_MS = 80
const DATA_FAILURE_BACKOFF_MS = 5 * 60 * 1000
const DATA_FRESH_MS = 30 * 1000

// Shared across navigations so a page reached next never repeats work.
const warmedCode = new Set<string>()
const warmedPageLinks = new Set<string>()
const warmedData = new Map<string, number>()
const failedData = new Map<string, number>()
const queue: Array<() => Promise<unknown>> = []
let active = 0

function pump() {
  while (active < MAX_CONCURRENT && queue.length) {
    const task = queue.shift()!
    active += 1
    void task().catch(() => undefined).finally(() => { active -= 1; pump() })
  }
}

function enqueue(task: () => Promise<unknown>) {
  queue.push(task)
  pump()
}

function prefetchDisabled(): boolean {
  try {
    if (window.localStorage.getItem(PREFETCH_KILL_KEY) === '1') return true
  } catch { /* storage blocked: keep going without learning */ }
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
  return !networkAllowsPrefetch(connection)
}

function readStore() {
  try { return parseStore(window.localStorage.getItem(PREFETCH_STORAGE_KEY), Date.now()) } catch { return parseStore(null, Date.now()) }
}

function learn(from: string, to: string) {
  try {
    const next = recordTransition(readStore(), from, to, Date.now())
    window.localStorage.setItem(PREFETCH_STORAGE_KEY, JSON.stringify(next))
  } catch { /* storage full or blocked */ }
}

function linkTarget(anchor: HTMLAnchorElement, rules: readonly DenyRule[]): URL | null {
  if (anchor.hasAttribute('download') || anchor.closest('[data-no-prefetch]')) return null
  const target = anchor.getAttribute('target')
  if (target && target !== '_self') return null
  const raw = anchor.getAttribute('href')
  if (!raw || raw.startsWith('#')) return null
  let url: URL
  try { url = new URL(anchor.href, window.location.href) } catch { return null }
  if (url.origin !== window.location.origin) return null
  if (url.pathname === window.location.pathname && url.search === window.location.search) return null
  if (isDeniedPath(url.pathname, url.search, rules)) return null
  return url
}

function inViewport(element: Element): boolean {
  const rect = element.getBoundingClientRect()
  return rect.bottom > 0 && rect.right > 0 && rect.top < window.innerHeight && rect.left < window.innerWidth && (rect.width > 0 || rect.height > 0)
}

export function PrefetchManager({ patterns, idPrefixes, denylist = [], warmCode, warmData, speculationRules = false }: PrefetchManagerProps) {
  const location = useLocation()
  const navigation = useNavigation()
  const navigationType = useNavigationType()
  const [pageLinks, setPageLinks] = useState<string[]>([])
  const optionsRef = useRef({ patterns, idPrefixes })
  optionsRef.current = { patterns, idPrefixes }
  const rulesRef = useRef<readonly DenyRule[]>([...BASE_DENYLIST, ...denylist])
  rulesRef.current = [...BASE_DENYLIST, ...denylist]
  const warmRef = useRef({ warmCode, warmData })
  warmRef.current = { warmCode, warmData }
  const previousPattern = useRef<string | null>(null)
  const dataRouter = useContext(UNSAFE_DataRouterContext)
  const routesRef = useRef<Routes | null>(null)
  routesRef.current = (dataRouter?.router.routes ?? null) as Routes | null
  const idle = navigation.state === 'idle'

  const patternOf = (pathname: string) => normalisePath(pathname, optionsRef.current)
  // Route modules behind a path. Several paths can share one module (admin
  // renders every page from one route), so code is fetched once per module set.
  const routeKeyOf = (pathname: string, pattern: string) => {
    const routes = routesRef.current
    const matches = routes ? matchRoutes(routes, pathname) : null
    const manifest = (window as Window & { __reactRouterManifest?: { routes?: Record<string, { module?: string }> } }).__reactRouterManifest
    return matches ? matches.map((match) => (match.route.id ? manifest?.routes?.[match.route.id]?.module : undefined) ?? match.route.id ?? pattern).join('>') : pattern
  }

  // Learning: record real link navigations as pattern to pattern.
  useEffect(() => {
    if (!idle) return
    const current = patternOf(location.pathname)
    const previous = previousPattern.current
    previousPattern.current = current
    if (prefetchDisabled()) return
    if (previous === null) {
      // First page of this tab: learn from a same-origin referrer, such as a
      // full page load from another part of this site.
      try {
        const referrer = document.referrer ? new URL(document.referrer) : null
        if (referrer && referrer.origin === window.location.origin) learn(patternOf(referrer.pathname), current)
      } catch { /* ignore malformed referrers */ }
      return
    }
    if (navigationType === 'PUSH') learn(previous, current)
    // patternOf reads refs only, so it is not a dependency.
  }, [idle, location.key])

  // Scanning: one level down, re-run after every navigation and DOM change.
  useEffect(() => {
    if (!idle || prefetchDisabled()) { setPageLinks([]); return }
    let cancelled = false
    let timer: number | undefined
    let releaseTimer: number | undefined
    const from = patternOf(location.pathname)

    const warmDataFor = (candidate: Candidate) => {
      const warm = warmRef.current.warmData
      if (!warm) return
      const failedAt = failedData.get(candidate.pattern)
      if (failedAt && Date.now() - failedAt < DATA_FAILURE_BACKOFF_MS) return
      const warmedAt = warmedData.get(candidate.href)
      if (warmedAt && Date.now() - warmedAt < DATA_FRESH_MS) return
      warmedData.set(candidate.href, Date.now())
      enqueue(async () => {
        try { await warm(candidate.pattern, candidate.href) } catch (error) { failedData.set(candidate.pattern, Date.now()); warmedData.delete(candidate.href); throw error }
      })
    }

    const warmCodeFor = (candidate: Candidate) => {
      const warm = warmRef.current.warmCode
      if (!warm || warmedCode.has(candidate.pattern)) return
      warmedCode.add(candidate.pattern)
      enqueue(async () => { await warm(candidate.pattern, candidate.href) })
    }

    const collect = (): Candidate[] => {
      const seen = new Set<string>()
      const out: Candidate[] = []
      document.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((anchor) => {
        const url = linkTarget(anchor, rulesRef.current)
        if (!url) return
        const href = url.pathname + url.search
        if (seen.has(href)) return
        seen.add(href)
        out.push({ href, pattern: patternOf(url.pathname), inView: inViewport(anchor), order: out.length })
      })
      return rankCandidates(readStore(), from, out)
    }

    const scan = () => {
      if (cancelled || prefetchDisabled()) return
      const ranked = collect()
      // Route code: one representative link per pattern, released in waves of
      // at most six so the browser never gets a burst.
      const byPattern: Candidate[] = []
      const patternsSeen = new Set<string>()
      for (const candidate of ranked) {
        if (patternsSeen.has(candidate.pattern)) continue
        patternsSeen.add(candidate.pattern)
        byPattern.push(candidate)
      }
      const currentRoutes = routeKeyOf(location.pathname, from)
      const routeKeysSeen = new Set<string>([currentRoutes])
      const fresh: Array<Candidate & { routeKey: string }> = []
      for (const candidate of byPattern) {
        const routeKey = routeKeyOf(candidate.href.split('?')[0], candidate.pattern)
        if (routeKeysSeen.has(routeKey) || warmedPageLinks.has(routeKey)) continue
        routeKeysSeen.add(routeKey)
        fresh.push({ ...candidate, routeKey })
      }
      window.clearTimeout(releaseTimer)
      const release = (offset: number) => {
        if (cancelled) return
        const wave = fresh.slice(offset, offset + MAX_CONCURRENT)
        if (!wave.length) return
        wave.forEach((candidate) => warmedPageLinks.add(candidate.routeKey))
        setPageLinks((current) => [...new Set([...current, ...wave.map((candidate) => candidate.href)])])
        releaseTimer = window.setTimeout(() => release(offset + MAX_CONCURRENT), 250)
      }
      release(0)
      byPattern.forEach(warmCodeFor)
      ranked.slice(0, TOP_DATA_LINKS).forEach(warmDataFor)
      if (speculationRules) writeSpeculationRules(ranked)
    }

    const schedule = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        const idleCallback = (window as Window & { requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number }).requestIdleCallback
        if (idleCallback) idleCallback(scan, { timeout: 1000 })
        else scan()
      }, SCAN_DEBOUNCE_MS)
    }

    let intentTimer: number | undefined
    const onIntent = (event: Event) => {
      const anchor = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      window.clearTimeout(intentTimer)
      if (!anchor) return
      intentTimer = window.setTimeout(() => {
        const url = linkTarget(anchor, rulesRef.current)
        if (!url || cancelled || prefetchDisabled()) return
        const candidate: Candidate = { href: url.pathname + url.search, pattern: patternOf(url.pathname), inView: true, order: 0 }
        const routeKey = routeKeyOf(url.pathname, candidate.pattern)
        if (!warmedPageLinks.has(routeKey) && routeKey !== routeKeyOf(window.location.pathname, from)) {
          warmedPageLinks.add(routeKey)
          setPageLinks((current) => (current.includes(candidate.href) ? current : [...current, candidate.href]))
        }
        warmCodeFor(candidate)
        warmDataFor(candidate)
      }, INTENT_DELAY_MS)
    }

    // Ignore the prefetch links this component adds, or it would rescan itself.
    const ownNode = (node: Node) => node.nodeName === 'LINK' || node.nodeName === 'SCRIPT'
    const observer = new MutationObserver((records) => {
      if (records.some((record) => record.type === 'attributes' || [...record.addedNodes, ...record.removedNodes].some((node) => !ownNode(node)))) schedule()
    })
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] })
    document.addEventListener('pointerover', onIntent, { passive: true })
    document.addEventListener('focusin', onIntent)
    schedule()
    return () => {
      cancelled = true
      observer.disconnect()
      document.removeEventListener('pointerover', onIntent)
      document.removeEventListener('focusin', onIntent)
      window.clearTimeout(timer)
      window.clearTimeout(releaseTimer)
      window.clearTimeout(intentTimer)
      setPageLinks([])
    }
    // patternOf reads refs only, so it is not a dependency.
  }, [idle, location.key, speculationRules])

  return <>{pageLinks.map((href) => <PrefetchPageLinks key={href} page={href} />)}</>
}

function writeSpeculationRules(ranked: Candidate[]) {
  const supports = (HTMLScriptElement as unknown as { supports?: (type: string) => boolean }).supports
  if (!supports?.('speculationrules')) return
  document.querySelectorAll('script[data-fph-prefetch-rules]').forEach((node) => node.remove())
  if (!ranked.length) return
  const top = ranked.slice(0, TOP_DATA_LINKS).map((candidate) => candidate.href)
  const rest = ranked.slice(TOP_DATA_LINKS).map((candidate) => candidate.href)
  const prefetch: Array<{ source: 'list'; urls: string[]; eagerness: string }> = [{ source: 'list', urls: top, eagerness: 'eager' }]
  if (rest.length) prefetch.push({ source: 'list', urls: rest, eagerness: 'moderate' })
  const script = document.createElement('script')
  script.type = 'speculationrules'
  script.dataset.fphPrefetchRules = ''
  script.textContent = JSON.stringify({ prefetch })
  document.head.append(script)
}
