// The changelog (src/amplifire/changelog.ts, shown on the landing page by releaseNotes.ts): every
// version a date (or unreleased) and a line on what it is about, its changes in the owner's two groups,
// "New" then "Fixed" (2026-12-10); each change a short name and a short plain sentence; no fact of the
// entries before the rewrite lost.
//
//   node --test tests/amplifire/changelog.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

import { CHANGELOG, CHANGE_GROUPS, dateText, grouped } from "../../src/amplifire/changelog.ts";
import { NAM_VERSION } from "../../src/amplifire/firmwareManifest.ts";
import { renderReleaseNotes } from "../../src/namplifire/releaseNotes.ts";

const cmp = (a: string, b: string) => {
  const [x, y] = [a.split(".").map(Number), b.split(".").map(Number)];
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};
const text = (version: string) =>
  CHANGELOG.find((r) => r.version === version)!.changes.map((c) => `${c.title}. ${c.text}`).join("\n");

test("the versions: newest first, a date or unreleased (the newest only), a line on what each is about", () => {
  CHANGELOG.forEach((r, i) => {
    if (i > 0) assert.ok(cmp(CHANGELOG[i - 1].version, r.version) > 0, `${r.version} after ${CHANGELOG[i - 1].version}`);
    assert.ok(r.summary.length > 0 && r.summary.length <= 140, `${r.version}: its line`);
    assert.ok(r.changes.length > 0);
    if (r.unreleased) assert.equal(i, 0, "only the newest may be unreleased");
    else assert.match(r.date ?? "", /^2026-\d\d-\d\d$/, `${r.version}: its date`);
  });
  assert.equal(dateText("2026-12-09"), "9 Dec 2026");
});

test("the groups: New, then Fixed, as the owner named them; an empty one left out", () => {
  assert.deepEqual(CHANGE_GROUPS.map((g) => g.heading), ["New", "Fixed"]);
  for (const r of CHANGELOG) {
    const g = grouped(r);
    assert.deepEqual(g.map((x) => x.kind), CHANGE_GROUPS.map((x) => x.kind).filter((k) => r.changes.some((c) => c.kind === k)), r.version);
    assert.equal(g.reduce((n, x) => n + x.changes.length, 0), r.changes.length, `${r.version}: every change in a group`);
  }
  assert.deepEqual(grouped(CHANGELOG.find((r) => r.version === "1.1.2")!).map((g) => g.heading), ["New"]);
});

test("public notes distinguish previews from available firmware without internal release commentary", () => {
  const html = renderReleaseNotes();
  assert.doesNotMatch(html, /release blocker|release-blocker|worst-case frame allowance|on hold/i);
  const entries = html.split('<details class="release"').slice(1);
  assert.equal(entries.length, CHANGELOG.length);
  for (const [i, release] of CHANGELOG.entries()) {
    const entry = entries[i];
    assert.equal(entry.includes("release-status available"), release.version === NAM_VERSION);
    assert.equal(entry.includes("release-status unreleased"), !!release.unreleased);
    if (release.unreleased) assert.notEqual(release.version, NAM_VERSION);
    assert.equal((entry.match(/<h4>/g) ?? []).length, grouped(release).length);
  }
});

test("public notes do not link to or advertise source archives", () => {
  assert.doesNotMatch(renderReleaseNotes(), /-source\.zip|source downloads|source ZIPs|show GPL evidence/i);
});

test("each change: a short name, one short plain sentence, no word of the firmware's inside", () => {
  for (const r of CHANGELOG)
    for (const c of r.changes) {
      assert.ok(c.title.split(" ").length <= 5 && c.title.length <= 30, `${r.version} "${c.title}": a short name`);
      assert.ok(c.text.length <= 230, `${r.version} "${c.title}": a short sentence (${c.text.length})`);
      assert.doesNotMatch(`${c.title} ${c.text}`, /\b(stretch|account|schema|ctl_|fx_|main_)\w*/i, `${r.version} "${c.title}"`);
    }
  // the Big Muff was not removed: nothing says so
  assert.ok(CHANGELOG.every((r) => r.changes.every((c) => !/muff/i.test(`${c.title} ${c.text}`))));
});

test("no fact lost: what the entries said before the rewrite, each still said", () => {
  const facts: Record<string, RegExp[]> = {
    "1.5.0": [
      /1 to 7 semitones or an octave, chords included/, /octave below beside the dry guitar/, /about 1 ms late \(2 ms at the octave\)/, /about 15 ms/,
      /octave and dense chords are its hard cases/, /80 s in stereo or 160 s in mono at half rate/, /first, in front of the chain, or last/,
      /footswitch mode, Looper/, /MIDI/, /plays on when you change presets/, /not kept at power-off/, /writes both DSPs/, /about 52 ms .* instead of 44 ms/,
    ],
    "1.4.0": [/MicroPitch.*fully wet/, /Picking dynamics.*two controls/, /Circular.*diffusion/, /Plexi 50/, /Blackface Super/, /AC30 Top Boost/, /Room IR.*dry signal/],
    "1.3.0": [
      /different amp profiles.*quicker/, /one silent gap of about 88 ms/, /preset and its amp change together/,
      /missing or damaged amp profile, or a change of Room response, no longer silences the amp/,
      /block of its own, beside any delay mode, with its own spread and cuts/, /Presets that used the delay's Doubler mode move to it when they load/,
      /50 cents either way/, /98 ms at most/, /15 ms behind, 9 cents apart/,
      /Photocell.*blackface Fender amp's own tremolo/, /tremolo with five shapes/, /6G12's harmonic tremolo/, /Phase 90's circuit at four stages/, /Uni-Vibe/,
      /Rotary mode: a horn and a drum, with the amplifier's drive/, /shares the chorus's Mix and Stereo/,
      /compressor before the drive or after the amp/, /Mod block before the drive, after it or after the amp/, /right behind the amp model, in front of the cabinet/,
      /Analog and Tape can run in front of the amp, in one channel, into its distortion/,
      /Fuzz Face Ge, Fuzz Face and Rangemaster with Source set to Guitar/, /Volume in front of it/, /sweep shifting/,
      /Detune back to 0, or raising Looseness while detuned/, /SDRAM BAD instead of stopping/,
      /Source set to None the Fuzz Face Ge is fed as from a buffer/, /silicon Fuzz Face with Source set to Guitar is the real circuit/, /behind an engaged wah no longer cuts out/,
      /holds the note for as long as the string rings/, /same rotors from opposite sides/, /no longer steps down and back up/,
      /horn and drum turn as the pedal's own do, with the level each side hears/, /decay over time, its early reflections and the Hall's bass and treble/,
      /Mix to 100, and leaving it sets 50 again/, /4 Hz and after the amp for the tremolos, 1 Hz and before the drive for the phaser and the Uni-Vibe/,
    ],
    "1.2.0": [
      /1,024 taps per channel, using two adjacent cabinet slots/, /post-EQ, chorus, delay and reverb, with no added latency/,
      /imports stereo WAV and AFCB files, exports paired AFCB files and shows both cabinet responses/,
      /only while it is in use; a demanding preset may then run at lower automatic quality settings/,
      /Simpler navigation and layouts, with cabinet controls matched to the connected firmware/,
    ],
    "1.1.2": [/fixed preset or the last one used/],
    "1.1.1": [/Doubler offset reaches 110 ms, up from 80 ms/],
    "1.1.0": [/separate pan controls, one for the guitar and one for the reverb/, /AUX level reaches \+40 dB/],
    "1.0.0": [/Room IR/, /room's response/, /Doubler/, /FX loop/, /Preset, Stomp and Hybrid, including A\/B preset switching/, /trim and blend/],
  };
  for (const [v, list] of Object.entries(facts)) for (const re of list) assert.match(text(v), re, `${v}: ${re}`);
  assert.deepEqual(CHANGELOG.map((r) => r.version), ["1.5.1", "1.5.0", "1.4.1", "1.4.0", "1.3.1", "1.3.0", "1.2.0", "1.1.2", "1.1.1", "1.1.0", "1.0.0"]);
});
