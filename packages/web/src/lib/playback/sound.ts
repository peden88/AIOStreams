import { t } from '@lingui/core/macro';
import {
  AUDIO_DELAY_LIMIT_MS,
  AUDIO_DELAY_STEP_MS,
  settings,
  useSetting,
} from '@/lib/settings';
import { currentHost } from '@/lib/hosts';
import { nightStrength, type NightStrength } from './sound-levels';
export { AUDIO_BOOSTS, NIGHT_STRENGTHS } from './sound-levels';

export const dialogueLabel = (db: number) => (db ? t`+${db} dB` : t`Off`);

export function audioDelayLabel(ms: number): string {
  if (!ms) return t`In sync`;
  const amount = Math.abs(ms);
  return ms > 0 ? t`+${amount} ms` : t`−${amount} ms`;
}

export function stepAudioDelay(steps: number): void {
  const next = settings.audio.delayMs.read() + steps * AUDIO_DELAY_STEP_MS;
  settings.audio.delayMs.write(
    Math.max(-AUDIO_DELAY_LIMIT_MS, Math.min(AUDIO_DELAY_LIMIT_MS, next))
  );
}

/** Android has the extended native DSP. Desktop keeps the existing boolean control. */
export const supportsAdvancedSound = () => currentHost().name === 'android-app';
export function useNightStrength() {
  const [level, setLevel] = useSetting(settings.audio.nightStrength);
  const [legacy] = useSetting(settings.audio.nightMode);
  return [nightStrength(level, legacy), setLevel] as const;
}
export const nightStrengthLabel = (level: NightStrength) =>
  [t`Off`, t`Low`, t`Medium`, t`High`][level];
