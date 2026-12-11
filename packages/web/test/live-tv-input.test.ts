import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');

test('live virtualised surfaces have a scoped hold-to-menu path and replay only a short Select', () => {
  const dispatch = read('lib/input/dispatch.ts');
  assert.match(dispatch, /const liveMenu = !recorder && !!target\?\.closest\('\[data-ui=guide\], \[data-ui=channel-list\]'\)/);
  assert.match(dispatch, /!liveMenu && !paneMenu && \(!holdable\(input\) \|\| inKeyedList\(target\)\)/);
  assert.match(dispatch, /if \(document\.activeElement === target\) activate\(e\.key\)/);
  assert.match(dispatch, /if \(document\.activeElement === target\) openMenu\(\);[\s\S]*?return true;/);
  assert.match(dispatch, /else if \(!took && !drop\) press\(\)/);
  for (const path of ['app/live-tv/_components/guide.tsx', 'features/live-tv/channel-list.tsx']) {
    assert.match(read(path), /onContextMenu=\{/);
  }
  assert.match(read('components/media/item-menu.tsx'), /data-name="multiscreen-select"/);
});

test('native Back routes to the top channel drawer without redispatching Escape from the list', () => {
  const dispatch = read('lib/input/dispatch.ts');
  const sheet = read('features/player/live.tsx');
  assert.match(dispatch, /e\.overlay && overlay\.matches\(e\.overlay\)/);
  assert.match(dispatch, /!e\.overlay && ids\.includes\(e\.id\)/);
  assert.match(read('features/live-tv/channel-list.tsx'), /if \(e\.currentTarget\.closest\('\[role=dialog\]'\)\) return;/);
  assert.match(sheet, /onAction\('back', exit, \{ overlay: '\[data-name=channels\]' \}\)/);
  assert.match(sheet, /if \(exiting\.current \|\| !onBack\) return;[\s\S]*?exiting\.current = true;\s*onClose\(\);\s*onBack\(\);/);
  assert.match(read('features/player/controls.tsx'), /onBack=\{tv \? \(onStop \?\? onBack\) : undefined\}/);
});
