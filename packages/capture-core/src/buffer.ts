import { WINDOW_MS, type ReplayEvent, type TimelineEvent } from "./index.js";

export class InstantReplay {
  private events: TimelineEvent[] = [];
  private replay: ReplayEvent[] = [];
  add(event: TimelineEvent) {
    this.events.push(event);
    this.trim(Date.now());
  }
  record(event: ReplayEvent) {
    this.replay.push(event);
    this.trim(event.timestamp);
  }
  private trim(now: number) {
    const cutoff = now - WINDOW_MS;
    while (
      this.events[0] &&
      (this.events[0].at < cutoff || this.events.length > 5000)
    )
      this.events.shift();
    while (this.replay[0] && this.replay[0].timestamp < cutoff)
      this.replay.shift();
  }
  snapshot(now = Date.now()) {
    this.trim(now);
    // Start at the first usable snapshot inside the privacy window.
    const i = this.replay.findIndex((e) => e.type === 2);
    return {
      events: this.events
        .filter((e) => e.at >= now - WINDOW_MS)
        .sort((a, b) => a.at - b.at),
      replay:
        i < 0
          ? []
          : this.replay.slice(
              i > 0 && this.replay[i - 1]?.type === 4 ? i - 1 : i,
            ),
    };
  }
}
