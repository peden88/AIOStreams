/** Match the controller cadence. The first step is still the normal keydown. */
const DELAY = 400;
const INTERVAL = 110;
const LOST_RELEASE = 6000;

interface Hold {
  key: string;
  last: number;
  timer?: ReturnType<typeof setTimeout>;
}

export function createHomeRepeat(now = () => performance.now()) {
  let active: Hold | undefined;

  function stop() {
    clearTimeout(active?.timer);
    active = undefined;
  }

  return {
    stop,
    release(key: string) {
      if (active?.key === key) stop();
    },
    /** Consume native duplicates while this hold owns the repeat clock. */
    keyDown(key: string, repeated: boolean) {
      if (!active) return false;
      if (active.key !== key || !repeated) {
        stop();
        return false;
      }
      active.last = now();
      return true;
    },
    start(key: string, step: () => boolean) {
      stop();
      const hold: Hold = { key, last: now() };
      active = hold;
      const tick = () => {
        if (active !== hold) return;
        // A missing keyup must not leave the page scrolling indefinitely.
        if (now() - hold.last >= LOST_RELEASE || !step()) {
          if (active === hold) stop();
          return;
        }
        // Never replay a backlog after a busy frame or a slow row load.
        if (active === hold) hold.timer = setTimeout(tick, INTERVAL);
      };
      hold.timer = setTimeout(tick, DELAY);
    },
  };
}
