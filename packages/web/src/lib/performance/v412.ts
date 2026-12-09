/** Device-local additions that do not alter catalogue layout or global navigation. */
export const SKIP_PROMPT_MODES = ['timeout', 'segment', 'controls'] as const;
export type SkipPromptMode = (typeof SKIP_PROMPT_MODES)[number];

export function skipPromptFresh(mode: SkipPromptMode, fresh: boolean, offered: boolean): boolean {
  if (!offered || mode === 'controls') return false;
  return mode === 'segment' || fresh;
}

/** Never infer completion from episode counts, missing metadata or partial progress. */
export function hideWatchedTitles<T extends { UserData?: { Played?: boolean | null } | null }>(
  items: T[], enabled: boolean
): T[] {
  return enabled ? items.filter(item => item.UserData?.Played !== true) : items;
}

/** Mirrors the playback reporter: an opened server conversion is not direct play. */
export function playbackMethod(started: boolean, converted: boolean): 'direct' | 'transcode' | undefined {
  return started ? (converted ? 'transcode' : 'direct') : undefined;
}
