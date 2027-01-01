// Works out which page a visitor is likely to open next, so the site can load it early and make it feel faster.
// It learns only from counts kept in the visitor's own browser, strips personal ids out of addresses first, and sends nothing to any server. Each Furries PH app keeps its own copy of this file.

/**
 * Link prefetch learning for Furries PH apps.
 *
 * Real navigations are stored as route pattern to route pattern counts in
 * localStorage, so the next page can prefetch its most likely links first.
 * Ids, tokens and slugs are reduced to ":id" before anything is stored. This
 * file sends nothing.
 *
 * This file is copied into each Furries PH app (no shared package). Keep it
 * free of imports and non-erasable TypeScript so Node can run its tests
 * directly.
 */

// The storage key for what was learned.
export const PREFETCH_STORAGE_KEY = 'fph-prefetch-v1'
// The storage key that turns prefetching off when it is "1".
export const PREFETCH_KILL_KEY = 'fph-prefetch-off'
// After 14 days, a count is worth half as much.
export const PREFETCH_HALF_LIFE_MS = 14 * 24 * 60 * 60 * 1000
// The most pages that are remembered.
export const PREFETCH_MAX_PATTERNS = 200
// The most next pages that are remembered for each page.
export const PREFETCH_MAX_EDGES_PER_PATTERN = 40

// What is kept in the browser's storage.
export type PrefetchStore = {
  // The version number of the saved data, always 1, so that data in any other layout is ignored.
  v: 1
  /** Time in ms when the counts were last decayed. */
  // The moment the counts were last faded, as a computer clock time in thousandths of a second.
  t: number
  /** from pattern -> to pattern -> decayed count */
  // The learned habits: for each page type, which page types people went to next and how strongly.
  e: Record<string, Record<string, number>>
}

// Options for turning an address into a pattern.
export type NormaliseOptions = {
  /** Route patterns from app/routes.ts, such as "/post/:postId". */
  // The app's known page addresses, which may be left out.
  patterns?: readonly string[]
  /** Static segments whose next segment is always an id or slug, such as "s". */
  // Address parts, such as "s", that are always followed by an identifier; this may also be left out.
  idPrefixes?: readonly string[]
}

// Matches a UUID.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
// Matches a whole number.
const NUMBER = /^\d+$/
// Transaction and reference numbers: letter and digit groups joined by
// hyphens, such as FPH-2026-0001-37 (ISO 7064 check digits at the end).
// Recognises transaction and reference numbers: groups of letters and digits joined by hyphens, with at least one digit.
const REFERENCE = /^(?=.*\d)[a-z0-9]{2,}(?:-[a-z0-9]+)+$/i
// Opaque tokens: long runs that mix letters and digits.
// Recognises tokens, long secret-looking codes of 16 or more characters that mix letters and digits.
const TOKEN = /^(?=.*\d)(?=.*[a-z])[a-z0-9_.~-]{16,}$/i

// Splits an address into its parts.
function splitPath(pathname: string): string[] {
  // Removes the parameters and the fragment.
  let path = pathname.split(/[?#]/u)[0] || '/'
  // Turns codes such as %20 into normal characters.
  try { path = decodeURI(path) } catch { /* keep the raw path */ }
  // Splits at each slash and drops empty parts.
  return path.split('/').filter(Boolean)
}

// Checks whether a part looks like an ID.
function isIdSegment(segment: string): boolean {
  // Any one of the four forms counts.
  return UUID.test(segment) || NUMBER.test(segment) || REFERENCE.test(segment) || TOKEN.test(segment)
}

// How an address matched a pattern: the pattern's parts, how many were fixed words, and whether it was a catch-all.
type Match = { pattern: string[]; statics: number; splat: boolean }

// Compares an address with one pattern, and returns null when they differ.
function matchPattern(segments: string[], pattern: string): Match | null {
  // The pattern's parts.
  const parts = pattern.split('/').filter(Boolean)
  // Counts the fixed words that match.
  let statics = 0
  // Compares the parts one by one.
  for (let index = 0; index < parts.length; index += 1) {
    // This part of the pattern.
    const part = parts[index]
    // A star matches everything that is left.
    if (part === '*') return { pattern: parts, statics, splat: true }
    // The same part of the address.
    const segment = segments[index]
    // The address ended early, which is fine only when this part is optional.
    if (segment === undefined) return part.endsWith('?') ? { pattern: parts.slice(0, index), statics, splat: false } : null
    // A part such as :id matches anything.
    if (part.startsWith(':')) continue
    // A fixed word must be the same, ignoring capital letters.
    if (part.toLowerCase() !== segment.toLowerCase()) return null
    // Counts the match.
    statics += 1
  }
  // Matches only when both have the same number of parts.
  return segments.length === parts.length ? { pattern: parts, statics, splat: false } : null
// The next tool turns a page address into a general shape, replacing every changing part with ":id". Known page shapes are used first, and for unknown addresses it spots ids, numbers, reference numbers and tokens so they are not stored.
}

/**
 * Turns a path into a route pattern with every dynamic part as ":id".
 * Known app patterns win; unknown paths fall back to id detection so a
 * uuid, number, reference number or token is never stored.
 */
// Turns a page address into its general shape, such as "/post/:id", so habits can be learned without keeping identifiers.
// It takes the address plus optional known page shapes, and gives back the shape as text.
export function normalisePath(pathname: string, options: NormaliseOptions = {}): string {
  // The address's parts.
  const segments = splitPath(pathname)
  // The best match so far.
  let best: Match | null = null
  // Tries each pattern that the app knows.
  for (const pattern of options.patterns ?? []) {
    // Compares the address with it.
    const match = matchPattern(segments, pattern)
    // Skips patterns that don't match or that match everything.
    if (!match || match.splat) continue
    // Prefers the pattern with the most fixed words.
    if (!best || match.statics > best.statics) best = match
  }
  // Writes the best pattern, with :id for each changing part.
  if (best) return '/' + best.pattern.map((part) => (part.startsWith(':') ? ':id' : part.toLowerCase())).join('/')
  // Words that are always followed by an ID.
  const prefixes = new Set((options.idPrefixes ?? []).map((prefix) => prefix.toLowerCase()))
  // The parts of the result.
  const out: string[] = []
  // Goes through the address when no pattern matched.
  for (let index = 0; index < segments.length; index += 1) {
    // This part.
    const segment = segments[index]
    // The part before it.
    const previous = segments[index - 1]?.toLowerCase()
    // Uses :id when the part looks like an ID or follows one of those words, and otherwise the part itself.
    out.push(isIdSegment(segment) || (previous !== undefined && prefixes.has(previous) && out[index - 1] !== ':id') ? ':id' : segment.toLowerCase())
  }
  // Joins the parts into an address.
  return '/' + out.join('/')
}

// Makes a store with nothing learned.
export function emptyStore(now: number): PrefetchStore {
  // Version 1, the current time and no moves.
  return { v: 1, t: now, e: {} }
}

// Reads the store from its saved text.
export function parseStore(raw: string | null, now: number): PrefetchStore {
  // Nothing was saved yet.
  if (!raw) return emptyStore(now)
  // The text may be damaged.
  try {
    // Reads the JSON.
    const value = JSON.parse(raw) as Partial<PrefetchStore>
    // Uses it only when it has the expected version and form.
    if (value && value.v === 1 && typeof value.t === 'number' && value.e && typeof value.e === 'object') return { v: 1, t: value.t, e: value.e }
  // If the saved habits cannot be read, ignores the problem and carries on to start fresh.
  } catch { /* fall through to a fresh store */ }
  // Starts again with an empty store.
  return emptyStore(now)
}

/** Applies half-life decay and drops counts that have faded out. */
// Fades old habits so recent visits count more. It takes the saved habits and the current time, and gives back a faded copy.
// By default a habit loses half its strength every 14 days.
export function decayStore(store: PrefetchStore, now: number, halfLifeMs = PREFETCH_HALF_LIFE_MS): PrefetchStore {
  // The time since the counts were last reduced.
  const elapsed = now - store.t
  // Changes nothing when no time has passed.
  if (elapsed <= 0) return store
  // How much of each count is left.
  const factor = Math.pow(0.5, elapsed / halfLifeMs)
  // The new counts.
  const e: PrefetchStore['e'] = {}
  // Goes through each page.
  for (const [from, edges] of Object.entries(store.e)) {
    // The new counts for this page.
    const next: Record<string, number> = {}
    // Goes through each next page.
    for (const [to, count] of Object.entries(edges)) {
      // Reduces the count.
      const value = count * factor
      // Keeps it unless almost nothing is left.
      if (value >= 0.05) next[to] = value
    }
    // Keeps the page if it still has any next pages.
    if (Object.keys(next).length) e[from] = next
  }
  // Returns the reduced counts with the new time.
  return { v: 1, t: now, e }
}

// Adds up all the counts for one page.
function total(edges: Record<string, number>): number {
  // Starts at zero.
  let sum = 0
  // Adds each count.
  for (const value of Object.values(edges)) sum += value
  // Returns the total.
  return sum
}

/** Records one real navigation, then caps the store size. */
// Adds one real move from one page type to another to the saved habits, and gives back the updated habits.
// It is what lets the app learn which page a visitor is likely to open next.
export function recordTransition(store: PrefetchStore, from: string, to: string, now: number): PrefetchStore {
  // Ignores empty pages and moves to the same page.
  if (!from || !to || from === to) return store
  // Reduces the old counts first.
  const decayed = decayStore(store, now)
  // Copies the counts for this page.
  const edges = { ...(decayed.e[from] ?? {}) }
  // Adds one for this move.
  edges[to] = (edges[to] ?? 0) + 1
  // Keeps the 40 highest counts.
  const ranked = Object.entries(edges).sort((a, b) => b[1] - a[1]).slice(0, PREFETCH_MAX_EDGES_PER_PATTERN)
  // Puts them back with the other pages.
  const e = { ...decayed.e, [from]: Object.fromEntries(ranked) }
  // Every page that is remembered.
  const froms = Object.keys(e)
  // There are too many pages.
  if (froms.length > PREFETCH_MAX_PATTERNS) {
    // Sorts them by their total, highest first.
    froms.sort((a, b) => total(e[b]) - total(e[a]))
    // Forgets the pages past the limit.
    for (const drop of froms.slice(PREFETCH_MAX_PATTERNS)) delete e[drop]
  }
  // Returns the new store.
  return { v: 1, t: decayed.t, e }
}

// How often this move was made, counting recent ones more.
export function learnedScore(store: PrefetchStore, from: string, to: string): number {
  // Zero when it was never made.
  return store.e[from]?.[to] ?? 0
}

// What is needed to sort a link.
export type RankInput = { href: string; pattern: string; inView: boolean; order: number }

/** Learned score first, then links in view, then document order. */
// Puts the links on a page in order of how likely they are to be opened, so the best ones can be loaded early.
// It takes the learned habits, the current page type and the links, and gives back a newly ordered list without changing the original.
export function rankCandidates<T extends RankInput>(store: PrefetchStore, from: string, candidates: readonly T[]): T[] {
  // Sorts a copy, so that the original list stays as it is.
  return [...candidates].sort((a, b) =>
    // First, the link that was used more often.
    learnedScore(store, from, b.pattern) - learnedScore(store, from, a.pattern)
    // Then, the link that is on screen.
    || Number(b.inView) - Number(a.inView)
    // Then, the link that comes first on the page.
    || a.order - b.order)
}

// A rule is text with stars, or a regular expression.
export type DenyRule = string | RegExp

// Turns text with stars into a regular expression.
function globToRegExp(glob: string): RegExp {
  // Makes other special characters plain, and lets each star match anything.
  const source = glob.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/gu, '\\$&')).join('.*')
  // The whole address must match, ignoring capital letters.
  return new RegExp(`^${source}$`, 'i')
}

/** Paths that are never prefetched on any Furries PH app. */
// The shared list of addresses that must never be loaded early, because opening them could change something or download a file.
export const BASE_DENYLIST: readonly DenyRule[] = [
  // API addresses.
  '/api/*', '*/api/*',
  // Signing out.
  '*logout*', '*log-out*', '*signout*', '*sign-out*',
  // Deleting, removing, withdrawing and unsubscribing.
  '*delete*', '*/remove*', '*wipe*', '*revoke*', '*unsubscribe*',
  // Cloudflare's own addresses.
  '/cdn-cgi/*',
  // Files, such as documents, pictures and installers.
  /\.(?:pdf|zip|csv|json|xml|txt|ics|vcf|png|jpe?g|gif|webp|svg|mp4|mp3|apk|ipa|dmg|exe)$/i,
]

// Query parameters that carry a one-time secret or trigger an action.
// Matches parameters such as token, code and action.
const STATEFUL_QUERY = /(?:^|[?&])(?:action|confirm|token|code|otp|oobcode|signature|sig|key|invite|access_token|refresh_token|mode)=/i

// Checks whether an address must not be loaded early.
export function isDeniedPath(pathname: string, search: string, rules: readonly DenyRule[]): boolean {
  // Its parameters are risky.
  if (STATEFUL_QUERY.test(search)) return true
  // One of the rules matches the path.
  return rules.some((rule) => (typeof rule === 'string' ? globToRegExp(rule) : rule).test(pathname))
}

// The parts of the browser's connection details that are used here.
type ConnectionLike = { saveData?: boolean; effectiveType?: string }

/** False on Save-Data or very slow connections. */
// Decides whether the visitor's connection is good enough to load pages early, answering yes or no.
export function networkAllowsPrefetch(connection: ConnectionLike | undefined | null): boolean {
  // The browser does not say, so prefetching is allowed.
  if (!connection) return true
  // The visitor asked to save data.
  if (connection.saveData) return false
  // Refuses the two slowest kinds of connection.
  return connection.effectiveType !== '2g' && connection.effectiveType !== 'slow-2g'
}
