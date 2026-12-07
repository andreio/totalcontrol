#!/usr/bin/env python3
"""The Python side of tests/amplifire/irprep.test.ts: runs amplifire-nam's tools/irprep.py on
the jobs it is given and prints what came out as JSON, for the test to compare with the
TypeScript port (src/amplifire/irprep.ts).

  python3 -B tests/amplifire/irprep_ref.py JOBS.json

JOBS.json: {"outdir": DIR, "jobs": [job, ...]}; a job is one of
  {"id", "kind": "read", "wav", "channel"}                    -> read_wav
  {"id", "kind": "prepare", "wav", "channel", "name", "options": {prepare's keywords}}
                                                              -> prepare, cab_record, write_cab, describe
  {"id", "kind": "format", "values": [[x, digits, plus], ...]} -> f"{x:.{digits}f}" / f"{x:+.{digits}f}"
Output: {"results": {id: {...} or {"error": message}}}. Floats that JSON cannot hold are
written as "__inf__", "__-inf__", "__nan__".

The tools directory: $AMPLIFIRE_NAM/tools (default ~/projects/amplifire-nam). Nothing is
written there: no bytecode (-B, and sys.dont_write_bytecode below).
"""
import json
import math
import os
import sys
import time
from pathlib import Path

sys.dont_write_bytecode = True
ROOT = Path(os.environ.get("AMPLIFIRE_NAM") or Path.home() / "projects/amplifire-nam")
sys.path.insert(0, str(ROOT / "tools"))
import irprep  # noqa: E402


def plain(v):
    """JSON-safe copy: non-finite floats as marker strings, tuples as lists."""
    if isinstance(v, float) and not math.isfinite(v):
        return "__nan__" if v != v else ("__inf__" if v > 0 else "__-inf__")
    if isinstance(v, dict):
        return {str(k): plain(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [plain(x) for x in v]
    return v


def message(e, path):
    s = str(e)
    prefix = f"{path}: "
    return s[len(prefix):] if s.startswith(prefix) else s


def run(job, outdir):
    kind = job["kind"]
    if kind == "format":
        return {"strings": [f"{float(x):+.{d}f}" if plus else f"{float(x):.{d}f}" for x, d, plus in job["values"]]}
    wav = job["wav"]
    try:
        x, fs, desc = irprep.read_wav(wav, job.get("channel", 0))
    except (OSError, ValueError, ZeroDivisionError) as e:
        return {"error": message(e, wav)}
    if kind == "read":
        return {"samples": x, "rate": fs, "description": desc}
    opts = job.get("options", {})
    t0 = time.perf_counter()
    try:
        cab, report = irprep.prepare(x, fs, job["name"], **opts)
    except ValueError as e:
        return {"error": str(e)}
    seconds = time.perf_counter() - t0
    path = Path(outdir) / f"{job['id']}.afcb"
    irprep.write_cab(path, cab)
    return {
        "report": [[step, text, numbers] for step, text, numbers in report],
        "name": cab.name,
        "gain": cab.gain,
        "flags": cab.flags,
        "taps": cab.taps,
        "record": irprep.cab_record(cab),
        "afcb": path.read_bytes().hex(),
        "describe": irprep.describe(cab),
        "seconds": seconds,
    }


def main():
    spec = json.loads(Path(sys.argv[1]).read_text())
    results = {job["id"]: plain(run(job, spec["outdir"])) for job in spec["jobs"]}
    json.dump({"results": results}, sys.stdout, allow_nan=False)
    return 0


if __name__ == "__main__":
    sys.exit(main())
