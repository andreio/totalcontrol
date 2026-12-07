#!/bin/sh
# The editor against a pedal that isn't there: the real app in headless
# Chrome, talking WebMIDI SysEx to a stand-in for the pedal (fakePedal.js)
# that answers as the firmware does. A line per check; the exit status is 1
# when any check fails.
#
#   tests/editor/run.sh [test ...]
#
# Tests: startup preset link views rack fixes roundtrip robust (default: all).
#
#   startup    the start-up reads, older firmware, no pedal, Reset
#   preset     a preset's names and Press again; the 14 message types with
#              every field; the actions; the bytes of every Save
#   link       the quick link: None, Loop, Rack preset, Momentary
#   views      the Views pane: reading, every slot type and target,
#              Momentary, a view that was not read, a firmware without views
#   rack       the Rack pane and the loop names
#   fixes      the review round: names outside ASCII, Bank up and down, Copy /
#              Paste / Clear, the unsaved mark, "Saved" and "no answer", Reload
#   roundtrip  what was written shows the same after the page is loaded again
#   robust     types of a newer firmware, short and garbled answers
#
# It needs Node 22 or later, Google Chrome, the app's node_modules as they
# are, and the headless-Chrome driver of the display tools in the firmware's
# repo (CDP_DRIVER, default
# ~/projects/totalcontrol_teensy/Total Control/tools/nextion-hmi/dev/cdp.mjs).
#
# It starts a vite dev server of the app with the fake pedal in the page
# (vite.config.mjs) on EDITOR_TEST_PORT (default 5311) and stops it when it
# is done. A server that already answers there with the fake pedal is used
# and left alone. Nothing here touches a real pedal or the dev server on
# 5173.
#
# EDITOR_TEST_SHOTS=dir keeps a screenshot of the page of a test that could
# not run to its end.
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
port=${EDITOR_TEST_PORT:-5311}
tests=${*:-startup preset link views rack fixes roundtrip robust}
CDP_DRIVER=${CDP_DRIVER:-$HOME/projects/totalcontrol_teensy/Total Control/tools/nextion-hmi/dev/cdp.mjs}
EDITOR_URL=http://localhost:$port/
export CDP_DRIVER EDITOR_URL

if [ ! -f "$CDP_DRIVER" ]; then
  echo "no browser driver at $CDP_DRIVER (set CDP_DRIVER)" >&2
  exit 2
fi
if [ ! -f "$root/node_modules/vite/bin/vite.js" ]; then
  echo "no vite in $root/node_modules" >&2
  exit 2
fi

work=$(mktemp -d "${TMPDIR:-/tmp}/editor-tests-XXXXXX")
vite=
cleanup() {
  test -n "$vite" && kill "$vite" 2>/dev/null
  rm -rf "$work"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

answers() {
  curl -s "$EDITOR_URL" 2>/dev/null | grep -q "window.__pedal"
}
if ! answers; then
  (cd "$root" && exec node node_modules/vite/bin/vite.js --config tests/editor/vite.config.mjs --port "$port" --strictPort) >"$work/vite.log" 2>&1 &
  vite=$!
  for i in $(seq 1 60); do
    answers && break
    sleep 0.5
  done
  if ! answers; then
    echo "the app's dev server did not start on port $port:" >&2
    cat "$work/vite.log" >&2
    exit 2
  fi
fi

for name in $tests; do
  node "$here/$name.mjs" 2>&1 | tee -a "$work/out"
done

passed=$(grep -c '^ok  ' "$work/out")
failed=$(grep -c '^FAIL' "$work/out")
# A test that died says no last line.
died=
for name in $tests; do
  grep -q "^-- $name: " "$work/out" || died="$died $name"
done
echo "== $passed passed, $failed failed${died:+, did not finish:$died}"
test "$failed" -eq 0 && test -z "$died"
