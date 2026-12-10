// The rotary speaker's rotors as the pedal reports them (firmware 1.3 of 2026-12-10: METERS word 4, bits 15-31;
// amplifire-nam docs/protocol.md, "METERS word 4"), and the angles the picture draws from them (triView.tsx
// RotaryPicture). Bit 15: the rotary runs (the tri chorus block run, the rotary its engine); bits 16-23 the horn's
// angle, 24-31 the drum's, 256 a turn. Angle 0: the rotor's mouth faces the left microphone, the block's left output
// at its loudest; half a turn: the right one (measured on the firmware's C model: docs/notes/fx-rotary.md 16). A
// firmware without it, the demo and a block that does not run give bit 15 at 0: nothing here is live then.
//
// A read reaches the editor about 20 ms after the pedal took its angles (the reply's bytes on the line), every 100 ms
// (every second while a transfer has the line), and the horn turns up to 9 times a second: the reports alone would
// be a picture that jumps. So the follower dates each report (the pedal's frame count, METERS word 8, against the
// editor's clock), works out each rotor's speed from successive reports, carries the angle on between them, and
// steers the drawn angle towards the reports' by its speed alone: it never jumps and never turns back.

/** Bit 15 of METERS word 4: the rotary runs, and bits 16-31 are its rotors' angles. */
export const ROTORS_LIVE = 1 << 15;
/** The clip flags' bits of the word (0-14): what two reads held together OR (session.ts heldTogether). */
export const CLIP_FLAG_BITS = 0x7fff;

/** Where each microphone is, in turns of a reported angle (docs/protocol.md): left at 0, right half a turn on. */
export const MIC_TURNS = { left: 0, right: 0.5 } as const;

/** The pedal's frames a second (METERS word 8 counts them). */
export const FRAME_RATE = 48000;
/** From the pedal's taking the angles to the reply's arrival at the least: the reply's bytes on the line (most of
 * the 21 ms a METERS read takes on it, measured on the pedal 2026-12-05), and up to 1 ms more since the angles were
 * written (every 48 frames). Assumed, not measured on its own: at 6.67 Hz each millisecond off is 2.4 degrees. */
export const REPORT_AGE_MS = 20;
/** Without a live report for this long the rotors are no longer the pedal's (the slowest pace reads once a second). */
export const STALE_MS = 2500;
/** The drawn angle closes on the reported one at this time constant (s): a few reports' worth. */
export const STEER_S = 0.3;

/** The rotors' angles, in turns (0 <= x < 1). */
export interface Rotors {
  horn: number;
  drum: number;
}

/** METERS word 4's rotors, or null where it does not report them (bit 15 clear). */
export function decodeRotors(word: number): Rotors | null {
  if (!(word & ROTORS_LIVE)) return null;
  return { horn: ((word >>> 16) & 255) / 256, drum: ((word >>> 24) & 255) / 256 };
}

/** One read of METERS as the follower takes it: when it was asked and when it came (ms, the editor's clock), the
 * pedal's frame count (word 8; null if not known) and its rotors (null: not reported). */
export interface RotorReport {
  sent: number;
  got: number;
  frames: number | null;
  rotors: Rotors | null;
}

/** How much a microphone hears of a rotor at `angle` (turns), 0 to 1: 1 facing it, falling as a cosine to the back,
 * where `depth` (0 to 1) takes it down to 1 - depth. Not the firmware's curve (its depth is the model's to change):
 * where each microphone is faced, scaled by Depth. */
export function facing(angle: number, mic: number, depth: number): number {
  const f = (1 + Math.cos(2 * Math.PI * (angle - mic))) / 2;
  return 1 - depth * (1 - f);
}

/** The two microphones' levels (0 to 1) from the two rotors' angles, each rotor weighted (Horn/drum). */
export function micLevels(r: Rotors, depth: number, hornW: number, drumW: number): { left: number; right: number } {
  const side = (mic: number) => (hornW * facing(r.horn, mic, depth) + drumW * facing(r.drum, mic, depth)) / (hornW + drumW);
  return { left: side(MIC_TURNS.left), right: side(MIC_TURNS.right) };
}

/** The pedal's clock against the editor's: each report's frame count less its arrival, the least of the recent ones
 * (the read that waited least) taken as the line's own delay. */
class PedalClock {
  private readonly offs: { at: number; off: number }[] = [];
  private lastFrames = -1;
  private wraps = 0;

  /** When (the editor's ms) the pedal took the angles of a report that came at `got` with `frames`; null if the
   * frame count says nothing (missing, or the pedal started again: the clock starts again too). */
  sampleTime(got: number, frames: number | null): number | null {
    if (frames === null || !Number.isFinite(frames)) return null;
    const f = frames >>> 0;
    if (this.lastFrames >= 0 && f < this.lastFrames) {
      if (this.lastFrames - f > 0x80000000) this.wraps++; // (the 32-bit count wrapped: 24.8 hours)
      else this.reset();
    }
    this.lastFrames = f;
    const pedalMs = ((this.wraps * 0x100000000 + f) * 1000) / FRAME_RATE;
    const off = got - pedalMs;
    this.offs.push({ at: got, off });
    while (this.offs.length > 1 && got - this.offs[0].at > 10000) this.offs.shift();
    const least = Math.min(...this.offs.map((o) => o.off));
    return pedalMs + least - REPORT_AGE_MS;
  }

  reset() {
    this.offs.length = 0;
    this.lastFrames = -1;
    this.wraps = 0;
  }
}

/** A report of one rotor: its angle (turns, whole turns kept), when (ms), the model's speed then (turns/s). */
interface Seen {
  angle: number;
  at: number;
  hint: number;
}

/** Reports at least this far apart (ms) give a rotor's speed: an angle is a 256th of a turn, which over the 21 ms
 * of reads back to back would be 0.19 turn/s of noise. */
const SPEED_BASE_MS = 80;
/** The reports kept for that (ms). */
const KEEP_MS = 400;

/** One rotor followed: the angle to draw at every animation frame. */
export class RotorFollower {
  /** The drawn angle (turns, whole turns kept) and its speed (turns/s). */
  angle = 0;
  speed = 0;
  /** The reports of late, oldest first; the rotor's speed as they show it (turns/s). */
  private seen: Seen[] = [];
  private est = 0;
  /** The model's change of speed since the last report, integrated (turns): a ramp the reports do not show yet. */
  private ahead = 0;

  /** The pedal's speed as the reports show it (turns/s), or null while there is none. */
  get reported(): number | null {
    return this.seen.length ? this.est : null;
  }

  /** A report of this rotor at `at` (the editor's ms when the pedal took it): `angle` in turns (0 <= x < 1), `hint`
   * the speed the editor's model gives it now (turns/s, from the parameters: what a ramp is doing). */
  report(at: number, angle: number, hint: number) {
    const last = this.seen[this.seen.length - 1];
    const dt = last ? (at - last.at) / 1000 : 0;
    if (!last || dt <= 0 || dt > STALE_MS / 1000) {
      // the first (again): its whole turns those of the angle drawn, the speed the model's
      this.seen = [{ angle: Math.floor(this.angle) + angle, at, hint }];
      this.est = Math.max(0, hint);
      this.ahead = 0;
      return;
    }
    // the whole turns since the last report: those that land nearest where the speed shown and the model's change
    // of speed since would have it (a rotor never turns back: never fewer than none)
    const predicted = (this.est + (hint - last.hint) / 2) * dt;
    const part = (((angle - last.angle) % 1) + 1) % 1;
    const now = { angle: last.angle + part + Math.max(0, Math.round(predicted - part)), at, hint };
    this.seen.push(now);
    while (this.seen.length > 2 && at - this.seen[1].at >= SPEED_BASE_MS && at - this.seen[0].at > KEEP_MS) this.seen.shift();
    // the speed over the shortest stretch back of at least SPEED_BASE_MS (the longest kept while there is none), at
    // its end: its mean, and half the model's change of speed over it (a ramp)
    let base = this.seen[0];
    for (const x of this.seen) if (at - x.at >= SPEED_BASE_MS) base = x;
    if (base === now) base = last;
    const mean = ((now.angle - base.angle) * 1000) / (now.at - base.at);
    this.est = Math.max(0, mean + (hint - base.hint) / 2);
    this.ahead = 0;
  }

  /** No reports any more: the drawn angle goes on at the model's speed from where it is. */
  forget() {
    this.seen = [];
    this.ahead = 0;
  }

  /** The angle to draw at `now` (ms), `dt` seconds after the last frame, the model's speed `hint` (turns/s). Towards
   * the reported angle carried on, by its speed alone: never back. An angle the drawn one is behind by up to 0.7
   * turn is caught up with, one it is ahead of by up to 0.3 waited for (a stopped rotor ahead of it a little). */
  step(now: number, dt: number, hint: number): number {
    const last = this.seen[this.seen.length - 1];
    if (!last) {
      this.speed = Math.max(0, hint);
      this.angle += this.speed * dt;
      return this.angle;
    }
    // the rotor's own speed first (the reports', and the model's change of speed since), then a share of what is
    // still between the drawn angle and the reported one carried on to now: STEER_S's time constant
    this.ahead += (hint - last.hint) * dt;
    const speed = Math.max(0, this.est + hint - last.hint);
    const target = last.angle + (this.est * (now - last.at)) / 1000 + this.ahead;
    let off = (target - (this.angle + speed * dt)) % 1;
    if (off >= 0.7) off -= 1;
    if (off < -0.3) off += 1;
    const step = Math.max(0, speed * dt + off * Math.min(1, dt / STEER_S));
    this.speed = dt > 0 ? step / dt : speed;
    this.angle += step;
    return this.angle;
  }
}

/** Both rotors followed, from the session's reports (RotorReport) and the editor's own model of their speeds. */
export class RotorsFollower {
  readonly horn = new RotorFollower();
  readonly drum = new RotorFollower();
  private readonly clock = new PedalClock();
  private lastLive = -Infinity;
  private liveNow = false;

  /** A read of METERS; `hint`: the model's speeds now (turns/s). */
  report(r: RotorReport, hint: Rotors) {
    if (!r.rotors) {
      this.liveNow = false;
      this.horn.forget();
      this.drum.forget();
      return;
    }
    const at = this.clock.sampleTime(r.got, r.frames) ?? Math.max(r.sent, r.got - REPORT_AGE_MS);
    this.horn.report(at, r.rotors.horn, hint.horn);
    this.drum.report(at, r.rotors.drum, hint.drum);
    this.liveNow = true;
    this.lastLive = r.got;
  }

  /** Whether the angles drawn are the pedal's (a live report not too long ago). */
  live(now: number): boolean {
    if (this.liveNow && now - this.lastLive > STALE_MS) {
      this.liveNow = false;
      this.horn.forget();
      this.drum.forget();
    }
    return this.liveNow;
  }

  /** The angles to draw at `now` (ms), dt seconds after the last frame, the model's speeds (turns/s). */
  step(now: number, dt: number, hint: Rotors): Rotors {
    this.live(now);
    return { horn: this.horn.step(now, dt, hint.horn), drum: this.drum.step(now, dt, hint.drum) };
  }
}
