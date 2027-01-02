import { currentHost } from '@/lib/hosts';
import { tvLayout } from '@/lib/device';
import { settings, useSetting } from '@/lib/settings';
import { titleCardScale } from './card-scale';

export function useCardScale() {
  const [scale] = useSetting(settings.interface.cardScale);
  return titleCardScale(currentHost().name, tvLayout(), scale);
}
