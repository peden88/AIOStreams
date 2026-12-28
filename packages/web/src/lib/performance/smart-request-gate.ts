/** Smart Home rows have their own small request budget. Queued work consumes
 * no connection and is discarded as soon as its query leaves the page. */
export function smartRequestGate(limit = 2) {
  let running = 0;
  const waiting: (() => void)[] = [];
  return <T>(signal: AbortSignal, work: () => Promise<T>): Promise<T> => new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const pump = () => { while (running < limit && waiting.length) waiting.shift()!(); };
    const abort = () => {
      const index = waiting.indexOf(start);
      if (index >= 0) waiting.splice(index,1);
      reject(signal.reason);
    };
    const start = () => {
      signal.removeEventListener('abort', abort);
      if (signal.aborted) { reject(signal.reason); return; }
      running++;
      void Promise.resolve().then(() => {
        if (signal.aborted) throw signal.reason;
        return work();
      }).then(resolve,reject).finally(() => { running--; pump(); });
    };
    if (running < limit) start();
    else {
      waiting.push(start);
      signal.addEventListener('abort',abort,{once:true});
    }
  });
}
