import assert from 'node:assert/strict';
import test from 'node:test';
import { navigationWaitApplies } from '../src/lib/input/navigation-wait.ts';

// A minimal tree fixture exercises the same closest/contains contract as DOM
// elements without adding a browser dependency to the node regression suite.
type Node = {
  parent?: Node;
  page?: boolean;
  inert?: boolean;
  hidden?: boolean;
  closest(selector: string): Element | null;
  contains(other: Node): boolean;
};
function node(parent?: Node, flags: Partial<Pick<Node, 'page' | 'inert' | 'hidden'>> = {}): Node {
  const self: Node = {
    parent, ...flags,
    closest(selector) {
      for (let n: Node | undefined = self; n; n = n.parent) {
        if (selector === '[data-page]' ? n.page : n.inert || n.hidden)
          return n as unknown as Element;
      }
      return null;
    },
    contains(other) {
      for (let n: Node | undefined = other; n; n = n.parent)
        if (n === self) return true;
      return false;
    },
  };
  return self;
}
const applies = (root: Node, from: Node, box: Node) =>
  navigationWaitApplies(root as unknown as Element, from, box as unknown as Element);

test('retained Home rows cannot block any settings panel', () => {
  const body = node();
  const home = node(body, { page: true, inert: true });
  const parked = node(home);
  const settings = node(body, { page: true });
  for (const section of ['playback', 'player', 'audio', 'subtitles', 'interface', 'browsing', 'theme', 'account', 'cache', 'performance', 'android', 'about']) {
    const control = node(node(settings));
    assert.equal(applies(body, control, parked), false, section);
  }
});

test('loading rows may still defer movement within the active page', () => {
  const body = node();
  const home = node(body, { page: true });
  const focused = node(home);
  const parked = node(home);
  assert.equal(applies(body, focused, parked), true);
  assert.equal(applies(body, focused, node(home, { hidden: true })), false);
  assert.equal(applies(body, focused, node(node(home, { inert: true }))), false);
});

test('different pages, detached rows, and modal roots cannot intercept input', () => {
  const body = node();
  const home = node(body, { page: true });
  const settings = node(body, { page: true });
  const dialog = node(body);
  const parked = node(home);
  assert.equal(applies(body, node(settings), parked), false);
  assert.equal(applies(body, node(settings), node()), false);
  assert.equal(applies(dialog, node(dialog), parked), false);
  assert.equal(applies(body, node(body), parked), false);
});
