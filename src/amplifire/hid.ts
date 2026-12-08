// WebHID straight to the AmpliFIRE: its USB device is the front-panel PIC, 04D8:003F, one HID
// interface, 64-byte input and output reports, no report IDs (amplifire-nam
// docs/notes/pic-usb.md). WebHID is in Chrome, Edge and Opera on desktop computers; Firefox
// and Safari do not have it. A page may only open a device the person has picked once in
// the browser's chooser; after that getDevices() finds it again without asking.

import { REPORT, FORBIDDEN, ProtocolError } from "./protocol.ts";
import { ReportQueue, type Transport } from "./transport.ts";
import type { FlashPort, FlashWire } from "./flash.ts";

export const AMPLIFIRE_VID = 0x04d8;
export const AMPLIFIRE_PID = 0x003f;
/** The controller in its own bootloader (started with a footswitch held): nothing to do there. */
export const AMPLIFIRE_BOOTLOADER_PID = 0x003c;

// The parts of WebHID used here (TypeScript's DOM library does not have them).
interface HidInputReportEvent extends Event {
  readonly device: HidDevice;
  readonly reportId: number;
  readonly data: DataView;
}
interface HidConnectionEvent extends Event {
  readonly device: HidDevice;
}
export interface HidDevice extends EventTarget {
  readonly opened: boolean;
  readonly vendorId: number;
  readonly productId: number;
  readonly productName: string;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: BufferSource): Promise<void>;
}
interface Hid extends EventTarget {
  getDevices(): Promise<HidDevice[]>;
  requestDevice(options: { filters: { vendorId?: number; productId?: number }[] }): Promise<HidDevice[]>;
}

const hid = (): Hid | undefined => (navigator as Navigator & { hid?: Hid }).hid;

/** Whether this browser has WebHID at all, and whether this page may use it. */
export function hidSupport(): { ok: true } | { ok: false; why: string } {
  if (typeof navigator === "undefined" || !hid()) {
    return {
      ok: false,
      why: "This browser cannot reach USB devices. Open the page in Chrome or Edge on a computer.",
    };
  }
  if (typeof window !== "undefined" && !window.isSecureContext) {
    return {
      ok: false,
      why: "The page must be opened over https to reach USB devices.",
    };
  }
  return { ok: true };
}

const isAmplifire = (d: HidDevice) => d.vendorId === AMPLIFIRE_VID && d.productId === AMPLIFIRE_PID;

/** An AmpliFIRE this page was allowed to open before, if one is plugged in. */
export async function knownPedal(): Promise<HidDevice | undefined> {
  const h = hid();
  if (!h) return undefined;
  return (await h.getDevices()).find(isAmplifire);
}

/** The browser's chooser, showing AmpliFIREs only. Must be called from a click. `bootloader`:
 * a controller in its own bootloader too (the Firmware section, to say so). */
export async function choosePedal(bootloader = false): Promise<HidDevice | undefined> {
  const h = hid();
  if (!h) return undefined;
  const filters = [{ vendorId: AMPLIFIRE_VID, productId: AMPLIFIRE_PID }, ...(bootloader ? [{ vendorId: AMPLIFIRE_VID, productId: AMPLIFIRE_BOOTLOADER_PID }] : [])];
  const picked = await h.requestDevice({ filters });
  return picked.find((d) => isAmplifire(d) || (bootloader && d.vendorId === AMPLIFIRE_VID && d.productId === AMPLIFIRE_BOOTLOADER_PID));
}

/** An AmpliFIRE back after its controller restarted, if the page may still use it (a device with
 * no serial number, as this one, usually loses the page's permission when it goes away: then
 * none is found and he picks it again). Waits up to `ms`. */
export async function pedalBack(ms: number, old?: HidDevice): Promise<HidDevice | undefined> {
  const h = hid();
  if (!h) return undefined;
  const end = performance.now() + ms;
  // (the controller detaches, waits two seconds and restarts: give it that before looking)
  await new Promise((r) => setTimeout(r, 2500));
  while (performance.now() < end) {
    const d = (await h.getDevices()).find((x) => isAmplifire(x) && x !== old);
    if (d) return d;
    await new Promise((r) => setTimeout(r, 500));
  }
  return undefined;
}

/** Calls `fn` when an AmpliFIRE is plugged in (one the page may use). Returns the undo. */
export function onPedalPlugged(fn: (d: HidDevice) => void): () => void {
  const h = hid();
  if (!h) return () => {};
  const listener = (e: Event) => {
    const d = (e as HidConnectionEvent).device;
    if (isAmplifire(d)) fn(d);
  };
  h.addEventListener("connect", listener);
  return () => h.removeEventListener("connect", listener);
}

export class HidTransport implements Transport {
  readonly label = "USB";
  onGone: ((why: string) => void) | null = null;
  private readonly device: HidDevice;
  /** Only the Firmware section's transport may send the firmware update's reports (B1-B3). */
  private readonly update: boolean;
  private readonly queue = new ReportQueue();
  private closed = false;
  private readonly onReport = (e: Event) => {
    const ev = e as HidInputReportEvent;
    this.queue.push(new Uint8Array(ev.data.buffer.slice(ev.data.byteOffset, ev.data.byteOffset + ev.data.byteLength)));
  };
  private readonly onDisconnect = (e: Event) => {
    if ((e as HidConnectionEvent).device === this.device) {
      this.gone("the pedal's USB cable was unplugged, or the pedal was switched off");
    }
  };

  private constructor(device: HidDevice, update: boolean) {
    this.device = device;
    this.update = update;
  }

  /** Opens the device (another program holding it, such as the stock editor, makes this fail).
   * `update`: the Firmware section's, which may send the firmware update's reports. */
  static async open(device: HidDevice, opts: { update?: boolean } = {}): Promise<HidTransport> {
    if (!device.opened) {
      try {
        await device.open();
      } catch (e) {
        throw new ProtocolError(
          `The pedal is there but could not be opened (${String(e)}). Is another program using it, such as the AmpliFIRE editor or tools/afctl.py?`
        );
      }
    }
    const t = new HidTransport(device, !!opts.update);
    device.addEventListener("inputreport", t.onReport);
    hid()?.addEventListener("disconnect", t.onDisconnect);
    return t;
  }

  async write(report: Uint8Array): Promise<void> {
    if (this.closed) throw new ProtocolError("the pedal is not connected");
    if (FORBIDDEN.includes(report[0]) && !this.update) {
      throw new ProtocolError(`report ${report[0].toString(16)} is the firmware update's: never sent from here`);
    }
    const data = new Uint8Array(REPORT);
    data.set(report.subarray(0, REPORT));
    try {
      await this.device.sendReport(0, data);
    } catch (e) {
      this.gone(`writing to the pedal failed (${String(e)})`);
      throw new ProtocolError("the pedal is not connected");
    }
  }

  read(timeoutMs: number) {
    return this.queue.read(timeoutMs);
  }

  now() {
    return performance.now();
  }

  sleep(ms: number) {
    return new Promise<void>((r) => setTimeout(r, ms));
  }

  private gone(why: string) {
    if (this.closed) return;
    this.close();
    this.onGone?.(why);
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    this.device.removeEventListener("inputreport", this.onReport);
    hid()?.removeEventListener("disconnect", this.onDisconnect);
    this.queue.close();
    try {
      await this.device.close();
    } catch {
      // already gone
    }
  }
}

/** The pedal's controller for the Firmware section: its own transport, which may send the update's
 * reports; after the controller restarts, the pedal found again, or picked again by him
 * (`pickAgain`: the page asks for a click, then the browser's list). */
export class HidFlashPort implements FlashPort {
  device: HidDevice;
  private readonly pickAgain: () => Promise<HidDevice | undefined>;

  constructor(device: HidDevice, pickAgain: () => Promise<HidDevice | undefined>) {
    this.device = device;
    this.pickAgain = pickAgain;
  }

  async open(): Promise<FlashWire> {
    const t = await HidTransport.open(this.device, { update: true });
    return { write: (r) => t.write(r), read: (ms) => t.read(ms), now: () => t.now(), close: () => t.close() };
  }

  async reopen(): Promise<boolean> {
    const d = (await pedalBack(15000, this.device)) ?? (await this.pickAgain());
    if (!d) return false;
    this.device = d;
    return true;
  }
}
