import { test, expect } from 'vitest';
import { scheduleFor } from '../src/routes/jellyfin/schedules.js';

test('schedules keep progress and virtual state but exclude paths, people and internal descriptors', () => {
  const series = {
    Name: 'Example',
    Type: 'Series',
    Id: 's',
    IsFolder: true,
    ServerId: 'x',
    _aio: { descriptor: {} },
    ProviderIds: { Imdb: 'tt123' },
    UserData: { Likes: false },
  };
  const episode = {
    ...series,
    Type: 'Episode',
    Id: 'a',
    People: [{}],
    Path: '/path',
    LocationType: 'Virtual',
    UserData: { Played: true },
    ParentIndexNumber: 1,
    IndexNumber: 3,
  };
  const result = scheduleFor(series, [episode]);
  expect(result.series.UserData).toEqual({ Likes: false });
  expect(result.episodes[0]).toMatchObject({
    Id: 'a',
    LocationType: 'Virtual',
    UserData: { Played: true },
  });
  expect(JSON.stringify(result)).not.toMatch(/Path|People|_aio/);
});
