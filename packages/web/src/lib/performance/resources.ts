import { useSyncExternalStore } from 'react';
import { framePressure } from './v3';
import { appBridge } from '@/lib/hosts/shell/bridge';
import { playbackNow, subscribePlayback } from '@/lib/playback/session';
import { PRESETS, memoryLevel, resourceLimits, type MemoryLevel, type MemorySample, type PerformancePolicy } from './policy';

let policy = PRESETS.balanced;
let level: MemoryLevel = 'unknown';
let sample: MemorySample | null = null;
let paused = false;
let busy = false;
let active = false;
let limits = resourceLimits(policy, level, paused, busy);
const listeners = new Set<() => void>();
export const getLimits = () => limits;
export const tvResourcesActive = () => active;
export const getMemory = () => ({ level, sample, paused, busy });
export function subscribeResources(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function useLimits() {
  return useSyncExternalStore(subscribeResources, getLimits);
}
function update() {
  const next = resourceLimits(policy, level, paused, busy);
  if (Object.keys(next).every((key) => next[key as keyof typeof next] === limits[key as keyof typeof limits])) return;
  limits = next;
  listeners.forEach((listener) => listener());
}
export function configureResources(next: PerformancePolicy) {
  const wasActive = active;
  active = true;
  policy = next;
  if (!policy.adaptive) busy = false;
  if (!wasActive) listeners.forEach((listener) => listener());
  update();
}

/** Poll only while a TV app is visible. Recover gradually after pressure. */
export function monitorResources() {
  const bridge = appBridge();
  let healthy = 0;
  let last = 0;
  let deferred: MemorySample | undefined;
  const accept = (message: MemorySample) => {
    sample = message;
    const next = memoryLevel(message);
    if (next === 'normal' && level !== 'normal' && ++healthy < 2) return;
    if (next !== 'normal') healthy = 0;
    level = next;
    update();
  };
  const unsubscribe = bridge?.subscribe((message) => {
    if (message.type !== 'performance-memory') return;
    last = Date.now();
    if (paused || playbackNow() || document.documentElement.classList.contains('playing')) deferred = message;
    else accept(message);
  });
  const state = () => {
    paused = document.hidden || !!playbackNow() || document.documentElement.classList.contains('playing');
    if (!paused && deferred) {
      const reading = deferred;
      deferred = undefined;
      accept(reading);
    }
    update();
  };
  const request = () => {
    state();
    if (!paused && bridge) {
      if (last && Date.now() - last > 30_000) {
        level = 'unknown';
        sample = null;
        healthy = 0;
        update();
      }
      bridge.send({ type: 'performance-memory' });
    }
  };
  const stopPlayback = subscribePlayback(state);
  const observer = new MutationObserver(state);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  document.addEventListener('visibilitychange', request);
  // Measure only short bursts following real TV input; idle refresh rates aren't jank.
  let frame = 0, previous = 0, until = 0, frames = 0, slow = 0, good = 0;
  let idle: ReturnType<typeof setTimeout> | undefined;
  const tick = (now: number) => {
    if (!policy.adaptive || paused || now > until) { frame = 0; previous = 0; return; }
    if (previous) { frames++; if (now - previous > 34) slow++; }
    previous = now;
    if (frames >= 30) {
      const result = framePressure(busy, good, slow / frames);
      busy = result.busy; good = result.good;
      frames = slow = 0;
      update();
    }
    frame = requestAnimationFrame(tick);
  };
  const input = (event: KeyboardEvent) => {
    if (!policy.adaptive || paused || !event.key.startsWith('Arrow')) return;
    until = performance.now() + 1500;
    clearTimeout(idle);
    // A brief navigation burst must not leave Adaptive throttled indefinitely.
    idle = setTimeout(() => { busy = false; good = 0; update(); }, 5000);
    if (!frame) { frames = slow = previous = 0; frame = requestAnimationFrame(tick); }
  };
  document.addEventListener('keydown', input, true);
  const timer = setInterval(request, 10_000);
  request();
  return () => {
    clearInterval(timer);
    clearTimeout(idle);
    cancelAnimationFrame(frame);
    document.removeEventListener('keydown', input, true);
    busy = false;
    stopPlayback();
    observer.disconnect();
    document.removeEventListener('visibilitychange', request);
    unsubscribe?.();
  };
}
