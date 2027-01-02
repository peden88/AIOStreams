import { SLIDE_RESIZE } from '@aiostreams/ui/carousel';
import { pageRtl } from '@/lib/direction';
import { easeLayers, GLIDE_MS } from '@/lib/input/glide';
import { CARD_EXPANSION_MS, ADAPTIVE_ART_FADE_MS, ADAPTIVE_COLLAPSE_MS } from '@/lib/performance/adaptive-wide';

const SLIDING = 8;
export const EASE = 'cubic-bezier(0.2, 0, 0, 1)';

export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export const slideOf = (card: HTMLElement) =>
  card.closest<HTMLElement>('[data-ui=media-row-item]');

export const frameOf = (card: HTMLElement) =>
  card.querySelector<HTMLElement>('[data-focus-frame]');

function following(slide: HTMLElement): HTMLElement[] {
  const all = [...(slide.parentElement?.children ?? [])];
  const at = all.indexOf(slide);
  return all
    .slice(at + 1, at + 1 + SLIDING)
    .filter((el): el is HTMLElement => el instanceof HTMLElement);
}

export function growthOf(frame: HTMLElement): number {
  return Math.max(
    0,
    Math.round((frame.offsetHeight * 16) / 9) - frame.offsetWidth
  );
}

function slideFrom(cards: HTMLElement[], lefts: number[], duration = GLIDE_MS) {
  cards.forEach((el, i) => {
    const dx = lefts[i] - el.offsetLeft;
    if (dx)
      el.animate(
        [{ transform: `translateX(${dx}px)` }, { transform: 'none' }],
        { duration, easing: EASE }
      );
  });
}

/** Scrolls a row so an opened card at its end shows whole. */
function reveal(slide: HTMLElement) {
  const scroller = slide.closest<HTMLElement>('[data-nav-self-scroll]');
  if (!scroller) {
    slide.dispatchEvent(new Event(SLIDE_RESIZE, { bubbles: true }));
    return;
  }
  if (pageRtl()) return;
  const view = scroller.getBoundingClientRect();
  const over = slide.getBoundingClientRect().right + 16 - view.right;
  if (over <= 0) return;
  const from = scroller.scrollLeft;
  scroller.scrollLeft = from + over;
  const layer = scroller.firstElementChild;
  if (layer instanceof HTMLElement && layer.hasAttribute('data-glide-layer'))
    easeLayers(layer, 'X', scroller.scrollLeft - from);
}

/**
 * Lays the card out opened at once, then eases what moved: the cards after
 * it slide over, and the card is uncovered from its old edge, its frame and
 * opened layer moving opposite ways.
 */
export function openSlide(card: HTMLElement, adaptive = false) {
  const slide = slideOf(card);
  const frame = frameOf(card);
  if (!slide || !frame) return;
  const grow = growthOf(frame);
  const height = frame.offsetHeight;
  const after = following(slide);
  const lefts = after.map((el) => el.offsetLeft);
  slide.style.flexBasis = `${slide.offsetWidth + grow}px`;
  slide.style.maxWidth = 'none';
  frame.style.height = `${height}px`;
  frame.style.aspectRatio = 'auto';
  slide.setAttribute('data-open', '');
  if (adaptive) slide.setAttribute('data-adaptive-open', '');
  if (grow) reveal(slide);
  if (adaptive) slide.dispatchEvent(new Event(SLIDE_RESIZE, { bubbles: true }));
  if (still()) return;
  if (adaptive) {
    slideFrom(after, lefts, CARD_EXPANSION_MS);
    // Commit final layout immediately for navigation, but reveal the added
    // width gradually instead of snapping the frame open on the first frame.
    if (grow) {
      const edge = Math.max(0, grow - 4);
      const from = pageRtl()
        ? `inset(-4px -4px -4px ${edge}px round 12px)`
        : `inset(-4px ${edge}px -4px -4px round 12px)`;
      frame.animate(
        [{ clipPath: from }, { clipPath: 'inset(-4px round 12px)' }],
        { duration: CARD_EXPANSION_MS, easing: EASE }
      );
    }
    // Reveal the caption at the same rate as the widening artwork. The final
    // layout is already committed, so focus and virtualisation remain stable.
    if (card.hasAttribute('data-adaptive-caption')) {
      const caption = card.querySelector<HTMLElement>('[data-ui=wide-card-text]');
      const clip = pageRtl() ? `inset(0 0 0 ${grow}px)` : `inset(0 ${grow}px 0 0)`;
      caption?.animate(
        [{ opacity: 0, clipPath: clip }, { opacity: 1, clipPath: 'inset(0)' }],
        { duration: CARD_EXPANSION_MS, easing: EASE }
      );
    }
    frame.querySelector<HTMLElement>('[data-ui=adaptive-landscape-art]')?.animate(
      [{ opacity: 0 }, { opacity: 1 }], { duration: ADAPTIVE_ART_FADE_MS, easing: EASE }
    );
    return;
  }
  const layer = frame.querySelector<HTMLElement>('[data-ui=open-card]');
  const poster = frame.querySelector<HTMLElement>('[data-ui=open-card-poster]');
  const shift = pageRtl() ? grow : -grow;
  const timing = { duration: grow ? CARD_EXPANSION_MS : GLIDE_MS, easing: EASE };
  // Already its opened shape, it only shows its details.
  if (!grow) {
    layer?.animate([{ opacity: 0 }, { opacity: 1 }], timing);
    return;
  }
  slide.setAttribute('data-opening', '');
  slideFrom(after, lefts, CARD_EXPANSION_MS);
  frame
    .animate(
      [{ transform: `translateX(${shift}px)` }, { transform: 'none' }],
      timing
    )
    .finished.then(
      () => slide.removeAttribute('data-opening'),
      () => {}
    );
  layer?.animate(
    [{ transform: `translateX(${-shift}px)` }, { transform: 'none' }],
    timing
  );
  poster?.animate([{ opacity: 1 }, { opacity: 0 }], {
    ...timing,
    fill: 'forwards',
  });
}

/** At once, before focus moves on and its row measures where to scroll. */
export function closeSlide(card: HTMLElement) {
  const slide = slideOf(card);
  const frame = frameOf(card);
  if (!slide?.hasAttribute('data-open') || !frame) return;
  const adaptive = slide.hasAttribute('data-adaptive-open');
  const openedWidth = frame.offsetWidth;
  const layer = frame.querySelector<HTMLElement>(adaptive ? '[data-ui=adaptive-landscape-art]' : '[data-ui=open-card]');
  if (layer) layer.style.visibility = 'hidden';
  const caption = adaptive && card.hasAttribute('data-adaptive-caption') ? card.querySelector<HTMLElement>('[data-ui=wide-card-text]') : null;
  for (const el of [frame, layer, caption])
    el?.getAnimations().forEach((a) => a.cancel());
  const after = following(slide);
  const lefts = after.map((el) => el.offsetLeft);
  slide.style.flexBasis = '';
  slide.style.maxWidth = '';
  frame.style.height = '';
  frame.style.aspectRatio = '';
  slide.removeAttribute('data-open');
  slide.removeAttribute('data-adaptive-open');
  slide.removeAttribute('data-opening');
  slide.removeAttribute('data-trailer');
  if (adaptive || !slide.closest('[data-nav-self-scroll]'))
    slide.dispatchEvent(new Event(SLIDE_RESIZE, { bubbles: true }));
  if (!still()) slideFrom(after, lefts, adaptive ? ADAPTIVE_COLLAPSE_MS : openedWidth > frame.offsetWidth ? CARD_EXPANSION_MS : GLIDE_MS);
}

