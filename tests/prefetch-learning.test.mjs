import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const source = await readFile(new URL('../app/lib/prefetch-learning.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const learning = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

const { normalisePath, rankCandidates, recordTransition, emptyStore, decayStore, parseStore, isDeniedPath, BASE_DENYLIST, networkAllowsPrefetch, PREFETCH_HALF_LIFE_MS, PREFETCH_MAX_PATTERNS } = learning
const patterns = ['/', '/post/:postId', '/channels', '/channels/:slug', '/settings', '/:username', '*']

test('normaliser replaces uuids, numbers, reference numbers and tokens with :id', () => {
  assert.equal(normalisePath('/cases/0b6f1c1e-9a4b-4c1d-8e2f-1234567890ab'), '/cases/:id')
  assert.equal(normalisePath('/orders/12345/items'), '/orders/:id/items')
  assert.equal(normalisePath('/transactions/FPH-2026-0001-37'), '/transactions/:id')
  assert.equal(normalisePath('/i/aB3dE5fG7hJ9kL1mN3pQ'), '/i/:id')
  assert.equal(normalisePath('/s/community-survey', { idPrefixes: ['s'] }), '/s/:id')
  assert.equal(normalisePath('/overview/'), '/overview')
  assert.equal(normalisePath('/'), '/')
  assert.equal(normalisePath('/Reports/Bans?id=7#top'), '/reports/bans')
})

test('normaliser prefers known route patterns, static segments first', () => {
  assert.equal(normalisePath('/post/abc', { patterns }), '/post/:id')
  assert.equal(normalisePath('/channels', { patterns }), '/channels')
  assert.equal(normalisePath('/channels/furmeet-manila', { patterns }), '/channels/:id')
  assert.equal(normalisePath('/settings', { patterns }), '/settings')
  assert.equal(normalisePath('/some.person', { patterns }), '/:id')
  // The catch-all never wins, so unknown deep paths still lose their ids.
  assert.equal(normalisePath('/unknown/0b6f1c1e-9a4b-4c1d-8e2f-1234567890ab', { patterns }), '/unknown/:id')
})

test('ranking uses learned score, then in-view, then document order', () => {
  let store = emptyStore(0)
  store = recordTransition(store, '/', '/settings', 0)
  store = recordTransition(store, '/', '/settings', 0)
  store = recordTransition(store, '/', '/post/:id', 0)
  const ranked = rankCandidates(store, '/', [
    { href: '/a', pattern: '/a', inView: false, order: 0 },
    { href: '/b', pattern: '/b', inView: true, order: 1 },
    { href: '/post/1', pattern: '/post/:id', inView: false, order: 2 },
    { href: '/settings', pattern: '/settings', inView: false, order: 3 },
    { href: '/c', pattern: '/c', inView: true, order: 4 },
  ])
  assert.deepEqual(ranked.map((entry) => entry.href), ['/settings', '/post/1', '/b', '/c', '/a'])
})

test('learning decays with a 14 day half-life and stays capped', () => {
  let store = recordTransition(emptyStore(0), '/', '/settings', 0)
  store = decayStore(store, PREFETCH_HALF_LIFE_MS)
  assert.ok(Math.abs(store.e['/']['/settings'] - 0.5) < 1e-9)
  assert.deepEqual(recordTransition(store, '/a', '/a', 0), store)
  for (let index = 0; index < PREFETCH_MAX_PATTERNS + 20; index += 1) store = recordTransition(store, `/p${index}`, '/x', PREFETCH_HALF_LIFE_MS)
  assert.ok(Object.keys(store.e).length <= PREFETCH_MAX_PATTERNS)
  assert.deepEqual(parseStore('not json', 5), emptyStore(5))
  assert.equal(parseStore(JSON.stringify(store), 9).e['/p1']['/x'], 1)
})

test('denylist blocks state-changing, api and file links', () => {
  for (const path of ['/api/me', '/auth/sign-out', '/logout', '/pawsports/123/delete', '/report.pdf', '/ems/registration-wipe']) assert.equal(isDeniedPath(path, '', BASE_DENYLIST), true, path)
  assert.equal(isDeniedPath('/email-action', '?mode=verifyEmail&oobCode=x', BASE_DENYLIST), true)
  assert.equal(isDeniedPath('/s/invite', '?invite=abc', BASE_DENYLIST), true)
  assert.equal(isDeniedPath('/settings', '', BASE_DENYLIST), false)
  assert.equal(isDeniedPath('/reports/bans', '?page=2', BASE_DENYLIST), false)
  assert.equal(isDeniedPath('/handoff/abc', '', [...BASE_DENYLIST, '/handoff/*']), true)
})

test('network gate respects Save-Data and 2g', () => {
  assert.equal(networkAllowsPrefetch(undefined), true)
  assert.equal(networkAllowsPrefetch({ effectiveType: '4g' }), true)
  assert.equal(networkAllowsPrefetch({ saveData: true, effectiveType: '4g' }), false)
  assert.equal(networkAllowsPrefetch({ effectiveType: '2g' }), false)
  assert.equal(networkAllowsPrefetch({ effectiveType: 'slow-2g' }), false)
})
