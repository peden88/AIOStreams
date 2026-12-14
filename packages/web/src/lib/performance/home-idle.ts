/** A single serial queue for cold catalogue fills. Never create a network
 * request for every shelf in the same frame. Active requests can finish. */
type Task = { run: () => Promise<unknown>; art: boolean };
const waiting = new Set<Task>();
let active = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let until = 0;
let allowed: (()=>boolean) | undefined;
let wake: (()=>void) | undefined;
export const homeMoving = () => performance.now() < until;
export const homeQueueStats = () => ({ pending:waiting.size, active, moving:homeMoving() });
let quietUntil = 0;
function schedule() {
  if (!allowed || timer || active || !waiting.size) return;
  timer = setTimeout(async ()=>{
    timer = undefined;
    if (!allowed || !waiting.size) return;
    if (performance.now() < quietUntil || !allowed()) {
      quietUntil = Math.max(quietUntil, performance.now()+500);
      return schedule();
    }
    const task = Array.from(waiting).find(t=>!t.art) ?? waiting.values().next().value!;
    waiting.delete(task);
    active = true;
    try { await task.run(); } catch { /* foreground retry remains available */ }
    finally { active = false; schedule(); }
  },Math.max(80,quietUntil-performance.now()));
}
export function whenHomeIdle(run:Task['run'], art=false) {
  const task = {run,art};
  waiting.add(task);
  schedule();
  return () => { waiting.delete(task); };
}
export function monitorHome(delay:number, canRun:()=>boolean, resume:()=>void) {
  allowed = canRun;
  quietUntil = performance.now()+1800;
  let rest:ReturnType<typeof setTimeout> | undefined;
  const move = (event:KeyboardEvent) => {
    if (!event.key.startsWith('Arrow')) return;
    until = performance.now()+delay;
    quietUntil = until+900;
    clearTimeout(rest);
    rest = setTimeout(()=>{ until=0; resume(); },delay);
  };
  wake = resume;
  window.addEventListener('keydown',move,true);
  schedule();
  return () => {
    window.removeEventListener('keydown',move,true);
    clearTimeout(rest);
    if (wake !== resume) return;
    allowed = undefined;
    clearTimeout(timer);
    timer = undefined;
    until = 0;
    resume();
  };
}
