// User-facing release notes. The released entries follow amplifire-nam commits
// 5b6b268 (1.2.0), 49b2732 (1.1.2), 36498e9 (1.1.0 / 1.1.1) and 1ddce33 (1.0.0).
// Keep upcoming work marked unreleased until its firmware files are published.
export const CHANGELOG: ReadonlyArray<{
  version: string;
  unreleased?: boolean;
  changes: readonly string[];
}> = [
  {
    version: "1.3.0",
    unreleased: true,
    changes: [
      "The Doubler is a block of its own, beside any delay mode, with its own spread and cuts.",
      "Add Detune to the Doubler (0 to 50 cents, the doubles pitched either way) for a micropitch effect; the editor's Micropitch button sets two doubles 15 ms behind, 9 cents apart.",
      "While Detune is above 0 the Doubler's Offset plays at 98 ms at most.",
      "Add a rotary speaker (horn and drum, with its amplifier's drive) as the tri chorus's Rotary mode, sharing the chorus's Mix and Stereo.",
      "Add the Mod block between the drive and the pre-EQ: a tremolo (five shapes, among them the blackface Fender's photocell), the 6G12's harmonic tremolo, a phaser (the Phase 90's circuit at four stages) and a Uni-Vibe.",
      "Fuzz Face Ge with Source set to Guitar now reacts to a wah switched on in front of it as a real chain does: the fuzz loads the wah and moves its sweep, and the guitar's volume acts in front of the wah.",
      "Fix the Doubler when Detune is set back to 0 or Looseness is raised while detuned: a double could run ahead of the guitar.",
      "If the parameter table cannot be copied at start-up, the pedal now still plays and shows SDRAM BAD instead of stopping.",
      "Editor: moving pictures for the rotary speaker (the horn and the drum at their speeds and ramps) and for the reverb (each type's decay over time, its early reflections, the Hall's bass and treble).",
    ],
  },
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
