import assert from 'node:assert/strict';
import test from 'node:test';
import {
  episodeCarouselChoice, episodeCarouselPreview, episodeStartIndex, futureEpisodeDate,
  supportsEpisodeCarousel, usesEpisodeCarousel,
} from '../src/lib/performance/episode-carousel.ts';
import { artworkIsAhead } from '../src/lib/artwork/priority.ts';
import { PRESETS, resourceLimits } from '../src/lib/performance/policy.ts';
import type { BaseItemDto } from '../src/lib/jellyfin/types.ts';

test('only the installed app shells default to the VOD carousel, never browser or external playback', () => {
  for (const host of ['android-app', 'desktop']) {
    assert.equal(supportsEpisodeCarousel(host), true);
    assert.equal(usesEpisodeCarousel(host, 'carousel', true), true);
    assert.equal(usesEpisodeCarousel(host, 'classic', true), false);
    assert.equal(usesEpisodeCarousel(host, 'carousel', false), false);
  }
  for (const host of ['web', 'browser', 'tizen', 'webos', 'jellyfin-android', 'jellyfin-desktop']) {
    assert.equal(supportsEpisodeCarousel(host), false);
    assert.equal(usesEpisodeCarousel(host, 'carousel', true), false);
  }
});

test('opening begins at the playing episode, including deep in a long season; another season starts at its first card', () => {
  const episodes = Array.from({ length: 250 }, (_, i) => ({ Id: String(i) }));
  assert.equal(episodeStartIndex(episodes, '180'), 180);
  assert.equal(episodeStartIndex(episodes, 'different-season'), 0);
  assert.equal(episodeStartIndex(episodes, undefined), 0);
  assert.equal(episodeStartIndex([], '180'), 0);
});

test('choosing the current episode closes the overlay; virtual or unidentified episodes cannot play', () => {
  assert.equal(episodeCarouselChoice({ Id: 'current' }, 'current'), 'close');
  assert.equal(episodeCarouselChoice({ Id: 'next' }, 'current'), 'play');
  assert.equal(episodeCarouselChoice({ Id: 'next', LocationType: 'Virtual' }, 'current'), 'unavailable');
  assert.equal(episodeCarouselChoice({}, 'current'), 'unavailable');
  assert.equal(episodeCarouselChoice({ Id: 'next', PremiereDate: '2099-01-01' }, 'current'), 'play');
});

test('countdown uses the adjusted query date and only labels future releases', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');
  assert.equal(futureEpisodeDate({ PremiereDate: '2026-12-10T12:00:00Z' }, now), '2026-12-10T12:00:00Z');
  assert.equal(futureEpisodeDate({ PremiereDate: '2026-12-08T12:00:00Z' }, now), undefined);
  assert.equal(futureEpisodeDate({ PremiereDate: '2026-12-07' }, now), undefined);
  assert.equal(futureEpisodeDate({ PremiereDate: 'invalid' }, now), undefined);
  assert.equal(futureEpisodeDate({}, now), undefined);
});

test('nearby carousel artwork is foreground even when invisible at first, while playback still pauses background warming', () => {
  for (const policy of Object.values(PRESETS)) {
    const limits = resourceLimits(policy, 'normal', true);
    assert.equal(limits.concurrency, 0);
    assert.ok(limits.workers >= 1);
    assert.equal(artworkIsAhead(false), true);
    assert.equal(artworkIsAhead(true), false);
    assert.equal(artworkIsAhead(false, true), false);
    assert.equal(artworkIsAhead(true, true), false);
  }
  assert.equal(artworkIsAhead(false, false), true);
});

test('synopsis follows highlighted episode, resets to current or first episode of another season', () => {
  const playing: BaseItemDto = { Id: '11', Overview: 'Playing episode overview' };
  const episodes: BaseItemDto[] = [
    { Id: '7', Overview: '  Earlier episode overview  ' },
    { Id: '11' },
    { Id: '12', Overview: 'Upcoming episode overview' },
  ];
  assert.deepEqual(episodeCarouselPreview(episodes, playing, undefined), {
    episode: episodes[1], synopsis: 'Playing episode overview',
  });
  assert.deepEqual(episodeCarouselPreview(episodes, playing, '7'), {
    episode: episodes[0], synopsis: 'Earlier episode overview',
  });
  assert.deepEqual(episodeCarouselPreview(episodes, playing, '12'), {
    episode: episodes[2], synopsis: 'Upcoming episode overview',
  });
  const otherSeason: BaseItemDto[] = [{ Id: '101', Overview: 'Another season' }, { Id: '102' }];
  assert.deepEqual(episodeCarouselPreview(otherSeason, playing, '7'), {
    episode: otherSeason[0], synopsis: 'Another season',
  });
  assert.deepEqual(episodeCarouselPreview(otherSeason, playing, '102'), {
    episode: otherSeason[1], synopsis: undefined,
  });
  assert.equal(episodeCarouselPreview([], playing, '7'), undefined);
});
