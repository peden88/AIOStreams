import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { QueryClient, queryOptions } from '@tanstack/react-query';

const root = new URL('../src/', import.meta.url);
const source = (path: string) => readFileSync(new URL(path, root), 'utf8');
const android = (path: string) => readFileSync(new URL('../../android/' + path, import.meta.url), 'utf8');
function evaluate(code: string, imports: Record<string, unknown> = {}, globals: Record<string, unknown> = {}) {
  const js = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const exports: Record<string, any> = {};
  runInNewContext(js, {
    exports, require: (id: string) => imports[id] ?? {},
    setTimeout, clearTimeout, setInterval, clearInterval,
    console, ...globals,
  });
  return exports;
}

function bridgeHarness(scoped: boolean, tv = false, enabled = true, gapless = false, cover = false) {
  const listeners = new Set<(message: any) => void>();
  const messages: any[] = [];
  const bridge = {
    platform: 'android', tv,
    send: (message: any) => messages.push(message),
    subscribe: (listener: (message: any) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const emit = (message: any) => Array.from(listeners).forEach(listener => listener(message));
  const module = evaluate(source('lib/hosts/shell/player.ts'), {
    '@/lib/settings': { settings: { performance: {
      playbackMetrics: { read: () => enabled },
      subtitlePriority: { read: () => enabled }, releasePlayback: { read: () => enabled },
    } } },
    '@lingui/core/macro': { t: String },
    './bridge': { appBridge: () => bridge, appPlayer: () => ({ features: scoped ? [
      'loadIdentity', ...(gapless ? ['prepareEpisode'] : []), ...(cover ? ['episodeCover'] : []),
    ] : [] }) },
    './player-stats': evaluate(source('lib/hosts/shell/player-stats.ts'), {
      '@lingui/core/macro': { t: String },
    }),
    '..': { currentHost: () => ({}) },
    '@/lib/playback/session': { playbackNow: () => ({ itemId: 'two', sourceId: 'two' }), titleOf: (x: unknown) => x },
    '@/lib/playback/track-picks': { audioCodes: () => [] },
    '@/lib/jellyfin/user-config': { subtitleLanguages: () => [] },
    '@/lib/playback/controller': { ownTrackLabel: (title: string) => title },
    '@/lib/playback/chapters': { parseChapters: (chapters: unknown) => chapters },
  }, {
    requestAnimationFrame: (fn: () => void) => setTimeout(fn, 16),
    cancelAnimationFrame: clearTimeout,
  });
  function player(id: string) {
    const events: any[] = [];
    const engine = module.appEngine((event: any) => events.push(event), {});
    const file = { item: { Id: id }, source: { Id: id }, url: 'https://test.invalid/' + id,
      startMs: 0, subtitles: [], prefs: {}, paused: false, subtitleDelayMs: 0, volume: null };
    engine.load(file);
    return { engine, events, file, id: messages.findLast(m => m.type === 'player-load')?.loadId };
  }
  return { messages, emit, player, listeners };
}

test('actual Android bridge rejects old/untagged events and pre-start state on a new episode', () => {
  const { messages, player, emit } = bridgeHarness(true);
  const old = player('one');
  old.engine.close();
  assert.equal(messages.findLast(m => m.type === 'player-stop').retainSurface, true);
  const next = player('two');
  assert.notEqual(old.id, next.id);
  assert.equal(messages.filter(m => m.type === 'player-sync').length, 0);
  assert.equal(messages.filter(m => m.type === 'player-set').length, 0);
  assert.equal(messages.findLast(m => m.type === 'player-load').initial.paused, false);
  next.events.length = 0;
  for (const loadId of [old.id, undefined, next.id]) {
    emit({ type: 'player-state', loadId, positionMs: 1200000, audio: 'old' });
    emit({ type: 'player-tracks', loadId, tracks: [] });
    emit({ type: 'player-event', loadId, name: 'loaded' });
    emit({ type: 'player-event', loadId, name: 'restart' });
    emit({ type: 'player-ended', loadId, reason: 'eof' });
  }
  assert.equal(next.events.length, 0);
  emit({ type: 'player-event', loadId: next.id, name: 'start' });
  emit({ type: 'player-state', loadId: next.id, positionMs: 5, audio: 'new' });
  emit({ type: 'player-event', loadId: next.id, name: 'loaded' });
  emit({ type: 'player-event', loadId: next.id, name: 'restart' });
  emit({ type: 'player-ended', loadId: old.id, reason: 'eof' });
  assert(next.events.some(e => e.type === 'position' && e.positionMs === 5));
  assert(next.events.some(e => e.type === 'state' && e.state.started === true));
  assert(!next.events.some(e => e.type === 'ended'));
  next.engine.load(next.file);
  const third = messages.findLast(m => m.type === 'player-load').loadId;
  assert.notEqual(third, next.id);
  next.events.length = 0;
  emit({ type: 'player-event', loadId: next.id, name: 'restart' });
  assert.equal(next.events.length, 0);
  next.engine.close();
});

test('older host keeps its original untagged handshake', () => {
  const { messages, player, emit } = bridgeHarness(false);
  const next = player('two');
  assert.deepEqual(messages.map(m => m.type), ['player-sync', 'player-set', 'player-load']);
  emit({ type: 'player-event', name: 'restart' });
  assert(next.events.some(e => e.type === 'state' && e.state.started === true));
  next.engine.close();
});

test('Performance E retires index subscribers on replacement and scopes thumbnail commands', async () => {
  const { messages, player, listeners } = bridgeHarness(true, true);
  const entry = player('file');
  const request = messages.find(m => m.type === 'player-load');
  assert.equal(request.subtitlePriority, true);
  assert.equal(request.releasePlayback, true);
  const original = listeners.size;
  const index = entry.engine.subtitleIndex();
  assert.equal(listeners.size, original + 1);
  entry.engine.load(entry.file);
  assert.equal(listeners.size, original);
  assert.equal(await index, null);
  const next = messages.findLast(m => m.type === 'player-load');
  const reader = entry.engine.thumbnails(entry.file, () => {});
  reader.prepare();
  assert.equal(messages.at(-1).loadId, next.loadId);
  entry.engine.load(entry.file);
  const retry = messages.findLast(m => m.type === 'player-load');
  reader.want(1000);
  assert.equal(messages.at(-1).loadId, retry.loadId);
  reader.stop();
  const other = entry.engine.subtitleIndex();
  entry.engine.close();
  assert.equal(listeners.size, 0);
  assert.equal(await other, null);
});

test('Performance E does not enable subtitle and cleanup policies on older hosts, phones or opted-out TVs', () => {
  for (const [scoped, tv, enabled] of [[false,true,true], [true,false,true], [true,true,false]]) {
    const { messages, player } = bridgeHarness(scoped, tv, enabled);
    const entry = player('file');
    const request = messages.find(m => m.type === 'player-load');
    assert.ok(!request.subtitlePriority && !request.releasePlayback);
    entry.engine.close();
  }
});

test('only a supporting Android TV load can prepare, retire and adopt episode bytes', () => {
  for (const [scoped, tv, gapless] of [[false, true, true], [true, false, true], [true, true, false]]) {
    const old = bridgeHarness(scoped, tv, true, gapless).player('one');
    assert.equal(old.engine.prepareEpisode, undefined);
    old.engine.close();
  }
  const { player, messages } = bridgeHarness(true, true, true, true);
  const old = player('one');
  const headers = { 'X-Test': 'two' };
  const cancel = old.engine.prepareEpisode('a', 'https://test.invalid/two', headers);
  assert.equal(messages.at(-1).type, 'player-prepare-next');
  assert.equal(messages.at(-1).loadId, old.id);
  assert.equal(messages.at(-1).headers, headers);
  assert.equal(messages.filter(m => m.type === 'player-load').length, 1);
  cancel();
  assert.equal(messages.at(-1).type, 'player-cancel-next');
  const late = old.engine.prepareEpisode('b', 'https://test.invalid/two', headers);
  old.engine.close();
  assert.equal(messages.at(-1).retainSurface, true);
  const next = player('two');
  next.engine.load({ ...next.file, episodeToken: 'b', headers });
  late();
  assert.equal(messages.at(-1).type, 'player-load');
  assert.equal(messages.at(-1).episodeToken, 'b');
  assert.equal(messages.at(-1).measureEpisode, true);
  assert.equal(messages.at(-1).holdForCover, undefined);
  assert.notEqual(messages.at(-1).loadId, old.id);
  next.engine.close();
});

test('prepared playback loads immediately but waits 600 ms after paint to reveal once', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { player, messages } = bridgeHarness(true, true, true, true, true);
  const { engine, file } = player('two');
  assert.equal(messages.at(-1).holdForCover, undefined);
  engine.load({ ...file, episodeToken: 'next' });
  const load = messages.at(-1);
  assert.equal(load.type, 'player-load');
  assert.equal(load.holdForCover, true);
  assert.equal(load.initial.paused, false);
  t.mock.timers.tick(16);
  t.mock.timers.tick(599);
  assert.equal(messages.at(-1), load);
  t.mock.timers.tick(1);
  assert.equal(messages.at(-1).type, 'player-reveal-episode');
  assert.equal(messages.at(-1).loadId, load.loadId);
  engine.load({ ...file, episodeToken: 'next' });
  assert.equal(messages.at(-1).holdForCover, undefined);
  t.mock.timers.tick(2000);
  assert.equal(messages.filter(m => m.type === 'player-reveal-episode').length, 1);
  engine.close();
});

test('leaving, replacing, or pausing before startup cannot release a different load', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { player, messages } = bridgeHarness(true, true, true, true, true);
  const { engine, file } = player('one');
  engine.load({ ...file, episodeToken: 'paused', paused: true });
  assert.equal(messages.at(-1).holdForCover, undefined);
  engine.load({ ...file, episodeToken: 'a' });
  t.mock.timers.tick(16);
  engine.load({ ...file, episodeToken: 'b' });
  t.mock.timers.tick(16);
  t.mock.timers.tick(599);
  engine.close();
  t.mock.timers.tick(2000);
  assert.ok(!messages.some(m => m.type === 'player-reveal-episode'));
});

function autoplayHarness(gapless = false, fallbackFirst = true, movieNext = false) {
  const file = source('features/player/next-episode.tsx');
  const ast = ts.createSourceFile('next-episode.tsx', file, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let body: string | undefined, setup: string | undefined, select: string | undefined;
  let prefetch: string | undefined;
  function visit(node: ts.Node) {
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'carryOn')
      select = node.getText(ast);
    if (ts.isCallExpression(node) && node.expression.getText(ast) === 'React.useEffect' &&
        node.arguments[0]?.getText(ast).includes('prepared.current = candidate'))
      prefetch = node.arguments[0].getText(ast);
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === 'playOne' &&
        node.initializer && ts.isCallExpression(node.initializer))
      body = node.initializer.arguments[0].getText(ast);
    if (ts.isCallExpression(node) && node.expression.getText(ast) === 'React.useLayoutEffect' &&
        node.arguments[0]?.getText(ast).includes('wanted.current = null'))
      setup = node.arguments[0].getText(ast);
    ts.forEachChild(node, visit);
  }
  visit(ast);
  assert(body && setup && select && prefetch);
  const pending: ((value: any) => void)[] = [], moves: any[] = [];
  const transfers: string[][] = [];
  const lists: string[] = [];
  const sources = evaluate(source('lib/playback/sources.ts'), {
    '@/lib/storage': { storedMap: () => ({}) },
  });
  const warmed: string[] = [];
  const env = {
    openDue: true, next: { Id: 'episode2' }, client: {}, itemOptions: { current: () => ({}) },
    prepare() {}, openFromEngine: () => null, directUrl() {}, requiredHeaders() {}, transcodes: () => false,
    prepareEpisode: (_client: object, _item: string, selected: { Id: string }) => {
      warmed.push(selected.Id);
      return { release() {}, transfer: (...args: string[]) => transfers.push(args) };
    },
    gapless, movieNext, ranked: gapless || movieNext, lowPlaybackMemory: () => false,
    prepared: { current: { transfer: (...args: string[]) => transfers.push(args) } },
    mounted: { current: true }, leaving: { current: false }, wanted: { current: null },
    past: { current: true }, group: null, finish() {}, moveOn: (value: any) => moves.push(value),
    resumeMs: () => 0, setLoading() {}, downloaded: () => null, episodeCode: () => '',
    toast: { loading() {}, error() {} }, NOTICE: 'test', t: String,
    queryClient: {
      prefetchQuery() {}, getQueryData: (id: string) => [{ Id: id }],
      fetchQuery: () => new Promise(resolve => pending.push(resolve)),
    },
    infoOptions: (id: string, named: string | undefined) => ({ queryKey: named ?? id }),
    playableSources: (values: unknown[]) => sources.playableSources({ MediaSources: values }),
    versionsPath: (item: { Id: string }) => item.Id,
    listVersionsFromPlayer: (id: string) => lists.push(id),
    source: { Id: 'old', aiostreams: { bingeGroup: 'previous' } }, fallbackFirst,
  };
  const actual = evaluate(`
    ${select}
    exports.playOne = ${body};
    exports.dispose = (${setup})();
    exports.preload = ${prefetch};
  `, {}, env);
  return { ...actual, moves, pending, transfers, lists, warmed };
}

test('gapless Next always follows server order, even with a previous group match far down the list', async () => {
  const ranked = [
    { Type: 'Placeholder', Id: 'statistics' },
    { Id: 'english-first', aiostreams: { bingeGroup: 'new' } },
    ...Array.from({ length: 100 }, (_, i) => ({ Id: String(i) })),
    { Id: 'lower', aiostreams: { bingeGroup: 'previous' } },
  ];
  for (const fallbackFirst of [true, false]) {
    const h = autoplayHarness(true, fallbackFirst);
    const opening = h.playOne('next', { Id: 'episode2' });
    assert.deepEqual(h.moves, []);
    h.pending[0](ranked);
    assert.equal(await opening, true);
    assert.deepEqual(h.transfers, [['episode2', 'english-first']]);
    assert.equal(h.moves[0].sourceId, 'english-first');
    assert.equal(h.moves[0].rankedNext, true);
    h.dispose();
  }
  for (const key of ['next', 'previous', 'episode2']) {
    const h = autoplayHarness(key !== 'next');
    const opening = h.playOne(key, { Id: 'episode2' });
    h.pending[0](ranked);
    await opening;
    assert.equal(h.moves[0].sourceId, 'lower');
    assert.equal(h.moves[0].rankedNext, undefined);
    h.dispose();
  }
});

test('preparation follows rank one and Next rechecks the list before transferring a warm stream', async () => {
  const h = autoplayHarness(true);
  const release = h.preload();
  const previous = { Id: 'lower', aiostreams: { bingeGroup: 'previous' } };
  h.pending[0]([{ Id: 'top' }, previous]);
  await new Promise(resolve => setImmediate(resolve));
  h.pending[1]([{ Id: 'top' }]);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(h.warmed, ['top']);
  const work = h.playOne('next', { Id: 'episode2' });
  h.pending[2]([{ Id: 'new-top' }, { Id: 'top' }, previous]);
  await work;
  assert.deepEqual(h.transfers, [['episode2', 'new-top']]);
  assert.equal(h.moves[0].sourceId, 'new-top');
  release();
  h.dispose();
});

test('a gapless list containing only notices opens Versions without transferring anything', async () => {
  const h = autoplayHarness(true);
  const work = h.playOne('next', { Id: 'episode2' });
  h.pending[0]([{ Type: 'Placeholder', Id: 'error' }]);
  await work;
  assert.deepEqual(h.lists, ['episode2']);
  assert.deepEqual(h.moves, []);
  assert.deepEqual(h.transfers, []);
  h.dispose();
});

test('gapless requests all versions, waits for an active list refresh and reuses the completed ranking', async () => {
  const cache = new QueryClient();
  const calls: any[] = [];
  const fresh = Promise.withResolvers<unknown>();
  const client = { post: (_url: string, body: unknown) => { calls.push(body); return fresh.promise; } };
  const { usePlaybackInfoOptions } = evaluate(source('lib/jellyfin/playback-info.ts'), {
    react: { useCallback: (fn: unknown) => fn },
    '@tanstack/react-query': { queryOptions, useQueryClient: () => cache },
    './session': { useSession: () => ({ client, user: { Id: 'user' } }) },
    './queries': { useKey: () => ['jf', 'server', 'user'] },
    '@/lib/settings': { settings: { player: {}, p2p: {}, usenet: {} }, useSetting: () => [false] },
    '@/lib/playback/player-choice': { playerSupport: () => ({ torrent: true, usenet: true }) },
    '@/lib/playback/device-profile': { deviceProfile: () => ({}) },
    '../performance/version-warmup': { claimVersions: () => undefined },
  });
  const info = usePlaybackInfoOptions();
  const normal = info('episode2');
  const ranked = info('episode2', undefined, { rankedNext: true });
  cache.setQueryData(normal.queryKey, { MediaSources: [{ Id: 'old-first' }] });
  const refresh = cache.fetchQuery({ ...normal, staleTime: 0 });
  const opening = cache.fetchQuery(ranked);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].AllVersions, true);
  assert.equal(calls[0].Fresh, true);
  assert.equal(calls[0].MediaSourceId, undefined);
  fresh.resolve({ MediaSources: [{ Id: 'episode2', aiostreams: { id: 'new-first' } }, { Id: 'old-first' }] });
  await refresh;
  assert.equal((await opening as any).MediaSources[0].Id, 'new-first');
  assert.equal((await cache.fetchQuery(ranked) as any).MediaSources[0].Id, 'new-first');
  assert.equal(calls.length, 1);
  cache.clear();
});

test('a faster backup cannot displace a slow top stream, but can recover from failure', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const fail of [false, true]) {
    const first = Promise.withResolvers<string>();
    const attempts: string[] = [];
    const streams = { open: (id: string) => {
      attempts.push(id);
      return { ready: id === 'first' ? first.promise : Promise.resolve('backup-url'),
        stats: () => () => {}, close() {} };
    } };
    const setting = (value: unknown) => ({ read: () => value });
    const { race } = evaluate(source('lib/playback/start.ts') + '\nexports.race = race;', {
      '@/lib/settings': { settings: { failover: {
        enabled: setting(true), parallel: setting(3), stagger: setting(1), grace: setting(1),
      } } },
      '@/lib/hosts': { currentHost: () => ({ streams }) },
      '@/lib/streams': { engineSource: (s: any) => s.Id },
      '@/lib/hosts/shell/bridge': { appLog() {} },
      './failover': { noteFailed() {} },
    });
    const run = race({}, 'episode2', { Id: 'first' }, async () => [{ Id: 'backup' }], () => {}, 0, true);
    t.mock.timers.tick(8000);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(attempts, ['first']);
    if (fail) first.reject(new Error('unavailable'));
    else first.resolve('top-url');
    assert.equal((await run.done).source.Id, fail ? 'backup' : 'first');
    assert.deepEqual(attempts, fail ? ['first', 'backup'] : ['first']);
  }
});

test('only the winning next lookup authorises the selected stream', async () => {
  const h = autoplayHarness(true);
  const a = h.playOne('next', { Id: 'episode2' });
  const b = h.playOne('previous', { Id: 'episode0' });
  const c = h.playOne('next', { Id: 'episode2' });
  h.pending[0]([{ Id: 'old' }]);
  h.pending[1]([{ Id: 'other' }]);
  await Promise.all([a, b]);
  assert.deepEqual(h.transfers, []);
  h.pending[2]([{ Id: 'chosen' }]);
  await c;
  assert.deepEqual(h.transfers, [['episode2', 'chosen']]);
  assert.equal(h.moves.length, 1);
  h.dispose();
});

test('unmounted autoplay lookup cannot load another episode', async () => {
  const h = autoplayHarness();
  const work = h.playOne('next', { Id: 'episode2' });
  h.dispose();
  h.pending[0]([{ Id: 'file2' }]);
  assert.equal(await work, true);
  assert.equal(h.moves.length, 0);
});

test('A/B/A autoplay lookup uses attempt identity, not just the requested key', async () => {
  const h = autoplayHarness();
  const a = h.playOne('next', { Id: 'episode2' });
  const b = h.playOne('previous', { Id: 'episode0' });
  const c = h.playOne('next', { Id: 'episode2' });
  h.pending[0]([{ Id: 'outdated' }]);
  h.pending[1]([{ Id: 'outdated2' }]);
  await a; await b;
  assert.equal(h.moves.length, 0);
  h.pending[2]([{ Id: 'wanted' }]);
  await c;
  assert.equal(h.moves.length, 1);
  assert.equal(h.moves[0].sourceId, 'wanted');
  h.dispose();
});

test('actual playback-priority hook stays suspended across page CSS gap and avoids startup trim', () => {
  let active: object | null = {};
  let marker = true;
  let mutation!: () => void, changeSession!: () => void, cleanup!: () => void;
  const suspend: boolean[] = [], trims: number[] = [];
  const policy = evaluate(source('lib/performance/policy.ts'));
  const { useTvBudgets } = evaluate(source('lib/performance/tv-budgets.ts'), {
    react: { useLayoutEffect: (f: () => () => void) => { cleanup = f(); } },
    '@/lib/hosts/shell/bridge': { appBridge: () => ({ subscribe: () => () => {} }) },
    '@/lib/playback/session': { playbackNow: () => active, subscribePlayback: (f: () => void) => { changeSession = f; return () => {}; } },
    '@/lib/artwork/drawn': { setDrawnBudget: (n: number) => trims.push(n) },
    '@/lib/artwork/shrink': { suspendHomeArtwork: () => {} },
    '@/lib/cache/images': { setSavedImageLimit: () => {} },
    '@/lib/performance': { background: { refresh: () => {} } },
    './home-idle': { suspendHomeWork: (value: boolean) => suspend.push(value) },
    './policy': policy,
  }, {
    document: { hidden: false, documentElement: { classList: { contains: () => marker } },
      addEventListener() {}, removeEventListener() {} },
    MutationObserver: class { constructor(f: () => void) { mutation = f; } observe() {} disconnect() {} },
  });
  useTvBudgets(true, true);
  marker = false; mutation();
  active = {}; changeSession();
  marker = true; mutation();
  assert.deepEqual(suspend, [true]);
  assert.equal(trims.length, 0);
  active = null; changeSession();
  marker = false; mutation();
  assert.deepEqual(suspend, [true, false]);
  assert.equal(trims.length, 1);
  cleanup();
});

test('native producers establish identity at exact engine start; stale queued callbacks and throttled positions are fenced', () => {
  const pkg = 'src/main/kotlin/io/github/viren070/aiostreams/';
  const channel = android('playback/' + pkg + 'playback/PlayerChannel.kt');
  const exo = android('exoplayer/' + pkg + 'exoplayer/ExoEngine.kt');
  const mpv = android('mpv/' + pkg + 'mpv/MpvEngine.kt');
  assert.match(channel, /val owner = activeLoad \?: return[\s\S]*listener === this && loaded\?\.loadId == owner/);
  assert.match(channel, /owner == loaded\?\.loadId && epoch === listener/);
  assert.match(channel, /identity != loaded\?\.loadId\) return true/);
  assert.match(channel, /pendingInitial\?\.takeIf \{ it.first == loadId \}/);
  assert.match(exo, /player\.stop\(\)[\s\S]*?player\.clearMediaItems\(\)[\s\S]*?listener\?\.onStart\(request\.loadId\)/);
  assert.match(exo, /setMediaId\(request\.loadId\)/);
  assert.match(exo, /if \(!firstFrame && player\.currentTracks\.isTypeSelected\(C\.TRACK_TYPE_VIDEO\)\) return/);
  assert.match(mpv, /commandNode\("loadfile"[\s\S]*?get\("playlist_entry_id"\)/);
  assert.match(mpv, /data\["playlist_entry_id"\]\?\.asInt\(\)[\s\S]*?loadIds\[entry\][\s\S]*?listener\.onStart\(id\)/);
});

// Exercise the actual prompt callbacks with a controllable native EOF and clock.
function countdownHarness() {
  const file = source('features/player/next-episode.tsx');
  const prompt = file.slice(file.indexOf('const [atEnd,'), file.indexOf('const leaving ='));
  const clock = file.slice(file.indexOf('const [leftMs,'), file.indexOf('// While it shows,'));
  const state = {
    countdown: 10, paused: false, autoplay: true, started: true, gapless: true,
    at: 90000 as number | null, next: {}, pastPrompt: true,
    player: { state: { started: true, seeking: false } },
    mounted: { current: true }, leaving: { current: false }, wanted: { current: null as unknown },
  };
  const values: any[] = [];
  let index = 0, stops = 0;
  const calls: boolean[] = [];
  const React = {
    useState(value: unknown) {
      const n = index++;
      if (!(n in values)) values[n] = value;
      return [values[n], (v: any) => { values[n] = typeof v === 'function' ? v(values[n]) : v; }];
    },
    useRef(value: unknown) { return values[index++] ??= { current: value }; },
    useEffect(run: () => unknown, deps: unknown[]) {
      const n = index++;
      const old = values[n];
      if (old && deps.every((x, i) => x === old.deps[i])) return;
      old?.cleanup?.();
      values[n] = { deps, cleanup: run() };
    },
  };
  const { draw } = evaluate(`
    exports.draw = state => {
      const { countdown, paused, autoplay, started, gapless, at, next, pastPrompt,
        player, mounted, leaving, wanted } = state;
      ${prompt}
      ${clock}
      return { seconds, leftMs, dismiss, onFileEnd, shown };
    };`, {}, {
    React, onBack: () => { stops++; },
    playOn: async ({ pause = false } = {}) => { calls.push(pause); return true; },
  });
  return { state, calls, stops: () => stops, render: () => { index = 0; return draw(state); } };
}

test('EOF with eight seconds left keeps the same gapless countdown, even if the player goes idle', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const h = countdownHarness();
  h.render();
  t.mock.timers.tick(2000);
  const before = h.render();
  assert.equal(before.seconds, 8);
  await before.onFileEnd();
  await before.onFileEnd();
  h.state.paused = true;
  h.state.pastPrompt = false;
  assert.equal(h.render().seconds, 8);
  t.mock.timers.tick(7999);
  assert.equal(h.render().leftMs, 250);
  assert.deepEqual(h.calls, []);
  t.mock.timers.tick(1);
  await h.render().onFileEnd();
  h.render();
  assert.deepEqual(h.calls, [false]);
});

test('pause freezes the timer, a seek resets it and an explicit Next owns the transition', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const h = countdownHarness();
  h.render();
  t.mock.timers.tick(2000);
  h.state.paused = true;
  h.render();
  t.mock.timers.tick(12000);
  assert.equal(h.render().seconds, 8);
  h.state.pastPrompt = h.state.paused = false;
  h.render();
  h.state.pastPrompt = true;
  assert.equal(h.render().seconds, 10);
  h.state.wanted.current = { key: 'next' };
  t.mock.timers.tick(10000);
  await h.render().onFileEnd();
  assert.deepEqual(h.calls, []);
});

test('a completed countdown fires once, hiding at EOF exits and prompt-off still advances immediately', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const h = countdownHarness();
  h.render();
  t.mock.timers.tick(10000);
  h.render();
  await h.render().onFileEnd();
  h.render();
  assert.deepEqual(h.calls, [true]);
  const end = countdownHarness();
  await end.render().onFileEnd();
  end.render().dismiss();
  assert.equal(end.stops(), 1);
  assert.deepEqual(end.calls, []);
  const off = countdownHarness();
  off.state.at = null;
  off.state.pastPrompt = false;
  await off.render().onFileEnd();
  assert.deepEqual(off.calls, [false]);
});

test('movie collections retain playlist and rank one with or without native preparation', async () => {
  for (const gapless of [true, false]) {
    const h = autoplayHarness(gapless, false, true);
    const play = h.playOne('next', { Id: 'film2' }, 'collection');
    h.pending[0]([{ Id: 'first' }, { Id: 'later', aiostreams: { bingeGroup: 'previous' } }]);
    assert.equal(await play, true);
    assert.equal(h.moves[0].playlist, 'collection');
    assert.equal(h.moves[0].sourceId, 'first');
    assert.equal(h.transfers.length, Number(gapless));
    h.dispose();
  }
});

test('no playable version opens selection for that film instead of skipping ahead', async () => {
  const h = autoplayHarness(true, true, true);
  const play = h.playOne('next', { Id: 'film2' }, 'collection');
  h.pending[0]([]);
  assert.equal(await play, true);
  assert.deepEqual(h.lists, ['film2']);
  assert.equal(h.moves.length, 0);
  h.dispose();
});
