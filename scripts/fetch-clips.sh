#!/usr/bin/env bash
# Downloads the eight Name That Tune clips from Google Drive into public/clips/clip-N.mp3.
# The folder must be shared "anyone with the link". Run from anywhere:  bash scripts/fetch-clips.sh
# (Drive file ids are in the order of "Question 1.mp3" ... "Question 8.mp3".)
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p public/clips
IDS=(
  1mj8gEFkp5npod8QpWISbQOLWuxSF7ziP
  1FJzlLDLDY3YXT0Dp3G91IeBny4gdn6G3
  1Llusu7G11V3sooFLKeIYKZinmtOoCgHB
  1Qcgok8EUfnUCQ_NgR4XKVgjZDdF1YRPM
  1cGXHRQwiXFFzrwBQftxKI3WaMKL-k7sr
  1wiR2PGk30G-vxIyVR7BGE0uMFahQ1Dse
  11hDoIuJZzUIBomVdruhcNUHmJz4MUOI5
  18NhA4qBncmgDjz4ahoCPMQ0N0VIzwtq8
)
fail=0
for i in "${!IDS[@]}"; do
  n=$((i + 1)); out="public/clips/clip-$n.mp3"
  curl -fsSL -o "$out" "https://drive.usercontent.google.com/download?id=${IDS[$i]}&export=download&confirm=t" || { echo "clip $n: download failed"; fail=1; continue; }
  # A Drive error page is HTML; a real clip is audio and (at ~160 KB) well over 10 KB.
  if head -c 64 "$out" | grep -qi '<!doctype\|<html' || [ "$(wc -c < "$out")" -lt 10000 ]; then
    echo "clip $n: got a web page instead of audio (is the file shared with anyone who has the link?)"; rm -f "$out"; fail=1
  else
    echo "clip $n: ok ($(wc -c < "$out") bytes)"
  fi
done
exit $fail
