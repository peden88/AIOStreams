import { useSyncExternalStore } from 'react';
import { parseSmartRows } from '@/lib/performance/personalisation';
import { COLLECTIONS,mergeCollection } from './collection-merge';
import type { JellyfinClient } from '@/lib/jellyfin/client';
import { currentHost } from '@/lib/hosts';
import { storage } from '@/lib/storage';
import { isAiosMax, usesMaxFactoryDefaults } from './max-policy';
import { readSeriesTracks, seriesTracksKey } from '@/lib/playback/series-tracks';
import { libraryKey, readPersonalLists, readSavedSearches, readFeedback, readFollowedSeries, readLibraryStatuses, readExcludedGenres, readCatalogLayouts } from '@/lib/performance/personal-library';
import { pinnedProfileKey, readPinnedShows } from '@/lib/jellyfin/pinned-shows';
import { releaseProfileKey, readReleaseOffsets, updateReleaseOffsets } from '@/lib/jellyfin/release-offsets';
import { onSettingsChange, portableSettings, refreshSyncedPreferences, type PortableSetting } from './store';
import { decodeBackup, decodeDocument, emptyDocument, encodeBackup, encodeDocument, mergeDocuments, same, stamp, MAX_VALUE, type Document as SyncDocument, type Values, type Device } from './app-sync-model';

const ID = 'aiostreams-app-sync';
const smartRowsKey = (base: string, user: string) => 'aiostreams-smart-rows:' + JSON.stringify([base, user]);
const FIELD = 'appSync';
const POLL = 45_000;
export const PROFILE_DATA_EVENT = 'aiostreams-app-sync-profile-data';
const PROFILE_DIRTY_EVENT = 'aiostreams-app-sync-profile-dirty';
export const CATEGORIES = ['appearance', 'controls', 'personalisation', 'playback', 'performance', 'cache', 'streaming', 'updates'] as const;
export type Category = typeof CATEGORIES[number];
type Mode = 'all' | 'type';
type Policy = { enabled: boolean; mode: Mode; categories: Category[]; overrides: string[] };
type State = { policy: Policy; status: 'off' | 'waiting' | 'syncing' | 'ready' | 'empty' | 'offline' | 'paused'; last?: number; devices: Record<string, Device>; history: number; self: string; overrideKeys: string[]; pending: number };
const defaults = (): Policy => ({ enabled: usesMaxFactoryDefaults(), mode: 'all', categories: usesMaxFactoryDefaults() ? [...CATEGORIES] : ['appearance', 'controls', 'personalisation', 'playback'], overrides: [] });
const initial = (): State => ({ policy: defaults(), status: 'off', devices: {}, history: 0, self: '', overrideKeys: [], pending: 0 });
let state = initial();
let active: Controller | undefined;
const listeners = new Set<() => void>();
const notify = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach(fn => fn()); };
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export function useAppSync() { return useSyncExternalStore(subscribe, () => state); }

export function appSyncAvailable() {
  return __STANDALONE__ && ['android-app', 'desktop'].includes(currentHost().name);
}
function category(key: string): Category | undefined {
  if (key === 'aios-max-auto-install' || key === 'aios-max-settings-mode') return undefined;
  // Max has its own update channel; never import or export another app's update choices.
  if (isAiosMax() && /auto-install|update-channel/i.test(key)) return undefined;
  if (key.startsWith('aiostreams-experimental-')) return undefined;
  if (key === 'seriesTracks') return 'playback';
  if (['personalLists','savedSearches','recommendationFeedback','followedSeries','libraryStatuses','excludedGenres','catalogLayouts','smartRows'].includes(key)) return 'personalisation';
  // Explicitly exclude secrets, external commands/URLs, telemetry consent, and hardware identifiers.
  if (/wireguard|vpn|network|audio-device|player-link|player-choice|mini-corner|usage-stats|user-agent/i.test(key)) return;
  if (/^(pinnedShows|releaseOffsets)$/.test(key) || /home-rows|recommendations|pinned-sort/i.test(key)) return 'personalisation';
  if (/performance-(?!auto-install)|home-titles/i.test(key)) return 'performance';
  if (/auto-install|update-channel/i.test(key)) return 'updates';
  if (/web-cache|player-cache|engine-cache|downloads-/i.test(key)) return 'cache';
  if (/web-(?:p2p|usenet|failover|video|audio|player-engine|player-quality)/i.test(key)) return 'streaming';
  if (/controls-|carousel|picker|pause-screen|pause-playback|skip-prompt|live-channel|live-remember|live-frozen|last-version/i.test(key)) return 'controls';
  if (/^aiostreams-/.test(key)) return 'appearance';
  return 'playback';
}
function codecs(client: JellyfinClient, userId: string): Map<string, PortableSetting> {
  const result = new Map([...portableSettings].filter(([key]) => !!category(key)));
  const extra = (name: string, key: string, clean: (raw: unknown) => unknown[]) => {
    result.set(name, {
      kind: () => 'local',
      read: () => JSON.stringify(clean(storage.get<unknown>(key))),
      defaultRaw: () => '[]',
      valid(raw) {
        try {
          const parsed: unknown = JSON.parse(raw);
          return Array.isArray(parsed) && parsed.length <= 1000 && clean(parsed).length === parsed.length;
        } catch { return false; }
      },
      write(raw) {
        storage.set(key, clean(JSON.parse(raw)));
        window.dispatchEvent(new CustomEvent(PROFILE_DATA_EVENT, { detail: key }));
      },
    });
  };
  extra('smartRows', smartRowsKey(client.base,userId), parseSmartRows);
  extra('seriesTracks', seriesTracksKey(client.base, userId), readSeriesTracks);
  extra('personalLists', libraryKey(client.base,userId,'lists'), readPersonalLists);
  extra('libraryStatuses', libraryKey(client.base,userId,'statuses'), readLibraryStatuses);
  extra('excludedGenres', libraryKey(client.base,userId,'genres'), readExcludedGenres);
  extra('catalogLayouts', libraryKey(client.base,userId,'layouts'), readCatalogLayouts);
  extra('followedSeries', libraryKey(client.base,userId,'followed'), readFollowedSeries);
  extra('savedSearches', libraryKey(client.base,userId,'searches'), readSavedSearches);
  extra('recommendationFeedback', libraryKey(client.base,userId,'feedback'), readFeedback);
  extra('pinnedShows', pinnedProfileKey(client.base, userId), readPinnedShows);
  extra('releaseOffsets', releaseProfileKey(client.base, userId), raw =>
    readReleaseOffsets(raw).reduce<ReturnType<typeof readReleaseOffsets>>((list, offset) =>
      updateReleaseOffsets(list, offset.series, offset.days), []));
  return result;
}
function readPolicy(key: string): Policy {
  const raw = storage.get<Partial<Policy>>(key);
  return { enabled: typeof raw?.enabled === 'boolean' ? raw.enabled : defaults().enabled, mode: raw?.mode === 'type' ? 'type' : 'all',
    categories: Array.isArray(raw?.categories) ? CATEGORIES.filter(c => raw.categories!.includes(c)) : defaults().categories,
    overrides: Array.isArray(raw?.overrides) ? [...new Set(raw.overrides.filter(k=>typeof k==='string'&&k.length<=180))].slice(0,300) : [] };
}
function alias(): string {
  const key = 'aiostreams-app-sync-alias';
  const old = storage.get<string>(key);
  if (typeof old === 'string' && /^[a-f0-9]{32}$/.test(old)) return old;
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
  storage.set(key, id);
  return id;
}
function group() { const host = currentHost(); return host.tv ? 'tv' : host.name === 'desktop' ? 'desktop' : 'mobile'; }
function playing() { return document.documentElement.classList.contains('playing') || !!document.querySelector('[data-ui="player-controls"]'); }
function scoped(key: string, policy: Policy) {
  return (key === 'pinnedShows' || key === 'releaseOffsets' || key === 'seriesTracks' || ['personalLists','savedSearches','recommendationFeedback','followedSeries','libraryStatuses','excludedGenres','catalogLayouts','smartRows'].includes(key) ? 'profile' : policy.mode === 'all' ? 'all' : group()) + '/' + key;
}
class Controller {
  private readonly key: string;
  private readonly id = alias();
  private readonly registry: Map<string, PortableSetting>;
  private policy: Policy;
  private doc: SyncDocument;
  private baseline: Values = {};
  private acknowledged: SyncDocument | undefined;
  private initialized = false;
  private allowRelink = false;
  private closed = false;
  private applying = false;
  private running = false;
  private timer?: ReturnType<typeof setTimeout>;
  private interval?: ReturnType<typeof setInterval>;
  private unsubscribe?: () => void;
  private revision = 0;
  private history: { at: number; values: Values }[];
  private last?: number;
  constructor(private client: JellyfinClient, private userId: string) {
    this.key = ID + ':' + JSON.stringify([client.base, userId]);
    this.registry = codecs(client, userId);
    this.policy = readPolicy(this.key + ':policy');
    this.policy.overrides=this.policy.overrides.filter(k=>this.overrideKeys().includes(k));
    try { this.doc = decodeDocument(storage.get<string>(this.key + ':document')); }
    catch { this.doc = emptyDocument(); }
    try {const raw=storage.get<string>(this.key+':acknowledged');if(raw)this.acknowledged=decodeDocument(raw);}catch{}
    const history = storage.get<Controller['history']>(this.key + ':history');
    this.history = Array.isArray(history) ? history.slice(0, 5).filter(h => h && typeof h.at === 'number' && h.values && typeof h.values === 'object') : [];
    this.last = storage.get<number>(this.key + ':last') ?? undefined;
    this.baseline = this.snapshot(false);
  }
  start() {
    notify({ policy: this.policy, status: this.policy.enabled ? 'waiting' : 'off', self: this.id, devices: this.doc.devices, last: this.last, history: this.history.length, overrideKeys:this.overrideKeys(), pending:this.pending() });
    this.unsubscribe = onSettingsChange(this.changed);
    window.addEventListener(PROFILE_DIRTY_EVENT, this.changed);
    // Previously linked devices can continue changing settings while offline.
    // Never seed an unlinked profile from another profile's device state.
    if (this.policy.enabled && !this.doc.devices[this.id]?.removed && !playing()) {
      const cached = this.scopedValues(this.doc);
      if (Object.keys(cached).length) {
        this.apply(cached);
        this.baseline = this.snapshot(false);
        this.initialized = true;
      }
    }
    window.addEventListener('pagehide', this.captureNow);
    window.addEventListener('online', this.wake);
    window.addEventListener('focus', this.wake);
    document.addEventListener('visibilitychange', this.wake);
    this.interval = setInterval(this.wake, POLL);
    this.wake();
  }
  stop() {
    this.capture();
    this.closed = true;
    this.unsubscribe?.();
    window.removeEventListener(PROFILE_DIRTY_EVENT, this.changed);
    clearTimeout(this.timer);
    clearInterval(this.interval);
    window.removeEventListener('pagehide', this.captureNow);
    window.removeEventListener('online', this.wake);
    window.removeEventListener('focus', this.wake);
    document.removeEventListener('visibilitychange', this.wake);
  }
  private captureNow=()=>this.capture();
  private overrideKeys(){return [...this.registry].filter(([key,codec])=>codec.kind()!=='synced'&&!scoped(key,this.policy).startsWith('profile/')).map(([key])=>key).sort();}
  private pending(){return Object.entries(this.doc.entries).filter(([key,entry])=>entry.writer===this.id&&this.selected(key.slice(key.indexOf('/')+1))&&!same(entry,this.acknowledged?.entries[key])).length;}
  private selected(key: string) { return this.policy.categories.includes(category(key)!)&&!this.policy.overrides.includes(key); }
  snapshot(includeNative = true): Values {
    const values: Values = {};
    for (const [key, codec] of this.registry) {
      if (!includeNative && (codec.kind() === 'synced' || !this.selected(key))) continue;
      try { const raw = codec.read(); if (raw.length <= MAX_VALUE && codec.valid(raw)) values[key] = raw; }
      catch { /* A preference without a valid portable value stays on this device. */ }
    }
    return values;
  }
  private persist() { storage.set(this.key + ':document', encodeDocument(this.doc)); }
  private saveHistory() {
    const values = this.snapshot();
    if (same(values, this.history[0]?.values)) return;
    this.history = [{ at: Date.now(), values }, ...this.history].slice(0, 5);
    storage.set(this.key + ':history', this.history);
    notify({ history: this.history.length });
  }
  private capture() {
    if (this.closed || this.applying || !this.policy.enabled || !this.initialized) return;
    const now = this.snapshot(false);
    let dirty = false;
    const next = mergeDocuments(this.doc, emptyDocument());
    try {
      for (const [key, value] of Object.entries(now)) {
        if (this.baseline[key] === value) continue;
        stamp(next, scoped(key, this.policy), value, this.id);
        dirty = true;
      }
    } catch { notify({status:'offline'}); return; }
    if (dirty) {
      try { encodeDocument(next); this.doc = next; this.persist(); this.baseline = now; notify({pending:this.pending()}); }
      catch { notify({ status: 'offline' }); return; }
    }
  }
  private changed = () => {
    this.capture();
    if (!this.applying && this.initialized && this.policy.enabled) {
      clearTimeout(this.timer);
      this.timer = setTimeout(this.wake, 1200);
    }
  };
  private wake = () => {
    if (!this.closed && this.policy.enabled && !document.hidden) void this.sync();
  };
  setPolicy(patch: Partial<Policy>) {
    this.capture();
    const previous = this.policy;
    if (patch.enabled && !previous.enabled) this.allowRelink = true;
    this.policy = { ...previous, ...patch };
    this.policy.overrides=[...new Set(this.policy.overrides)].filter(k=>this.overrideKeys().includes(k)).slice(0,300);
    this.revision++;
    this.initialized = false;
    this.baseline = this.snapshot(false);
    storage.set(this.key + ':policy', this.policy);
    notify({ policy: this.policy, status: this.policy.enabled ? 'waiting' : 'off', pending:this.pending() });
    if (this.policy.enabled) this.wake();
  }
  private acknowledge(doc:SyncDocument){
    storage.set(this.key+':acknowledged',encodeDocument(doc));
    this.acknowledged=doc;
    notify({pending:this.pending()});
  }
  private reconcile(remote:SyncDocument,local:SyncDocument,base:SyncDocument|undefined){
    const merged=mergeDocuments(remote,local);
    if(!base)return merged;
    for(const name of COLLECTIONS){
      const codec=this.registry.get(name),key='profile/'+name;
      if(!codec||!this.selected(name))continue;
      const b=base.entries[key],l=local.entries[key],r=remote.entries[key];
      if(!b||!l||!r||l.value===r.value||l.value===b.value||r.value===b.value)continue;
      if(l.clock<b.clock||r.clock<b.clock||(l.clock===b.clock&&l.writer<b.writer)||(r.clock===b.clock&&r.writer<b.writer))continue;
      const localWins=l.clock>r.clock||(l.clock===r.clock&&l.writer>r.writer);
      const raw=mergeCollection(name,b.value,l.value,r.value,localWins);
      if(raw===undefined||raw.length>MAX_VALUE||!codec.valid(raw)||raw===merged.entries[key]?.value)continue;
      stamp(merged,key,raw,this.id);
    }
    // Never discard the original LWW result merely because a combined collection is too large.
    try{encodeDocument(merged);return merged;}catch{return mergeDocuments(remote,local);}
  }
  private async remote() {
    const response = await this.client.get<{ CustomPrefs?: Record<string, unknown> }>(`/DisplayPreferences/${ID}`, { client: ID, userId: this.userId });
    return decodeDocument(response.CustomPrefs?.[FIELD]);
  }
  private async upload(doc: SyncDocument) {
    await this.client.post(`/DisplayPreferences/${ID}`, { Id: ID, Client: ID, CustomPrefs: { [FIELD]: encodeDocument(doc) } }, { client: ID, userId: this.userId });
  }
  private apply(values: Values) {
    const changes = Object.entries(values).filter(([key, raw]) => {
      const codec = this.registry.get(key);
      return codec && codec.valid(raw) && codec.read() !== raw;
    });
    if (!changes.length) return;
    this.saveHistory();
    this.applying = true;
    try { for (const [key, raw] of changes) this.registry.get(key)!.write(raw); }
    finally { this.applying = false; }
  }
  private scopedValues(doc: SyncDocument): Values {
    const values: Values = {};
    for (const [key, codec] of this.registry) {
      if (codec.kind() === 'synced' || !this.selected(key)) continue;
      const entry = doc.entries[scoped(key, this.policy)];
      if (entry && codec.valid(entry.value)) values[key] = entry.value;
    }
    return values;
  }
  async sync(action: 'normal' | 'publish' | 'restore' | 'forget' = 'normal', forgetId?: string) {
    if (this.closed || !this.policy.enabled || this.running) return;
    if (playing()) { notify({ status: 'paused' }); return; }
    this.running = true;
    const revision = this.revision;
    const valid = () => !this.closed && this.policy.enabled && this.revision === revision;
    notify({ status: 'syncing' });
    try {
      this.capture();
      const remote = await this.remote();
      if (!valid()) return;
      // Capture edits made while the GET was outstanding, before applying any remote values.
      this.capture();
      let merged = action === 'restore' ? remote : this.reconcile(remote,this.doc,this.acknowledged);
      if (action === 'publish') {
        merged = mergeDocuments(merged, emptyDocument());
        for (const [key, value] of Object.entries(this.snapshot(false))) stamp(merged, scoped(key, this.policy), value, this.id);
      }
      if (action === 'forget' && forgetId && forgetId !== this.id && merged.devices[forgetId]) {
        merged.devices[forgetId] = { ...merged.devices[forgetId], seen: Math.max(Date.now(), merged.devices[forgetId].seen + 1), removed: true };
      }
      if (playing()) { notify({ status: 'paused' }); return; }
      const values = this.scopedValues(merged);
      if (!Object.keys(values).length && action !== 'publish') {
        notify({ status: 'empty', devices: merged.devices }); return;
      }
      const previous = merged.devices[this.id];
      if (previous?.removed && !this.allowRelink) {
        this.doc = merged;
        this.persist();
        this.setPolicy({ enabled: false });
        notify({ devices: merged.devices });
        return;
      }
      // A heartbeat is occasional, not one write per polling interval.
      if (!previous || previous.removed || Date.now() - previous.seen > 300_000 || previous.group !== group()) {
        merged.devices[this.id] = { name: (this.client.deviceName || group()).slice(0, 80), group: group(), seen: Math.max(Date.now(), (previous?.seen ?? 0) + 1), removed: false };
      }
      this.allowRelink = false;
      encodeDocument(merged);
      this.doc = merged;
      this.persist();
      this.apply(values);
      this.baseline = this.snapshot(false);
      this.initialized = true;
      // Retain merged entries locally; an overwritten concurrent update can be repaired on a later poll.
      if (!same(mergeDocuments(remote, merged), remote)) {
        await this.upload(merged);
        if (!valid()) return;
        const verified = await this.remote();
        if (!valid()) return;
        this.capture();
        this.doc = this.reconcile(verified,this.doc,remote);
        this.acknowledge(verified);
        this.persist();
        if (!same(mergeDocuments(verified, this.doc), verified)) {
          notify({ status: 'waiting', devices: this.doc.devices, pending:this.pending() });
          clearTimeout(this.timer);this.timer=setTimeout(this.wake,5000);return;
        }
      } else {
        this.acknowledge(remote);
      }
      if (!valid()) return;
      // Profile settings already have their own server document. Do not duplicate them in this one.
      if (!playing()) await refreshSyncedPreferences().catch(() => undefined);
      if (!valid()) return;
      this.last = Date.now();
      storage.set(this.key + ':last', this.last);
      notify({ status: 'ready', devices: this.doc.devices, last: this.last, pending:this.pending() });
    } catch { if (valid()) notify({ status: 'offline' }); }
    finally { this.running = false; if (!this.closed && this.revision !== revision) this.wake(); }
  }
  inspect(raw: string) {
    const source = decodeBackup(raw);
    const values: Values = {};
    let skipped = 0;
    for (const [key, value] of Object.entries(source)) {
      if (this.registry.get(key)?.valid(value)) values[key] = value;
      else skipped++;
    }
    const replace: Values = { ...values };
    for (const [key, codec] of this.registry) {
      if (Object.hasOwn(source, key)) continue;
      try { const raw = codec.defaultRaw(); if (codec.valid(raw)) replace[key] = raw; } catch {}
    }
    const current=this.snapshot();
    const changed=Object.keys(values).filter(key=>current[key]!==values[key]);
    return { values, replace, skipped, changed, categories:Object.fromEntries(Object.keys(values).map(key=>[key,category(key)])) as Record<string,Category> };
  }
  restoreValues(values: Values) {
    if (playing() || this.closed || this.running) return false;
    this.apply(values);
    this.changed();
    return true;
  }
  async publishDeviceBackup(){
    if(this.closed||playing()||!this.policy.enabled||this.running||this.doc.devices[this.id]?.removed)return false;
    const id=ID+'-device-'+this.id;
    const raw=encodeBackup(this.snapshot(false));
    await this.client.post('/DisplayPreferences/'+id,{Id:id,Client:id,CustomPrefs:{backup:raw}},{client:id,userId:this.userId});
    return !this.closed;
  }
  async readDeviceBackup(device:string){
    if(this.closed||!this.policy.enabled||!this.doc.devices[device]||this.doc.devices[device].removed||! /^[a-f0-9]{32}$/.test(device))return undefined;
    const id=ID+'-device-'+device;
    const response=await this.client.get<{CustomPrefs?:Record<string,unknown>}>('/DisplayPreferences/'+id,{client:id,userId:this.userId});
    if(this.closed||typeof response.CustomPrefs?.backup!=='string')return undefined;
    return response.CustomPrefs.backup;
  }
  rollback() {
    const last = this.history[0];
    if (!last || playing()) return false;
    return this.restoreValues(last.values);
  }
}
export function startAppSync(client: JellyfinClient, userId: string) {
  if (!appSyncAvailable()) return;
  const controller = new Controller(client, userId);
  active = controller;
  controller.start();
  return () => { controller.stop(); if (active === controller) { active = undefined; notify(initial()); } };
}
export const setAppSyncPolicy = (patch: Partial<Policy>) => active?.setPolicy(patch);
export const runAppSync = (action: 'normal' | 'publish' | 'restore' | 'forget' = 'normal', id?: string) => active?.sync(action, id);
export const exportAppSettings = () => active ? encodeBackup(active.snapshot()) : '';
export const inspectAppSettings = (raw: string) => active?.inspect(raw);
export const importAppSettings = (values: Values) => active?.restoreValues(values) ?? false;
export const rollbackAppSettings = () => active?.rollback() ?? false;

export const publishDeviceBackup = () => active?.publishDeviceBackup();
export const readDeviceBackup = (device:string) => active?.readDeviceBackup(device);
