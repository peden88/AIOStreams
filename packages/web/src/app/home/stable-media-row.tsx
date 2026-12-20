import React from 'react';
import { MediaRow } from '@/components/media/media-row';
import { focusOn } from '@/lib/input';
import { navigationRowChanged, overlayOpen, remember } from '@/lib/input/focus';
import { findHomeWatchCard, rowOrderChanged } from '@/lib/input/row-navigation';

type Props = React.ComponentProps<typeof MediaRow> & { shown: boolean };

/** Preserve the focused title across live row reordering or promotion. */
export class StableMediaRow extends React.Component<Props> {
  private row: HTMLElement | null = null;
  private setRow = (node: HTMLElement | null) => {
    this.row = node;
    const ref = this.props.rowRef;
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
  };

  getSnapshotBeforeUpdate() {
    const active = document.activeElement;
    return this.props.shown && this.props.stableCards && this.row?.contains(active)
      ? active?.getAttribute('data-href') ?? null
      : null;
  }

  componentDidUpdate(previous: Props, _state: unknown, address: string | null) {
    const row = this.row;
    if (!row || !this.props.stableCards) return;
    const keys = (children: React.ReactNode) => React.Children.toArray(children)
      .map((child, index) => React.isValidElement(child) ? child.key ?? index : index);
    const moved = rowOrderChanged(keys(previous.children), keys(this.props.children));
    if (moved) navigationRowChanged(row);
    if (!moved || !address || !this.props.shown || row.closest('[inert]') || overlayOpen()) return;
    const target = Array.from(row.querySelectorAll<HTMLElement>('[data-href]'))
      .find(el => el.getAttribute('data-href') === address) ?? findHomeWatchCard(address);
    const active = document.activeElement;
    if (!target?.getClientRects().length || (active && active !== document.body && active !== target)) return;
    target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    if (active !== target) focusOn(target);
    remember(target);
  }

  render() {
    const { shown: _shown, ...props } = this.props;
    return <MediaRow {...props} rowRef={this.setRow} />;
  }
}
