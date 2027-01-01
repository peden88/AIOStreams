import { t } from '@lingui/core/macro';
import { Select } from '@aiostreams/ui/select';
import { useSetting, settings } from '@/lib/settings';
import { movieId, selectDate, type Kind } from '@/lib/jellyfin/movie-dates';
import { releaseLabel, useMovieDates } from '@/lib/jellyfin/use-movie-dates';
import { untilLabel, airDay } from '@/lib/format';
import type { BaseItemDto } from '@/lib/jellyfin/types';

export function MovieDates({ item }: { item: BaseItemDto }) {
  const { active, table, policy, setOffset, failed } = useMovieDates(
    [item],
    true,
    false
  );
  const [cinema] = useSetting(settings.interface.movieDatesCinema);
  const id = movieId(item);
  if (!active || !id) return null;
  const dates = table.get(id);
  if (!dates) return failed ? <p>{t`TMDB release dates unavailable`}</p> : null;
  const selected = selectDate(dates, policy, id);
  const kinds: Kind[] = ['digital'];
  if (cinema || policy.preferred === 'cinema') kinds.push('cinema');
  if (policy.discs) kinds.push('physical');
  if (policy.tv) kinds.push('tv');
  return (
    <section className="flex flex-wrap items-center gap-6">
      {kinds.map((kind) => {
        const day = dates[kind];
        return (
          day && (
            <div key={kind}>
              <p className="text-sm text-[--muted]">{releaseLabel(kind)}</p>
              <p>
                {airDay(day).toLocaleDateString()} · {untilLabel(day)}
              </p>
            </div>
          )
        );
      })}
      {!selected && <p>{t`Preferred release date unconfirmed`}</p>}
      {selected && (
        <div className="min-w-52">
          <Select
            label={t`Movie release offset (days)`}
            value={String(policy.offsets[id] ?? 0)}
            help={
              t`Upcoming and Calendar` +
              ' · ' +
              airDay(selected.day).toLocaleDateString()
            }
            options={Array.from({ length: 15 }, (_, i) => ({
              value: String(i - 7),
              label: (i > 7 ? '+' : '') + String(i - 7),
            }))}
            onValueChange={(value) => setOffset(id, Number(value))}
          />
        </div>
      )}
    </section>
  );
}
