import assert from 'node:assert/strict';
import test from 'node:test';
import {
  episodeCarouselChoice, episodeStartIndex, futureEpisodeDate,
  supportsEpisodeCarousel, usesEpisodeCarousel,
} from '../src/lib/performance/episode-carousel.ts';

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
