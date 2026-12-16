#!/usr/bin/env bash
set -euo pipefail
app=io.github.viren070.aiostreams.hybrid.debug
adb install "$(find source/packages/android/app/build/outputs/apk/debug -name '*x86_64*.apk' | head -1)"
adb shell wm size
if ! adb shell wm size | grep -q "$SIZE"; then adb shell wm size "$SIZE"; fi
adb shell wm size
adb shell wm density "$DENSITY"
key(){ adb shell input keyevent "$1"; sleep .6; }
snap(){ sleep "${2:-2}"; adb exec-out screencap -p > "captures/$1.png"; }
launch(){
  adb shell pm clear "$app"
  adb shell am start -W -n "$app/io.github.viren070.aiostreams.MainActivity" --es fixture "$1"
  sleep 18
}
dump(){ adb shell uiautomator dump /sdcard/current.xml; adb pull /sdcard/current.xml "captures/$1.xml"; }
# Keep emulator launcher failures distinct from the test activity.
sleep 5
launch plain
dump start
if ! grep -q 'Native Home' captures/start.xml; then
  if grep -q "Pixel Launcher isn't responding" captures/start.xml; then key 4; fi
  echo "Cold launch missed native handoff; retrying once"
  launch plain
  dump start
fi
grep -q 'Native Home' captures/start.xml
snap native
key 21; snap menu; key 22; key 22; snap right
key 4; snap back-menu; key 22; dump stayed
grep -q 'Native Home' captures/stayed.xml
# Android input --longpress can release at 500 ms, before the 550 ms TV hold.
# Use an explicit duration on emulator images that expose it.
if adb shell input help 2>&1 | grep -- '--duration' >/dev/null; then
  adb shell input keyevent --duration 900 23
  snap item-menu
  dump item-menu
  if grep -q 'Native Home' captures/item-menu.xml; then echo 'Menu did not take focus'; exit 1; fi
  key 20; snap item-menu-next 1
  key 4; snap item-menu-return 1; dump item-menu-return
  grep -q 'Native Home' captures/item-menu-return.xml
fi
launch web.plain
snap web 5
launch web.reference
SECONDS=0
reference(){
  local delay=$(( $2 - SECONDS ))
  if ((delay > 0)); then sleep "$delay"; fi
  snap "web-$1" 0
}
reference details 18
reference series 35
reference search 52
reference discover 69
reference library 86
for mode in rotate follow corner personal; do
  launch "$mode"
  snap native-$mode
  if [[ $mode == personal ]]; then key 20; snap native-pinned; dump badges; fi
  if [[ $mode == corner ]]; then key 21; key 20; snap auto-menu; key 22; snap auto-restored; fi
  launch "web.$mode"; snap web-$mode 5
  if [[ $mode == personal ]]; then key 20; key 20; key 20; snap web-pinned; fi
done
launch rotate
key 22; key 23; snap details 13; dump title
key 4; snap returned 5; dump returned
launch rotate
key 22; key 22; key 23; snap series 13; dump series
key 20; key 20; key 20; snap episodes
key 4; sleep 2
launch rotate
key 21; key 20; key 23; snap discover 12
launch rotate
key 21; key 20; key 20; key 23; sleep 6
# Put the cursor in the real Search box, including on voice-first TV layouts.
adb shell input tap "$(( ${SIZE%x*} / 4 ))" "$(( ${SIZE#*x} * 120 / 720 ))"
sleep 1
if ! adb shell dumpsys input_method | grep 'mInputShown=true' >/dev/null; then key 23; fi
snap keyboard 4
adb shell input text Blue
sleep 3
key 66
sleep 4
if adb shell dumpsys input_method | grep 'mInputShown=true' >/dev/null; then key 4; fi
snap search 5
dump search
launch rotate
key 21; key 20; key 20; key 20; key 23; snap library 12
key 20; snap library-focus
launch compact
key 22; key 22; key 23; snap compact-series 5; dump compact
key 20; snap compact-episodes
mkdir -p "$RUNNER_TEMP/media"
"$RUNNER_TEMP/screen/bin/pip" install imageio-ffmpeg==0.6.0
encoder=$("$RUNNER_TEMP/screen/bin/python" -c 'import imageio_ffmpeg as f;print(f.get_ffmpeg_exe())')
"$encoder" -loglevel error -f lavfi -i testsrc2=size=480x270:rate=15 -t 50 -c:v libx264 -preset ultrafast -movflags +faststart "$RUNNER_TEMP/media/clip.mp4"
python3 -m http.server 18654 --bind 127.0.0.1 --directory "$RUNNER_TEMP/media" &
server=$!
trap 'kill "$server" || true' EXIT
adb reverse tcp:18654 tcp:18654
adb logcat -c
launch preview
snap trailer 8
dump trailer
key 22
snap trailer-move 1
dump moved
adb logcat -d -s HybridTest > captures/trailer.log
cat captures/trailer.log | tail -20
adb logcat -d -s AndroidRuntime | tail -40
grep -q 'Native Home' captures/start.xml
grep -q 'Native Home' captures/returned.xml
grep -q 'Title details' captures/compact.xml
grep -q 'Season 1' captures/compact.xml
grep -q 'inline=true' captures/trailer.log || { echo 'No inline trailer load recorded'; exit 1; }
grep -q 'Native Home' captures/trailer.xml
grep -q 'Native Home' captures/moved.xml
