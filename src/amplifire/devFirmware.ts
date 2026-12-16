// On release the demo uses firmwareManifest.ts. The next development schema
// sync regenerates this file with the version of the firmware under development.

export interface DevFirmware {
  /** What the firmware reports (HELLO, and the PIC's version reply). */
  version: string;
  /** Its schema's hash: src/amplifire/schema.json's. */
  hash: number;
}

export const DEV_FIRMWARE: DevFirmware | null = null;
