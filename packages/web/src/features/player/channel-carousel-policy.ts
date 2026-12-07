/** Wrap the lineup without starting a stream. */
export function channelStep(index: number, sign: number, count: number) {
  return count > 0 ? ((index + sign) % count + count) % count : -1;
}

/** A bounded circular window, with the selected channel near the middle. */
export function carouselIndices(index: number, count: number, size = 5) {
  if (index < 0 || count < 1) return [];
  const length = Math.min(count, size);
  return Array.from({ length }, (_, n) =>
    channelStep(index, n - Math.floor(length / 2), count)
  );
}
