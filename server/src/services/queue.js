// Enterprise Asynchronous In-Memory Job Queue with Retry & Concurrency Controls
// Provides a clean drop-in queue architecture without requiring an external Redis setup,
// while being 100% ready to swap with BullMQ/Redis when horizontally scaled.

class AsyncQueue {
  constructor(name, { concurrency = 5, maxRetries = 3, retryDelayMs = 2000 } = {}) {
    this.name = name;
    this.concurrency = concurrency;
    this.maxRetries = maxRetries;
    this.retryDelayMs = retryDelayMs;
    this.queue = [];
    this.activeWorkers = 0;
    this.workerHandler = null;
    this.stats = { processed: 0, failed: 0, retried: 0 };
  }

  process(handler) {
    this.workerHandler = handler;
  }

  add(data, { priority = 0 } = {}) {
    const job = {
      id: `job_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
      data,
      priority,
      attempts: 0,
      createdAt: Date.now(),
    };

    // Priority sorting (higher priority executes first)
    if (priority > 0) {
      const idx = this.queue.findIndex(j => (j.priority || 0) < priority);
      if (idx === -1) this.queue.push(job);
      else this.queue.splice(idx, 0, job);
    } else {
      this.queue.push(job);
    }

    setImmediate(() => this._drain());
    return job.id;
  }

  async _drain() {
    if (!this.workerHandler) return;

    while (this.activeWorkers < this.concurrency && this.queue.length > 0) {
      const job = this.queue.shift();
      this.activeWorkers++;

      (async () => {
        try {
          job.attempts++;
          await this.workerHandler(job);
          this.stats.processed++;
        } catch (err) {
          console.error(`[queue:${this.name}] Job ${job.id} failed (attempt ${job.attempts}/${this.maxRetries}):`, err.message);
          if (job.attempts < this.maxRetries) {
            this.stats.retried++;
            // Exponential backoff with jitter
            const backoff = this.retryDelayMs * Math.pow(2, job.attempts - 1) + Math.random() * 500;
            setTimeout(() => {
              this.queue.push(job);
              this._drain();
            }, backoff);
          } else {
            this.stats.failed++;
            console.error(`[queue:${this.name}] Job ${job.id} DEAD-LETTERED after ${this.maxRetries} attempts.`);
          }
        } finally {
          this.activeWorkers--;
          this._drain();
        }
      })();
    }
  }

  getMetrics() {
    return {
      name: this.name,
      waiting: this.queue.length,
      active: this.activeWorkers,
      ...this.stats,
    };
  }
}

// 1. Inbound Webhook Processing Queue (Ingests Meta WhatsApp/Instagram/Page webhooks)
export const inboundQueue = new AsyncQueue('inbound-webhooks', {
  concurrency: 8,
  maxRetries: 3,
  retryDelayMs: 1500,
});

// 2. AI Lead Qualification & Reply Generation Queue
export const aiQueue = new AsyncQueue('ai-replies', {
  concurrency: 4, // Prevents exceeding LLM rate limits concurrently
  maxRetries: 3,
  retryDelayMs: 3000,
});
