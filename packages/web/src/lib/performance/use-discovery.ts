import React from 'react';
import { mergeDiscovery } from './library-v425';
import type { BaseItemDto } from '../jellyfin/types';

/** Never show a previous profile's results while a new merge is pending. */
export function useDiscovery(lists: BaseItemDto[][] | undefined, kind: string, hidden: readonly BaseItemDto[]) {
  const job = React.useMemo(() => lists && ({lists,kind,hidden}), [lists,kind,hidden]);
  const [result,setResult] = React.useState<{job: typeof job; rows: BaseItemDto[]}>();
  React.useEffect(() => {
    if (!job) return;
    const fallback = () => setResult({job,rows:mergeDiscovery(job.lists,job.kind,job.hidden)});
    if (job.lists.length <= 4 || typeof Worker === 'undefined') {
      fallback();
      return;
    }
    let worker: Worker | undefined;
    let done = false;
    const finish = (rows?: BaseItemDto[]) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      worker?.terminate();
      if (rows) setResult({job,rows});
      else fallback();
    };
    const timer = setTimeout(() => finish(), 3000);
    try {
      worker = new Worker(new URL('./discovery-worker.ts', import.meta.url));
      worker.onmessage = event => finish(event.data);
      worker.onerror = () => finish();
      worker.postMessage([job.lists,job.kind,job.hidden]);
    } catch { finish(); }
    return () => { done = true; clearTimeout(timer); worker?.terminate(); };
  }, [job]);
  return job && result?.job === job ? result.rows : [];
}
