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
      "The Doubler is a block of its own, beside any delay mode, with its own spread and cuts; presets that used the delay's Doubler mode move to it when they load.",
      "Add Detune to the Doubler (0 to 50 cents, the doubles pitched either way) for a micropitch effect; the editor's Micropitch button sets two doubles 15 ms behind, 9 cents apart.",
      "While Detune is above 0 the Doubler's Offset plays at 98 ms at most.",
      "Add a rotary speaker (horn and drum, with its amplifier's drive) as the tri chorus's Rotary mode, sharing the chorus's Mix and Stereo.",
      "Add the Mod block: a tremolo (five shapes, among them Photocell, the blackface Fender amp's tremolo), the 6G12's harmonic tremolo, a phaser (the Phase 90's circuit at four stages) and a Uni-Vibe.",
      "Add a Position to the compressor (before the drive or after the amp), the Mod block (before the drive, after the drive or after the amp) and the delay (after the amp, or before it in the Analog and Tape modes, one channel there, into the amp's distortion). After the amp means right behind the amp model, in front of the cabinet.",
      "Improve switching between presets with different amp profiles: the silent gap is about 86 ms where it was about 140 ms (measured in the simulator). The old amp keeps playing while the new profile is sent; a missing or damaged profile, or a change of Room response, no longer silences the amp.",
      "Fuzz Face Ge, Fuzz Face and Rangemaster with Source set to Guitar act as they would behind a real wah switched on in front of them: fed from the wah's output, the guitar's Volume works in front of the wah, and the wah's sweep shifts as each pedal loads it.",
      "Fix the Doubler when Detune is set back to 0 or Looseness is raised while detuned: a double could run ahead of the guitar.",
      "If the parameter table cannot be copied at start-up, the pedal now still plays and shows SDRAM BAD instead of stopping.",
      "Editor: moving pictures for the rotary speaker (the horn and the drum at their speeds and ramps) and for the reverb (each type's decay over time, its early reflections, the Hall's bass and treble).",
      "Editor: choosing Rotary sets the chorus's Mix to 100 (and back to 50 when leaving it), and the Mod block's Rate follows its mode (4 Hz for the tremolos, 1 Hz for the phaser and the Uni-Vibe), each only while you have not changed it yourself; the Mod block's Position follows its mode the same way (the phaser and the Uni-Vibe before the drive, the tremolos after the amp).",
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
