// Checks for the part of the status site that learns which page a visitor is likely to open next, so that page can be loaded early.
// Developers run this file; it is not part of the live site. It tests app/lib/prefetch-learning.ts directly, without opening a browser.

// Brings in the tool that fails a test when a result is wrong.
import assert from 'node:assert/strict';
// Brings in the tool that reads a file.
import { readFile } from 'node:fs/promises';
// Brings in Node's built-in test runner.
import test from 'node:test';
// Brings in TypeScript, used here to turn the app's code into a form Node can run.
import ts from 'typescript';

// Reads the real code that is being tested.
const source = await readFile(new URL('../app/lib/prefetch-learning.ts', import.meta.url), 'utf8');
// Converts that code to plain JavaScript.
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
// Loads the converted code straight from memory, without saving a file.
const learning = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

// Picks out the pieces of that code to test.
const { normalisePath, rankCandidates, recordTransition, emptyStore, decayStore, parseStore, isDeniedPath, BASE_DENYLIST, networkAllowsPrefetch, PREFETCH_HALF_LIFE_MS, PREFETCH_MAX_PATTERNS } = learning
// A sample list of page addresses for the tests. A part starting with a colon stands for anything, such as a post number, and the star matches every address.
const patterns = ['/', '/post/:postId', '/channels', '/channels/:slug', '/settings', '/:username', '*']

// Checks that personal or one-off parts of an address are swapped for ":id" before anything is remembered.
test('normaliser replaces uuids, numbers, reference numbers and tokens with :id', () => {
  // A long random identifier becomes ":id".
  assert.equal(normalisePath('/cases/0b6f1c1e-9a4b-4c1d-8e2f-1234567890ab'), '/cases/:id')
  // A plain number becomes ":id", and the words around it stay.
  assert.equal(normalisePath('/orders/12345/items'), '/orders/:id/items')
  // A transaction reference number becomes ":id".
  assert.equal(normalisePath('/transactions/FPH-2026-0001-37'), '/transactions/:id')
  // A secret-looking code of mixed letters and digits becomes ":id".
  assert.equal(normalisePath('/i/aB3dE5fG7hJ9kL1mN3pQ'), '/i/:id')
  // When told that "s" is always followed by a survey name, that name becomes ":id" too.
  assert.equal(normalisePath('/s/community-survey', { idPrefixes: ['s'] }), '/s/:id')
  // A slash at the end is dropped.
  assert.equal(normalisePath('/overview/'), '/overview')
  // The home page stays as it is.
  assert.equal(normalisePath('/'), '/')
  // Capital letters become small, and everything after a question mark or hash is dropped.
  assert.equal(normalisePath('/Reports/Bans?id=7#top'), '/reports/bans')
})

// Checks that an address is matched to the app's known pages, and that exact words win over "anything" parts.
test('normaliser prefers known route patterns, static segments first', () => {
  // A post address matches the known post page.
  assert.equal(normalisePath('/post/abc', { patterns }), '/post/:id')
  // The channel list matches its own page exactly.
  assert.equal(normalisePath('/channels', { patterns }), '/channels')
  // One channel's address hides the channel's name.
  assert.equal(normalisePath('/channels/furmeet-manila', { patterns }), '/channels/:id')
  // "Settings" is treated as the settings page, not as somebody's username.
  assert.equal(normalisePath('/settings', { patterns }), '/settings')
  // A person's username is hidden.
  assert.equal(normalisePath('/some.person', { patterns }), '/:id')
  // The catch-all never wins, so unknown deep paths still lose their ids.
  // For an unknown address, the identifier is still hidden.
  assert.equal(normalisePath('/unknown/0b6f1c1e-9a4b-4c1d-8e2f-1234567890ab', { patterns }), '/unknown/:id')
})

// Checks the order in which links are chosen for early loading.
test('ranking uses learned score, then in-view, then document order', () => {
  // Starts with nothing learned.
  let store = emptyStore(0)
  // Records one visit from the home page to settings.
  store = recordTransition(store, '/', '/settings', 0)
  // Records a second visit to settings.
  store = recordTransition(store, '/', '/settings', 0)
  // Records one visit from the home page to a post.
  store = recordTransition(store, '/', '/post/:id', 0)
  // Asks for these five links on the home page to be put in order.
  const ranked = rankCandidates(store, '/', [
    // A link never visited, off screen, first on the page.
    { href: '/a', pattern: '/a', inView: false, order: 0 },
    // A link never visited, but on screen.
    { href: '/b', pattern: '/b', inView: true, order: 1 },
    // The post link, visited once, off screen.
    { href: '/post/1', pattern: '/post/:id', inView: false, order: 2 },
    // The settings link, visited twice, off screen.
    { href: '/settings', pattern: '/settings', inView: false, order: 3 },
    // Another link never visited, on screen, last on the page.
    { href: '/c', pattern: '/c', inView: true, order: 4 },
  ])
  // Expects the most visited first, then links on screen, then the rest in page order.
  assert.deepEqual(ranked.map((entry) => entry.href), ['/settings', '/post/1', '/b', '/c', '/a'])
})

// Checks that old habits fade, losing half their weight every 14 days, and that the memory cannot grow without end.
test('learning decays with a 14 day half-life and stays capped', () => {
  // Records one visit to settings.
  let store = recordTransition(emptyStore(0), '/', '/settings', 0)
  // Moves time forward by 14 days.
  store = decayStore(store, PREFETCH_HALF_LIFE_MS)
  // The visit should now count as one half, allowing for a tiny rounding difference.
  assert.ok(Math.abs(store.e['/']['/settings'] - 0.5) < 1e-9)
  // Going from a page to the same page should not be recorded.
  assert.deepEqual(recordTransition(store, '/a', '/a', 0), store)
  // Records visits from 20 more pages than the limit allows.
  for (let index = 0; index < PREFETCH_MAX_PATTERNS + 20; index += 1) store = recordTransition(store, `/p${index}`, '/x', PREFETCH_HALF_LIFE_MS)
  // The memory should still hold no more pages than the limit.
  assert.ok(Object.keys(store.e).length <= PREFETCH_MAX_PATTERNS)
  // Damaged saved data should give a fresh, empty memory instead of an error.
  assert.deepEqual(parseStore('not json', 5), emptyStore(5))
  // Good saved data should be read back with its counts unchanged.
  assert.equal(parseStore(JSON.stringify(store), 9).e['/p1']['/x'], 1)
})

// Checks that links which change something, call the backend or download a file are never loaded early.
test('denylist blocks state-changing, api and file links', () => {
  // Each of these addresses, such as signing out, deleting or opening a PDF, should be refused.
  for (const path of ['/api/me', '/auth/sign-out', '/logout', '/pawsports/123/delete', '/report.pdf', '/ems/registration-wipe']) assert.equal(isDeniedPath(path, '', BASE_DENYLIST), true, path)
  // An email confirmation link with a one-time code should be refused.
  assert.equal(isDeniedPath('/email-action', '?mode=verifyEmail&oobCode=x', BASE_DENYLIST), true)
  // A link carrying an invitation should be refused.
  assert.equal(isDeniedPath('/s/invite', '?invite=abc', BASE_DENYLIST), true)
  // The ordinary settings page should be allowed.
  assert.equal(isDeniedPath('/settings', '', BASE_DENYLIST), false)
  // A page number in the address is harmless and should be allowed.
  assert.equal(isDeniedPath('/reports/bans', '?page=2', BASE_DENYLIST), false)
  // An app can add its own refused addresses, and they should be respected.
  assert.equal(isDeniedPath('/handoff/abc', '', [...BASE_DENYLIST, '/handoff/*']), true)
})

// Checks that nothing is loaded early for people who are saving data or on a slow connection.
test('network gate respects Save-Data and 2g', () => {
  // If the browser does not say what the connection is, early loading is allowed.
  assert.equal(networkAllowsPrefetch(undefined), true)
  // A fast 4G connection is allowed.
  assert.equal(networkAllowsPrefetch({ effectiveType: '4g' }), true)
  // Someone who turned on data saving is not given early loading, even on 4G.
  assert.equal(networkAllowsPrefetch({ saveData: true, effectiveType: '4g' }), false)
  // A 2G connection is refused.
  assert.equal(networkAllowsPrefetch({ effectiveType: '2g' }), false)
  // A very slow 2G connection is refused.
  assert.equal(networkAllowsPrefetch({ effectiveType: 'slow-2g' }), false)
})
