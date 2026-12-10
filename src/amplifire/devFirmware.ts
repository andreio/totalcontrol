// Written by hand on the release of firmware 1.3.0 (2026-12-10); scripts/sync-amplifire-dev-schema.mjs
// generates it again when a firmware in development brings its schema.
// The firmware in development whose schema src/amplifire/schema.json is: the simulated pedal reports
// its version, and the tests know the shipped schema by it. On a release this says null: the schema is
// then the offered firmware's (firmwareManifest.ts).

export interface DevFirmware {
  /** What the firmware reports (HELLO, and the PIC's version reply). */
  version: string;
  /** Its schema's hash: src/amplifire/schema.json's. */
  hash: number;
}

export const DEV_FIRMWARE: DevFirmware | null = null;
