"""Build source downloads for the standalone editor, never from a working-tree archive."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


SITE = Path(__file__).resolve().parents[1]
FW = Path(os.environ.get("AMPLIFIRE_NAM", SITE.parent / "amplifire-nam")).resolve()
TEMPLATES = SITE / "scripts/sources"
# Pin the same inputs as cut_image.sh. Never guess from the newest development build.
CUTS = {"1.4.0": ("v1_4_0_rc11", "build/live14/rc11.json"),
        "1.4.1": ("v1_4_1r", "pedal/validation/fx-1.4.0/cal-v1_4_1-r.json"),
        "1.5.0": ("v1_5_0", "pedal/validation/fx-1.5/cal-v1_5_0-r2.json"),
        "1.5.1": ("v1_5_1b", "pedal/validation/fx-1.5/cal-v1_5_1.json")}


def text(root, relative):
    path = root / relative
    if not path.resolve().is_relative_to(root) or path.is_symlink() or not path.is_file():
        raise ValueError(f"Missing or unsafe source input: {relative}")
    return path.read_bytes()


def encoded(obj):
    return (json.dumps(obj, indent=2, ensure_ascii=False) + "\n").encode()


def write_zip(path, entries):
    with ZipFile(path, "w") as archive:
        for name, content in sorted(entries.items()):
            if Path(name).is_absolute() or ".." in Path(name).parts or "\\" in name:
                raise ValueError(f"Unsafe member name: {name}")
            if re.search(r"/(?:Users|home|private/var)/|[A-Za-z]:\\Users\\|\x00", content.decode("utf-8")):
                raise ValueError(f"Local path or binary in {name}; review before offering source")
            # Fixed dates and file permissions; no platform-specific ZIP metadata.
            info = ZipInfo(f"{path.stem}/{name}")
            info.external_attr = 0o100644 << 16
            archive.writestr(info, content, compress_type=ZIP_DEFLATED)


def calibration(path):
    data = json.loads(text(FW, path))
    # Keep timing inputs and hash-bound adjustments, not recording or operator metadata.
    for key in ("rows_runs", "kinds_runs", "rest_aside_log", "validation_sources", "loop_retest"):
        data.pop(key, None)
    for entry in [*data.get("main_carry", []), *data.get("block_carry", []), *data.get("rest_aside", {}).values()]:
        entry["by"] = "NAMplifire"
        entry["reason"] = "Release timing adjustment"
    data["clips"] = {key: {"excerpt": bool(clip.get("excerpt"))} for key, clip in data.get("clips", {}).items()}
    return encoded(data)


def firmware(cut, cal, release):
    files = {
        "rebuild.py": text(TEMPLATES, "rebuild.py"),
        "calibration.json": calibration(cal),
        "circuit.asm": text(cut, "build/plexi/live.asm"),
        # the built-in model (1.5.0: from the public example model, not out of a packed image)
        "A2.nam": text(FW, "build/ext/NeuralAmpModelerCore/example_models/A2.nam"),
        "CREDITS.json": encoded(release["credits"]),
        "SHA256SUMS": "".join(f"{f['sha256']}  {f['name']}\n" for f in release["files"]).encode(),
        "README.txt": text(TEMPLATES, "firmware.txt"),
    }
    for glob in ("schema/*.toml", "schema/blocks/*.toml", "src/dsp1/*.asm", "src/dsp2/*.asm", "src/boot/*.asm"):
        for path in cut.glob(glob):
            name = path.relative_to(cut).as_posix()
            files[name] = text(cut, name)
    for module in ("mkdsp1 mkcal mkdsp2 mkcombo mkldr gen_params variant pmi sharc visa roomlay "
                   "nam_model nam_sim plexi ab763 ac30 amp_controls amp_simd ldrpack").split():
        name = f"tools/{module}.py"
        files[name] = text(cut, name)
    # The optional VISA benchmark has two workstation-specific path defaults.
    files["tools/visa.py"] = re.sub(rb'Path\("/Users/[^"]+/amplifire-nam/', b'Path("', files["tools/visa.py"])
    for module in ("sasm", "ssim", "nam_pack"):
        name = f"build/ext/hx-stomp-nam/tools/sharc/{module}.py"
        files[name] = text(cut, name)
    for source in ("ref/common/fxlib_omega.c", "ref/fx_drv_klon/fx_drv_klon_ref.c"):
        notice, end, _ = text(FW, source).partition(b"*/")
        if not end or b"Copyright" not in notice:
            raise ValueError(f"Check licence header in {source}")
        files[f"LICENSES/{Path(source).stem}.txt"] = notice + end + b"\n"
    for path in ("guitarix-files/trunk/COPYING", "faustlibraries/licenses/stk-4.3.0.md", "pirat/LICENSE.txt",
                 "chowdsp_wdf/LICENSE", "SharpSoundPlugins/license.txt", "NoiseInvaderVST/License.txt"):
        files[f"LICENSES/{path}"] = text(FW, f"build/ext/{path}")
    return files


def editor(release):
    package = json.loads(text(SITE, "package.json"))
    lock = json.loads(text(SITE, "package-lock.json"))
    if any("resolved" in dep and not dep["resolved"].startswith("https://registry.npmjs.org/")
           for dep in lock["packages"].values()):
        raise ValueError("Editor lockfile contains a non-public dependency URL")
    package["scripts"] = {"build": "tsc -p tsconfig.app.json && vite build", "dev": "vite"}
    files = {
        "package.json": encoded(package),
        "package-lock.json": encoded(lock),
        "README.txt": text(TEMPLATES, "editor.txt"),
        "vite.config.ts": text(TEMPLATES, "vite.config.ts"),
        # Only cn is shared. Do not export the controller's MIDI and preset implementation.
        "src/lib/utils.ts": b'export { cn } from "./cn.ts";\n',
    }
    for name in ("src/lib/cn.ts", "src/vite-env.d.ts", "src/namplifire/editor/index.html", "src/index.css",
                 "src/namplifire/main.tsx", "src/namplifire/editor.css", "tsconfig.app.json",
                 "tailwind.config.js", "postcss.config.js"):
        files[name] = text(SITE, name)
    for path in ("react/LICENSE", "react-dom/LICENSE", "cmdk/LICENSE.md", "lucide-react/LICENSE",
                 "clsx/license", "tailwind-merge/LICENSE.md", "class-variance-authority/LICENSE"):
        files[f"LICENSES/{path}"] = text(SITE, f"node_modules/{path}")
    for name in sorted(set(release["modules"])):
        if name.startswith("src/namplifire/") or name in files:
            continue
        if not name.startswith(("src/amplifire/", "src/editor/amplifire/", "src/components/ui/")):
            raise ValueError(f"Review new shared code before exporting: {name}")
        if Path(name).suffix not in {".ts", ".tsx", ".css", ".json"}:
            raise ValueError(f"Unexpected editor module: {name}")
        files[name] = text(SITE, name)
    if "src/amplifire/namModel.ts" not in files or "src/editor/amplifire/amplifirePane.tsx" not in files:
        raise ValueError("Incomplete editor module graph")
    return files


def check_credit_locations(credits, fw_files, editor_files):
    for credit in credits:
        if not (credit["licence"] or "").startswith("GPL-"):
            continue
        locations = credit.get("trace", {}).get("locations")
        if not locations:
            raise ValueError(f"Missing release evidence for {credit['project']}: {credit['block']}")
        for location, marker in locations.items():
            name, line = location.rsplit(":", 1)
            files = editor_files if name.startswith("src/amplifire/") else fw_files
            lines = files[name].decode().splitlines() if name in files else []
            if not marker or not 1 <= int(line) <= len(lines) or marker not in lines[int(line) - 1]:
                raise ValueError(f"Recheck {credit['project']}: expected {marker} at {location}")


def main(out, release):
    version = release["version"]
    if version not in CUTS:
        sys.exit(f"No reviewed firmware cut and calibration for {version}; update CUTS")
    key, cal = CUTS[version]
    cut = FW / "build" / f"img-{key}"
    public = SITE / "public-namplifire/firmware"
    prefix = f"namplifire-{version}"
    names = {f"{prefix}-{part}.ldr" for part in ("dsp1-400", "dsp1-425", "dsp2", "dsp2-425")}
    if {f["name"] for f in release["files"]} != names:
        sys.exit("Incomplete or mismatched release manifest")
    for item in release["files"]:
        if hashlib.sha256(text(public, item["name"])).hexdigest() != item["sha256"]:
            sys.exit(f"Unexpected firmware bytes: {item['name']}")
    common = {
        "LICENSES/GPL-3.0.txt": text(cut, "build/ext/hx-stomp-nam/LICENSE"),
        "LICENSES/hx-stomp-nam-NOTICE": text(cut, "build/ext/hx-stomp-nam/NOTICE"),
        "LICENSES/NeuralAmpModeler-MIT.txt": release["mit"].encode(),
    }
    fw_zip = out / f"{prefix}-firmware-source.zip"
    editor_zip = out / f"{prefix}-editor-source.zip"
    editor_files = editor(release)
    fw_files = firmware(cut, cal, release)
    check_credit_locations(release["credits"], fw_files, editor_files)
    write_zip(editor_zip, {**common, **editor_files})
    write_zip(fw_zip, {**common, **fw_files})
    with tempfile.TemporaryDirectory() as tmp:
        with ZipFile(fw_zip) as archive:
            archive.extractall(tmp)
        subprocess.run([sys.executable, "rebuild.py", str(public / f"{prefix}-dsp2.ldr")],
                       cwd=Path(tmp) / fw_zip.stem, check=True, stdout=subprocess.DEVNULL)
    print(f"Verified {version} firmware from ZIP: both DSPs at both clocks match the release manifest")
    (out / "SHA256SUMS").write_text("".join(
        f"{hashlib.sha256(path.read_bytes()).hexdigest()}  {path.name}\n" for path in (fw_zip, editor_zip)))


if __name__ == "__main__":
    main(Path(sys.argv[1]), json.load(sys.stdin))
