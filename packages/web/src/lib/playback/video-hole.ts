import React from 'react';
import { pageRtl } from '@/lib/direction';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

// Keep a narrow opaque rim on the page side of the native video cutout.
const RIM = 2;
const PERIMETER_FADE = 0.12;

const MASK = ['mask-image', '-webkit-mask-image'];

/**
 * The app's video lies beneath the page, which the page's background covers
 * but in `box`: what the page draws there itself still shows over it. `fade`
 * is the share of the hole's height and width its bottom and start fade over.
 */
export function useVideoHole(box: Box | null, radius: number, fade = 0, perimeter = false) {
  React.useLayoutEffect(() => {
    const background = document.querySelector<HTMLElement>(
      '[data-ui=page-background]'
    );
    if (!box || !background) return;
    const view = background.getBoundingClientRect();
    const x = box.x - view.left;
    const y = box.y - view.top;
    const { width: w, height: h } = box;
    const r = Math.min(radius, w / 2, h / 2);
    /* eslint-disable lingui/no-unlocalized-strings -- SVG */
    const arc = (dx: number, dy: number) => `A${r} ${r} 0 0 1 ${dx} ${dy}`;
    const inset = perimeter ? Math.min(RIM, w / 2, h / 2) : 0;
    const path =
      `M0 0H${view.width}V${view.height}H0Z` +
      `M${x + r + inset} ${y + inset}H${x + w - r - inset}${arc(x + w - inset, y + r + inset)}V${y + h - r - inset}` +
      `${arc(x + w - r - inset, y + h - inset)}H${x + r + inset}${arc(x + inset, y + h - r - inset)}V${y + r + inset}${arc(x + r + inset, y + inset)}Z`;
    const rtl = pageRtl();
    const down = h * fade;
    const side = w * fade;
    // The page's background, fading back in over the hole's bottom and start,
    // from a pixel past its edge so no seam shows there.
    const rim = perimeter ? RIM : 0;
    const top = h * PERIMETER_FADE;
    const end = w * PERIMETER_FADE;
    const extra = perimeter
      ? `<rect x="${x - 1}" y="${y - 1}" width="${w + 2}" height="${top + rim + 1}" fill="url(#t)"/>` +
        `<rect x="${rtl ? x - 1 : x + w - end - rim}" y="${y - 1}" width="${end + rim + 1}" height="${h + 2}" fill="url(#e)"/>`
      : '';
    const edges = fade
      ? `<defs><linearGradient id="d" x2="0" y2="1"><stop stop-opacity="0"/><stop offset="1"/></linearGradient>` +
        `<linearGradient id="s" x1="${rtl ? 0 : 1}" x2="${rtl ? 1 : 0}"><stop stop-opacity="0"/><stop offset="1"/></linearGradient>` +
        `<linearGradient id="t" x2="0" y2="1"><stop/><stop offset="1" stop-opacity="0"/></linearGradient>` +
        `<linearGradient id="e" x1="${rtl ? 0 : 1}" x2="${rtl ? 1 : 0}"><stop/><stop offset="1" stop-opacity="0"/></linearGradient></defs>` +
        `<rect x="${x - 1}" y="${y + h - down}" width="${w + 2}" height="${down + 1}" fill="url(#d)"/>` +
        `<rect x="${rtl ? x + w - side : x - 1}" y="${y - 1}" width="${side + 1}" height="${h + 2}" fill="url(#s)"/>` + extra
      : '';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${view.width}" height="${view.height}"><path fill-rule="evenodd" d="${path}"/>${edges}</svg>`;
    /* eslint-enable lingui/no-unlocalized-strings */
    const mask = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
    for (const name of MASK) background.style.setProperty(name, mask);
    const html = document.documentElement;
    html.setAttribute('data-video-hole', '');
    return () => {
      for (const name of MASK) background.style.removeProperty(name);
      html.removeAttribute('data-video-hole');
    };
  }, [box, radius, fade, perimeter]);
}

/** Fades a hole at its bottom and start as `useVideoHole` does, for an element drawn over `frame`. */
export function fadeMask(
  frame: Box,
  hole: Box,
  fade: number,
  perimeter = false
): React.CSSProperties {
  const rtl = pageRtl();
  const bottom = frame.y + frame.height - (hole.y + hole.height);
  const start = rtl
    ? frame.x + frame.width - (hole.x + hole.width)
    : hole.x - frame.x;
  /* eslint-disable lingui/no-unlocalized-strings -- CSS */
  const top = hole.y - frame.y;
  const end = frame.width - start - hole.width;
  const rim = perimeter ? RIM : 0;
  const topStops = perimeter ? `, #000 calc(100% - ${top + hole.height * PERIMETER_FADE}px), transparent calc(100% - ${top + rim}px)` : '';
  const endStops = perimeter ? `, #000 calc(100% - ${end + hole.width * PERIMETER_FADE}px), transparent calc(100% - ${end + rim}px)` : '';
  const image =
    `linear-gradient(to top, transparent ${bottom + rim}px, #000 ${bottom + hole.height * fade}px${topStops}), ` +
    `linear-gradient(${rtl ? 'to left' : 'to right'}, transparent ${start + rim}px, #000 ${start + hole.width * fade}px${endStops})`;
  /* eslint-enable lingui/no-unlocalized-strings */
  return {
    maskImage: image,
    WebkitMaskImage: image,
    maskComposite: 'intersect',
    WebkitMaskComposite: 'source-in',
  };
}
