#!/usr/bin/env python3
"""The AmpliFIRE's firmware in the simulator, for tests/amplifire/sim.test.ts: amplifire-nam's
control-plane test program (src/dsp1/ctltest.asm on tests/simboard.py, with the model of the
front-panel PIC in front of it: tests/simctl.py Rig) served as a transport on stdin/stdout.

    python3 -B sim_bridge.py OUT_DIR

AMPLIFIRE_NAM: the amplifire-nam checkout (default ~/projects/amplifire-nam). Nothing is
written there: the generated sources and schema.json go to OUT_DIR (run Python with -B).
The program runs the tests' own schema (amplifire-nam tests/ctl_schema), not the pedal's.

The first line out is "ready <path of the schema.json it runs> <frames>", or "skip <why>"
when the simulator is not there. Then one line in, one line out:

    W <hex>         a USB report to the PIC                             -> ok <frames>
    R <ms>          the next report from the PIC, waiting at most ms of SIMULATED time
                                                                        -> <hex> <frames> | - <frames>
    T                                                                   -> <frames>
    S <ms>          simulated time passes                               -> ok <frames>
    PC <n>          MIDI program change n reaches the pedal; run until it is quiet
    CC <c> <v>      MIDI controller c = v; the same
    LOSE            the next report from the host never reaches the DSP (lost in the PIC)
    DAMAGE          the next reply from the DSP has two bytes changed so that its 8-bit sum
                    holds: the PIC passes it on, only the CRC tells
    SYM <label>     a label's address in DSP 1's data memory              -> <address> <frames>
    Q               quit

<frames>: the simulated time, in 48 kHz frames since the start (frames / 48 = milliseconds).
Anything that goes wrong: "error <what>" and the bridge ends.
"""
import math
import os
import sys
import traceback
from pathlib import Path

FS = 48000
proto_out = sys.stdout
sys.stdout = sys.stderr  # what the simulator's modules might print stays off the protocol


def say(line):
    proto_out.write(line + "\n")
    proto_out.flush()


def main():
    if len(sys.argv) != 2:
        say("error usage: sim_bridge.py OUT_DIR")
        return 2
    out = Path(sys.argv[1])
    root = Path(os.environ.get("AMPLIFIRE_NAM") or Path.home() / "projects/amplifire-nam")
    for need, why in ((root / "tests/simctl.py", "no amplifire-nam checkout (set AMPLIFIRE_NAM)"),
                      (root / "build/ext/hx-stomp-nam/tools/sharc/sasm.py",
                       "no SHARC simulator in amplifire-nam (tools/get_sasm.sh fetches it)"),
                      (root / "build/ext/hx-stomp-nam/tools/sharc/ssim.py",
                       "no SHARC simulator in amplifire-nam (tools/get_sasm.sh fetches it)")):
        if not need.exists():
            say(f"skip {why}: {need} is missing")
            return 0
    sys.path.insert(0, str(root / "tools"))
    sys.path.insert(0, str(root / "tests"))
    import simctl

    rig = simctl.Rig(connect=False, out=out, keep_audio=False)
    b, pic = rig.b, rig.pic

    def frames():
        return len(b.out_frames)

    def drop(start):
        """The frames' samples are not kept (only their count: the clock)."""
        n = len(b.out_frames) - start
        if n > 0:
            b.out_frames[start:] = [()] * n
            b.in_frames[start:] = [()] * n

    def run(n):
        start = frames()
        pic.run(n)
        drop(start)

    def read(ms):
        """As simboard.PicUsb.read, in frames: look, let a frame pass, look again."""
        start = frames()
        left = max(0, math.ceil(ms * FS / 1000 - 1e-6))
        r = pic.report()
        while r is None and left > 0:
            pic.run(1)
            left -= 1
            r = pic.report()
        drop(start)
        return r

    def lose_next():
        def mangle(frame):
            pic.mangle_out = None
            return b""
        pic.mangle_out = mangle

    def damage_next():
        """tests/test_ctl_proto.py ReplyFault("body"): status + 1, the next byte - 1."""
        st = {"pos": 0, "n": 0, "on": False}

        def mangle(byte):
            if not st["on"]:
                if byte != 0xCE:
                    return byte
                st["on"] = True
            st["pos"] += 1
            pos = st["pos"]
            if pos == 2:
                st["n"] = byte
            if pos >= 2 and pos == st["n"] + 3:
                pic.mangle_in = None        # the frame's last byte (its sum): done
            if pos == 5:
                return (byte + 1) & 0xFF
            if pos == 6:
                return (byte - 1) & 0xFF
            return byte
        pic.mangle_in = mangle

    say(f"ready {out / 'schema.json'} {frames()}")
    for line in sys.stdin:
        cmd, *args = line.split()
        if cmd == "W":
            pic.usb_out(bytes.fromhex(args[0]))
            say(f"ok {frames()}")
        elif cmd == "R":
            r = read(float(args[0]))
            say(f"{bytes(r).hex() if r is not None else '-'} {frames()}")
        elif cmd == "T":
            say(f"{frames()}")
        elif cmd == "S":
            run(max(0, math.ceil(float(args[0]) * FS / 1000 - 1e-6)))
            say(f"ok {frames()}")
        elif cmd == "PC":
            pic.midi_pc(int(args[0]))
            rig.settle()
            say(f"ok {frames()}")
        elif cmd == "CC":
            pic.midi_cc(int(args[0]), int(args[1]))
            rig.settle()
            say(f"ok {frames()}")
        elif cmd == "LOSE":
            lose_next()
            say(f"ok {frames()}")
        elif cmd == "DAMAGE":
            damage_next()
            say(f"ok {frames()}")
        elif cmd == "SYM":
            say(f"{rig.sym(args[0])} {frames()}")
        elif cmd == "Q":
            say(f"ok {frames()}")
            return 0
        else:
            say(f"error unknown command {cmd!r}")
            return 2
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:      # noqa: BLE001 - whatever it is, the test says it
        traceback.print_exc()
        say(f"error {type(e).__name__}: {e}".replace("\n", " "))
        sys.exit(1)
