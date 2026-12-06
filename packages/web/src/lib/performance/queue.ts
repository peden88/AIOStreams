/** Speculative work only. Foreground requests go directly through the normal query path.
 * Bounded, priority-ordered, deduplicated and cancellable before it starts.
 */
interface Job {
  key: string;
  priority: number;
  work: () => Promise<unknown>;
  signal: AbortSignal;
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
    for (const job of [...this.waiting]) if (job.signal.aborted) this.drop(job);
    const running = this.running.get(key);
    if (running) return running;
    const previous = this.queued.get(key);
    if (previous) {
      const job = this.waiting.find((j) => j.key === key);
      if (job && !job.signal.aborted) {
        job.priority = Math.min(job.priority, priority);
        return previous;
      }
      if (job) this.drop(job);
    }
    let finish!: () => void;
    const promise = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const job = { key, priority, signal, work, finish };
    this.waiting.push(job);
    this.queued.set(key, promise);
    this.waiting.sort((a, b) => a.priority - b.priority);
    while (this.waiting.length > this.capacity()) this.drop(this.waiting.at(-1)!);
    this.pump();
    return promise;
  }

  private drop(job: Job) {
    this.waiting.splice(this.waiting.indexOf(job), 1);
    this.queued.delete(job.key);
    job.finish();
  }

  stats() {
    return { running: this.running.size, pending: this.waiting.length, completed: this.completed };
  }
  private completed = 0;

  refresh() {
    for (const job of [...this.waiting]) if (job.signal.aborted) this.drop(job);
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
        if (job.signal.aborted) {
          job.finish();
          continue;
        }
        this.running.set(job.key, promise);
        void Promise.resolve()
          .then(() => (job.signal.aborted ? undefined : job.work()))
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
