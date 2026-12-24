import assert from 'node:assert/strict';
import test from 'node:test';
import { createHomeRepeat } from '../src/lib/input/home-repeat.ts';

test('a single keydown can scroll all four ways and release stops immediately', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const repeat = createHomeRepeat(() => 0);
  for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
    let moves = 1;
    repeat.start(key, () => { moves++; return true; });
    t.mock.timers.tick(399);
    assert.equal(moves, 1);
    t.mock.timers.tick(1);
    t.mock.timers.tick(110);
    t.mock.timers.tick(110);
    assert.equal(moves, 4);
    repeat.release(key);
    t.mock.timers.tick(1000);
    assert.equal(moves, 4);
  }
});

test('native repeats do not double step or restart the initial delay', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const repeat = createHomeRepeat(() => 0);
  let steps = 0;
  repeat.start('ArrowLeft', () => { steps++; return true; });
  for (let i = 0; i < 10; i++) {
    t.mock.timers.tick(40);
    assert.equal(repeat.keyDown('ArrowLeft', true), true);
  }
  assert.equal(steps, 1);
  repeat.release('ArrowRight');
  t.mock.timers.tick(110);
  assert.equal(steps, 2);
  assert.equal(repeat.keyDown('ArrowRight', false), false);
  t.mock.timers.tick(500);
  assert.equal(steps, 2);
});

test('short taps, other buttons, lost focus and a missing release cannot leave a timer running', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let now = 0;
  const repeat = createHomeRepeat(() => now);
  const fail = (): boolean => assert.fail('unexpected extra move');
  for (let i = 0; i < 10; i++) {
    repeat.start('ArrowDown', fail);
    t.mock.timers.tick(60);
    repeat.release('ArrowDown');
  }
  repeat.start('ArrowUp', fail);
  assert.equal(repeat.keyDown('Enter', false), false);
  t.mock.timers.tick(500);
  repeat.start('ArrowUp', fail);
  repeat.stop();
  t.mock.timers.tick(500);
  repeat.start('ArrowLeft', fail);
  now = 6100;
  t.mock.timers.tick(400);
  assert.equal(repeat.keyDown('ArrowLeft', true), false);
});

test('a focus boundary ends the hold without scheduling a second tick', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const repeat = createHomeRepeat(() => 0);
  let calls = 0;
  repeat.start('ArrowDown', () => { calls++; return false; });
  t.mock.timers.tick(400);
  t.mock.timers.tick(500);
  assert.equal(calls, 1);
  assert.equal(repeat.keyDown('ArrowDown', true), false);
});
