// The main program's diagnostics as the pedal's own pages show them, read through the
// protocol: the meter words (METERS) and, through the table whose address is meter word 10
// (main_dg_tab), PEEK. A port of the parts of amplifire-nam tools/afdiag.py the pane shows
// (status, load, dsp2); the words and their meanings are those of src/dsp1/main_diag.asm.
// Nothing here writes anything.

import type { Pedal } from "./client.ts";

export const DIAG_MAGIC = 0x4d440001; // main_dg_tab's first word: "MD", layout 1
/** main_dg_tab: what each entry is (afdiag.py MAP). */
export const DIAG_MAP = [
  "magic", "version", "entries", "page", "in_m", "in_p", "lat", "ld", "prof_tab", "prof_used", "link_state",
  "link_ups", "link_late", "link_st", "nam", "nam_pk", "mt", "out_clip", "in_pk", "lim_pre", "lim_frame",
  "names", "points", "room", "room_pre", "room_post", "drive_avail", "costs", "blocks", "cab", "cab_st",
  "cab_err", "cab_eq_n", "cab_free", "drive_os", "drive_maxos", "drive_over", "delay_free", "delay_cost",
  "room_free", "sd", "core", "core_sum", "put_out", "rev_costs", "link_misw", "link_set", "link_gwt", "link_glt",
  "sdt", "board", "smooth", "gen", "inj", "sw", "lcap", "cal", "tuner", "link_drop", "warn_hold", "clip",
  "acr", "drive_redf",
];
/** The warnings, a bit each: meter word 11 bits 0-11, and all of them in the table's `page`
 * entry (main_dg_wl: a condition while it holds, an event for 10 s after the last event; and
 * the conditions as they stand). The last three are not in word 11. */
export const WARNINGS = [
  "The SDRAM failed its test: nothing is stored",
  "DSP 2 never came up",
  "DSP 2 was lost",
  "DSP 2 refused the amp model",
  "No amp model in the chosen slot",
  "DSP 2 was late",
  "DSP 1 was late with a word for DSP 2",
  "An output clipped",
  "A block that is switched on is kept off for lack of room",
  "The cabinet runs on the core alone (its FIR accelerator is not in use)",
  "The core's arithmetic check came out wrong: this chip does not compute right at this clock",
  "DSP 2 was built for another link setting: the sound passes dry",
  "The load account gave up waiting for the drive or the wah to step down",
  "The drive's output guard put out silence",
  "The load account's brake stepped a block down",
];
export const CLIP = [
  "an input at full scale",
  "the amp model driven above the level it was captured at",
  "the amp above full scale",
  "an output clipped",
];
export const LINK_STATE = ["waiting for DSP 2", "DSP 2 is there", "DSP 2 has gone", "DSP 2 never came"];
export const AMP = [
  "the model",
  "off",
  "clean: waiting for DSP 2",
  "clean: DSP 2 never came",
  "clean: DSP 2 has gone",
  "clean: a model is on its way",
  "clean: the slot's model was refused",
  "clean: the slot is empty",
  "clean: DSP 2 has no model",
];
export const NAM_BUSY = ["playing", "a model arriving", "no model", "clearing", "settling", "fading in", "taking a block in", "self-check"];
/** Cycles in a frame at 48 kHz (docs/protocol.md, METERS word 5). */
export const FRAME_CYCLES = 8333;

const f32 = (w: number) => {
  const v = new DataView(new ArrayBuffer(4));
  v.setUint32(0, w >>> 0, true);
  return v.getFloat32(0, true);
};
const s32 = (w: number) => w | 0;

/** What the meter words say without PEEK (main_diag.asm, "FOR THE EDITOR"). */
export interface MeterSummary {
  inLo: number;
  inHi: number;
  outL: number;
  outR: number;
  clip: string[];
  clipBits: number;
  cost: number;
  costMax: number;
  linkState: string;
  amp: string;
  ampCode: number;
  namBusy: string;
  /** DSP 2's most cycles in a frame. */
  dsp2Cycles: number;
  warnings: string[];
  warningBits: number;
  /** Instructions free before and after the model as the account has it (approximate). */
  freePre: number;
  freePost: number;
  frames: number;
  rxBad: number;
  /** Whether the words 7, 10, 11 are the main program's (the test program leaves them 0). */
  mainProgram: boolean;
  /** Every meter word by its name in the schema (the quality the blocks run at is read
   * from these: marks.ts). */
  words: Record<string, number>;
}

export function summarize(m: Record<string, number>): MeterSummary {
  const w7 = m.dsp2 ?? 0;
  const w11 = m.spare1 ?? 0;
  const clipBits = (m.clip ?? 0) & 15;
  const warningBits = w11 & 0xfff;
  const ampCode = (w7 >> 4) & 15;
  return {
    inLo: m.in_lo ?? 0,
    inHi: m.in_hi ?? 0,
    outL: m.out_l ?? 0,
    outR: m.out_r ?? 0,
    clip: CLIP.filter((_, i) => (clipBits >> i) & 1),
    clipBits,
    cost: m.cost ?? 0,
    costMax: m.cost_max ?? 0,
    linkState: LINK_STATE[w7 & 15] ?? String(w7 & 15),
    amp: AMP[ampCode] ?? String(ampCode),
    ampCode,
    namBusy: NAM_BUSY[(w7 >> 8) & 15] ?? String((w7 >> 8) & 15),
    dsp2Cycles: (w7 >>> 16) & 0xffff,
    warnings: WARNINGS.filter((_, i) => (warningBits >> i) & 1),
    warningBits,
    freePre: ((w11 >>> 12) & 0x3ff) * 2,
    freePost: ((w11 >>> 22) & 0x3ff) * 4,
    frames: m.frames ?? 0,
    rxBad: m.rx_bad ?? 0,
    mainProgram: (m.spare0 ?? 0) !== 0,
    words: m,
  };
}

export interface Load {
  pre: number;
  preWorst: number;
  limPre: number;
  post: number;
  postWorst: number;
  cost: number;
  costMax: number;
  limFrame: number;
  freePre?: number;
  freePost?: number;
  roomPre?: number;
  roomPost?: number;
  driveAvail?: number;
  driveOs?: number;
  driveMaxOs?: number;
  driveOver?: boolean;
  /** Blocks kept off for lack of room (main_held) and put out (main_out), a bit each:
   * account.ts ACCOUNT_BLOCKS. */
  keptOff?: number;
  putOut?: number;
  /** The warnings latched and their conditions as they stand, a bit each (WARNINGS). */
  warnLatched?: number;
  warnNow?: number;
}

export interface Dsp2 {
  link: string;
  ups: number;
  late: number;
  program?: string;
  cycles?: number;
  cyclesMost?: number;
  resultsLate?: number;
  framesDropped?: number;
  channels?: number;
  amp: string;
}

/** The table of addresses, read once a connection (the addresses do not move). */
export class Diag {
  private readonly p: Pedal;
  private tab: Record<string, number> | null = null;

  constructor(pedal: Pedal) {
    this.p = pedal;
  }

  /** main_dg_tab as {name: address}, or null if this firmware has none (not the main program). */
  async table(): Promise<Record<string, number> | null> {
    if (this.tab) return this.tab;
    const m = await this.p.meters();
    const addr = m.spare0 ?? 0;
    if (!addr) return null;
    const head = await this.p.peek(addr, 3);
    if (head[0] !== DIAG_MAGIC) return null;
    const words = await this.p.peek(addr, Math.min(head[2], DIAG_MAP.length));
    const tab: Record<string, number> = {};
    DIAG_MAP.forEach((name, i) => {
      if (i < words.length) tab[name] = words[i];
    });
    this.tab = tab;
    return tab;
  }

  private async at(name: string, n = 1) {
    const t = await this.table();
    if (!t || !(name in t)) return null;
    return this.p.peek(t[name], n);
  }

  /** `m`: the latest meter summary (METERS clears what it reads, so the session reads it
   * and passes it on rather than this reading it a second time). */
  async load(m: { cost: number; costMax: number } | null): Promise<Load | null> {
    const t = await this.table();
    if (!t) return null;
    const ld = await this.at("ld", 4);
    if (!ld) return null;
    const out: Load = {
      pre: ld[0],
      preWorst: ld[1],
      post: ld[2],
      postWorst: ld[3],
      limPre: t.lim_pre,
      cost: m?.cost ?? 0,
      costMax: m?.costMax ?? 0,
      limFrame: t.lim_frame,
    };
    if ("room" in t) {
      const room = await this.at("room", 4);
      if (room) {
        out.freePre = s32(room[0]);
        out.freePost = s32(room[1]);
        out.keptOff = room[2];
        out.roomPre = t.room_pre;
        out.roomPost = t.room_post;
      }
      out.driveAvail = (await this.at("drive_avail"))?.[0];
      if ("drive_over" in t) {
        out.driveOs = (await this.at("drive_os"))?.[0];
        out.driveMaxOs = (await this.at("drive_maxos"))?.[0];
        out.driveOver = !!(await this.at("drive_over"))?.[0];
      }
      if ("put_out" in t) out.putOut = (await this.at("put_out"))?.[0];
    }
    const warn = await this.at("page", 3);
    if (warn) {
      out.warnLatched = warn[1];
      out.warnNow = warn[2];
    }
    return out;
  }

  /** The warnings word as the pedal keeps it (all fifteen bits) and the conditions as they
   * stand: one PEEK. Null without the table. */
  async warnings(): Promise<{ latched: number; now: number } | null> {
    const w = await this.at("page", 3);
    return w ? { latched: w[1], now: w[2] } : null;
  }

  /** The deadline before the model and the frame, in cycles (constants of the build). */
  async limits(): Promise<{ limPre: number; limFrame: number } | null> {
    const t = await this.table();
    return t && t.lim_pre && t.lim_frame ? { limPre: t.lim_pre, limFrame: t.lim_frame } : null;
  }

  async dsp2(): Promise<Dsp2 | null> {
    const t = await this.table();
    if (!t) return null;
    const [state, ups, late] = [
      (await this.at("link_state"))![0],
      (await this.at("link_ups"))![0],
      (await this.at("link_late"))![0],
    ];
    const st = (await this.at("link_st", 16))!;
    const nam = (await this.at("nam", 7))!;
    const out: Dsp2 = {
      link: LINK_STATE[state] ?? String(state),
      ups,
      late,
      amp: AMP[nam[0]] ?? String(nam[0]),
    };
    if (state === 1) {
      const prog = st[1];
      const letter = prog >>> 24 >= 32 && prog >>> 24 < 127 ? String.fromCharCode(prog >>> 24) : "?";
      out.program = `${letter} ${(prog >> 16) & 255}.${(prog >> 8) & 255}.${prog & 255}`;
      out.cycles = st[2];
      out.cyclesMost = st[3];
      out.resultsLate = st[4];
      out.framesDropped = st[5];
      if (letter === "N") out.channels = st[13] >>> 28;
    }
    return out;
  }
}

export { f32 };
