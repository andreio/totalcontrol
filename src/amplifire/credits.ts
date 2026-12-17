// Check each use against amplifire-nam's assembly headers and ref/<block>/SOURCES.
// The same project can supply code for one effect and only a comparison for another.

/** The address people write to (the owner's, 2026-12-08). */
export const CONTACT_EMAIL = "totaltotal@oed.ro";
export const CONTACT_IS_PLACEHOLDER = CONTACT_EMAIL.endsWith(".invalid");
export const PAYPAL_BUTTON_ID = "2CFSQKJUE98YS";
/** The NAMplifire community on Discord (the owner, 2026-12-17): the site's menu, hero, FAQ and footer, the
 * editor's footer and About page. */
export const DISCORD_URL = "https://discord.gg/Dw6JZnGFF";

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
  block: string;
  contribution: string;
  project: string;
  author: string;
  /** Null for reading or comparison without a claim of incorporated material. */
  licence: string | null;
  url: string;
  kind: "adapted" | "shared" | "data" | "reference" | "comparison" | "tools";
  trace?: { locations: Record<string, string>; licenceUrl: string };
}

// File:line -> expected label or literal in the released source ZIPs. Where the
// upstream file carries its own notice the same link serves both purposes.
function source(url: string, locations: Record<string, string>, licenceUrl = url) {
  return { url, trace: { locations, licenceUrl } };
}

const byod = "https://github.com/Chowdhury-DSP/BYOD/blob/1cf22b6ac802b9dc33cfc9f8dd6af5b3c3e40bc9";
const guitarix = "https://github.com/brummer10/guitarix/blob/2a357f6529c89a0c7b3fcd9a4d3c36d16b07c367/trunk";
const guitarixMod = "https://github.com/brummer10/guitarix/blob/c18479644306d148985196336f1c291bcfaac632/trunk";
const surge = "https://github.com/surge-synthesizer/surge/blob/5bc43b6a4abaa4d132c71df3b7ea89b80777a14b/src/common/dsp/effects";
const chow = "https://github.com/Chowdhury-DSP/chowdsp_utils/blob/e97b826ef3de0b0fd92b15cb2e286076f678d8b9/modules/dsp";
const dragonfly = "https://github.com/michaelwillis/dragonfly-reverb/blob/faf0322e8d3d44cdf998e19a037aacba25231dcc";
const hx = "https://github.com/nocaseguy/hx-stomp-nam/blob/5b4388bebaa836b6b0b78805409818898ede46cd";
const tape = "https://github.com/jatinchowdhury18/AnalogTapeModel/blob/604372e4ffd9690c3e283362e4598cb43edbb475";
const valley = "https://github.com/ValleyAudio/ValleyRackFree/blob/86f02e431136a7f5c96a872b99b7115b7e133e05";
const ds1 = "https://github.com/davemollen/dm-DS1/blob/8c4e2ddb4fa7f573857bf653facfeafc8ecc159a";
const sd1 = "https://github.com/davemollen/dm-SD1/blob/21039fa397cc06b191d64d80294a7bb5173f155b";

export const CREDITS: Credit[] = [
  { block: "Amp: NAM captures", project: "hx-stomp-nam", author: "Derek Bui", licence: "GPL-3.0-or-later", kind: "adapted",
    ...source(`${hx}/src/sharc/nam_a2_simd.asm`, { "src/dsp2/nam_full.asm:93": "nam_tick:", "src/dsp2/nam_lite.asm:70": "nam_tick:" }, `${hx}/NOTICE`),
    contribution: "The A2-Full and A2-Lite SHARC kernels run neural captures. We changed them to process one sample at a time. The three circuit amps use a separate solver." },
  { block: "Noise gate", project: "Noise Invader 3.0", author: "Ghost Note Audio (Valdemar Erlingsson)", licence: "MIT", url: "https://github.com/GhostNoteAudio/NoiseInvaderVST", kind: "adapted",
    contribution: "The expander controls how the gate closes. NAMplifire listens to the clean guitar and applies the gain after the amp." },
  { block: "Compressor: Opto, VCA, FET", project: "Squeezer", author: "Martin Zuther", licence: "GPL-3.0-or-later", kind: "adapted",
    ...source("https://github.com/mzuther/Squeezer/blob/632f2bb96c2e5135d28573b8697ccedbc06aa16c/Source/compressor.cpp", { "src/dsp1/fx_comp.asm:234": "fx_comp_e_fb:", "src/dsp1/fx_comp.asm:445": "fx_comp_opt:" }),
    contribution: "The level detector, gain reduction, optical response and three release curves come from Squeezer. Dyna uses a separate circuit model." },
  { block: "Chorus: Clean and CE-2", project: "Surge XT", author: "Surge Synth Team", licence: "GPL-3.0-or-later", kind: "adapted",
    ...source(`${surge}/ChorusEffectImpl.h`, { "src/dsp1/fx_chorus.asm:279": "fx_chorus_t_clean:", "src/dsp1/fx_chorus.asm:501": "fx_chorus_t_ce2:" }),
    contribution: "Clean adapts Surge’s four-voice chorus for mono. CE-2 uses its soft clipping and bucket-brigade delay with filters and clock behaviour modelled on the pedal." },
  { block: "Flanger: Dual and Intense", project: "rakarrack-plus (Dual_Flange)", author: "Ryan Billing and contributors", licence: "GPL-2.0-only", kind: "adapted",
    ...source("https://github.com/Stazed/rakarrack-plus/blob/2dee73994a760a4be8fa982c66702b40b8ccf985/src/FX/Dual_Flange.C", { "src/dsp1/fx_flanger.asm:299": "fx_flanger_t_dual:", "src/dsp1/fx_flanger.asm:485": "fx_flanger_t_int:" }),
    contribution: "The sweep and through-zero designs come from Super Flanger. We changed how Dual reads and feeds back the delay. Mistress uses a separate bucket-brigade model." },
  { block: "Drive: Klon", project: "ChowCentaur", author: "Jatin Chowdhury", licence: "BSD-3-Clause", url: "https://github.com/jatinchowdhury18/KlonCentaur", kind: "adapted",
    contribution: "The gain, clipping and tone stages follow the Teensy model, with amplifier clipping from the desktop version." },
  { block: "Drive: Tube Screamer", project: "BYOD", author: "Jatin Chowdhury", licence: "GPL-3.0", kind: "adapted",
    ...source(`${byod}/src/processors/drive/tube_screamer/TubeScreamerWDF.h`, { "src/dsp1/fx_drv_ts.asm:126": "fx_drv_ts_nl:", "src/dsp1/fx_drv_ts.asm:174": "fx_drv_ts_post:" }, `${byod}/LICENSE`),
    contribution: "The clipping circuit, diode choices and tone stage follow BYOD’s model." },
  { block: "Drive: King of Tone", project: "BYOD (Tone King)", author: "Jatin Chowdhury", licence: "GPL-3.0", kind: "adapted",
    ...source(`${byod}/src/processors/drive/king_of_tone/KingOfToneOverdrive.h`, { "src/dsp1/fx_drv_kot.asm:177": "fx_drv_kot_nl:", "src/dsp1/fx_drv_kot.asm:257": "fx_drv_kot_clip:" }, `${byod}/LICENSE`),
    contribution: "The drive amplifier and two clipping stages give the Boost, Overdrive and Both settings their different responses." },
  { block: "Drive: Big Muff", project: "BYOD (Muff Drive and Muff Tone)", author: "Jatin Chowdhury", licence: "GPL-3.0", kind: "adapted",
    ...source(`${byod}/src/processors/drive/big_muff/BigMuffClippingStage.cpp`, { "src/dsp1/fx_drv_muff.asm:270": "fx_drv_muff_nl:", "src/dsp1/fx_drv_muff.asm:343": "fx_drv_muff_post:" }, `${byod}/LICENSE`),
    contribution: "We adapted the transistor clipping stages and tone circuit. NAMplifire adjusts how many times it solves each stage to fit the available processing time." },
  { block: "Drive: Rangemaster", project: "BYOD (Range Booster)", author: "Jatin Chowdhury", licence: "GPL-3.0", kind: "adapted",
    ...source(`${byod}/src/processors/drive/RangeBooster.cpp`, { "src/dsp1/fx_drv_range.asm:293": "fx_drv_range_nl:", "src/dsp1/fx_drv_range.asm:671": "fx_drv_range_thx:" }, `${byod}/LICENSE`),
    contribution: "Range Booster supplied the starting circuit and output saturation. We reworked the transistor model so the guitar, input network and germanium transistor interact." },
  { block: "Drive: Distortion+", project: "BYOD (Distortion Plus)", author: "Sam Schachter, Jatin Chowdhury", licence: "GPL-3.0", kind: "adapted",
    ...source(`${byod}/src/processors/drive/mxr_distortion/MXRDistWDF.h`, { "src/dsp1/fx_drv_distplus.asm:74": "fx_drv_distplus_pre:", "src/dsp1/fx_drv_distplus.asm:101": "fx_drv_distplus_nl:" }, `${byod}/LICENSE`),
    contribution: "We split the circuit model at the amplifier output so the gain stage and diode clipping can run at different sample rates." },
  { block: "Drive: silicon Fuzz Face", project: "Guitarix (fuzzface)", author: "Hermann Meyer, Andreas Degert", licence: "GPL-2.0-or-later", kind: "adapted",
    ...source(`${guitarix}/src/faust/fuzzface.dsp`, { "src/dsp1/fx_drv_fuzzface.asm:251": "fx_drv_fuzzface_pre:", "src/dsp1/fx_drv_fuzzface.asm:266": "fx_drv_fuzzface_nl:" }, `${guitarix}/COPYING`),
    contribution: "With Source set to None, we use the filter and asymmetric clipping curves. With Guitar selected, our solver models the silicon circuit from the Guitarix schematic." },
  { block: "Drive: RAT", project: "PiRAT", author: "Cedric Tessier (nezetic)", licence: "BSD-2-Clause", url: "https://github.com/nezetic/pirat", kind: "adapted",
    contribution: "The gain filters and clipping curve follow this C++ adaptation of Rodent V2." },
  { block: "Drive: RAT and FZ-1", project: "SharpSoundPlugins", author: "Valdemar Erlingsson", licence: "MIT", url: "https://github.com/ValdemarOrn/SharpSoundPlugins", kind: "adapted",
    contribution: "Rodent V2 is the original RAT model behind PiRAT. The FZ-1 adapts MrFuzz’s gain stages and simulated diode curve." },
  { block: "Drive: DS-1", project: "dm-DS1", author: "Dave Mollen", licence: "GPL-3.0", kind: "adapted",
    ...source(`${ds1}/ds1/src/lib.rs`, { "src/dsp1/fx_drv_ds1.asm:83": "fx_drv_ds1_pre:", "src/dsp1/fx_drv_ds1.asm:124": "fx_drv_ds1_nl:" }, `${ds1}/LICENSE`),
    contribution: "The transistor boost, amplifier, clipping curve and tone control follow the Rust model. We added anti-aliasing to the clipper." },
  { block: "Drive: SD-1", project: "dm-SD1", author: "Dave Mollen", licence: "GPL-3.0", kind: "adapted",
    ...source(`${sd1}/sd1/src/lib.rs`, { "src/dsp1/fx_drv_sd1.asm:120": "fx_drv_sd1_nl:", "src/dsp1/fx_drv_sd1.asm:211": "fx_drv_sd1_post:" }, `${sd1}/LICENSE`),
    contribution: "The drive stage, asymmetric clipping, clean blend and tone control follow the Rust model. We time-align the clean and oversampled paths." },
  { block: "Rotary speaker", project: "setBfree (whirl)", author: "Fredrik Kilander, Robin Gareus, Ken Restivo, Will Panther", licence: "GPL-2.0-or-later", kind: "adapted",
    ...source("https://github.com/pantherb/setBfree/blob/39a2106444ed253912ccae10ee0e2ec1476f5863/b_whirl/whirl.c", { "src/dsp1/fx_tri_rot.asm:314": "fx_tri_rot_tick:" }),
    contribution: "We adapted the rotor geometry, moving sound paths and reflection filters. NAMplifire models how the horn and drum project lows and highs differently as they turn." },
  { block: "Delay: Digital and Ping-pong", project: "Surge XT (Dual Delay)", author: "Surge Synth Team", licence: "GPL-3.0-or-later", kind: "adapted",
    ...source("https://github.com/surge-synthesizer/sst-effects/blob/00ac1da5b18238f51a86dbbf4fe4a633510de0af/include/sst/effects/Delay.h", { "src/dsp1/fx_delay.asm:2384": "fx_delay_dig_ch:" }),
    contribution: "The stereo modulation, feedback filters and choice of crossfade or pitch glide when delay time changes come from Dual Delay." },
  { block: "Delay: Tape", project: "ChowTape (AnalogTapeModel)", author: "Jatin Chowdhury", licence: "GPL-3.0", kind: "adapted",
    ...source(`${tape}/Plugin/Source/Processors/Hysteresis/HysteresisOps.h`, { "src/dsp1/fx_delay.asm:2950": "fx_delay_hyst:" }, `${tape}/LICENSE`),
    contribution: "ChowTape models tape saturation, wow, flutter, head response and wear. NAMplifire combines those processes with three echo heads spaced like an RE-201." },
  { block: "Reverb: plate", project: "Valley Plateau", author: "Dale Johnson (Valley Audio)", licence: "GPL-3.0-or-later", kind: "adapted",
    ...source(`${valley}/src/Plateau/Dattorro.cpp`, { "src/dsp1/fx_rev_plate.asm:318": "fx_rev_plate_tick:" }, `${valley}/LICENSE.md`),
    contribution: "The stereo plate adapts Johnson’s version of Jon Dattorro’s design, including its diffusion, moving delays and stereo output taps." },
  { block: "Reverb: hall and room", project: "Dragonfly Reverb", author: "Michael Willis, Rob van den Berg", licence: "GPL-3.0-or-later", kind: "adapted",
    ...source(`${dragonfly}/plugins/dragonfly-hall-reverb/DSP.cpp`, { "src/dsp1/fx_rev_hall.asm:1143": "fx_rev_hall_tick:", "src/dsp1/fx_rev_room.asm:1588": "fx_rev_room_tick:" }),
    contribution: "Dragonfly sets how the early reflections feed the reverb tail and how the controls shape both. The separate Room IR block plays impulse responses instead." },
  { block: "Reverb: hall tail", project: "freeverb3 (zrev2)", author: "Fons Adriaensen, Teru Kamogashira", licence: "GPL-2.0-or-later", kind: "adapted",
    ...source(`${dragonfly}/common/freeverb/zrev2.cpp`, { "src/dsp1/fx_rev_hall.asm:1143": "fx_rev_hall_tick:" }),
    contribution: "Hall uses freeverb3’s early reflections followed by the eight delay lines of zrev2." },
  { block: "Reverb: room tail", project: "freeverb3 (progenitor2)", author: "David Griesinger, Teru Kamogashira", licence: "GPL-2.0-or-later", kind: "adapted",
    ...source(`${dragonfly}/common/freeverb/progenitor2.cpp`, { "src/dsp1/fx_rev_room.asm:1588": "fx_rev_room_tick:" }),
    contribution: "Room uses freeverb3’s early reflections and the cross-coupled delays of progenitor2." },
  { block: "Reverb: spring", project: "BYOD (Spring Reverb)", author: "Jatin Chowdhury", licence: "GPL-3.0", kind: "adapted",
    ...source(`${byod}/src/processors/other/spring_reverb/SpringReverb.cpp`, { "src/dsp1/fx_rev_spring.asm:147": "fx_rev_spring_run:", "src/dsp1/fx_rev_spring.asm:355": "fx_rev_spring_ap:" }, `${byod}/LICENSE`),
    contribution: "We adapted the full spring model: the stages that give each echo its chirp, the reflection network, feedback, damping and shake." },

  { block: "Bucket-brigade delays", project: "chowdsp_utils", author: "Chowdhury-DSP", licence: "GPL-3.0", kind: "shared",
    ...source(`${chow}/chowdsp_dsp_utils/Delay/BBD/chowdsp_BBDDelayLine.h`, { "src/dsp1/fxlib_bbd.asm:152": "fxlib_bbd_tick:", "src/dsp1/fx_tri.asm:351": "CALL fxlib_bbd_tick" }, `${chow}/chowdsp_dsp_utils/chowdsp_dsp_utils.h`),
    contribution: "The clock and filter calculations follow Chowdhury’s implementation of the Holters–Parker model. CE-2, Mistress, Analog Delay and Tri Chorus share this delay line design." },
  { block: "Bucket-brigade colour", project: "Surge XT", author: "Surge Synth Team", licence: "GPL-3.0-or-later", kind: "shared",
    ...source(`${surge}/chowdsp/bbd_utils/BBDNonlin.h`, { "src/dsp1/fxlib_bbdx.asm:97": "fxlib_bbd_nl_tick:", "src/dsp1/fx_tri.asm:441": "CALL fxlib_bbd_nl_tick" }),
    contribution: "Surge contributed to the delay line itself, the saturation used by Analog Delay and optionally Tri Chorus, and the compression and expansion in Analog Delay." },
  { block: "Mod: Opto tremolo", project: "Guitarix", author: "Ryan Billing and Guitarix contributors", licence: "GPL-2.0-or-later", kind: "shared",
    ...source(`${guitarixMod}/src/faust/tremolo.dsp`, { "src/dsp1/fx_mod.asm:1057": "fx_mod_op_s1:" }, `${guitarixMod}/COPYING`),
    contribution: "The light-sensitive cell response follows the Guitarix model, with a faster turn-on." },
  { block: "Mod: Uni-Vibe", project: "Guitarix (Vibe)", author: "Ryan Billing, Andreas Degert", licence: "GPL-2.0-or-later", kind: "shared",
    ...source(`${guitarixMod}/src/plugins/vibe.cc`, { "src/dsp1/fx_mod.asm:973": "fx_mod_uv_shape:" }),
    contribution: "The cell’s resistance curve follows Vibe. The phase stages come from separate measurements." },
  { block: "Equalisers and editor EQ curves", project: "chowdsp_utils", author: "Chowdhury-DSP", licence: "GPL-3.0", kind: "shared",
    ...source(`${chow}/chowdsp_filters/Utils/chowdsp_CoefficientCalculators.h`, { "src/dsp1/fxlib_eq.asm:492": "fxlib_eq_vic:", "src/amplifire/eq.ts:128": "function matchedBell" }, `${chow}/chowdsp_filters/chowdsp_filters.h`),
    contribution: "The matched filters keep the high end close to the analogue response. The editor uses the same calculations to draw the curve." },
  { block: "Spring delay lines and filters", project: "chowdsp_utils", author: "Chowdhury-DSP", licence: "GPL-3.0", kind: "shared",
    ...source(`${chow}/chowdsp_dsp_utils/Delay/chowdsp_DelayInterpolation.h`, { "src/dsp1/fx_rev_spring.asm:383": "fx_rev_spring_rd:" }, `${chow}/chowdsp_dsp_utils/chowdsp_dsp_utils.h`),
    contribution: "The spring model uses its methods for reading between samples, damping the highs and shaping the reflections." },
  { block: "Delay: smoothing and clipping", project: "Surge XT (sst-basic-blocks)", author: "Surge Synth Team", licence: "GPL-3.0-or-later", kind: "shared",
    ...source("https://github.com/surge-synthesizer/sst-basic-blocks/blob/1d8ea2294d9b7dfe13d986b2e2b439ea80fde160/include/sst/basic-blocks/dsp/Clippers.h", { "src/dsp1/fx_delay.asm:2520": "fx_delay_clip2:" }),
    contribution: "Digital and Ping-pong use the smoothing and soft clipping routines when the delay moves and repeats feed back." },
  { block: "Drive: circuit models", project: "chowdsp_wdf", author: "Chowdhury-DSP", licence: "BSD-3-Clause", url: "https://github.com/Chowdhury-DSP/chowdsp_wdf", kind: "shared",
    contribution: "Wave digital models for individual diodes and diode pairs used in the clipping stages." },
  { block: "Drive: diode models", project: "Wright omega (ChowCentaur)", author: "Stefano D’Angelo", licence: "MIT", url: "https://github.com/jatinchowdhury18/KlonCentaur", kind: "shared",
    contribution: "A fast approximation for calculating the current through the clipping diodes." },
  { block: "Drive: oversampling", project: "HIIR", author: "Laurent de Soras", licence: "WTFPL", url: "http://ldesoras.free.fr/", kind: "shared",
    contribution: "These filters let Drive process distortion at a higher sample rate and Spring run its tank at half the pedal’s sample rate." },
  { block: "Drive: anti-aliasing", project: "Faust libraries (aanl.lib)", author: "Dario Sanfilippo", licence: "MIT", url: "https://github.com/grame-cncm/faustlibraries", kind: "shared",
    contribution: "A method for reducing the unwanted high-frequency artefacts of digital clipping." },
  { block: "Equalisers", project: "Faust libraries (fi.svf)", author: "GRAME and contributors", licence: "STK-4.3", url: "https://github.com/grame-cncm/faustlibraries", kind: "shared",
    contribution: "The basic filter shapes and the way low, middle and high bands combine." },
  { block: "Delay lines: interpolation", project: "Signalsmith DSP", author: "Signalsmith Audio", licence: "MIT", url: "https://github.com/Signalsmith-Audio/dsp", kind: "shared",
    contribution: "Linear and cubic interpolation for reading moving delays between samples." },

  { block: "Wah: six circuits", project: "Guitarix schematics", author: "Hermann Meyer, Andreas Degert", licence: "GPL-2.0-or-later", kind: "data",
    ...source(`${guitarix}/tools/ampsim/DK/gschem-schematics/VoxWahV847.sch`, { "src/dsp1/fx_wah.asm:316": "fx_wah_vti:", "src/dsp1/fx_wah.asm:17": "GPL-3.0-or-later" }, `${guitarix}/COPYING`),
    contribution: "Circuit connections and component values informed the generated tables. The wah assembly separately declares GPL-3.0-or-later." },
  { block: "Mod: phaser", project: "rakarrack-plus (APhaser)", author: "Ryan Billing and contributors", licence: "GPL-2.0-only", kind: "data",
    ...source("https://github.com/Stazed/rakarrack-plus/blob/283a038ce4f01a317429201141504ea5189bb4c7/src/FX/APhaser.C", { "src/dsp1/fx_mod.asm:450": "-0.00501860585", "src/dsp1/fx_mod.asm:451": "0.00501860585" }),
    contribution: "Twelve offsets set small differences between the simulated transistors. NAMplifire models the four-stage Phase 90 circuit separately." },
  { block: "Chorus, Delay and Doubler", project: "Surge XT (sst-basic-blocks)", author: "Surge Synth Team", licence: "GPL-3.0-or-later", kind: "data",
    ...source("https://github.com/surge-synthesizer/sst-basic-blocks/blob/7209f14567b37a0db6986c7cb1680089e97c8516/include/sst/basic-blocks/tables/SincTableProvider.h", { "src/dsp1/fxlib_sinctab.asm:12": "fxlib_dl_sinc_tab:", "src/dsp1/fxlib_delay.asm:249": "fxlib_dl_read_sinc:" }),
    contribution: "A shared table of interpolation weights lets the effects read a delay at positions between samples." },
  { block: "Amp: bass, middle and treble", project: "Neural Amp Modeler plug-in", author: "Steven Atkinson", licence: "MIT", url: "https://github.com/sdatkinson/NeuralAmpModelerPlugin", kind: "data",
    contribution: "The three bands follow the plug-in’s frequencies, widths and gain ranges. NAMplifire adds Presence." },

  { block: "Wah: circuit model", project: "Wah-wah modelling, DAFx-11", author: "Martin Holters, Udo Zölzer", licence: "paper", url: "https://www.dafx.de/paper-archive/2011/Papers/21_e.pdf", kind: "reference",
    contribution: "The published Cry Baby circuit and method for updating the circuit equations as the pedal moves." },
  { block: "Wah: pedal movement", project: "crybaby-1.2", author: "Martin Holters", licence: null, url: "https://www.hsu-hh.de/ant/mitarbeiter/martin-holters/wah-wah-simulation", kind: "reference",
    contribution: "A working example of how to update both halves of the pedal’s potentiometer without solving the whole circuit again." },
  { block: "Wah: High quality", project: "BYOD (Cry Baby)", author: "Jatin Chowdhury", licence: null, url: `${byod}/src/processors/other/cry_baby/CryBabyNDK.cpp`, kind: "reference",
    contribution: "The matrix formulation informed the solver. We used the C++ model to check the nonlinear response." },
  { block: "Compressor: Dyna", project: "Analogue guitar compressor, DAFx-11", author: "Kröning, Dempwolf, Zölzer", licence: "paper", url: "https://www.dafx.de/paper-archive/2011/Papers/22_e.pdf", kind: "reference",
    contribution: "The circuit analysis and measurements guided our model of how the output controls the compression." },
  { block: "Mod: phaser", project: "Phase 90 circuit model, DAFx-24", author: "Giampiccolo et al.", licence: "CC BY 4.0", url: "https://dafx.de/paper-archive/2024/papers/DAFx24_paper_13.pdf", kind: "reference",
    contribution: "The published transistor characteristics guide the sweep of the four-stage circuit." },
  { block: "Mod: Uni-Vibe", project: "Uni-Vibe measurements, DAFx-19", author: "Darabundit, Wedelich, Bischoff", licence: "CC BY 3.0", url: "https://www.dafx.de/paper-archive/2019/DAFx2019_paper_31.pdf", kind: "reference",
    contribution: "We used the measured phase stages and fitted the lamp and cell behaviour to the paper’s results." },
  { block: "Delay: Reverse", project: "Short-time time reversal, DAFx-14", author: "Kim, Smith", licence: "paper", url: "https://www.dafx.de/paper-archive/2014/dafx14_hyung_suk_kim_short_time_time_reversal_o.pdf", kind: "reference",
    contribution: "The method for playing overlapping sections backwards as a continuous echo." },
  { block: "Amp: tone controls", project: "AudioDSPTools", author: "Steven Atkinson", licence: "MIT", url: "https://github.com/sdatkinson/AudioDSPTools", kind: "reference",
    contribution: "The filter responses we matched using NAMplifire’s own EQ sections." },

  { block: "Tri chorus: modulation", project: "fomp (Triple chorus)", author: "Fons Adriaensen; LV2 port by David Robillard", licence: null, url: "https://gitlab.com/drobilla/fomp/-/blob/79f4bacdb3b588a6857d9b5deeba6fe2d5b6293a/src/cs_chorus.cc", kind: "comparison",
    contribution: "We compared the slow and fast modulation waves across the three voices, not the chorus audio. No fomp code runs on the pedal." },
  { block: "Drive: Fuzz Face", project: "BYOD (Fuzz Machine)", author: "Jatin Chowdhury", licence: null, url: "https://github.com/Chowdhury-DSP/BYOD/blob/b2b011fb9fddcf8aa660635b3fadf8ccf77e4d98/src/processors/drive/fuzz_machine/FuzzMachine.cpp", kind: "comparison",
    contribution: "We evaluated this alternative circuit model. Neither Fuzz Face mode runs the Fuzz Machine algorithm." },

  { block: "NAM file conversion", project: "hx-stomp-nam", author: "Derek Bui", licence: "GPL-3.0-or-later", kind: "tools",
    ...source(`${hx}/tools/sharc/nam_pack.py`, { "tools/nam_model.py:290": "def model_words", "src/amplifire/namModel.ts:975": "function modelWords" }, `${hx}/NOTICE`),
    contribution: "The Python converter and browser uploader use Bui’s model layout. Both files explicitly declare the licence." },
  { block: "SHARC build tools", project: "hx-stomp-nam", author: "Derek Bui", licence: "GPL-3.0-or-later", kind: "tools",
    ...source(`${hx}/tools/sharc/sasm.py`, { "build/ext/hx-stomp-nam/tools/sharc/sasm.py:611": "def assemble", "build/ext/hx-stomp-nam/tools/sharc/ssim.py:57": "class Sim:", "build/ext/hx-stomp-nam/tools/sharc/nam_pack.py:78": "def pack" }, `${hx}/NOTICE`),
    contribution: "The firmware source ZIP includes the assembler, simulator and packer. These Python tools do not run on the pedal." },
];

// Keep the full provenance in the archive. About lists the audio credits in one table.
export const ABOUT_CREDITS = CREDITS
  .filter((c) => c.kind !== "tools" && c.kind !== "comparison" && c.licence !== null)
  .sort((a, b) => a.block.localeCompare(b.block, "en"));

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
