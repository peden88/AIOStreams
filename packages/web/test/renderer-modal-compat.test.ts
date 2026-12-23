import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

// Renderer v0.6 exposes these DOM members as own fields or inherited getters,
// unlike the browser's WebIDL prototype accessors.
class RendererNode extends EventTarget {
  static ELEMENT_NODE = 1;
  static DOCUMENT_FRAGMENT_NODE = 11;
  nodeType = 1;
  parentNode: RendererParent | null = null;
  get parentElement() { return this.parentNode; }
  get isConnected() { return true; }
  contains(node: RendererNode | null): boolean {
    for (; node; node = node.parentNode) if (node === this) return true;
    return false;
  }
}
class RendererParent extends RendererNode {
  children: RendererElement[] = [];
  get firstElementChild() { return this.children[0] ?? null; }
  append(...nodes: RendererElement[]) {
    this.children.push(...nodes);
    for (const node of nodes) node.parentNode = this;
  }
  querySelectorAll(selector: string): RendererElement[] {
    return this.children.flatMap(child => [
      ...(selector === 'slot' && child.localName === 'slot' ||
        selector.includes('[aria-live]') && child.getAttribute('aria-live') !== null
        ? [child] : []),
      ...child.querySelectorAll(selector),
    ]);
  }
  getElementsByTagName(tag: string) { return this.querySelectorAll(tag); }
}
class RendererElement extends RendererParent {
  readonly localName: string;
  constructor(localName: string) { super(); this.localName = localName; }
  private attrs = new Map<string, string>();
  get nextElementSibling() {
    const siblings = this.parentNode?.children ?? [];
    return siblings[siblings.indexOf(this) + 1] ?? null;
  }
  getAttribute(name: string) { return this.attrs.get(name) ?? null; }
  setAttribute(name: string, value: string) { this.attrs.set(name, value); }
  removeAttribute(name: string) { this.attrs.delete(name); }
}

test('Radix modal accessibility works with renderer own-field DOM and restores siblings', async () => {
  const previous = { Node: globalThis.Node, Element: globalThis.Element };
  Object.assign(globalThis, { Node: RendererNode, Element: RendererElement });
  try {
    const uiRequire = createRequire(new URL('../../ui/package.json', import.meta.url));
    const radixRequire = createRequire(uiRequire.resolve('@radix-ui/react-select'));
    const utilsPath = radixRequire.resolve('@radix-ui/utils/aria-hidden');
    // Test both entry points of the patched dependency.
    for (const path of [utilsPath, utilsPath.replace(/\.js$/, '.mjs')]) {
      const { hideOthers } = path.endsWith(".mjs") ? await import(path) : radixRequire(path);
      const body = new RendererElement('body');
      const settings = new RendererElement('main');
      const dialog = new RendererElement('div');
      const announcements = new RendererElement('div');
      const prehidden = new RendererElement('div');
      announcements.setAttribute('aria-live', 'polite');
      prehidden.setAttribute('aria-hidden', 'true');
      body.append(settings, dialog, announcements, prehidden);

      for (let i = 0; i < 2; i++) {
        const undo = hideOthers(new Set([dialog]), body);
        assert.equal(settings.getAttribute('aria-hidden'), 'true');
        assert.equal(dialog.getAttribute('aria-hidden'), null);
        assert.equal(announcements.getAttribute('aria-hidden'), null);
        undo();
        assert.equal(settings.getAttribute('aria-hidden'), null);
        assert.equal(prehidden.getAttribute('aria-hidden'), 'true');
      }
    }
  } finally {
    Object.assign(globalThis, previous);
  }
});
