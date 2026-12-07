// WebHID straight to the AmpliFIRE: its USB device is the front-panel PIC, 04D8:003F, one HID
// interface, 64-byte input and output reports, no report IDs (amplifire-nam
// docs/notes/pic-usb.md). WebHID is in Chrome, Edge and Opera on desktop computers; Firefox
// and Safari do not have it. A page may only open a device the person has picked once in
// the browser's chooser; after that getDevices() finds it again without asking.

import { REPORT, FORBIDDEN, ProtocolError } from "./protocol.ts";
import { ReportQueue, type Transport } from "./transport.ts";

export const AMPLIFIRE_VID = 0x04d8;
export const AMPLIFIRE_PID = 0x003f;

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

/** The browser's chooser, showing AmpliFIREs only. Must be called from a click. */
export async function choosePedal(): Promise<HidDevice | undefined> {
  const h = hid();
  if (!h) return undefined;
  const picked = await h.requestDevice({ filters: [{ vendorId: AMPLIFIRE_VID, productId: AMPLIFIRE_PID }] });
  return picked.find(isAmplifire);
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

  private constructor(device: HidDevice) {
    this.device = device;
  }

  /** Opens the device (another program holding it, such as the stock editor, makes this fail). */
  static async open(device: HidDevice): Promise<HidTransport> {
    if (!device.opened) {
      try {
        await device.open();
      } catch (e) {
        throw new ProtocolError(
          `The pedal is there but could not be opened (${String(e)}). Is another program using it, such as the AmpliFIRE editor or tools/afctl.py?`
        );
      }
    }
    const t = new HidTransport(device);
    device.addEventListener("inputreport", t.onReport);
    hid()?.addEventListener("disconnect", t.onDisconnect);
    return t;
  }

  async write(report: Uint8Array): Promise<void> {
    if (this.closed) throw new ProtocolError("the pedal is not connected");
    if (FORBIDDEN.includes(report[0])) {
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
