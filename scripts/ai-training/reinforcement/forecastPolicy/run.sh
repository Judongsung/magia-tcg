#!/usr/bin/env bash
# Collect once, verify the complete manifest, then run this script in the same Linux checkout.
set -euo pipefail
umask 077
export PYTHONDONTWRITEBYTECODE=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1 OMP_NUM_THREADS=1
T=scripts/ai-training/reinforcement
D=$T/forecastPolicy
R=temp/e34-552b816
P=temp/e33-full-a-552b816
export PYTHONPATH="$T:scripts/ai-training"
test -s "$R/train/manifest.json"
test -s "$P/code/tactics.mjs"
git diff --quiet 552b816d9256fe7cf43a3ca19eae73480901bfca -- src scripts/ai-training/policy ':(exclude)scripts/ai-training/policy/decisions.ts' scripts/ai-simulation/matches
printf '%s  %s\n' \
  dc936a18c7864b685405ab6a9836abc513a9fa9fc510427b5aab163db42f0d33 "$P/code/tactics.mjs" \
  ef3951ab984b43df398b8e83d19ec9cfe4c018fef49a7eef95cf6802a87f20d2 "$R/train.json" \
  8d84726662926a46bf45faec99a9347ba7351c09e9842b95126e9162df2e8cc3 "$R/test.json" | sha256sum -c -
node --test tests/ai/forecast-policy.test.mjs
python -B scripts/ai-training/test_forecast_policy.py
if ! test -e "$R/code/tactics.mjs"; then
  cp "$P/code/tactics.mjs" "$R/code/"
  git apply --check --directory="$R" "$D/tactics.patch"
  git apply --directory="$R" "$D/tactics.patch"
fi
git apply -R --check --directory="$R" "$D/tactics.patch"
date -u
if ! test -e "$R/fit/complete.json"; then
  python -Bu -m forecastPolicy.fit "$R"
fi
date -u
if ! test -e "$R/tactics.json"; then node "$R/code/tactics.mjs"; fi
if ! test -e "$R/validation.json"; then node "$D/validate.mjs" "$R"; fi
date -u
if ! test -e "$R/test/manifest.json"; then node "$D/evaluate.mjs" "$R"; fi
if ! test -e "$R/comparison.json"; then python -Bu -m forecastPolicy.report "$R"; fi
date -u
