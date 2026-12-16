#!/usr/bin/env python3.11
# SPDX-License-Identifier: GPL-3.0-or-later
"""The fixture of tests/amplifire/namDelay.test.ts: what the investigation's prototypes say about
a few of the owner's captures, written to nam_delay_ref.json next to this file.

    python3.11 -B tests/amplifire/nam_delay_ref.py          (from the app's root)

The prototypes are amplifire-nam-15-nam's build/work/silence/*.py (SILENCE, default
~/projects/amplifire-nam-15-nam/build/work/silence), the captures that tree's build/nams (NAMS);
neither is copied here. For each capture and model size:

  measure   nam_delay.py's delay(): built-in delay, half of the peak, peak (samples)
  refit     align.py's fit_heads() and test_heads() run on the editor's own synthetic signals
            (src/amplifire/namRefit.ts fitSignals() and testSignals(), written out by node): the
            worst error for D = 0 .. 8 (dB), the D chosen at -40 dB, and that head
  take      the error of that head on the owner's playing the fit never saw (align.py's test
            part of the take, three levels): what the editor's choice gives on real guitar
  proto     what the prototype chose itself (align.py's own fit, with the take; -40 dB on its
            test signals, nam_delay.py --realign's rule) and its error
"""
import json
import os
import subprocess
import sys
from pathlib import Path

os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
import numpy as np  # noqa: E402

HERE = Path(__file__).resolve().parent
APP = HERE.parents[1]
SILENCE = Path(os.environ.get("SILENCE") or Path.home() / "projects/amplifire-nam-15-nam/build/work/silence")
NAMS = Path(os.environ.get("NAMS") or SILENCE.parents[2] / "build/nams")
sys.path.insert(0, str(SILENCE))
import align  # noqa: E402
import nam_delay  # noqa: E402
import namref  # noqa: E402

DMAX, LIMIT = 8, -40.0
CAPTURES = [  # (file under NAMS, sizes)
    ("Mesa Boogie Mark IIC+/sandman.nam", (8, 3)),
    ("VX TB30 BR Edge0 BAL2 CAB FREE.nam", (8,)),
    ("Fender Twin Reverb '67 (S.R.V)/BF_TWIN_67_SRV_Duellist_Stock_X.nam", (8,)),
    ("Fender '65 Twin Reverb Reissue _ 2x12 Combo/Fender 65' Twin Reverb_2x12_CLEAN_SM57.nam", (8,)),
    ("Marshall AFD100/AFD100 ( Appetite Tone ).nam", (8, 3)),
    ("Marshall AFD100/AFD100 ( Use Your Illusion ).nam", (8,)),
]

DUMP = """
import { fitSignals, testSignals } from %s;
import { writeFileSync } from "node:fs";
const all = [...fitSignals(), ...testSignals().map((x) => x.signal)];
writeFileSync(%s, JSON.stringify(all.map((x) => x.length)));
const flat = new Float64Array(all.reduce((n, x) => n + x.length, 0));
let at = 0;
for (const x of all) { flat.set(x, at); at += x.length; }
writeFileSync(%s, Buffer.from(flat.buffer));
"""


def editor_signals(tmp):
    lens, data = tmp / "lens.json", tmp / "signals.f64"
    src = (APP / "src/amplifire/namRefit.ts").as_uri()
    subprocess.run(["node", "--input-type=module", "-e", DUMP % (json.dumps(src), json.dumps(str(lens)), json.dumps(str(data)))],
                   check=True)
    n = json.loads(lens.read_text())
    flat = np.fromfile(data, "<f8")
    sigs, at = [], 0
    for k in n:
        sigs.append(flat[at:at + k])
        at += k
    return sigs[:-6], {f"test {i}": s for i, s in enumerate(sigs[-6:])}


def db(x):
    return float(10 * np.log10(max(x, 1e-30)))


def choose(worst):
    return max(i for i in range(len(worst)) if all(db(v) <= LIMIT for v in worst[:i + 1]))


def main():
    tmp = Path(os.environ.get("TMPDIR", "/tmp")) / "nam_delay_ref"
    tmp.mkdir(exist_ok=True)
    fit, test = editor_signals(tmp)
    pfit, ptest = align.signals()
    take = {k: v for k, v in ptest.items() if k.startswith("take")}
    out = []
    for rel, sizes in CAPTURES:
        path = NAMS / rel
        for c in sizes:
            m = namref.load(path, c)
            d = nam_delay.delay(m)
            heads = align.fit_heads(m, fit, DMAX)
            res = align.test_heads(m, heads, test)
            worst = [max(r["esr"][k] for r in res.values()) for k in range(DMAX + 1)]
            shift = choose(worst)
            # test_heads() moves the reference by each head's index: the chosen one is the last
            tk = align.test_heads(m, heads[:shift + 1], take)
            take_db = db(max(r["esr"][shift] for r in tk.values()))
            ph = align.fit_heads(m, pfit, DMAX)
            pr = align.test_heads(m, ph, ptest)
            pw = [max(r["esr"][k] for r in pr.values()) for k in range(DMAX + 1)]
            pd = choose(pw)
            hw, hb = heads[shift]
            row = {"file": rel, "channels": c, "name": namref.short(path),
                   "measure": {"delay": int(d["excess"]), "arrival": int(d["half"]), "peak": int(d["peak"])},
                   "refit": {"shift": shift, "error_db": [round(db(v), 3) for v in worst],
                             "head": [float(f"{v:.9g}") for v in hw.reshape(-1)], "bias": float(f"{hb:.9g}")},
                   "take_db": round(take_db, 2),
                   "proto": {"shift": pd, "error_db": round(db(pw[pd]), 2)}}
            print(f"{row['name'][:44]:44s} {c}: delay {d['excess']} arrival {d['half']} peak {d['peak']}; editor's "
                  f"signals: D={shift} {db(worst[shift]):.1f} dB (take {take_db:.1f}); prototype: D={pd} {db(pw[pd]):.1f} dB",
                  flush=True)
            out.append(row)
    (HERE / "nam_delay_ref.json").write_text(json.dumps({"dmax": DMAX, "limit_db": LIMIT, "captures": out}, indent=1) + "\n")


if __name__ == "__main__":
    main()
