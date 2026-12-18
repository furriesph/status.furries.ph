/**
 * Local-only link prefetch learning for Furries PH apps.
 *
 * Real navigations are stored as route pattern to route pattern counts in
 * localStorage, so the next page can prefetch its most likely links first.
 * Ids, tokens and slugs are reduced to ":id" before anything is stored, and
 * nothing here ever leaves the browser.
 *
 * This file is copied into each Furries PH app (no shared package). Keep it
 * free of imports and non-erasable TypeScript so Node can run its tests
 * directly.
 */

export const PREFETCH_STORAGE_KEY = 'fph-prefetch-v1'
export const PREFETCH_KILL_KEY = 'fph-prefetch-off'
export const PREFETCH_HALF_LIFE_MS = 14 * 24 * 60 * 60 * 1000
export const PREFETCH_MAX_PATTERNS = 200
export const PREFETCH_MAX_EDGES_PER_PATTERN = 40

export type PrefetchStore = {
  v: 1
  /** Time in ms when the counts were last decayed. */
  t: number
  /** from pattern -> to pattern -> decayed count */
  e: Record<string, Record<string, number>>
}

export type NormaliseOptions = {
  /** Route patterns from app/routes.ts, such as "/post/:postId". */
  patterns?: readonly string[]
  /** Static segments whose next segment is always an id or slug, such as "s". */
  idPrefixes?: readonly string[]
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const NUMBER = /^\d+$/
// Transaction and reference numbers: letter and digit groups joined by
// hyphens, such as FPH-2026-0001-37 (ISO 7064 check digits at the end).
const REFERENCE = /^(?=.*\d)[a-z0-9]{2,}(?:-[a-z0-9]+)+$/i
// Opaque tokens: long runs that mix letters and digits.
const TOKEN = /^(?=.*\d)(?=.*[a-z])[a-z0-9_.~-]{16,}$/i

function splitPath(pathname: string): string[] {
  let path = pathname.split(/[?#]/u)[0] || '/'
  try { path = decodeURI(path) } catch { /* keep the raw path */ }
  return path.split('/').filter(Boolean)
}

function isIdSegment(segment: string): boolean {
  return UUID.test(segment) || NUMBER.test(segment) || REFERENCE.test(segment) || TOKEN.test(segment)
}

type Match = { pattern: string[]; statics: number; splat: boolean }

function matchPattern(segments: string[], pattern: string): Match | null {
  const parts = pattern.split('/').filter(Boolean)
  let statics = 0
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index]
    if (part === '*') return { pattern: parts, statics, splat: true }
    const segment = segments[index]
    if (segment === undefined) return part.endsWith('?') ? { pattern: parts.slice(0, index), statics, splat: false } : null
    if (part.startsWith(':')) continue
    if (part.toLowerCase() !== segment.toLowerCase()) return null
    statics += 1
  }
  return segments.length === parts.length ? { pattern: parts, statics, splat: false } : null
}

/**
 * Turns a path into a route pattern with every dynamic part as ":id".
 * Known app patterns win; unknown paths fall back to id detection so a
 * uuid, number, reference number or token is never stored.
 */
export function normalisePath(pathname: string, options: NormaliseOptions = {}): string {
  const segments = splitPath(pathname)
  let best: Match | null = null
  for (const pattern of options.patterns ?? []) {
    const match = matchPattern(segments, pattern)
    if (!match || match.splat) continue
    if (!best || match.statics > best.statics) best = match
  }
  if (best) return '/' + best.pattern.map((part) => (part.startsWith(':') ? ':id' : part.toLowerCase())).join('/')
  const prefixes = new Set((options.idPrefixes ?? []).map((prefix) => prefix.toLowerCase()))
  const out: string[] = []
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index]
    const previous = segments[index - 1]?.toLowerCase()
    out.push(isIdSegment(segment) || (previous !== undefined && prefixes.has(previous) && out[index - 1] !== ':id') ? ':id' : segment.toLowerCase())
  }
  return '/' + out.join('/')
}

export function emptyStore(now: number): PrefetchStore {
  return { v: 1, t: now, e: {} }
}

export function parseStore(raw: string | null, now: number): PrefetchStore {
  if (!raw) return emptyStore(now)
  try {
    const value = JSON.parse(raw) as Partial<PrefetchStore>
    if (value && value.v === 1 && typeof value.t === 'number' && value.e && typeof value.e === 'object') return { v: 1, t: value.t, e: value.e }
  } catch { /* fall through to a fresh store */ }
  return emptyStore(now)
}

/** Applies half-life decay and drops counts that have faded out. */
export function decayStore(store: PrefetchStore, now: number, halfLifeMs = PREFETCH_HALF_LIFE_MS): PrefetchStore {
  const elapsed = now - store.t
  if (elapsed <= 0) return store
  const factor = Math.pow(0.5, elapsed / halfLifeMs)
  const e: PrefetchStore['e'] = {}
  for (const [from, edges] of Object.entries(store.e)) {
    const next: Record<string, number> = {}
    for (const [to, count] of Object.entries(edges)) {
      const value = count * factor
      if (value >= 0.05) next[to] = value
    }
    if (Object.keys(next).length) e[from] = next
  }
  return { v: 1, t: now, e }
}

function total(edges: Record<string, number>): number {
  let sum = 0
  for (const value of Object.values(edges)) sum += value
  return sum
}

/** Records one real navigation, then caps the store size. */
export function recordTransition(store: PrefetchStore, from: string, to: string, now: number): PrefetchStore {
  if (!from || !to || from === to) return store
  const decayed = decayStore(store, now)
  const edges = { ...(decayed.e[from] ?? {}) }
  edges[to] = (edges[to] ?? 0) + 1
  const ranked = Object.entries(edges).sort((a, b) => b[1] - a[1]).slice(0, PREFETCH_MAX_EDGES_PER_PATTERN)
  const e = { ...decayed.e, [from]: Object.fromEntries(ranked) }
  const froms = Object.keys(e)
  if (froms.length > PREFETCH_MAX_PATTERNS) {
    froms.sort((a, b) => total(e[b]) - total(e[a]))
    for (const drop of froms.slice(PREFETCH_MAX_PATTERNS)) delete e[drop]
  }
  return { v: 1, t: decayed.t, e }
}

export function learnedScore(store: PrefetchStore, from: string, to: string): number {
  return store.e[from]?.[to] ?? 0
}

export type RankInput = { href: string; pattern: string; inView: boolean; order: number }

/** Learned score first, then links in view, then document order. */
export function rankCandidates<T extends RankInput>(store: PrefetchStore, from: string, candidates: readonly T[]): T[] {
  return [...candidates].sort((a, b) =>
    learnedScore(store, from, b.pattern) - learnedScore(store, from, a.pattern)
    || Number(b.inView) - Number(a.inView)
    || a.order - b.order)
}

export type DenyRule = string | RegExp

function globToRegExp(glob: string): RegExp {
  const source = glob.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/gu, '\\$&')).join('.*')
  return new RegExp(`^${source}$`, 'i')
}

/** Paths that are never prefetched on any Furries PH app. */
export const BASE_DENYLIST: readonly DenyRule[] = [
  '/api/*', '*/api/*',
  '*logout*', '*log-out*', '*signout*', '*sign-out*',
  '*delete*', '*/remove*', '*wipe*', '*revoke*', '*unsubscribe*',
  '/cdn-cgi/*',
  /\.(?:pdf|zip|csv|json|xml|txt|ics|vcf|png|jpe?g|gif|webp|svg|mp4|mp3|apk|ipa|dmg|exe)$/i,
]

// Query parameters that carry a one-time secret or trigger an action.
const STATEFUL_QUERY = /(?:^|[?&])(?:action|confirm|token|code|otp|oobcode|signature|sig|key|invite|access_token|refresh_token|mode)=/i

export function isDeniedPath(pathname: string, search: string, rules: readonly DenyRule[]): boolean {
  if (STATEFUL_QUERY.test(search)) return true
  return rules.some((rule) => (typeof rule === 'string' ? globToRegExp(rule) : rule).test(pathname))
}

type ConnectionLike = { saveData?: boolean; effectiveType?: string }

/** False on Save-Data or very slow connections. */
export function networkAllowsPrefetch(connection: ConnectionLike | undefined | null): boolean {
  if (!connection) return true
  if (connection.saveData) return false
  return connection.effectiveType !== '2g' && connection.effectiveType !== 'slow-2g'
}
