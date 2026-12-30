#!/usr/bin/env bash
# Start after prepare.sh. Train exactly once and evaluate only after export.
set -euo pipefail
umask 077
export PYTHONDONTWRITEBYTECODE=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1 OMP_NUM_THREADS=1
T=scripts/ai-training/reinforcement
D=$T/fullGames
P=temp/e32-a-552b816
F=temp/e33-full-a-552b816
export PYTHONPATH="$F/code:$T:scripts/ai-training"
test "$(git rev-parse HEAD)" = 552b816d9256fe7cf43a3ca19eae73480901bfca
git diff --quiet HEAD -- src/ scripts/ai-training/policy/ scripts/ai-training/reinforcement/preference/dataset/
test -s "$F/results/episodes-train.json"
test ! -e "$F/models/B.json"
sha256sum --quiet -c "$F/results/episode-inputs.sha256"
sha256sum --quiet -c "$P"/results/{inputs,before,models}.sha256
git apply --check --directory="$F" "$D/e32.patch"
git apply --directory="$F" "$D/e32.patch"
node --test tests/ai/full-games.test.mjs tests/ai/turn-difference.test.mjs
python -B scripts/ai-training/test_full_games.py
python -B scripts/ai-training/test_turn_difference.py
python -B "$F/code/test_loss.py"
date -u
python -Bu "$F/code/train.py" --test
python -Bu -m fullGames.experiment check
sha256sum "$F"/code/* "$F"/cache/sparse.so "$F"/models/{A,R30}.json \
  "$F"/results/{episode-inputs.sha256,episodes-train.json,episodes-order.json,episodes-parameters.json,e32-control.json} \
  "$F"/results/{target-schema.json,train-targets.jsonl,order.json,parameters.json,design.json,loss-tests.json,control.json,train-input.jsonl,train-diag.jsonl,inputs.sha256} \
  "$D"/*.{py,ts,mjs,sh,patch} > "$F/results/before.sha256"
sha256sum --quiet -c "$F"/results/{inputs,before}.sha256
date -u
python -Bu -m fullGames.experiment fit
sha256sum "$F"/models/{R30,A,B}.json "$F"/models/{forecast,episodes}.npz \
  "$F"/results/{before.sha256,trained.json,fit-B.json,steps-B.csv,modules-B.csv,aux-gradients.json,episode-fit.json} > "$F/results/models.sha256"
sha256sum --quiet -c "$F"/results/{inputs,before,models}.sha256
date -u

# Fixed E31-A comparison paths were already generated independently for E32.
printf '%s  %s\n' 46ca5addae1973548a3c94b58c20e3a58c119963850a28ce4b727dc0affe83fa "$P/results/validation-targets.jsonl" | sha256sum -c -
cp "$P/results/validation-targets.jsonl" "$F/results/"
node "$F/code/restore.mjs" validation
node "$F/code/restore.mjs" validation --final
node "$F/code/restore.mjs" train --final
node "$F/code/tactics.mjs"
node "$F/code/turn.mjs"
node "$F/code/hp.mjs"
for script in evaluate summary check extra; do python -Bu "$F/code/$script.py"; done
python -Bu -m turnDifference.experiment evaluate
node "$D/collect.mjs" "$F" validation
python -Bu -m fullGames.experiment evaluate
sha256sum --quiet -c "$F"/results/{inputs,before,models}.sha256
if node --input-type=module -e "import {readFileSync} from 'node:fs';process.exit(JSON.parse(readFileSync('$F/results/decision.json')).qualified.includes('B')?0:2)"; then
  node "$F/code/draw.mjs"
  node "$F/code/judge.mjs"
  node "$F/code/judge.mjs" --replay
  python -B "$F/code/wins.py"
else
  test "$?" = 2
  echo "E33 did not qualify. No matches."
fi
date -u
