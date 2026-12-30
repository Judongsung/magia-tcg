#!/usr/bin/env bash
# One E32 run, using the exact E31 inputs and a separate output directory.
set -euo pipefail
umask 077
export PYTHONDONTWRITEBYTECODE=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1 OMP_NUM_THREADS=1
T=scripts/ai-training/reinforcement
D=$T/turnDifference
P=temp/e31-a-552b816
F=temp/e32-a-552b816
export PYTHONPATH="$F/code:$T:scripts/ai-training"
test "$(git rev-parse HEAD)" = 552b816d9256fe7cf43a3ca19eae73480901bfca
test ! -e "$F"
git diff --quiet HEAD -- src/ scripts/ai-training/policy/ scripts/ai-training/reinforcement/preference/dataset/
printf '%s  %s\n' f20a4ecc9a8abebd9444ac53febbb1e7e4828ca80e4ca927456898ee7dbfc124 "$P/results/before.sha256" | sha256sum -c -
printf '%s  %s\n' c778635fbb5f745265b479cab4f87f3df1f5d185f11e75e2b88c241f2b42c58d "$P/results/models.sha256" | sha256sum -c -
printf '%s  %s\n' 2906028e1b81deacaff1c881f4f612b3845ec875c20337d11eab9889c2c00e08 "$P/results/fit-A.json" | sha256sum -c -
printf '%s  %s\n' b391c74282453985a0501ee38350971d455fa615890186f8648f18890ac42629 "$P/results/train-scores.jsonl" \
  b1c900dc7f1feadf5fdc92c150e98cf443b526673f2263c7a268833841aafb10 "$P/results/validation-input.jsonl" \
  cc83ca0c58a3056c578b9079bc5426c8f2f6398d088e3f3780fafd090f69be41 "$P/results/validation-scores.jsonl" | sha256sum -c -
sha256sum --quiet -c "$P"/results/{inputs,before,models}.sha256
mkdir -p "$F"/{code,cache,models,results,eval}
cp "$P"/code/*.{ts,mjs,py,c} "$P/code/build.sh" "$F/code/"
cp "$P"/results/{train-input.jsonl,train-diag.jsonl,inputs.sha256} "$F/results/"
cp "$P"/models/{R30,A}.json "$F/models/"
git apply --check --directory="$F" "$D/e31.patch"
git apply --directory="$F" "$D/e31.patch"
bash "$F/code/build.sh"
node --test tests/ai/turn-difference.test.mjs
python -B scripts/ai-training/test_turn_difference.py
python -B "$F/code/test_loss.py"
date -u
node "$D/collect.mjs" "$F" pilot
node "$D/collect.mjs" "$F" train
python -Bu "$F/code/train.py" --test
python -Bu -m turnDifference.experiment check
sha256sum "$F"/code/* "$F"/models/{A,R30}.json "$F"/results/{target-schema.json,train-targets.jsonl,pilot-targets.jsonl,order.json,parameters.json,design.json,loss-tests.json,control.json,probe.json,train-input.jsonl,train-diag.jsonl,inputs.sha256} "$D"/*.{py,ts,mjs,sh,patch} > "$F/results/before.sha256"
sha256sum --quiet -c "$F"/results/{inputs,before}.sha256
date -u
python -Bu -m turnDifference.experiment fit
sha256sum "$F"/models/{R30,A,B}.json "$F"/models/forecast.npz "$F"/results/{before.sha256,trained.json,fit-B.json,steps-B.csv,modules-B.csv,aux-gradients.json} > "$F/results/models.sha256"
sha256sum --quiet -c "$F"/results/{inputs,before,models}.sha256
date -u
node "$D/collect.mjs" "$F" validation
node "$F/code/restore.mjs" validation
node "$F/code/restore.mjs" validation --final
node "$F/code/restore.mjs" train --final
node "$F/code/tactics.mjs"
node "$F/code/turn.mjs"
node "$F/code/hp.mjs"
for script in evaluate summary check extra; do python -Bu "$F/code/$script.py"; done
python -Bu -m turnDifference.experiment evaluate
sha256sum --quiet -c "$F"/results/{inputs,before,models}.sha256
if node --input-type=module -e "import {readFileSync} from 'node:fs';process.exit(JSON.parse(readFileSync('$F/results/decision.json')).qualified.includes('B')?0:2)"; then
  node "$F/code/draw.mjs"
  node "$F/code/judge.mjs"
  node "$F/code/judge.mjs" --replay
  python -B "$F/code/wins.py"
else
  test "$?" = 2
  echo "E32 did not qualify. No matches."
fi
date -u
