/** A single serial queue for cold catalogue fills. Never create a network
 * request for every shelf in the same frame. Active requests can finish. */
type Task = { run: () => Promise<unknown>; art: boolean };
const waiting = new Set<Task>();
const posters = new Set<Task>();
const pending = () => waiting.size+posters.size;
let active = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let until = 0;
let allowed: (()=>boolean) | undefined;
let pause = true;
export const homePaused = () => pause && homeMoving();
export const homeRestRemaining = () => Math.max(0,Math.ceil(until-performance.now()));
export const homeMoving = () => performance.now() < until;
export const homeQueueStats = () => ({ pending:pending(), active, moving:homeMoving() });
let quietUntil = 0;
let nativeMotion: (() => void) | undefined;
/** Native D-pad input is consumed by Android and never reaches the DOM key listener. */
const nativeMotionListeners = new Set<() => void>();
export const subscribeNativeHomeMotion = (listener: () => void) => {
  nativeMotionListeners.add(listener);
  return () => { nativeMotionListeners.delete(listener); };
};
export const noteHomeMotion = () => {
  nativeMotion?.();
  nativeMotionListeners.forEach(listener => listener());
};
function schedule() {
  if (!allowed || timer || active || !pending()) return;
  timer = setTimeout(async ()=>{
    timer = undefined;
    if (!allowed || !pending()) return;
    if (performance.now() < quietUntil) return schedule();
    if (!allowed()) {
      quietUntil = performance.now()+500;
      return schedule();
    }
    const queue = waiting.size ? waiting : posters;
    const task = queue.values().next().value!;
    queue.delete(task);
    active = true;
    try { await task.run(); } catch { /* foreground retry remains available */ }
    finally { active = false; schedule(); }
  },Math.max(80,quietUntil-performance.now()));
}
export function whenHomeIdle(run:Task['run'], art=false) {
  const task = {run,art};
  const queue = art ? posters : waiting;
  queue.add(task);
  schedule();
  return () => { queue.delete(task); };
}
export function monitorHome(delay:number, canRun:()=>boolean, resume:()=>void, suspend=true) {
  pause=suspend;
  allowed = canRun;
  quietUntil = performance.now()+1800;
  let rest:ReturnType<typeof setTimeout> | undefined;
  const motion = () => {
    until = performance.now()+delay;
    if (pause) quietUntil = until+900;
    clearTimeout(rest);
    rest = setTimeout(()=>{ until=0; resume(); },delay);
  };
  const move = (event:KeyboardEvent) => { if (event.key.startsWith('Arrow')) motion(); };
  nativeMotion = motion;
  window.addEventListener('keydown',move,true);
  schedule();
  return () => {
    window.removeEventListener('keydown',move,true);
    clearTimeout(rest);
    if (allowed !== canRun) return;
    allowed = undefined;
    if (nativeMotion === motion) nativeMotion = undefined;
    clearTimeout(timer);
    timer = undefined;
    until = 0;
    resume();
  };
}
