import { useSyncExternalStore } from 'react';
import { appBridge } from '@/lib/hosts/shell/bridge';
import { PRESETS, memoryLevel, resourceLimits, type MemoryLevel, type MemorySample, type PerformancePolicy } from './policy';

let policy = PRESETS.balanced;
let level: MemoryLevel = 'unknown';
let sample: MemorySample | null = null;
let paused = false;
let active = false;
let limits = resourceLimits(policy, level, paused);
const listeners = new Set<() => void>();
export const getLimits = () => limits;
export const tvResourcesActive = () => active;
export const getMemory = () => ({ level, sample, paused });
export function subscribeResources(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function useLimits() {
  return useSyncExternalStore(subscribeResources, getLimits);
}
function update() {
  const next = resourceLimits(policy, level, paused);
  if (Object.keys(next).every((key) => next[key as keyof typeof next] === limits[key as keyof typeof limits])) return;
  limits = next;
  listeners.forEach((listener) => listener());
}
export function configureResources(next: PerformancePolicy) {
  const wasActive = active;
  active = true;
  policy = next;
  if (!wasActive) listeners.forEach((listener) => listener());
  update();
}

/** Poll only while a TV app is visible. Recover gradually after pressure. */
export function monitorResources() {
  const bridge = appBridge();
  let healthy = 0;
  let last = 0;
  const unsubscribe = bridge?.subscribe((message) => {
    if (message.type !== 'performance-memory') return;
    last = Date.now();
    sample = message;
    const next = memoryLevel(message);
    if (next === 'normal' && level !== 'normal' && ++healthy < 2) return;
    if (next !== 'normal') healthy = 0;
    level = next;
    update();
  });
  const state = () => {
    paused = document.hidden || document.documentElement.classList.contains('playing');
    update();
  };
  const request = () => {
    state();
    if (!document.hidden && bridge) {
      if (last && Date.now() - last > 30_000) {
        level = 'unknown';
        sample = null;
        healthy = 0;
        update();
      }
      bridge.send({ type: 'performance-memory' });
    }
  };
  const observer = new MutationObserver(state);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  document.addEventListener('visibilitychange', request);
  const timer = setInterval(request, 10_000);
  request();
  return () => {
    clearInterval(timer);
    observer.disconnect();
    document.removeEventListener('visibilitychange', request);
    unsubscribe?.();
  };
}
