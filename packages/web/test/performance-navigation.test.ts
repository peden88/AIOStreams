import assert from 'node:assert/strict';
import test from 'node:test';
import { nextLinearControl } from '../src/lib/input/linear-settings.ts';

const controls = ['profile', 'rows', 'artwork', 'concurrency', 'virtualize',
  'ratio', 'effects', 'cacheMb', 'renderMargin', 'focus', 'delay', 'adjacent', 'homeTitles', 'capture', 'export'];
const enabled = () => true;

test('Performance form reaches every setting in both directions', () => {
  let current = controls[0];
  for (const expected of controls.slice(1)) {
    current = nextLinearControl(controls, current, 'down', enabled)!;
    assert.equal(current, expected);
  }
  assert.equal(nextLinearControl(controls, current, 'down', enabled), null);
  for (const expected of controls.slice(0, -1).reverse()) {
    current = nextLinearControl(controls, current, 'up', enabled)!;
    assert.equal(current, expected);
  }
  assert.equal(nextLinearControl(controls, current, 'up', enabled), null);
});

test('disabled focus delay is skipped without losing access to adjacent seasons', () => {
  const available = (control: string) => control !== 'delay';
  assert.equal(nextLinearControl(controls, 'focus', 'down', available), 'adjacent');
  assert.equal(nextLinearControl(controls, 'adjacent', 'up', available), 'focus');
});

test('unrelated focus, empty forms and disabled remaining controls do not move', () => {
  assert.equal(nextLinearControl(controls, 'sidebar', 'down', enabled), null);
  assert.equal(nextLinearControl([], 'profile', 'down', enabled), null);
  assert.equal(nextLinearControl(controls, 'profile', 'down', () => false), null);
});
