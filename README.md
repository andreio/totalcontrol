# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

## NAMplifire engineering

Every user-visible NAMplifire firmware or editor change must update
[`src/amplifire/changelog.ts`](src/amplifire/changelog.ts), which supplies the landing page’s changelog,
in the same work. Follow the firmware repository's
[engineering checklist](../amplifire-nam/docs/firmware.md#editor-changelog-and-releases)
for release status, schema sync and editor builds.

About shows one audio credits table. The firmware ZIP’s `CREDITS.json` retains
the full [credits list](src/amplifire/credits.ts), including tools and comparisons.
Describe the specific mode, processing step or comparison for each source. Check the
release assembly and the corresponding `ref/<block>/SOURCES` and tests before assigning
a whole effect to a project that supplied only a shared routine or test reference.
Each GPL entry needs a `trace` mapping ZIP paths and line numbers to source
markers. The release build rejects stale locations; the check does not decide copyright
scope. Use `licence: null` for study or comparisons without established code reuse.
Do not remove source notices on the strength of a comparison test.

The standalone NAMplifire build has two static entry points: `/` is the public
landing page and `/editor/` opens the existing editor. From the editor repository root:

| Command | Purpose |
| --- | --- |
| `npx vite --config vite.namplifire.config.ts` | Run both pages during development. |
| `npm run build:namplifire` | Build the site without source downloads. |
| `npm run release:namplifire` | Build the site with [firmware and editor source ZIPs](#source-downloads-for-a-standalone-release) and checksums. |

Both builds replace `dist-namplifire/`, so run the release command last. Serve
the entire directory; no SPA rewrite is needed. `NAMPLIFIRE_BASE=/namplifire/`
builds both pages for a subdirectory.

The landing page uses its own CSS and a small feature-tour script. It does not
load the editor or connect to a pedal. Its screenshots show demo sessions;
update `public-namplifire/images/landing/` when the product visuals change.

In **Library → Amps → Add an amp model**, selecting a `.nam` file runs a silent,
local **Capture response** check on the selected A2-Full or A2-Lite capture
(`src/amplifire/namLatency.ts`): clicks at 48 kHz through the model alone, less its
output at rest. **Delay** is the capture's built-in delay: its response to a small
click against the minimum-phase response with the same magnitude spectrum, the lag
where the two agree best, so the wait its tone does not need. **Arrival** is the
first sample at half the peak for a click at a guitar's level (0.03); the low wobble
many captures have before their sound does not reach it. Up to 48 samples (1 ms)
the dialog likens the delay to a microphone's distance from the speaker; past 96
samples (2 ms) it warns that the capture was trained on recordings that were not
lined up. Both times start at the click and describe the capture alone, not the
whole pedal's latency.

**Shorten the delay** (off until turned on; the choice is kept in the browser)
re-fits the model's last, linear step so that it answers a few samples sooner
(`src/amplifire/namRefit.ts`), in a worker, in about two seconds for an A2-Full
model: the largest shift whose error on synthetic test notes the fit did not see
stays 40 dB down, or none. The model's output at rest is kept, and the pedal runs
the same weights in the same places. A shortened model carries its shift in bits
2 to 5 of its word 10 (the firmware reads bit 0 only); the library and the amp view
show it as shortened.

### Source downloads for a standalone release

After preparing the inputs in steps 1 and 2 below, build and verify the release locally:

```sh
npm run release:namplifire
(cd dist-namplifire/sources && shasum -a 256 -c SHA256SUMS)
```

This does not deploy anything. The release build still writes `sources/`, but the
site and editor do not link to it. Verify source access before distributing binaries.

1. Sync the schema and copy the matching firmware delivery first. Use Node 24, npm
   and Python 3.11 (`PYTHON` overrides `python3`). `AMPLIFIRE_NAM` defaults to the
   sibling firmware checkout.
2. For each release, pin its frozen cut name and actual calibration input in
   `CUTS` in `scripts/namplifire_sources.py`. Keep the frozen `build/img-<cut>/`
   tree including the circuit overlay and SHARC tools, the calibration, and the
   licence sources in `ref/` and `build/ext/`. Never substitute a working-tree
   snapshot or publish the internal cut tarball.
3. The export verifies the delivery hashes and rebuilds both DSP1 clocks and DSP2
   from the extracted source. It uses the matching DSP2 loader only as an external
   boot kernel and model input. No loader, recording, private repository history
   or controller implementation belongs in the ZIPs. Test the editor ZIP separately
   in a clean folder with `npm ci` and `npm run build`.
4. Review the ZIP contents, licences and redistribution permissions before hosting.
   This build is not legal clearance: resolve the DSP1 GPL compatibility question
   and the rights to the Atomic images and boot kernel separately. Keep released
   downloads available alongside their corresponding binaries.

To preview the circuit panels, open `/editor/` → **Open demo** → **Amp** after
syncing a schema with `nam.engine`. Choose Plexi 50, Super 40 or AC30 TB, then
click an input jack to change channels. The heads need no NAM slot. Input trim
and output level are shared with NAM; Cabinet IR edits the separate Cab block.
Choosing a stored model in the Amps library returns to NAM. Schemas without
`nam.engine` retain the original capture editor.

In **Presets**, enable **Show empty slots** and select an empty row to keep
the live sound and unsaved edits. Use **Save** in the editor to name and
store it there. Until then, the pedal itself stays on its previous slot;
its physical SAVE button still targets that slot.

In both editors, each sound block has a hardware panel. Change the model
to see its controls and finish. The panel switch and the header switch
control the same setting; **Held** means the block is enabled but the DSP
cannot run it. Drag a knob or the wah treadle, hold Shift for fine changes,
double-click to reset, or click the readout to type. Drive's **Output**
is a separate trim after the model's own level. The dynamics meters show
the pedal input, not gain reduction; Output shows left and right peaks.

In **Delay** or **Reverb**, **Block presets** applies editable rack-style
settings and enables that block without storing the preset. Tempo, trails,
quality choices and other blocks stay unchanged. The current name follows
the parameter values; use Save to keep the result. Circular and Pan need
the 1.4 multi-tap patterns and are omitted on older pedals. Circular's
Diffusion softens the feedback only; set it to zero for clean repeats.

In 1.4, **Doubler > MicroPitch** gives each voice its own pitch and delay.
**Classic ±9** starts sharp on the left and flat on the right. Mix reaches
100% wet. **Expression > Picking dynamics** maps clean input strength to two
controls. Swap Soft and Hard to reverse a route. The meter shows the current
response; the preset keeps the underlying knob values, not the meter reading.

## Vite setup

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react/README.md) uses [Babel](https://babeljs.io/) for Fast Refresh
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react-swc) uses [SWC](https://swc.rs/) for Fast Refresh

## Expanding the ESLint configuration

If you are developing a production application, we recommend updating the configuration to enable type aware lint rules:

- Configure the top-level `parserOptions` property like this:

```js
export default tseslint.config({
  languageOptions: {
    // other options...
    parserOptions: {
      project: ['./tsconfig.node.json', './tsconfig.app.json'],
      tsconfigRootDir: import.meta.dirname,
    },
  },
})
```

- Replace `tseslint.configs.recommended` to `tseslint.configs.recommendedTypeChecked` or `tseslint.configs.strictTypeChecked`
- Optionally add `...tseslint.configs.stylisticTypeChecked`
- Install [eslint-plugin-react](https://github.com/jsx-eslint/eslint-plugin-react) and update the config:

```js
// eslint.config.js
import react from 'eslint-plugin-react'

export default tseslint.config({
  // Set the react version
  settings: { react: { version: '18.3' } },
  plugins: {
    // Add the react plugin
    react,
  },
  rules: {
    // other rules...
    // Enable its recommended rules
    ...react.configs.recommended.rules,
    ...react.configs['jsx-runtime'].rules,
  },
})
```
