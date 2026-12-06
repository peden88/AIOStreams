import { t } from '@lingui/core/macro';
import { Select } from '@aiostreams/ui/select';
import { Switch } from '@aiostreams/ui/switch';
import { usePerformance } from '@/lib/performance';
import {
  matchingProfile,
  PRESETS,
  type Effects,
  type Profile,
} from '@/lib/performance/policy';
import { SettingsCard } from './_components/settings-card';

const numbers = (values: number[]) =>
  values.map((n) => ({ value: String(n), label: String(n) }));

export function PerformanceSection() {
  const { values: v, setters: s } = usePerformance();
  const apply = (name: string) => {
    if (name === 'custom') return;
    const p = PRESETS[name as Profile];
    if (!p) return;
    s.rows(p.rows);
    s.artwork(p.artwork);
    s.concurrency(p.concurrency);
    s.ratio(p.ratio);
    s.effects(p.effects);
    s.virtualize(p.virtualize);
    s.focus(p.focus);
    s.delay(p.delay);
    s.adjacent(p.adjacent);
  };
  return (
    <>
      <SettingsCard
        name="performance-profile"
        title={t`Performance profile`}
        holds="local"
        description={t`These settings apply to this TV only. Select a preset, then adjust any setting to make it your own.`}
      >
        <Select
          label={t`Profile`}
          value={matchingProfile(v)}
          onValueChange={apply}
          options={[
            { value: 'quality', label: t`Quality` },
            { value: 'balanced', label: t`Balanced` },
            { value: 'performance', label: t`Performance` },
            { value: 'custom', label: t`Custom` },
          ]}
        />
      </SettingsCard>
      <SettingsCard
        name="performance-catalogs"
        title={t`Catalogs and artwork`}
        holds="local"
      >
        <Select
          label={t`Catalog lookahead (approximate rows)`}
          help={t`Fetch upcoming rows in the direction you browse. Zero disables speculative row requests.`}
          options={numbers([0, 1, 2, 3, 4, 5, 6])}
          value={String(v.rows)}
          onValueChange={(n) => s.rows(Number(n))}
        />
        <Select
          label={t`Artwork to preload per row`}
          options={numbers([0, 2, 4, 6, 8, 10])}
          value={String(v.artwork)}
          onValueChange={(n) => s.artwork(Number(n))}
        />
        <Select
          label={t`Background request limit`}
          help={t`Maximum simultaneous speculative tasks. Visible requests are not delayed.`}
          options={numbers([1, 2, 3, 4, 5, 6])}
          value={String(v.concurrency)}
          onValueChange={(n) => s.concurrency(Number(n))}
        />
        <Switch
          side="right"
          label={t`Virtualise distant rows`}
          help={t`Release rows far from the screen while retaining their data and position.`}
          value={v.virtualize}
          onValueChange={s.virtualize}
        />
        <Select
          label={t`Artwork quality`}
          options={[
            { value: '2', label: t`High` },
            { value: '1.5', label: t`Adaptive` },
            { value: '1', label: t`Optimised` },
          ]}
          value={String(v.ratio)}
          onValueChange={(n) => s.ratio(Number(n))}
        />
        <Select
          label={t`Browsing effects`}
          options={[
            { value: 'full', label: t`Full` },
            { value: 'reduced', label: t`Reduced` },
            { value: 'minimal', label: t`Minimal` },
          ]}
          value={v.effects}
          onValueChange={(n) => s.effects(n as Effects)}
        />
      </SettingsCard>
      <SettingsCard
        name="performance-titles"
        title={t`Titles and episodes`}
        holds="local"
      >
        <Switch
          side="right"
          label={t`Prefetch focused titles`}
          help={t`Load details and the opening season after resting on a title, never stream versions.`}
          value={v.focus}
          onValueChange={s.focus}
        />
        <Select
          label={t`Focus delay (ms)`}
          options={numbers([250, 300, 400, 500, 750, 1000])}
          value={String(v.delay)}
          onValueChange={(n) => s.delay(Number(n))}
          disabled={!v.focus}
        />
        <Select
          label={t`Adjacent seasons per direction`}
          options={numbers([0, 1, 2])}
          value={String(v.adjacent)}
          onValueChange={(n) => s.adjacent(Number(n))}
        />
      </SettingsCard>
    </>
  );
}
