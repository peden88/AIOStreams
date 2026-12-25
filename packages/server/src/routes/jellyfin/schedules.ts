import type { JellyfinItem } from '@aiostreams/core';

// Preserve fields used by release reconciliation and cards. Share the show's
// artwork across the batch instead of repeating it for each episode.
export function scheduleFor(series: JellyfinItem, episodes: JellyfinItem[]) {
  const {
    Id,
    Name,
    Type,
    UserData,
    ProviderIds,
    ImageTags,
    BackdropImageTags,
    ProductionYear,
    PremiereDate,
  } = series;
  return {
    series: {
      Id,
      Name,
      Type,
      UserData,
      ProviderIds,
      ImageTags,
      BackdropImageTags,
      ProductionYear,
      PremiereDate,
    },
    episodes: episodes.map(
      ({
        Id,
        Name,
        IndexNumber,
        ParentIndexNumber,
        SeasonId,
        PremiereDate,
        LocationType,
        RunTimeTicks,
        UserData,
        ImageTags,
        aiostreams,
      }) => ({
        Id,
        Name,
        IndexNumber,
        ParentIndexNumber,
        SeasonId,
        PremiereDate,
        LocationType,
        RunTimeTicks,
        UserData,
        ImageTags,
        aiostreams,
      })
    ),
  };
}

/** Matching and watch-state checks on the premiere shelf need no media or artwork. */
export function parentSummary(item: JellyfinItem) {
  const { Id, Type, Name, ChildCount, ProviderIds, UserData } = item;
  return { Id, Type, Name, ChildCount, ProviderIds, UserData };
}
