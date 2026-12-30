#!/usr/bin/env bash
# Run once on the E32 Linux workspace. Only new E33 files are written.
set -euo pipefail
umask 077
D=scripts/ai-training/reinforcement/fullGames
P=temp/e32-a-552b816
F=temp/e33-full-a-552b816
test "$(git rev-parse HEAD)" = 552b816d9256fe7cf43a3ca19eae73480901bfca
git diff --quiet HEAD -- src/ scripts/ai-training/policy/ scripts/ai-training/reinforcement/preference/dataset/
test ! -e "$F"
printf '%s  %s\n' ad9bcd8aa8f8d339479505612d536bf9ba561dbeac197c0a4225c902b472e59a "$P/results/models.sha256" | sha256sum -c -
sha256sum --quiet -c "$P"/results/{inputs,before,models}.sha256
mkdir "$F"
mkdir "$F"/{code,cache,models,results,eval}
cp "$P"/code/*.{ts,mjs,py,c} "$P/code/build.sh" "$F/code/"
cp "$P"/results/{train-input.jsonl,train-diag.jsonl,inputs.sha256,train-targets.jsonl,target-schema.json,control.json} "$F/results/"
cp "$P"/models/{R30,A}.json "$F/models/"
sha256sum "$D"/{episode.ts,packet.mjs,collect.mjs,prepare.sh} "$P"/results/{models,before}.sha256 \
  "$F"/code/*.{ts,mjs} "$F"/models/{R30,A}.json "$F"/results/{train-input.jsonl,train-diag.jsonl,train-targets.jsonl,target-schema.json,control.json} > "$F/results/episode-inputs.sha256"
bash "$F/code/build.sh"
date -u
node "$D/collect.mjs" "$F" train --pilot
node "$D/collect.mjs" "$F" train
sha256sum --quiet -c "$F"/results/episode-inputs.sha256
date -u
