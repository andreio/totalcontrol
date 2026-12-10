// The projects the pedal's effects are ported from, with their licences and links, as the About
// page lists them. Taken from amplifire-nam docs/effects.md's table and the ref/<block>/SOURCES
// files (the links and the licences as read in each repository); NAM's MIT notices from its
// repositories' LICENSE files (2026-12-04).

/** The address people write to (the owner's, 2026-12-08). */
export const CONTACT_EMAIL = "totaltotal@oed.ro";
export const CONTACT_IS_PLACEHOLDER = CONTACT_EMAIL.endsWith(".invalid");

/** Who made it (the owner, 2026-12-10: "Made by Andrei Oprea"): the About page, the site's footer and
 * its page (src/namplifire/main.tsx, index.html) say it the same way. */
export const MADE_BY = { name: "Andrei Oprea" };
export const MADE_BY_LINE = `Made by ${MADE_BY.name}.`;
/** The line after it, as the owner worded it on 2026-12-08, and where its "OED.ro" goes. */
export const MADE_BY_TEXT = "Developed in collaboration with OED.ro.";
export const COLLAB_URL = "https://oed.ro/";

export const INDEPENDENCE_NOTICE = "NAMplifire is independent software. It is not affiliated with Atomic Amps in any way and is not endorsed, sponsored or supported by Atomic Amps.";
export const TRADEMARK_NOTICE = "Atomic, AmpliFIRE and all other product names, logos and trademarks are the property of their respective owners.";
export const FOOTER_NOTICE = "Not affiliated with Atomic Amps. Atomic, AmpliFIRE and all other trademarks are the property of their respective owners.";

export interface Credit {
  /** The pedal's block (or part) it went into. */
  block: string;
  project: string;
  author: string;
  licence: string;
  url: string;
  /** Ported, or only read (a paper, a reference the port was checked against). */
  kind: "ported" | "reference";
}

export const CREDITS: Credit[] = [
  { block: "Noise gate", project: "Noise Invader 3.0", author: "Ghost Note Audio", licence: "MIT", url: "https://github.com/GhostNoteAudio/NoiseInvaderVST", kind: "ported" },
  { block: "Wah", project: "BYOD (Cry Baby)", author: "Jatin Chowdhury", licence: "GPL-3.0", url: "https://github.com/Chowdhury-DSP/BYOD", kind: "ported" },
  { block: "Wah", project: "Guitarix (the wah circuits)", author: "Hermann Meyer, Andreas Degert", licence: "GPL-2.0-or-later", url: "https://github.com/brummer10/guitarix", kind: "ported" },
  { block: "Wah", project: "Holters and Zölzer, DAFx-11", author: "Holters, Zölzer", licence: "paper", url: "https://www.dafx.de/paper-archive/2011/Papers/21_e.pdf", kind: "reference" },
  { block: "Compressor", project: "Squeezer", author: "Martin Zuther", licence: "GPL-3.0-or-later", url: "https://github.com/mzuther/Squeezer", kind: "ported" },
  { block: "Compressor (Dyna)", project: "Kröning, Dempwolf, Zölzer, DAFx-11", author: "Kröning, Dempwolf, Zölzer", licence: "paper", url: "https://www.dafx.de/paper-archive/2011/Papers/22_e.pdf", kind: "reference" },
  { block: "Chorus, bucket-brigade lines", project: "Surge XT", author: "Surge Synth Team", licence: "GPL-3.0-or-later", url: "https://github.com/surge-synthesizer/surge", kind: "ported" },
  { block: "Flanger", project: "rakarrack-plus (Dual_Flange)", author: "Ryan Billing and contributors", licence: "GPL-2.0-only", url: "https://github.com/Stazed/rakarrack-plus", kind: "ported" },
  { block: "Drive: Klon", project: "ChowCentaur", author: "Jatin Chowdhury", licence: "BSD-3-Clause", url: "https://github.com/jatinchowdhury18/KlonCentaur", kind: "ported" },
  { block: "Drive: Tube Screamer, King of Tone, Big Muff, Rangemaster, Distortion+, Fuzz Face", project: "BYOD", author: "Jatin Chowdhury", licence: "GPL-3.0", url: "https://github.com/Chowdhury-DSP/BYOD", kind: "ported" },
  { block: "Drive: the circuit models", project: "chowdsp_wdf", author: "Chowdhury-DSP", licence: "BSD-3-Clause", url: "https://github.com/Chowdhury-DSP/chowdsp_wdf", kind: "ported" },
  { block: "Drive: Fuzz Face", project: "Guitarix (fuzzface)", author: "Hermann Meyer, Andreas Degert", licence: "GPL-2.0-or-later", url: "https://github.com/brummer10/guitarix", kind: "ported" },
  { block: "Drive: RAT", project: "PiRAT", author: "nezetic", licence: "BSD-2-Clause", url: "https://github.com/nezetic/pirat", kind: "ported" },
  { block: "Drive: RAT, FZ-1", project: "SharpSoundPlugins (Rodent V2, MrFuzz)", author: "Valdemar Erlingsson", licence: "MIT", url: "https://github.com/ValdemarOrn/SharpSoundPlugins", kind: "ported" },
  { block: "Drive: DS-1", project: "dm-DS1", author: "Dave Mollen", licence: "GPL-3.0", url: "https://github.com/davemollen/dm-DS1", kind: "ported" },
  { block: "Drive: SD-1", project: "dm-SD1", author: "Dave Mollen", licence: "GPL-3.0", url: "https://github.com/davemollen/dm-SD1", kind: "ported" },
  { block: "Drive: oversampling", project: "HIIR", author: "Laurent de Soras", licence: "WTFPL", url: "http://ldesoras.free.fr/", kind: "ported" },
  { block: "Equalisers", project: "Faust libraries (fi.svf)", author: "GRAME and contributors", licence: "STK-4.3", url: "https://github.com/grame-cncm/faustlibraries", kind: "ported" },
  { block: "Equalisers", project: "chowdsp_utils (filters, EQ)", author: "Chowdhury-DSP", licence: "GPL-3.0", url: "https://github.com/Chowdhury-DSP/chowdsp_utils", kind: "ported" },
  { block: "Tri chorus", project: "fomp (Triple chorus)", author: "Fons Adriaensen; port by David Robillard", licence: "GPL-2.0-or-later", url: "https://gitlab.com/drobilla/fomp", kind: "reference" },
  { block: "Delay", project: "Surge XT effects (Dual Delay)", author: "Surge Synth Team", licence: "GPL-3.0-or-later", url: "https://github.com/surge-synthesizer/sst-effects", kind: "ported" },
  { block: "Delay: tape", project: "ChowTape (AnalogTapeModel)", author: "Jatin Chowdhury", licence: "GPL-3.0", url: "https://github.com/jatinchowdhury18/AnalogTapeModel", kind: "ported" },
  { block: "Delay: reverse", project: "Kim and Smith, DAFx-14", author: "Kim, Smith", licence: "paper", url: "https://www.dafx.de/paper-archive/2014/dafx14_hyung_suk_kim_short_time_time_reversal_o.pdf", kind: "reference" },
  { block: "Reverb: plate", project: "Valley Plateau (ValleyRackFree)", author: "Valley Audio", licence: "GPL-3.0-or-later", url: "https://github.com/ValleyAudio/ValleyRackFree", kind: "ported" },
  { block: "Reverb: hall, room", project: "Dragonfly Reverb (with freeverb3)", author: "Michael Willis, Rob van den Berg; Teru Kamogashira", licence: "GPL-3.0-or-later; GPL-2.0-or-later", url: "https://github.com/michaelwillis/dragonfly-reverb", kind: "ported" },
  { block: "Reverb: spring", project: "BYOD (spring reverb)", author: "Jatin Chowdhury", licence: "GPL-3.0", url: "https://github.com/Chowdhury-DSP/BYOD", kind: "ported" },
  { block: "Amp: the model's processor", project: "hx-stomp-nam", author: "Derek Bui", licence: "GPL-3.0", url: "https://github.com/nocaseguy/hx-stomp-nam", kind: "ported" },
  { block: "Amp: tone controls", project: "Neural Amp Modeler plug-in (tone stack)", author: "Steven Atkinson", licence: "MIT", url: "https://github.com/sdatkinson/NeuralAmpModelerPlugin", kind: "ported" },
  { block: "Amp: tone controls", project: "AudioDSPTools", author: "Steven Atkinson", licence: "MIT", url: "https://github.com/sdatkinson/AudioDSPTools", kind: "ported" },
];

/** Neural Amp Modeler's MIT notices (its repositories' LICENSE files). */
export const NAM_COPYRIGHTS = [
  "Copyright (c) 2022 Steven Atkinson (Neural Amp Modeler plug-in)",
  "Copyright (c) 2023 Steven Atkinson (NeuralAmpModelerCore, AudioDSPTools)",
];

export const MIT_TEXT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

/** What the editor itself is built with (their licences). */
export const EDITOR_LIBRARIES = "React, Radix UI, cmdk and Tailwind CSS (MIT), Lucide icons (ISC).";
