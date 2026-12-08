import type { Chapter } from '../playback/chapters';

export const CHAPTER_PREVIEW_LIMIT = 12;

/** A small chapter window, including the visible slides and a buffer. For a
 * touch/drag away from the focused card, prioritise the newly visible range. */
export function chapterPreviewWindow(
  chapters: readonly Chapter[],
  focused: number,
  visible?: readonly [first: number, last: number]
): { positions: number[]; focusMs: number } {
  if (!chapters.length) return { positions: [], focusMs: 0 };
  const last = chapters.length - 1;
  const clamp = (index: number) => Math.min(last, Math.max(0, Math.floor(index)));
  let index = clamp(focused);
  if (visible && (index < visible[0] || index > visible[1]))
    index = clamp((visible[0] + visible[1]) / 2);
  // Start close to the visible/focused card, then retain a few neighbours
  // on both sides. No extra reads for unseen chapters in a long movie.
  const length = Math.min(chapters.length, CHAPTER_PREVIEW_LIMIT);
  const from = Math.min(Math.max(0, index - Math.floor(length / 2)), chapters.length - length);
  return { positions: chapters.slice(from, from + length).map(c => c.startMs), focusMs: chapters[index].startMs };
}
