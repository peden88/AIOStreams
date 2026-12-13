/** Foreground requests always go directly through the normal query path. */
type Work = () => Promise<unknown>;
interface Request {
  priority: number;
  work: Work;
  abort: () => void;
}
interface Job {
  key: string;
  priority: number;
  order: number;
  requests: Map<AbortSignal, Request>;
  promise: Promise<void>;
  finish: () => void;
}

export class BackgroundQueue {
  private waiting: Job[] = [];
  private running = new Map<string, Promise<void>>();
  private queued = new Map<string, Job>();
  private pending = false;
  private order = 0;
  private runningArtwork = 0;
  private completed = 0;
  private discarded = 0;

  private readonly limit: () => number;
  private readonly capacity: () => number;
  constructor(limit: () => number, capacity: number | (() => number) = 64) {
    this.limit = limit;
    this.capacity = typeof capacity === 'number' ? () => capacity : capacity;
  }

  enqueue(key: string, priority: number, signal: AbortSignal, work: Work): Promise<void> {
    if (signal.aborted) return Promise.resolve();
    const running = this.running.get(key);
    if (running) return running;
    const previous = this.queued.get(key);
    if (previous) {
      this.addRequest(previous, priority, signal, work);
      return previous.promise;
    }
    let finish!: () => void;
    const promise = new Promise<void>((resolve) => { finish = resolve; });
    const job: Job = { key, priority, order: this.order++, requests: new Map(), promise, finish };
    this.queued.set(key, job);
    this.insert(job);
    this.addRequest(job, priority, signal, work);
    this.refresh();
    return promise;
  }

  /** Keep priority and FIFO order without re-sorting the queue for every poster. */
  private insert(job: Job) {
    let low = 0;
    let high = this.waiting.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      const other = this.waiting[mid];
      if (other.priority < job.priority ||
          (other.priority === job.priority && other.order < job.order)) low = mid + 1;
      else high = mid;
    }
    this.waiting.splice(low, 0, job);
  }

  private reprioritise(job: Job, priority: number) {
    if (job.priority === priority) return;
    this.waiting.splice(this.waiting.indexOf(job), 1);
    job.priority = priority;
    this.insert(job);
  }

  private addRequest(job: Job, priority: number, signal: AbortSignal, work: Work) {
    const existing = job.requests.get(signal);
    if (existing) {
      existing.priority = Math.min(existing.priority, priority);
    } else {
      const abort = () => {
        const removed = job.requests.get(signal);
        if (!removed) return;
        job.requests.delete(signal);
        if (!job.requests.size) {
          this.waiting.splice(this.waiting.indexOf(job), 1);
          this.drop(job);
        } else if (removed.priority === job.priority) {
          let best = Infinity;
          for (const owner of job.requests.values()) best = Math.min(best, owner.priority);
          this.reprioritise(job, best);
        }
      };
      job.requests.set(signal, { priority, work, abort });
      signal.addEventListener('abort', abort, { once: true });
    }
    if (priority < job.priority) this.reprioritise(job, priority);
  }

  private detach(job: Job) {
    for (const [signal, request] of job.requests)
      signal.removeEventListener('abort', request.abort);
  }

  private drop(job: Job) {
    this.queued.delete(job.key);
    this.detach(job);
    job.requests.clear();
    this.discarded++;
    job.finish();
  }

  stats() {
    return { running: this.running.size, pending: this.waiting.length, completed: this.completed, discarded: this.discarded };
  }

  refresh() {
    const capacity = Math.max(0, this.capacity());
    while (this.waiting.length > capacity) this.drop(this.waiting.pop()!);
    this.pump();
  }

  private pump() {
    if (this.pending || !this.waiting.length) return;
    this.pending = true;
    // Let navigation and foreground requests begin first.
    queueMicrotask(() => {
      this.pending = false;
      const limit = this.limit();
      const artLimit = Math.max(1, limit - 1);
      while (this.waiting.length && this.running.size < limit) {
        const at = this.runningArtwork < artLimit
          ? 0 : this.waiting.findIndex(job => !job.key.startsWith('art:'));
        if (at < 0) break;
        const [job] = this.waiting.splice(at, 1);
        this.queued.delete(job.key);
        this.detach(job);
        const art = job.key.startsWith('art:');
        if (art) this.runningArtwork++;
        this.running.set(job.key, job.promise);
        void Promise.resolve()
          .then(() => {
            // A surviving owner can still need the work after the first row left.
            let chosen: Request | undefined;
            for (const [signal, request] of job.requests) {
              if (!signal.aborted && (!chosen || request.priority < chosen.priority))
                chosen = request;
            }
            job.requests.clear();
            return chosen?.work();
          })
          .catch(() => undefined)
          .finally(() => {
            this.running.delete(job.key);
            if (art) this.runningArtwork--;
            this.completed++;
            job.finish();
            this.pump();
          });
      }
    });
  }
}
