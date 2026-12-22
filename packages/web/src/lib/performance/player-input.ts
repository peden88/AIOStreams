/** Bounded, in memory only. The frame callback precedes physical presentation. */
type Phase = 'focus' | 'open' | 'close';
type Mark = { start: number; phase: Phase; cssOff: boolean };
type Sample = { work: number; frame: number };
const samples = new Map<string, Sample[]>();
let pending: Mark | undefined;
let session = 0;
let cssOff = false;

export function startPlayerTimings(bypass: boolean) {
  cssOff = bypass;
  session++;
  pending = undefined;
  return () => {
    session++;
    pending = undefined;
  };
}

export function beginPlayerInput(phase: Phase, start = performance.now()) {
  pending = { start, phase, cssOff };
}

export function commitPlayerInput(phase: Phase) {
  const mark = pending;
  if (!mark || mark.phase !== phase) return;
  pending = undefined;
  const work = performance.now() - mark.start;
  const active = session;
  requestAnimationFrame(() => {
    if (active !== session) return;
    const frame = performance.now() - mark.start;
    const key = String(mark.cssOff) + phase;
    const list = samples.get(key) ?? [];
    if (list.length >= 60) list.shift();
    list.push({ work, frame });
    samples.set(key, list);
  });
}

export function playerTimings(bypass: boolean, phase: Phase) {
  const list = samples.get(String(bypass) + phase);
  if (!list?.length) return;
  const median = (key: keyof Sample) => {
    const values = list.map(s => s[key]).sort((a, b) => a - b);
    const i = Math.floor(values.length / 2);
    return Math.round((values[i]! + values[values.length - 1 - i]!) / 2);
  };
  return { count: list.length, work: median('work'), frame: median('frame') };
}
