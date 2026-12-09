import { playbackMethod } from '@/lib/performance/v412';
import { t } from '@lingui/core/macro';
import React from 'react';
import { cn } from '@aiostreams/ui/core/styling';
import { useSession } from '@/lib/jellyfin/session';
import { logoUrl } from '@/lib/artwork/urls';
import { clock, clockTime, itemTitle } from '@/lib/format';
import { usePlayhead } from '@/lib/playback/playhead';
import type { PlayerController } from '@/lib/playback/controller';
import { pausePlaybackStatus, pauseScreenOptionsForPlayback, type PauseScreenOptions } from '@/lib/performance/visual-polish';
import { settings, useSetting } from '@/lib/settings';
import { CachedImage } from '@/components/cached-image';
import { pauseMediaTags } from '@/lib/performance/pause-media';
import type { BaseItemDto, SourceInfo } from '@/lib/jellyfin/types';

function episodeLine(item: BaseItemDto): string {
  const season = item.ParentIndexNumber;
  const number = item.IndexNumber;
  return [
    season == null ? null : season === 0 ? t`Specials` : t`Season ${season}`,
    number == null ? null : t`Episode ${number}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** What's playing, over the dimmed picture while it stays paused. */
export function PauseScreen({
  item,
  shown,
  customise = false,
  player,
  source,
}: {
  item: BaseItemDto;
  shown: boolean;
  customise?: boolean;
  /** Packaged built-in VOD playback only. */
  player?: PlayerController;
  source?: SourceInfo;
}) {
  const { client } = useSession();
  const [savedOptions] = useSetting(settings.controls.pauseScreenOptions);
  const [failedLogo, setFailedLogo] = React.useState<string>();
  const fields = pauseScreenOptionsForPlayback(customise, savedOptions, !!player);
  if (!fields.enabled) return null;
  const logo = fields.title ? logoUrl(client, item, { maxWidth: 640 }) : undefined;
  const title = itemTitle(item);
  const episode = item.Type === 'Episode';
  const line = episode && fields.episodeNumber ? episodeLine(item) : '';
  const episodeTitle = episode && fields.episodeTitle ? item.Name : undefined;
  const tags = shown && player && source && (fields.resolution || fields.dynamicRange || fields.videoCodec || fields.audio)
    ? pauseMediaTags(source.MediaStreams ?? [], player.audioTracks, player.state.audio, !!player.state.stream, fields)
    : [];
  const method = shown && player && source && fields.playMethod
    ? playbackMethod(player.state.started, !!player.state.stream) : undefined;
  return (
    <div
      data-ui="pause-screen"
      data-visible={shown || undefined}
      aria-hidden={!shown}
      className={cn(
        'pointer-events-none absolute inset-0 flex items-center transition-opacity duration-700 ease-out',
        fields.background && 'bg-black/30',
        shown ? 'opacity-100' : 'opacity-0'
      )}
    >
      {fields.background && <div className="absolute inset-0 bg-gradient-to-r from-black/90 via-black/60 to-transparent rtl:bg-gradient-to-l" />}
      <div className={cn(
        'relative max-w-[min(42rem,70vw)] space-y-3 ps-[max(1.5rem,8vw)]',
        player && '[@media(max-height:500px)]:space-y-2'
      )}>
        {fields.title && (logo && failedLogo !== logo ? (
          <CachedImage
            data-ui="pause-logo"
            src={logo}
            alt={title}
            onError={() => setFailedLogo(logo)}
            className="max-h-[16vh] w-auto max-w-[min(100%,24rem)] object-contain object-left rtl:object-right"
          />
        ) : (
          <p
            data-ui="pause-title"
            className="text-balance text-3xl font-bold sm:text-5xl"
          >
            {title}
          </p>
        ))}
        {(line || episodeTitle) && (
          <div className="space-y-1 pt-2">
            {line && (
              <p
                data-ui="pause-episode"
                className="text-sm font-medium text-white/70 sm:text-base"
              >
                {line}
              </p>
            )}
            {episodeTitle && (
              <p
                data-ui="pause-episode-title"
                className="text-xl font-semibold sm:text-2xl"
              >
                {episodeTitle}
              </p>
            )}
          </div>
        )}
        {!!tags.length && (
          <div data-ui="pause-media-details" aria-label={t`Source media information`}
            className="flex flex-wrap items-center gap-1 text-[0.7rem] font-semibold text-white/85 sm:text-xs">
            <span className="text-white/60 me-1">{t`Source`}</span>
            {tags.map((tag, index) => <span key={index} className="rounded bg-white/15 px-1.5 py-0.5">{tag}</span>)}
          </div>
        )}
        {method && <p data-ui="pause-play-method" className="text-xs font-semibold text-white/85 sm:text-sm">
          {method === 'transcode' ? t`Transcode` : t`Direct Play`}
        </p>}
        {player && player.state.durationMs > 0 && (fields.remaining || fields.finish || fields.progress) && (
          <PausePlaybackDetails player={player} shown={shown} fields={fields} />
        )}
        {fields.synopsis && item.Overview && (
          <p
            data-ui="pause-overview"
            className={cn(
              'line-clamp-4 text-sm text-gray-200 sm:text-base',
              player && '[@media(max-height:500px)]:line-clamp-2'
            )}
          >
            {item.Overview}
          </p>
        )}
      </div>
    </div>
  );
}


/** Only the visible pause overlay subscribes to the playhead and wall clock.
 * The finish estimate moves forward while a viewer remains paused. */
function PausePlaybackDetails({ player, shown, fields }: { player: PlayerController; shown: boolean; fields: PauseScreenOptions }) {
  const position = usePlayhead(player.playhead, h => Math.floor(h.positionMs / 1000) * 1000, shown);
  const [now, setNow] = React.useState(Date.now);
  React.useEffect(() => {
    if (!shown || !fields.finish) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [shown, fields.finish]);
  const status = pausePlaybackStatus(position, player.state.durationMs, player.state.rate, now);
  if (!status) return null;
  const left = clock(status.remainingMs);
  const finish = clockTime(status.endsAt);
  return (
    <div data-ui="pause-playback-details" className="max-w-[24rem] space-y-1.5 pt-1">
      {(fields.remaining || fields.finish) && (
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-xs tabular-nums text-white/85 sm:text-sm">
          {fields.remaining && <span data-ui="pause-time-left" className="font-semibold">{t`${left} remaining`}</span>}
          {fields.finish && <span data-ui="pause-ends-at" className="text-white/70">{t`Ends at ${finish} if resumed now`}</span>}
        </div>
      )}
      {fields.progress && <div data-ui="pause-progress" role="progressbar" aria-label={t`Playback progress`}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(status.progress)}
        className="h-1 overflow-hidden rounded-full bg-white/25">
        <div className="h-full rounded-full bg-green-500" style={{ width: `${status.progress}%` }} />
      </div>}
    </div>
  );
}
