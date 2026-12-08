import assert from 'node:assert/strict';
import test from 'node:test';
import { HOME_ROWS, formatHomeRows, homeRowsForHost, moveHomeRow, parseHomeRows, showHomeRow, supportsHomeRows, visiblePremierePlacement } from '../src/lib/home-rows.ts';

test('default Home order matches the existing shelves; invalid storage restores defaults', () => {
  for (const raw of ['', 'null', '[]', 'not json', '{"order":42,"hidden":{}}']) {
    assert.deepEqual(parseHomeRows(raw), { order: [...HOME_ROWS], hidden: [] });
  }
  assert.equal(formatHomeRows(parseHomeRows('')), '');
});

test('sanitise duplicate and unknown rows; append newly introduced shelves visibly', () => {
  const value = parseHomeRows('{"order":["pinned-shows","resume","pinned-shows","invalid"],"hidden":["live","fake","live"]}');
  assert.deepEqual(value.order, ['pinned-shows', 'resume', 'next-up', 'premieres', 'live', 'upcoming']);
  assert.deepEqual(value.hidden, ['live']);
  assert.deepEqual(parseHomeRows(formatHomeRows(value)), value);
});

test('move and hide built-in rows independently, including all rows, without mutating defaults', () => {
  const initial = parseHomeRows('');
  assert.equal(moveHomeRow(initial, 0, -1), initial);
  assert.equal(moveHomeRow(initial, HOME_ROWS.length - 1, 1), initial);
  const moved = moveHomeRow(initial, 2, -1);
  assert.deepEqual(moved.order.slice(0, 3), ['resume', 'pinned-shows', 'next-up']);
  const hidden = HOME_ROWS.reduce((prefs, id) => showHomeRow(prefs, id, false), moved);
  assert.equal(hidden.hidden.length, HOME_ROWS.length);
  assert.deepEqual(showHomeRow(hidden, 'live', true).hidden, HOME_ROWS.filter(id => id !== 'live'));
  assert.deepEqual(initial, parseHomeRows(''));
});

test('packaged apps alone apply saved order and visibility; web defaults remain unchanged', () => {
  const raw = formatHomeRows(showHomeRow(moveHomeRow(parseHomeRows(''), 2, -1), 'resume', false));
  for (const host of ['android-app', 'desktop']) {
    assert.ok(supportsHomeRows(host));
    assert.deepEqual(homeRowsForHost(host, raw), parseHomeRows(raw));
  }
  for (const host of ['browser', 'android', 'jellyfin-app', 'tizen', 'webos']) {
    assert.ok(!supportsHomeRows(host));
    assert.deepEqual(homeRowsForHost(host, raw), parseHomeRows(''));
  }
});

test('a hidden premiere destination never promotes titles out of the visible watch shelves', () => {
  const initial = parseHomeRows('');
  assert.equal(visiblePremierePlacement('row', initial), 'row');
  assert.equal(visiblePremierePlacement('continue', initial), 'continue');
  const dedicatedHidden = showHomeRow(initial, 'premieres', false);
  assert.equal(visiblePremierePlacement('row', dedicatedHidden), 'off');
  assert.equal(visiblePremierePlacement('continue', dedicatedHidden), 'continue');
  const resumeHidden = showHomeRow(initial, 'resume', false);
  assert.equal(visiblePremierePlacement('continue', resumeHidden), 'off');
  assert.equal(visiblePremierePlacement('row', resumeHidden), 'row');
  assert.equal(visiblePremierePlacement('off', initial), 'off');
});
