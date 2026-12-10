/** V4.17 wire format. Values are strings encoded by registered preference codecs. */
export const SCHEMA = 1;
export const MAX_DOCUMENT = 400_000;
export const MAX_VALUE = 240_000;
export type Values = Record<string, string>;
export type Entry = { value: string; clock: number; writer: string };
export type Device = { name: string; group: string; seen: number; removed?: boolean };
export type Document = { schema: 1; entries: Record<string, Entry>; devices: Record<string, Device> };
export const emptyDocument = (): Document => ({ schema: SCHEMA, entries: {}, devices: {} });
function canonical(value:unknown):unknown{
  if(Array.isArray(value))return value.map(canonical);
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>[k,canonical(v)]));
  return value;
}
export const same = (a: unknown, b: unknown) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const safe = (key: string) => /^[a-zA-Z0-9_:/.-]{1,180}$/.test(key) &&
  !key.split('/').some(part => part === 'prototype' || Object.hasOwn(Object.prototype, part));
const integer = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v < Number.MAX_SAFE_INTEGER - 1000;
export function decodeDocument(raw: unknown): Document {
  if (raw === undefined || raw === null) return emptyDocument();
  if (typeof raw !== 'string' || new TextEncoder().encode(raw).length > MAX_DOCUMENT) throw Error('invalid sync document');
  const value: unknown = JSON.parse(raw);
  if (!record(value) || value.schema !== SCHEMA || !record(value.entries) || !record(value.devices))
    throw Error('unsupported sync document');
  const out = emptyDocument();
  for (const [key, entry] of Object.entries(value.entries)) {
    if (!safe(key) || !record(entry) || typeof entry.value !== 'string' || entry.value.length > MAX_VALUE ||
        !integer(entry.clock) || typeof entry.writer !== 'string' || !safe(entry.writer))
      throw Error('invalid sync entry');
    out.entries[key] = { value: entry.value, clock: entry.clock, writer: entry.writer };
  }
  for (const [key, device] of Object.entries(value.devices)) {
    if (!safe(key) || !record(device) || typeof device.name !== 'string' || device.name.length > 80 ||
        typeof device.group !== 'string' || !safe(device.group) || !integer(device.seen) ||
        (device.removed !== undefined && typeof device.removed !== 'boolean'))
      throw Error('invalid device record');
    out.devices[key] = { name: device.name, group: device.group, seen: device.seen, removed: !!device.removed };
  }
  return out;
}
function newer(a: Entry, b: Entry): boolean {
  return a.clock > b.clock || (a.clock === b.clock && a.writer > b.writer);
}
export function mergeDocuments(a: Document, b: Document): Document {
  const entries = { ...a.entries };
  for (const [key, value] of Object.entries(b.entries)) {
    if (!entries[key] || newer(value, entries[key])) entries[key] = value;
  }
  const devices = { ...a.devices };
  for (const [key, value] of Object.entries(b.devices)) {
    if (!devices[key] || value.seen > devices[key].seen ||
        (value.seen === devices[key].seen && value.removed)) devices[key] = value;
  }
  return { schema: SCHEMA, entries, devices };
}
export function stamp(doc: Document, key: string, value: string, writer: string): void {
  const clock = Object.values(doc.entries).reduce((max,e)=>Math.max(max,e.clock),0)+1;
  if(!integer(clock))throw Error('sync clock exhausted');
  doc.entries[key] = { value, clock, writer };
}
export function encodeDocument(doc: Document): string {
  const raw = JSON.stringify(doc);
  if (new TextEncoder().encode(raw).length > MAX_DOCUMENT) throw Error('sync document too large');
  return raw;
}
export function encodeBackup(values: Values): string {
  const raw = JSON.stringify({ type: 'aiostreams-app-settings', schema: SCHEMA, created: new Date().toISOString(), values }, null, 2);
  if (new TextEncoder().encode(raw).length > MAX_DOCUMENT) throw Error('backup too large');
  return raw;
}
export function decodeBackup(raw: string): Values {
  if (new TextEncoder().encode(raw).length > MAX_DOCUMENT) throw Error('backup too large');
  const parsed: unknown = JSON.parse(raw);
  if (!record(parsed) || parsed.type !== 'aiostreams-app-settings' || parsed.schema !== SCHEMA || !record(parsed.values))
    throw Error('unsupported settings backup');
  const out: Values = {};
  for (const [key, value] of Object.entries(parsed.values)) {
    if (!safe(key) || typeof value !== 'string' || value.length > MAX_VALUE) throw Error('invalid backup entry');
    out[key] = value;
  }
  return out;
}
