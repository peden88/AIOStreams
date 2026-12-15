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
launch plain
dump start
if ! grep -q 'Native Home' captures/start.xml; then
  echo "Cold launch missed native handoff; retrying once"
  launch plain
  dump start
fi
grep -q 'Native Home' captures/start.xml
snap native
key 21; snap menu; key 22; key 22; snap right
key 23; snap details 4; dump title
key 4; sleep 2; key 4
snap web 7
snap web-details 9
snap web-series 7
snap web-search 7
snap web-discover 8
snap web-library 8
for mode in rotate follow corner personal; do
  launch "$mode"
  snap native-$mode
  if [[ $mode == personal ]]; then key 20; snap native-pinned; fi
  key 4; snap web-$mode 6
  if [[ $mode == personal ]]; then key 20; key 20; key 20; snap web-pinned; fi
done
launch plain
key 22; key 22; key 23; snap series 4
key 20; snap episodes
key 4; sleep 2
launch plain
key 21; key 20; key 23; snap discover 4
key 21; key 20; key 23; snap keyboard
adb shell input text Blue
sleep 2
key 66
sleep 4
dump search
if ! grep -q 'Search · Blue' captures/search.xml && grep -q 'android.widget.EditText' captures/search.xml; then
  # Some software keyboards consume Enter to commit a composing word.
  key 66
  sleep 4
  dump search
fi
grep -q 'Search · Blue' captures/search.xml
grep -q 'Blue Harbour' captures/search.xml
snap search
launch plain
key 21; key 20; key 20; key 20; key 23; snap library 4
key 82; snap list
adb logcat -d -s AndroidRuntime | tail -40
grep -q 'Native Home' captures/start.xml
grep -q 'The Crossing' captures/title.xml
