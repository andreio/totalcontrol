"""Rebuild both DSP1 variants and DSP2 from the root of the firmware source ZIP."""
import hashlib
from pathlib import Path
import subprocess
import sys


def main():
    if len(sys.argv) != 2:
        sys.exit("Usage: python3 rebuild.py /path/to/namplifire-<version>-dsp2.ldr")
    donor = Path(sys.argv[1]).resolve()
    expected = {name: sha for sha, name in (line.split() for line in Path("SHA256SUMS").read_text().splitlines())}
    dsp2 = next(name for name in expected if name.endswith("-dsp2.ldr"))
    if hashlib.sha256(donor.read_bytes()).hexdigest() != expected[dsp2]:
        sys.exit(f"Expected {dsp2} from this release as the boot kernel and model input")
    # mkdsp1 reads only the 0x600-byte boot kernel at this fixed build path.
    kernel = Path("stock/dsp-6.2.0_sys-3.4.1/AtomicAmp_AF6.ldr")
    kernel.parent.mkdir(parents=True, exist_ok=True)
    if not kernel.exists():
        kernel.write_bytes(donor.read_bytes()[:0x600])
    Path("build").mkdir(exist_ok=True)
    for name, digest in expected.items():
        if name == dsp2:
            command = ["tools/mkcombo.py", "--circuit", "circuit.asm", "--model-image", str(donor)]
        else:
            mhz = name.removesuffix(".ldr").split("-")[-1]
            command = ["tools/mkdsp1.py", "--release", "--mhz", mhz, "--cal", "calibration.json"]
        output = Path("build") / name
        if donor == output.resolve():
            sys.exit("Keep the original DSP2 file outside the build directory")
        subprocess.run([sys.executable, *command, "-o", str(output)], check=True)
        if hashlib.sha256(output.read_bytes()).hexdigest() != digest:
            sys.exit(f"{output} differs from the published build")
        print(f"{name}: SHA-256 OK", flush=True)


if __name__ == "__main__":
    main()
