#!/usr/bin/env python3
"""The Python side of tests/amplifire/roomprep.test.ts: runs amplifire-nam's tools/mkrevir.py
--room (the frozen delivery of 2026-12-05, build/img-room/tools) on the files it is given and
prints what came out as JSON, for the test to compare with the TypeScript port
(src/amplifire/roomprep.ts).

  python3 -B tests/amplifire/roomprep_ref.py JOBS.json

JOBS.json: {"jobs": [{"id", "file", "name"}, ...]}. For each: mkrevir.responses(file, roomlay.TAPS,
FADE, 0.0, multiple=1) and room_file(left, right, info, name), as `mkrevir.py --room --ir FILE
-o OUT.rir --name NAME` does; and the two sides' summary words of room_summary.py (next to this,
the function for mkrevir.py). A job with "file": null is the synthetic room. Output: {"results":
{id: {"info", "words": the .rir file's 32-bit words, "summary": [left's, right's]} or {"error":
message}}}.

The tools directory: $AMPLIFIRE_ROOM (default ~/projects/amplifire-nam/build/img-room/tools).
Nothing is written there: no bytecode (-B, and sys.dont_write_bytecode below).
"""
import json
import os
import struct
import sys
from pathlib import Path

sys.dont_write_bytecode = True
TOOLS = Path(os.environ.get("AMPLIFIRE_ROOM") or Path.home() / "projects/amplifire-nam/build/img-room/tools")
sys.path.insert(0, str(TOOLS))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import mkrevir  # noqa: E402
import roomlay  # noqa: E402
import room_summary  # noqa: E402


def message(e, path):
    s = str(e)
    prefix = f"{path}: "
    return s[len(prefix):] if s.startswith(prefix) else s


def run(job):
    path = job["file"]
    try:
        left, right, info = mkrevir.responses(path, roomlay.TAPS, mkrevir.FADE, 0.0, multiple=1)
        data = mkrevir.room_file(left, right, info, job["name"])
    except (OSError, ValueError, ZeroDivisionError) as e:
        return {"error": message(e, path)}
    summary = room_summary.summary_words(left, right, info)
    info = dict(info)
    info["pair"] = mkrevir.pair_id(info)
    return {"info": info, "words": list(struct.unpack(f"<{len(data) // 4}I", data)), "summary": [list(w) for w in summary]}


def main():
    spec = json.loads(Path(sys.argv[1]).read_text())
    out = {"results": {job["id"]: run(job) for job in spec["jobs"]}}
    sys.stdout.write(json.dumps(out))


if __name__ == "__main__":
    main()
