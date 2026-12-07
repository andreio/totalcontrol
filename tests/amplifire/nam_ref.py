#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""The reference for tests/amplifire/namModel.test.ts: what amplifire-nam's tools/nam_model.py
makes of .nam files, as JSON on stdout.

    python3 -B tests/amplifire/nam_ref.py [--in-dbu X]... [--describe WORDS.json] FILE...
    python3 -B tests/amplifire/nam_ref.py --check

For each FILE (run from its directory with its bare name, so the name is what nam_model.py
prints): json_error (the file is not JSON), or what() (text, found) or what_error (repr of
what it raised); for each A2-Full / A2-Lite model in it, load() (name, channels, weight count, or
load_namerror / load_error) and, for the pedal's input level and every --in-dbu, model_words(),
gains() and describe() of those words (or namerror / error); and main()'s stdout for that file
(main_error: repr of what stopped it, or null). --describe: describe() of each word list in a
JSON file. Floats are the hex of their 64 bits, so that nothing is lost on the way.

AMPLIFIRE_NAM: the amplifire-nam checkout (default ~/projects/amplifire-nam). Exit status 3,
and why on stderr, when its tools/nam_model.py cannot be imported; --check only does that.
"""
import contextlib
import io
import json
import os
import struct
import sys
from pathlib import Path


def hexf(x):
    return None if x is None else struct.pack(">d", x).hex()


def described(nm, words):
    try:
        d = nm.describe(words)
    except nm.NamError as e:
        return {"namerror": str(e)}
    except Exception as e:  # noqa: BLE001 - what it raises is the point
        return {"error": repr(e)}
    return {"channels": d["channels"], "words": d["words"], "gain_in": hexf(d["gain_in"]),
            "gain_out": hexf(d["gain_out"]), "name": d["name"],
            "input_level_dbu": hexf(d["input_level_dbu"]), "loudness": hexf(d["loudness"])}


def one(nm, name, in_dbus):
    r = {"name": name}
    try:
        d = json.loads(Path(name).read_text())
    except (OSError, ValueError) as e:
        r["json_error"] = str(e)
        d = None
    found = {}
    if d is not None:
        try:
            text, found = nm.what(d)
            r["what"] = {"text": text, "found": [int(k) for k in found]}
        except Exception as e:  # noqa: BLE001
            r["what_error"] = repr(e)
    models = {}
    for c in (nm.FULL, nm.LITE):
        if c not in found:
            continue
        mr = {}
        models[str(c)] = mr
        try:
            m = nm.load(name, c)
        except nm.NamError as e:
            mr["load_namerror"] = str(e)
            continue
        except Exception as e:  # noqa: BLE001
            mr["load_error"] = repr(e)
            continue
        mr.update(name=m.name, channels=m.channels, weights=len(m.weights), words=[])
        for dbu in [nm.PEDAL_IN_DBU] + in_dbus:
            w = {"in_dbu": hexf(dbu)}
            mr["words"].append(w)
            try:
                words = nm.model_words(m, in_dbu=dbu)
            except nm.NamError as e:
                w["namerror"] = str(e)
                continue
            except Exception as e:  # noqa: BLE001
                w["error"] = repr(e)
                continue
            gin, gout = m.gains(dbu)
            w.update(words=words, gains=[hexf(gin), hexf(gout)], describe=described(nm, words))
    r["models"] = models
    out, argv = io.StringIO(), sys.argv
    sys.argv = ["nam_model.py", name]
    try:
        with contextlib.redirect_stdout(out):
            nm.main()
        r["main_error"] = None
    except Exception as e:  # noqa: BLE001
        r["main_error"] = repr(e)
    finally:
        sys.argv = argv
    r["main"] = out.getvalue()
    return r


def main():
    root = Path(os.environ.get("AMPLIFIRE_NAM") or Path.home() / "projects" / "amplifire-nam")
    sys.path.insert(0, str(root / "tools"))
    try:
        import nam_model as nm
    except Exception as e:  # noqa: BLE001
        print(f"cannot import nam_model from {root / 'tools'}: {e!r}", file=sys.stderr)
        sys.exit(3)
    args, in_dbus, describe, files = sys.argv[1:], [], None, []
    while args:
        a = args.pop(0)
        if a == "--check":
            return
        if a == "--in-dbu":
            in_dbus.append(float(args.pop(0)))
        elif a == "--describe":
            describe = args.pop(0)
        else:
            files.append(a)
    result = {"files": [], "describe": []}
    cwd = os.getcwd()
    for f in files:
        p = Path(f).resolve()
        os.chdir(p.parent)
        try:
            result["files"].append(one(nm, p.name, in_dbus))
        finally:
            os.chdir(cwd)
    if describe:
        result["describe"] = [described(nm, w) for w in json.loads(Path(describe).read_text())]
    json.dump(result, sys.stdout)


if __name__ == "__main__":
    main()
