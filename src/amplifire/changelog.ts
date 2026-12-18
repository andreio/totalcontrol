// User-facing release notes, shown on the landing page (namplifire/releaseNotes.ts). The released entries
// follow amplifire-nam commits 5b6b268 (1.2.0), 49b2732 (1.1.2), 36498e9 (1.1.0 / 1.1.1) and 1ddce33
// (1.0.0); 1.3.0 follows the branch fx-1.3 as released on 2026-12-10, 1.3.1 the branch fx-1.4; 1.5.0 the
// branches fx-1.5 (the Drop: docs/notes/fx-drop.md) and fx-1.5-looper (docs/notes/looper.md); 1.5.1 the looper's
// controls on fx-1.5-looper (docs/notes/looper.md, the one-button control). Keep upcoming work
// marked unreleased until its firmware files are published.
//
// Each version: its date (or unreleased), one line on what it is about, and its changes in the owner's
// two groups (2026-12-10): "New", the new things, highlighted; "Fixed", a plain list of the
// fixes and the smaller additions. A change is a few words naming it and one short plain sentence on
// what it means for the player, in his words, not the firmware's.

export type ChangeKind = "feature" | "fixed";

export interface Change {
  kind: ChangeKind;
  /** A few words naming the thing. */
  title: string;
  /** One short sentence: what it means for the player. */
  text: string;
}

export interface Release {
  version: string;
  /** The day it was published (YYYY-MM-DD); none while unreleased. */
  date?: string;
  unreleased?: boolean;
  /** What the release is about, in a line. */
  summary: string;
  changes: readonly Change[];
}

/** The groups, in their order, with the owner's headings. */
export const CHANGE_GROUPS: readonly { kind: ChangeKind; heading: string }[] = [
  { kind: "feature", heading: "New" },
  { kind: "fixed", heading: "Fixed" },
];

/** A release's changes by group, in order; a group with nothing in it left out. */
export function grouped(release: Release): { kind: ChangeKind; heading: string; changes: Change[] }[] {
  return CHANGE_GROUPS.map((g) => ({ ...g, changes: release.changes.filter((c) => c.kind === g.kind) })).filter((g) => g.changes.length > 0);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-12-09" -> "9 Dec 2026". */
export function dateText(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

const feature = (title: string, text: string): Change => ({ kind: "feature", title, text });
const fixed = (title: string, text: string): Change => ({ kind: "fixed", title, text });

export const CHANGELOG: readonly Release[] = [
  {
    version: "1.5.1",
    date: "2026-12-18",
    summary: "LOOP does the next step on every press, and STOP held starts the loop again from the top, overdubbing.",
    changes: [
      feature("Looper: restart with overdub", "On the 12 and the 6, hold STOP for a second and let go on the beat: the loop starts again from the top, overdubbing. Let go sooner and it only stops."),
      fixed("Looper: second press", "Every press of LOOP does the next step, so a quick second press overdubs instead of stopping the loop. STOP has its own switch."),
      fixed("Looper: hold time", "Undo, and clear when stopped, take a one-second hold of LOOP instead of 0.6 s, so a slow press still overdubs."),
      fixed("Looper: switch bounce", "A LOOP switch that bounces as you press it counts as one press, not two."),
    ],
  },
  {
    version: "1.5.0",
    date: "2026-12-17",
    summary: "The Drop tunes the guitar down, a looper with undo plays on across presets, and the AmpliFIRE 3 runs NAMplifire.",
    changes: [
      feature("Drop", "Tune the whole guitar down 1 to 7 semitones or an octave, chords included, or add the octave below beside the dry guitar: the DigiTech Drop's settings, first in the chain."),
      feature("Drop: fast attack", "A picked note comes out about 1 ms late (2 ms at the octave), where the original measures about 15 ms. Held chords follow and catch up at every attack; the octave and dense chords are its hard cases."),
      feature("Drop: momentary switch", "Set its Switch to Momentary and hold the footswitch that toggles it: held, it drops the tuning, or bypasses the Drop while it is on."),
      feature("Looper", "One loop with one undo layer: up to 80 s in stereo or 160 s in mono at half rate, half that at full rate. Put it first, in front of the chain, or last, behind the whole preset."),
      feature("Looper: footswitch mode", "A fourth footswitch mode, Looper: loop, stop, undo and clear on the first switches, the rest as in Stomp. Stomp switches and MIDI controllers can run it too."),
      feature("Looper: across presets", "The loop plays on when you change presets. It is not kept at power-off."),
      feature("Looper and the Room", "On the Standard build the Room pauses while a loop records or plays and comes back when you stop it. The Fast build now runs both DSPs at 425 MHz and keeps the Room playing with the loop."),
      feature("Editor: Drop and Looper", "The Drop's page shows your six strings as they sound. The Looper's shows the loop going round, a big button that works like the footswitch, and the time each setting gives."),
      feature("AmpliFIRE 3", "Install NAMplifire on the AmpliFIRE 3 from the editor, and go back to Atomic’s own firmware for it the same way. It runs the Standard build: Fast is not offered for it."),
      feature("AmpliFIRE 3 footswitches", "Banks of three presets, and each switch acts when let go: 1+2 together go down a bank, 2+3 up (in Stomp: the preset before and after). Hold 1 for the next mode, 3 for the tuner."),
      feature("Quicker start", "The firmware is stored compressed, so the pedal reads it in about 0.8 s instead of 1.9 s when it starts. The same files serve the 12, the 6 and the 3."),
      feature("AmpliFIRE 3: Looper mode", "The 3 has the Looper mode too, after Presets and Stomp: 1 is the loop switch and 2 stops (hold it to clear), both acting as you press; 3 goes to the next preset when let go, and held leaves the mode while the loop plays on."),
      fixed("Editor: AmpliFIRE 3", "The footswitch settings and Match levels show the 3’s own switches and its banks of three. It has Presets, Stomp and Looper; a pedal set to Hybrid acts as in Presets."),
      fixed("Updating to 1.5.0", "The update writes both DSPs. An amp model now arrives about 52 ms after a preset change instead of 44 ms; the old model plays on meanwhile, so nothing is heard."),
    ],
  },
  {
    version: "1.4.1",
    date: "2026-12-16",
    summary: "No more gap at a capture change, truer circuit amps, and delays that leave more room for other blocks.",
    changes: [
      feature("No gap at capture changes", "Changing a NAM capture by hand or with a preset no longer mutes the amp for about 85 ms: the new capture starts right away. Coming back to NAM from a circuit amp is quicker too."),
      feature("Editor: capture delay", "Before uploading a NAM capture, see how late its sound really starts, with a clear warning when it was trained on recordings that were not lined up."),
      feature("Editor: shorten the delay", "Switch on Shorten the delay at upload to take a few samples off a capture’s own delay. Any change to its sound stays 40 dB down, and the capture is marked as shortened."),
      feature("Circuit amps: input level", "The circuit amps follow the pedal’s input level setting, as NAM captures do."),
      fixed("AC30 Top Boost: treble", "The Brilliant channel was missing top end, 2.5 dB at 5 kHz. It is back."),
      fixed("Plexi 50", "The output valves and the preamp valves follow their data sheets more closely, the first filter capacitor has the drawing’s value, and the gain stays right down to 85 V mains. The output valves idle at 39 mA."),
      fixed("Super 40: Treble, Middle", "Both knobs follow the amp’s audio taper and default to 8, which sounds as 5 did. A preset that stored them at 5 is darker now: turn them up to 8. The speaker load follows the Jensen P10R’s impedance curve."),
      fixed("DSP load: delays", "A delay is charged for what it runs. Digital, Analog, Ping-pong and Reverse take about a quarter less room than in 1.3.1, and Multi-tap pays by its pattern’s taps: more blocks fit beside a delay at full quality."),
      fixed("DSP load: amp tone controls", "The amp block’s tone controls take room only while one of them is off centre."),
    ],
  },
  {
    version: "1.4.0",
    date: "2026-12-15",
    summary: "Three circuit amps alongside NAM, MicroPitch, picking dynamics, stereo delays and a new hardware panel for every block.",
    changes: [
      feature("Amp selection", "Choose a NAM capture or one of three built-in circuit amps per preset, without using a capture slot or changing your cabinet."),
      feature("Plexi 50", "Jump the Bright and Normal channels, blend their volumes and vary the virtual mains from 85 to 125 V."),
      feature("Blackface Super 40", "Choose a Normal or Vibrato input and use the Bright switch to bring out the attack."),
      feature("AC30 Top Boost", "Plug into the Brilliant or Normal channel and turn up Tone Cut to soften the highs."),
      feature("MicroPitch", "In Doubler, set each voice up to 50 cents sharp or flat with its own 10–500 ms delay, blend to fully wet and add feedback or modulation."),
      feature("Picking dynamics", "In Expression, map your picking strength to two controls per preset and reverse either range to duck an effect as you dig in."),
      feature("Circular and Pan delays", "In Multi-tap, use Circular’s diffusion to soften successive repeats or Pan for a clean stereo pair that repeats together."),
      feature("Editor: block presets", "Start from six delays, seven reverbs or four MicroPitch programs, adjust the controls and save the result with your rig."),
      feature("Editor: hardware panels", "Change models to see their own knobs, switches and displays, from the moving wah treadle to the stereo output meters."),
      feature("Editor: capture response", "Before uploading a NAM capture, compare its estimated audible attack and peak in milliseconds and samples."),
      fixed("Editor: credits", "About now lists audio credits and licences in a single table."),
      fixed("Editor: donations", "You can support NAMplifire through PayPal from the home page or the editor footer."),
      fixed("NAM level warnings", "The input warning follows the active capture’s own gain, and the input and output warnings can appear together."),
      fixed("Room IR", "Switching Room back on no longer leaves you with just the dry signal."),
      fixed("Editor: picking meter", "The picking meter follows the connected guitar instead of the demo player."),
      fixed("Editor: empty presets", "Select an empty slot to keep your current sound and edits, then save it there when you’re ready."),
    ],
  },
  {
    version: "1.3.1",
    date: "2026-12-12",
    summary: "More room: a lower DSP load and free memory for what comes next; Positions for the chorus and the flanger; every preset by foot on a 6.",
    changes: [
      fixed("Editor: delay", "The repeat diagram now animates, and Doubler appears only in its own block on firmware 1.3 and later."),
      feature("Chorus and flanger Positions", "Put the chorus and the flanger before the drive or after the amp, each on its own. After the amp they sit behind the compressor, in front of the Mod block and the cabinet."),
      feature("AmpliFIRE 6 footswitches", "A layout of its own: 1, 2, 4 and 5 are the footswitches, 3 and 6 the arrows, banks of four presets. Every preset is reached by foot, in every mode."),
      feature("Hybrid by default", "A pedal with no stored settings starts in Hybrid footswitch mode. A pedal that has settings keeps its mode."),
      feature("Lower DSP load", "The germanium Fuzz Face, the reverbs, a stereo cabinet pair and the stereo equalisers cost less, and the pedal keeps a smaller reserve for its own work, which now covers fast changes too: more blocks run together at full quality."),
      fixed("Amp with the Room IR", "The Room IR no longer takes time from the amp model's dearest samples."),
      fixed("Reverb behind a cabinet", "A full preset with a cabinet and a reverb could run late for a moment, a click and a quality step down: the reverbs are now measured beside a cabinet."),
      fixed("Fast parameter changes", "A quick stream of changes from the editor or MIDI could make the pedal run late for a moment: a click and a quality step down."),
      fixed("Chorus start", "Switching the chorus on and changing its voicing within a few milliseconds (a preset change can do it) could stop the effects DSP."),
      fixed("Memory", "The code that does not run every sample is stored in the chip's short form, with no change to the sound or the latency: about nine times the free fast memory for new effects."),
      fixed("Editor: AmpliFIRE 6", "The footswitch settings and Match levels show the 6's own switches and its banks of four."),
    ],
  },
  {
    version: "1.3.0",
    date: "2026-12-10",
    summary: "New effects, and where they sit: a Doubler with micropitch, a Mod block, a rotary speaker and Positions for three blocks.",
    changes: [
      feature("Standalone editor", "A hardware-inspired layout with a left-hand library, a compact signal path and larger amp controls. This is an editor-only change."),
      fixed("Editor: preset search", "Find presets by name or number, see unsaved changes clearly, and open the library on smaller screens."),
      fixed("Editor: trademark notice", "Added a clear independence and trademark ownership notice to About and the standalone page."),
      fixed("Editor: footer", "The footer follows the page content and scrolls with the editor."),
      feature("Editor: pedal compatibility", "The editor and installer support AmpliFIRE 12 and 6. AmpliFIRE 3 support is marked as coming soon; installation on it remains disabled."),
      fixed("Editor: block states", "Active blocks have brighter colour and an On indicator; bypassed blocks are dimmed and labelled Off. Blocks held off by the DSP load limit are marked Held."),
      fixed("Editor: Guitar tab", "Guitar sits below Drive in a compact, separately selectable strip. Its expanded panel is named Guitar volume simulator."),
      fixed("Editor: block widths", "Signal-path tiles fit their model names. Drive has room for TubeScreamer, while short blocks such as Out and Tri stay compact; spare width goes to model and cabinet names."),
      fixed("Editor: resizing", "Response graphs keep fitting their panels when the editor window is resized."),
      fixed("Editor: device identity", "Pedals running NAM firmware appear as NAMplifire with their model number. Removed the subtitle below the logo."),
      feature("Doubler block", "A block of its own, beside any delay mode, with its own spread and cuts. Presets that used the delay's Doubler mode move to it when they load."),
      feature("Micropitch", "Detune pitches the Doubler's doubles up to 50 cents either way. While it is up, the Offset plays at 98 ms at most."),
      feature("Mod block", "Four effects: a tremolo with five shapes, the 6G12's harmonic tremolo, a phaser (the Phase 90's circuit at four stages) and a Uni-Vibe."),
      feature("Fender tremolo", "Photocell, one of the tremolo's shapes, is the blackface Fender amp's own tremolo."),
      feature("Rotary speaker", "The tri chorus's new Rotary mode: a horn and a drum, with the amplifier's drive. It shares the chorus's Mix and Stereo."),
      feature("Positions", "Put the compressor before the drive or after the amp, and the Mod block before the drive, after it or after the amp. After the amp is right behind the amp model, in front of the cabinet."),
      feature("Delay before the amp", "Analog and Tape can run in front of the amp, in one channel, into its distortion."),
      feature("Faster amp switching", "Switching between presets with different amp profiles is quicker: one silent gap of about 88 ms, shorter than before (measured in the simulator). The preset and its amp change together."),
      fixed("Fuzz behind a wah", "Fuzz Face Ge, Fuzz Face and Rangemaster with Source set to Guitar act as behind a real wah: fed from it, the guitar's Volume in front of it, its sweep shifting as each pedal loads it."),
      fixed("Fuzz Face Ge, Source None", "With Source set to None the Fuzz Face Ge is fed as from a buffer in front: no gating, and Fuzz works over its whole range."),
      fixed("Fuzz Face with the guitar", "The silicon Fuzz Face with Source set to Guitar is the real circuit loaded by the pickup, at the level of the real pedal. It was far too quiet."),
      fixed("Fuzz cutting out", "A fuzz behind an engaged wah no longer cuts out in a preset that is close to the DSP load limit."),
      fixed("Tuner", "The tuner holds the note for as long as the string rings, instead of letting go while it fades."),
      fixed("Rotary stereo", "Left and right hear the same rotors from opposite sides, so the sound swings evenly to both."),
      fixed("DSP load limit", "A drive lowered in quality by the load limit no longer steps down and back up, and the change costs no extra load while it fades."),
      fixed("Amp silences", "A missing or damaged amp profile, or a change of Room response, no longer silences the amp."),
      fixed("Doubler read point", "Setting Detune back to 0, or raising Looseness while detuned, could let a double run ahead of the guitar."),
      fixed("Start-up", "If the parameter table cannot be copied at start-up, the pedal plays on and shows SDRAM BAD instead of stopping."),
      fixed("Editor: Micropitch button", "Sets two doubles 15 ms behind, 9 cents apart."),
      fixed("Editor: moving pictures", "The rotary's horn and drum turn as the pedal's own do, with the level each side hears; each reverb's decay over time, its early reflections and the Hall's bass and treble."),
      fixed("Editor: Rotary Mix", "Choosing Rotary sets the chorus's Mix to 100, and leaving it sets 50 again, unless you changed it yourself."),
      fixed("Editor: Mod Rate and Position", "They follow the Mod block's mode unless you changed them: 4 Hz and after the amp for the tremolos, 1 Hz and before the drive for the phaser and the Uni-Vibe."),
    ],
  },
  {
    version: "1.2.0",
    date: "2026-12-09",
    summary: "Stereo cabinets.",
    changes: [
      feature("Stereo cabinets", "Cabinet IRs in stereo, 1,024 taps per channel, using two adjacent cabinet slots."),
      feature("Stereo to the end", "Left and right stay separate through the post-EQ, chorus, delay and reverb, with no added latency."),
      feature("Stereo IR files", "The editor imports stereo WAV and AFCB files, exports paired AFCB files and shows both cabinet responses."),
      fixed("DSP load", "A stereo cabinet adds load only while it is in use; a demanding preset may then run at lower automatic quality settings."),
      fixed("Editor layouts", "Simpler navigation and layouts, with cabinet controls matched to the connected firmware."),
    ],
  },
  {
    version: "1.1.2",
    date: "2026-12-08",
    summary: "Start on the preset you last used.",
    changes: [feature("Start preset", "Choose whether the pedal starts on a fixed preset or the last one used.")],
  },
  {
    version: "1.1.1",
    date: "2026-12-07",
    summary: "A longer Doubler offset.",
    changes: [feature("Doubler offset", "The delay's Doubler offset reaches 110 ms, up from 80 ms.")],
  },
  {
    version: "1.1.0",
    date: "2026-12-07",
    summary: "Separate pans and a hotter AUX.",
    changes: [
      feature("Guitar and Reverb pan", "Two separate pan controls, one for the guitar and one for the reverb."),
      feature("AUX level", "The AUX level reaches +40 dB."),
    ],
  },
  {
    version: "1.0.0",
    date: "2026-12-07",
    summary: "The first release: Room IR, Doubler, FX loop, footswitch modes and input settings.",
    changes: [
      feature("Room IR", "Convolution with a room's response."),
      feature("Doubler", "A delay mode that doubles the guitar."),
      feature("FX loop", "An effects loop you can configure."),
      feature("Footswitch modes", "Preset, Stomp and Hybrid, including A/B preset switching."),
      feature("Input trim and blend", "Settings for the guitar input's trim and blend."),
    ],
  },
];
