import React from 'react';
import { isRepeating } from '@/lib/input/glide';
import type { WideDelay, WideLayout } from '@/lib/performance/adaptive-wide';
import { closeSlide, frameOf, openSlide, slideOf } from './row-expansion';

type Layout = { mode: WideLayout; delay: WideDelay };
const ordinary: Layout = { mode: 'landscape', delay: 500 };
export const HomeWideLayout = React.createContext<Layout>(ordinary);
export const RowWideLayout = React.createContext<Layout>(ordinary);

/** Only the rested card prepares its landscape source. Keep the focus node
 * mounted and restore its original geometry synchronously before navigation. */
export function useAdaptiveCard(eligible: boolean) {
  const { mode, delay } = React.useContext(RowWideLayout);
  const portrait = eligible && mode !== 'landscape';
  const adaptive = eligible && mode === 'adaptive';
  const [width, setWidth] = React.useState<number | null>(null);
  const owner = React.useRef<HTMLElement | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cancel = React.useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const card = owner.current;
    if (card) closeSlide(card);
    owner.current = null;
  }, []);
  const focused = (card: HTMLElement) =>
    card.isConnected && !card.closest('[inert]') && card.contains(document.activeElement);
  React.useLayoutEffect(() => {
    setWidth(null);
    return cancel;
  }, [adaptive, delay, cancel]);
  const onFocusCapture = (event: React.FocusEvent<HTMLElement>) => {
    if (!adaptive || !(event.target instanceof HTMLElement) || !event.target.matches(':focus-visible')) return;
    const card = event.currentTarget;
    if (!card.contains(event.target) || owner.current === card) return;
    cancel();
    setWidth(null);
    owner.current = card;
    const prepare = () => {
      if (owner.current !== card || !focused(card)) return;
      if (isRepeating()) {
        timer.current = setTimeout(prepare, 100);
        return;
      }
      const frame = frameOf(card);
      if (!frame || !slideOf(card) || !frame.offsetHeight) return;
      setWidth(Math.round(frame.offsetHeight * 16 / 9));
    };
    timer.current = setTimeout(prepare, delay);
  };
  const onBlurCapture = (event: React.FocusEvent<HTMLElement>) => {
    if (!adaptive || (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) return;
    cancel();
    setWidth(null);
  };
  const onShown = () => {
    const card = owner.current;
    if (!adaptive || !card || !focused(card)) return;
    if (!slideOf(card)?.hasAttribute('data-open')) openSlide(card, true);
  };
  return { portrait, adaptive, width: adaptive ? width : null, onShown, handlers: adaptive ? { onFocusCapture, onBlurCapture } : {} };
}
