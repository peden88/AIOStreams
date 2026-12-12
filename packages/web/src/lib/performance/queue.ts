/** Speculative work only. Foreground requests go directly through the normal query path.
 * Bounded, priority-ordered, deduplicated and cancellable before it starts.
 */
interface Job {
  key: string;
  priority: number;
  requests: Map<AbortSignal, { priority: number; work: () => Promise<unknown>; abort: () => void }>;
  finish: () => void;
}

export class BackgroundQueue {
  private waiting: Job[] = [];
  private running = new Map<string, Promise<void>>();
  private queued = new Map<string, Promise<void>>();
  private pending = false;

  private readonly limit: () => number;
  private readonly capacity: () => number;
  constructor(limit: () => number, capacity: number | (() => number) = 64) {
    this.limit = limit;
    this.capacity = typeof capacity === 'number' ? () => capacity : capacity;
  }

  enqueue(
    key: string,
    priority: number,
    signal: AbortSignal,
    work: () => Promise<unknown>
  ): Promise<void> {
    if (signal.aborted) return Promise.resolve();
    const running = this.running.get(key);
    if (running) return running;
    const previous = this.queued.get(key);
    if (previous) {
      const job = this.waiting.find((j) => j.key === key);
      if (job) {
        this.addRequest(job, priority, signal, work);
        return previous;
      }
    }
    let finish!: () => void;
    const promise = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const job: Job = { key, priority, requests: new Map(), finish };
    this.waiting.push(job);
    this.queued.set(key, promise);
    this.addRequest(job, priority, signal, work);
    this.waiting.sort((a, b) => a.priority - b.priority);
    while (this.waiting.length > this.capacity()) this.drop(this.waiting.at(-1)!);
    this.pump();
    return promise;
  }

  private addRequest(job: Job, priority: number, signal: AbortSignal, work: () => Promise<unknown>) {
    const existing = job.requests.get(signal);
    if (existing) {
      existing.priority = Math.min(existing.priority, priority);
    } else {
      const abort = () => {
        job.requests.delete(signal);
        if (!job.requests.size) this.drop(job);
        else {
          job.priority = Math.min(...[...job.requests.values()].map(r => r.priority));
          this.waiting.sort((a, b) => a.priority - b.priority);
        }
      };
      job.requests.set(signal, { priority, work, abort });
      signal.addEventListener('abort', abort, { once: true });
    }
    job.priority = Math.min(...[...job.requests.values()].map(r => r.priority));
    this.waiting.sort((a, b) => a.priority - b.priority);
  }

  private detach(job: Job) {
    for (const [signal, request] of job.requests)
      signal.removeEventListener('abort', request.abort);
  }

  private drop(job: Job) {
    const index = this.waiting.indexOf(job);
    if (index < 0) return;
    this.waiting.splice(index, 1);
    this.queued.delete(job.key);
    this.detach(job);
    job.requests.clear();
    this.discarded++;
    job.finish();
  }

  stats() {
    return { running: this.running.size, pending: this.waiting.length, completed: this.completed, discarded: this.discarded };
  }
  private completed = 0;
  private discarded = 0;

  refresh() {
    while (this.waiting.length > this.capacity()) this.drop(this.waiting.at(-1)!);
    this.pump();
  }

  private pump() {
    if (this.pending) return;
    this.pending = true;
    // Let a navigation/foreground request begin before the speculative tasks.
    queueMicrotask(() => {
      this.pending = false;
      this.waiting.sort((a, b) => a.priority - b.priority);
      while (this.waiting.length && this.running.size < Math.max(0, this.limit())) {
        const artRunning = [...this.running.keys()].filter((key) => key.startsWith('art:')).length;
        const artLimit = Math.max(1, this.limit() - 1);
        const at = this.waiting.findIndex((job) => !job.key.startsWith('art:') || artRunning < artLimit);
        if (at < 0) break;
        const [job] = this.waiting.splice(at, 1);
        const promise = this.queued.get(job.key)!;
        this.queued.delete(job.key);
        this.detach(job);
        this.running.set(job.key, promise);
        void Promise.resolve()
          .then(() => {
            // A duplicate from a still-visible row survives cancellation by another row.
            const chosen = [...job.requests.entries()]
              .filter(([signal]) => !signal.aborted)
              .sort((a, b) => a[1].priority - b[1].priority)[0];
            job.requests.clear();
            return chosen?.[1].work();
          })
          .catch(() => undefined)
          .finally(() => {
            this.running.delete(job.key);
            this.completed++;
            job.finish();
            this.pump();
          });
      }
    });
  }
}
