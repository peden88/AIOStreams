import React from 'react';
import { MediaRow } from '@/components/media/media-row';
import { focusOn } from '@/lib/input';
import { navigationRowChanged, remember } from '@/lib/input/focus';
import { findHomeWatchCard, rowOrderChanged } from '@/lib/input/row-navigation';

/** React may blur an element when its keyed DOM node is moved. Capture the
 * active card before the DOM commit, and restore only that row's focus if it
 * moved. Never steal focus from another row, a dialog or a hidden page. */
export class StableMediaRow extends React.Component<
  React.ComponentProps<typeof MediaRow> & { shown: boolean }
> {
  private row = React.createRef<HTMLElement>();
  private setRow = (node: HTMLElement | null) => {
    this.row.current = node;
    const ref = this.props.rowRef;
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
  };

  getSnapshotBeforeUpdate() {
    const active = document.activeElement;
    if (!this.props.shown || !this.props.stableCards || !this.row.current?.contains(active)) return null;
    const address = active?.getAttribute('data-href');
    const index = active?.closest('[data-row-index]')?.getAttribute('data-row-index');
    return address && index !== null && index !== undefined ? { address, index } : null;
  }

  componentDidUpdate(
    previous: Readonly<React.ComponentProps<typeof MediaRow> & { shown: boolean }>,
    _state: Readonly<unknown>,
    snapshot: { address: string; index: string } | null
  ) {
    const row = this.row.current;
    // A hidden Home page may reorder while the player is open. Reset the
    // reversal shortcut even if there is no active card to restore yet.
    if (row && this.props.stableCards) {
      const keys = (children: React.ReactNode) => React.Children.toArray(children)
        .map((child, index) => React.isValidElement(child) ? child.key ?? index : index);
      if (rowOrderChanged(keys(previous.children), keys(this.props.children)))
        navigationRowChanged(row);
    }
    if (!snapshot || !this.props.shown || row?.closest('[inert]')) return;
    // A played premiere can move into Continue Watching in the same commit.
    const local = row && Array.from(row.querySelectorAll<HTMLElement>('[data-href]'))
      .find((el) => el.getAttribute('data-href') === snapshot.address);
    const target = local || findHomeWatchCard(snapshot.address);
    const active = document.activeElement;
    if (!target || (active !== document.body && active !== target && active !== null)) return;
    const index = target.closest('[data-row-index]')?.getAttribute('data-row-index');
    if (local && index === snapshot.index && active === target) return;
    if (!target.getClientRects().length) return;
    // NativeRow's focus handler normally reveals the card. A moved, still
    // focused element does not send another focusin, so reveal it explicitly.
    target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    focusOn(target);
    remember(target);
  }

  render() {
    const { shown: _shown, ...props } = this.props;
    return <MediaRow {...props} rowRef={this.setRow} />;
  }
}
