// How the protocol client reaches the pedal: 64-byte HID reports both ways, and a clock.
// The pane has one real transport, WebHID straight to the pedal's USB (hid.ts); tests and
// the pane's "try it without a pedal" use fakes (fakePedal.ts) and the firmware in the
// simulator (tests/amplifire). The shape follows tools/afctl.py's: write, read with a time
// limit, the transport's own time.

export interface Transport {
  /** What it is, for the pane: "USB", "simulated pedal". */
  readonly label: string;
  /** One output report: these bytes, the rest of the 64 zeros. */
  write(report: Uint8Array): Promise<void>;
  /** The next input report, or null if none came within `timeoutMs`. */
  read(timeoutMs: number): Promise<Uint8Array | null>;
  /** Milliseconds on the transport's clock (the simulator's own time in the simulator). */
  now(): number;
  sleep(ms: number): Promise<void>;
  close(): Promise<void>;
  /** Called by the transport when the device has gone (unplugged, closed elsewhere). */
  onGone?: ((why: string) => void) | null;
}

/** Input reports as they arrive, kept in order for read(). */
export class ReportQueue {
  private queue: Uint8Array[] = [];
  private waiter: ((r: Uint8Array | null) => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** At most this many unread reports are kept: older ones are of no use to anybody. */
  private readonly keep: number;
  constructor(keep = 64) {
    this.keep = keep;
  }

  push(report: Uint8Array) {
    if (this.waiter) {
      const w = this.waiter;
      this.waiter = null;
      if (this.timer) clearTimeout(this.timer);
      w(report);
      return;
    }
    this.queue.push(report);
    if (this.queue.length > this.keep) this.queue.shift();
  }

  read(timeoutMs: number): Promise<Uint8Array | null> {
    const r = this.queue.shift();
    if (r) return Promise.resolve(r);
    if (timeoutMs <= 0) return Promise.resolve(null);
    return new Promise((resolve) => {
      this.waiter = resolve;
      this.timer = setTimeout(() => {
        this.waiter = null;
        resolve(null);
      }, timeoutMs);
    });
  }

  /** Wakes a reader with nothing (the device has gone). */
  close() {
    if (this.waiter) {
      const w = this.waiter;
      this.waiter = null;
      if (this.timer) clearTimeout(this.timer);
      w(null);
    }
    this.queue = [];
  }
}
