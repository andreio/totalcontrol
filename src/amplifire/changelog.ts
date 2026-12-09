// User-facing release notes. The released entries follow amplifire-nam commits
// 5b6b268 (1.2.0), 49b2732 (1.1.2), 36498e9 (1.1.0 / 1.1.1) and 1ddce33 (1.0.0).
// Keep upcoming work marked unreleased until its firmware files are published.
export const CHANGELOG: ReadonlyArray<{
  version: string;
  unreleased?: boolean;
  changes: readonly string[];
}> = [
  {
    version: "1.2.0",
    changes: [
      "Stereo cabinet IRs with 1,024 taps per channel, using two adjacent cabinet slots.",
      "Keep left and right separate through the post-EQ, chorus, delay and reverb, with no added latency.",
      "A stereo cabinet adds DSP load only while it is in use; a demanding preset may then run at lower automatic quality settings.",
      "Import stereo WAV and AFCB files, export paired AFCB files, and view both cabinet responses.",
      "Simpler editor navigation and layouts, with cabinet controls matched to the connected firmware.",
    ],
  },
  {
    version: "1.1.2",
    changes: [
      "Choose whether the pedal starts on a fixed preset or the last used preset.",
    ],
  },
  {
    version: "1.1.1",
    changes: [
      "Extend the delay's Doubler offset from 80 ms to 110 ms.",
    ],
  },
  {
    version: "1.1.0",
    changes: [
      "Separate Guitar pan and Reverb pan controls.",
      "Extend the AUX level range to +40 dB.",
    ],
  },
  {
    version: "1.0.0",
    changes: [
      "Add Room IR convolution, Doubler delay and a configurable FX loop.",
      "Add Preset, Stomp and Hybrid footswitch modes, including A/B preset switching.",
      "Add guitar input trim and input blend settings.",
    ],
  },
];
