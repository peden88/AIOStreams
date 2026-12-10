/** Keep the old boolean as fallback for devices/configs which have never set a strength. */
export const NIGHT_STRENGTHS = [0, 1, 2, 3] as const;
export type NightStrength = typeof NIGHT_STRENGTHS[number];
export const AUDIO_BOOSTS = [0, 3, 6, 9, 12] as const;
export function nightStrength(level: number, legacy: boolean): NightStrength {
  return NIGHT_STRENGTHS.includes(level as NightStrength) ? level as NightStrength : legacy ? 3 : 0;
}
export function audioBoost(value: number): number {
  return AUDIO_BOOSTS.includes(value as typeof AUDIO_BOOSTS[number]) ? value : 0;
}
