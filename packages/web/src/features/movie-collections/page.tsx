import React from 'react';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Button } from '@aiostreams/ui/button';
import { PageBody, PageMessage } from '@/components/shell/page';
import { Artwork, PosterCard, WideCard } from '@/components/media/cards';
import { MediaRow } from '@/components/media/media-row';
import { useSession } from '@/lib/jellyfin/session';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import { cardImages, landscapeUrls, backdropUrls } from '@/lib/artwork/urls';
import { itemTitle, progressOf, ticksToMs, duration, remainingMs } from '@/lib/format';
import { href, itemPath, navigate } from '@/lib/paths';
import { playsOn, usePlaylists, usePlaylistEntries } from '@/lib/playlists';
import { openPlaylists } from '@/features/playlists/playlists';
import { useVersionPicker } from '@/features/versions/version-picker';
import {
  collectionTitle,
  continueFilm,
  isCollection,
  movieList,
} from './model';
import { useRecentCollection } from './recent';

const path = (id: string) => '/movie-collection/' + encodeURIComponent(id);

export function useHomeCollections() {
  const { client } = useSession();
  const recent = useRecentCollection();
  const lists =
    usePlaylists().data?.filter((p) => p.Id && isCollection(p.Name)) ?? [];
  const active = lists.find((p) => p.Id === recent?.playlist);
  const entries = usePlaylistEntries(active?.Id).data ?? [];
  const movies = entries.filter(playsOn);
  const next = movieList(entries) ? continueFilm(movies, recent?.movie) : undefined;
  const left = next && progressOf(next) ? duration(remainingMs(next)) : '';
  const resume = active && next && (
    <WideCard
      key={'collection:' + active.Id}
      adaptiveCaption={{ kind: 'resume', posterLabel: left ? t`${left} left` : undefined }}
      href={href(path(active.Id!))}
      title={collectionTitle(active.Name)}
      subtitle={itemTitle(next)}
      portraitImage={(width) => cardImages(client, next, 'poster', { maxWidth: width })}
      image={(width) => landscapeUrls(client, next, { maxWidth: width })}
      progress={
        (100 * (movies.indexOf(next) + (progressOf(next) ?? 0) / 100)) /
        movies.length
      }
    />
  );
  const row = lists.length > 0 && (
    <MediaRow
      id="movie-collections"
      title={t`Movie collections`}
      shape="poster"
    >
      {lists.map((list) => (
        <PosterCard
          key={list.Id}
          href={href(path(list.Id!))}
          title={collectionTitle(list.Name)}
          image={(width) =>
            cardImages(client, list, 'poster', { maxWidth: width })
          }
          itemType="Playlist"
        />
      ))}
    </MediaRow>
  );
  return { row, resume, replacing: resume ? next?.Id : undefined };
}

export function MovieCollectionPage({ id }: { id: string }) {
  const { client } = useSession();
  const picker = useVersionPicker();
  const lists = usePlaylists();
  const entries = usePlaylistEntries(id);
  const recent = useRecentCollection();
  const [focused, setFocused] = React.useState<string>();
  const list = lists.data?.find((p) => p.Id === id);
  const movies = entries.data ?? [];
  if (lists.isLoading || entries.isLoading)
    return (
      <PageMessage>
        <Trans>Loading…</Trans>
      </PageMessage>
    );
  if (
    !list ||
    !isCollection(list.Name) ||
    !movieList(movies) ||
    entries.isError
  )
    return (
      <PageMessage>
        <p>
          <Trans>This collection needs an available movie-only playlist.</Trans>
        </p>
        <Button onClick={() => openPlaylists(list?.Id)}>
          <Trans>Open playlist</Trans>
        </Button>
      </PageMessage>
    );

  const available = movies.filter(playsOn);
  const next =
    continueFilm(
      available,
      recent?.playlist === id ? recent.movie : undefined
    ) ?? available[0];
  const shown = movies.find((m) => m.Id === focused) ?? next ?? movies[0];
  const play = (movie: BaseItemDto) => {
    if (!playsOn(movie)) return;
    picker.play(movie, {
      playlist: id,
      startMs: movie.UserData?.Played
        ? 0
        : ticksToMs(movie.UserData?.PlaybackPositionTicks),
    });
  };
  return (
    <PageBody>
      <section className="relative isolate overflow-hidden rounded-2xl bg-gray-900 p-6 lg:p-10">
        <div className="absolute inset-0 -z-10">
          <Artwork
            src={backdropUrls(client, shown, { maxWidth: 1280 })}
            alt=""
          />
          <div className="absolute inset-0 bg-gradient-to-r from-black via-black/75 to-black/20" />
        </div>
        <h1 className="text-3xl font-bold">{collectionTitle(list.Name)}</h1>
        <p className="mt-3 font-semibold">
          {movies.indexOf(shown) + 1} / {movies.length} · {itemTitle(shown)}
        </p>
        <p className="mt-2 line-clamp-3 min-h-[4.5em] max-w-xl text-sm leading-normal">
          {shown.Overview}
        </p>
        <div className="mt-4 flex flex-wrap gap-3" data-nav-group>
          <Button
            intent="white"
            data-nav-start
            disabled={!next}
            onFocus={() => setFocused(undefined)}
            onClick={() => next && play(next)}
          >
            <Trans>Play</Trans>
            {next && ' · ' + (movies.indexOf(next) + 1)}
          </Button>
          <Button intent="gray-outline" onClick={() => openPlaylists(id)}>
            <Trans>Open playlist</Trans>
          </Button>
          <Button
            intent="gray-outline"
            onClick={() => navigate(itemPath(shown))}
          >
            <Trans>Details</Trans>
          </Button>
        </div>
      </section>
      <MediaRow
        id={'films:' + id}
        title={t`Movies`}
        shape="wide"
        startIndex={Math.max(0, movies.indexOf(next))}
      >
        {movies.map((movie, i) => (
          <div
            key={movie.PlaylistItemId ?? movie.Id}
            onFocus={() => setFocused(movie.Id)}
            onPointerEnter={() => setFocused(movie.Id)}
          >
            <WideCard
              title={String(i + 1) + '. ' + itemTitle(movie)}
              subtitle={[
                movie.ProductionYear,
                duration(ticksToMs(movie.RunTimeTicks)),
              ]
                .filter(Boolean)
                .join(' · ')}
              image={(width) =>
                landscapeUrls(client, movie, { maxWidth: width })
              }
              watched={movie.UserData?.Played}
              progress={progressOf(movie)}
              unavailable={!playsOn(movie)}
              highlighted={movie === next}
              onClick={() => play(movie)}
            />
          </div>
        ))}
      </MediaRow>
    </PageBody>
  );
}
