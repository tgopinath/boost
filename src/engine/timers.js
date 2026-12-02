/** setTimeouts that can be paused together (e.g. while a hand-off screen hides the table). */
export class Timers {
  constructor() { this.items = new Set(); this.paused = false; }
  add(ms, fn) {
    const t = { fn, remaining: ms, id: null, start: 0 };
    this.items.add(t);
    if (!this.paused) this.run(t);
    return t;
  }
  run(t) {
    t.start = performance.now();
    t.id = setTimeout(() => { this.items.delete(t); t.fn(); }, t.remaining);
  }
  cancel(t) { if (t) { clearTimeout(t.id); this.items.delete(t); } }
  pause() {
    if (this.paused) return;
    this.paused = true;
    for (const t of this.items) {
      clearTimeout(t.id);
      t.remaining = Math.max(0, t.remaining - (performance.now() - t.start));
    }
  }
  resume() {
    if (!this.paused) return;
    this.paused = false;
    for (const t of this.items) this.run(t);
  }
  clear() { for (const t of this.items) clearTimeout(t.id); this.items.clear(); }
}
