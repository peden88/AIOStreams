import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/lib/jellyfin/session';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import { createLive, useLive } from '@/lib/live-value';
import { storage } from '@/lib/storage';
import { navigate, to } from '@/lib/paths';

export type Phase = 'upcoming' | 'awaiting' | 'live' | 'finished';
export interface Fixture {
  id: string; weeklyId: string; guideId: string; upcomingGuideId: string;
  stockIds: string[]; aliases: string[]; sport: string; collection: string;
  title: string; start: number; end: number; phase: Phase; playable: boolean;
  poster: string; background: string; description: string;
}
export interface FixtureRow { id: string; name: string; events: string[] }
export interface Snapshot {
  schema: 1; serverTime: number; snapshotTime: number; events: Fixture[];
  collections: Record<string, FixtureRow[]>; collectionIds: Record<string,string>;
  liveGroup: string; upcomingGroup: string; liveGuide: boolean; upcomingGuide: boolean;
}

const RAW = /^(?:fl_|fl_week_|flv_|flu_)[0-9a-f]{16,64}$/;
const configVersion = createLive(0);
const configKey = (base: string, user: string) => 'aio-fix-manifest:' + base + ':' + user;
export const fixtureManifest = (base: string, user: string) => storage.get<string>(configKey(base,user)) || '';
export const FIX_LIVE = 'aiofix-live-events';
export const FIX_UPCOMING = 'aiofix-upcoming-events';
export const fixtureGroup = (group: string) => group === FIX_LIVE || group === FIX_UPCOMING;

export function normaliseManifest(value: string): string {
  const u = new URL(value.trim());
  if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash ||
      !/\/a\/[^/]+\/[^/]+\/manifest\.json$/.test(u.pathname))
    throw new Error('Enter the private HTTPS FixtureLine manifest URL.');
  return u.href;
}
function endpoint(manifest: string, route: string) {
  return new URL('aio-fix/v1/' + route, normaliseManifest(manifest)).href;
}
async function request(manifest: string, route: string, signal?: AbortSignal): Promise<unknown> {
  const res = await fetch(endpoint(manifest, route), {
    cache: 'no-store', credentials: 'omit', redirect: 'error',
    referrerPolicy: 'no-referrer', signal,
  }).catch(() => { throw new Error('FixtureLine is unreachable.'); });
  if (!res.ok) throw new Error('FixtureLine rejected the request (' + res.status + ').');
  return res.json().catch(() => { throw new Error('Invalid FixtureLine response.'); });
}
export async function readSnapshot(manifest: string, signal?: AbortSignal): Promise<Snapshot> {
  const data = await request(manifest, 'state.json', signal) as Snapshot;
  if (data?.schema !== 1 || !Array.isArray(data.events) || !data.collections ||
      !data.collectionIds || !Number.isFinite(data.serverTime))
    throw new Error('FixtureLine v0.9.17 or newer is required.');
  if (data.events.some(e => !RAW.test(e.id) || !RAW.test(e.upcomingGuideId) ||
      !Number.isFinite(e.start) || !Number.isFinite(e.end) || !Array.isArray(e.stockIds) ||
      !Array.isArray(e.aliases) || !['upcoming','awaiting','live','finished'].includes(e.phase)))
    throw new Error('Invalid FixtureLine event data.');
  return data;
}
export function setFixtureManifest(base: string,user: string,manifest: string) {
  if (manifest) storage.set(configKey(base,user), normaliseManifest(manifest));
  else storage.remove(configKey(base,user));
  configVersion.set(configVersion.get() + 1);
}
export function useFixtureConfig() {
  const {client,user} = useSession();
  const revision = useLive(configVersion);
  const manifest = fixtureManifest(client.base,user.Id!);
  const queryKey = ['aio-fix',client.base,user.Id,revision] as const;
  return {manifest,queryKey,base:client.base,userId:user.Id!};
}
export function useFixtureState() {
  const config = useFixtureConfig();
  const queryClient = useQueryClient();
  const options = {
    queryKey: [...config.queryKey,'state'],
    queryFn: ({signal}: {signal: AbortSignal}) => readSnapshot(config.manifest,signal),
    staleTime: 2500,
    gcTime: 30000,
  };
  const query = useQuery({
    ...options, enabled: !!config.manifest, retry: false,
    refetchInterval: q => {
      const s = q.state.data;
      if (!s) return 5000;
      return s.events.some(e => e.phase === 'awaiting' || (e.phase === 'upcoming' &&
        e.start - s.serverTime <= 300)) ? 5000 : s.events.some(e => e.phase === 'live') ? 10000 : 30000;
    },
    refetchIntervalInBackground: false, refetchOnWindowFocus: 'always',
  });
  return {...config, data: query.isError ? undefined : query.data,
    failed:query.isError, loading:query.isLoading,
    read:() => queryClient.fetchQuery(options)};
}
export function fixtureEvent(data: Snapshot | undefined, itemId?: string | null, path?: string | null) {
  const raw = rawFixtureId(itemId,path);
  return data?.events.find(e => e.id === raw || e.weeklyId === raw ||
    e.guideId === raw || e.upcomingGuideId === raw || e.aliases.includes(raw || '') ||
    e.stockIds.includes(itemId?.replace(/-/g,'').toLowerCase() || ''));
}
export function rawFixtureId(itemId?: string | null, path?: string | null): string | undefined {
  const direct = itemId?.replace(/^aiofix-/,'');
  if (direct && RAW.test(direct)) return direct;
  const parts = path?.split('/') ?? [];
  if (parts[1] === 'aiostreams' && parts[3] && RAW.test(parts[3])) return parts[3];
  return undefined;
}
export function fixtureCollection(data: Snapshot | undefined,item: BaseItemDto) {
  return data?.collectionIds[item.Id?.replace(/-/g,'').toLowerCase() || ''] ||
    item.Path?.match(/^\/aiostreams\/[^/]+\/fl_collection_([a-z-]+)\//)?.[1];
}
export const fixtureTitleId = (e: Fixture) => 'aiofix-' + e.id;
export function openFixture(raw: string,name?: string | null) {
  if (RAW.test(raw)) navigate(to.link('aiofix:' + raw,{name:name || 'FixtureLine'}));
}
export function useFixturePlayback(text: string) {
  const config = useFixtureConfig();
  const raw = text.startsWith('aiofix:') && RAW.test(text.slice(7)) ? text.slice(7) : undefined;
  const query = useQuery({
    queryKey:[...config.queryKey,'playback',raw],
    enabled:!!raw && !!config.manifest, gcTime:0, staleTime:0,
    refetchOnMount:'always', refetchOnWindowFocus:false, retry:false,
    queryFn:async ({signal}) => {
      const data = await request(config.manifest,'resolve/' + raw + '.json',signal) as {streams?:{url?:string}[]};
      const stream = data?.streams?.find(s => typeof s.url === 'string' && /^https?:\/\//i.test(s.url));
      if (!stream?.url) throw new Error('Fixture is not confirmed live or no matched feed is available.');
      return stream.url;
    },
  });
  return {raw,query};
}
export function fixtureProgrammes(e:Fixture, channelId:string,from:number,to:number): BaseItemDto[] {
  const at=e.start*1000, end=e.end*1000;
  const actual:BaseItemDto = {Id:channelId+'-event-'+e.start,Type:'Program',Name:e.title+(e.phase==='awaiting'?' · Awaiting live confirmation':''),
    ChannelId:channelId,StartDate:new Date(at).toISOString(),EndDate:new Date(end).toISOString(),
    Overview:e.description,IsSports:true};
  const rows:BaseItemDto[]=[];
  if (e.phase==='upcoming') {
    const waiting=at-72*3600*1000;
    if (waiting<to && at>from) rows.push({...actual,Id:channelId+'-waiting-'+e.start,Name:e.title+' · Upcoming',
      StartDate:new Date(waiting).toISOString(),EndDate:actual.StartDate});
  }
  if (at<to && end>from) rows.push(actual);
  return rows;
}
export function fixtureChannel(e:Fixture,s:Snapshot):BaseItemDto {
  // The same synthetic channel ID travels with the fixture between groups.
  const id='aiofix-'+e.upcomingGuideId, now=s.serverTime*1000;
  return {Id:id,Type:'TvChannel',Name:e.title,MediaType:'Video',IsFolder:false,
    Path:'/aiostreams/tv/'+e.upcomingGuideId+'/'+e.title,Overview:e.description,
    ImageTags:{Primary:e.poster},BackdropImageTags:[e.background],PrimaryImageAspectRatio:16/9,
    CurrentProgram:fixtureProgrammes(e,id,now,now+1)[0]};
}
export const fixtureStatus=(e:Fixture)=>e.phase==='live'?'LIVE NOW':e.phase==='awaiting'?'Awaiting live confirmation':new Date(e.start*1000).toLocaleString();
