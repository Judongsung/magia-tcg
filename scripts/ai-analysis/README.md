# AI 대전 분석

같은 대진의 기존 정책(A)과 새 정책(B)을 짝지어 비교한다. 저장된 양쪽 수순을 엔진으로 재생하고 최종 상태와 승패를 검증한다. 학습이나 인게임 정책 교체는 수행하지 않는다.

## 실행

Node.js 24를 사용한다. 아래 예시는 저장소 루트의 PowerShell에서 실행한다. 출력은 기본적으로 `temp/ai-analysis/comparison-*` 아래에 생성한다. `--out`은 새 결과 디렉터리를 만들 상위 경로다. 실험 원본과 가중치는 별도 보관한다.

### 검증 리그 두 개 비교

```powershell
$r = 'temp/e12-c-rl'
npm.cmd run ai:analyze -- "$r/bench/ppo2-g8" "$r/bench/ppo3-g8"
```

각 입력 폴더에는 `config.json`과 상대별 `<상대>-<대진번호>.json`이 있어야 한다. 첫 입력 폴더에서 두 단계 위의 `validation.json`을 사용한다. 경로가 다르면 `--plan <파일>`을 지정한다.

- 설정의 일정 해시, 현재 카탈로그, 기본 탐색 전략, 상대 체크포인트와 대진 구성을 대조한다. 두 리그는 같은 상대 집합을 가져야 한다.
- `C`는 출발 정책 상대로 좌석과 선후공을 바꾼 4판, `beam`과 나머지 상대는 같은 담당 덱으로 선후공을 바꾼 2판이다. 해당 실험의 파일 형식은 [입력 검사](input.ts)에 정의한다.
- 비교에 필요한 시드, 양쪽 덱, 담당 좌석, 선후공이 하나라도 다르거나 상대가 먼저 갈라지면 오류로 종료한다.

### 빔과 신경망을 포함한 단일 리그

[학습 도구](../ai-training/README.md)의 `ai:compare --policies`가 만든 폴더에서는 두 정책의 이름을 지정한다. `comparison.json`과 대진별 `run.json`, `matches.jsonl`, `actions.jsonl`을 읽는다. 아래 `$league`는 리그 디렉터리, `$model`은 후보 정책 JSON 파일 경로다. 신경망 쪽에만 가중치를 지정한다.

```powershell
npm.cmd run ai:analyze -- baseline candidate --league $league --after-model $model
```

새 리그에서는 `npm.cmd run ai:compare -- --policies --analyze baseline,candidate "candidate=$model"`로 시뮬레이션 직후의 분석까지 실행한다. 두 신경망을 등록한 경우에는 `--analyze old,new`처럼 등록한 두 이름을 지정한다.

새 리그는 카드·영웅 규칙의 해시도 검사한다. 해시를 저장하지 않은 과거 리그는 수순 재생과 최종 상태 검증만으로는 대전에 나타나지 않은 규칙 변경까지 감지할 수 없다.

### 첫 분기에서 추가 진단

```powershell
$py = 'temp/batch256-56b0129/dml/Scripts/python.exe'
npm.cmd run ai:analyze -- "$r/bench/ppo2-g8" "$r/bench/ppo3-g8" --before-model "$r/ppo2/generation-8/update/actor.json" --after-model "$r/ppo3/generation-8/update/actor.json" --reference "$r/value/policy.json" --critic "$r/critic" --python $py --rollouts 4 --limit 8
```

| 옵션 | 동작 |
|---|---|
| `--before-model`, `--after-model` | 각각 모델 해시와 첫 분기에서의 실제 선택을 대조한다. 양쪽 정책이 있으면 A의 승리 턴을 공통 상대 응답 조건에서 A가 재현하는지 확인하고 B도 승리하는지 검사한다. 리그의 baseline은 기본 빔을 사용한다. |
| `--reference` | 예측기 학습에 쓰인 초기 정책 JSON이다. 재대전에서도 이 정책을 양쪽에 사용한다. |
| `--critic` | 통과한 `report.json`과 `critic.npz`가 있는 폴더다. 초기 정책의 후보 문맥과 영역 벡터를 기존 예측기에 넣는다. |
| `--python` | NumPy가 설치된 Python 실행 파일이다. 예측기를 사용할 때만 필요하다. 기본은 `python`이다. |
| `--rollouts N` | 승점이 달라진 첫 분기마다 N쌍의 후속 대전을 수행한다. 기본은 0이다. |
| `--limit K` | 덱과 상대 등을 포함한 고정 해시 순으로 정렬하고 전장과 두 행동이 동일한 중복을 제거한 뒤 최대 K개를 선택한다. 생략하면 해당하는 분기를 모두 사용한다. 4쌍 × 8개면 최대 64번의 후속 대전이다. |

## 해석

- **[경기별 분석](compare.ts)** · `games.jsonl`의 각 행은 두 경기의 승점, 행동 횟수, 종료 직전 자원, 첫 분기의 턴·행동·카드 ID를 담는다. `branch`가 null이면 수순이 같다. 첫 분기 이후의 결정도 달라지므로 승패 차이를 그 행동의 효과로 단정하지 않는다.
- **[선택 확률](policy.ts)** · `policy.before.b`는 A가 B의 수에 준 확률이다. `policy.after.b`도 같은 국면의 같은 수를 채점한다. 온도 0.5로 환산한 값이며 실제 검증 행동은 최고점으로 고른다. 후보에서 빠진 수는 null로 표시한다. 멀리건과 선택지가 하나뿐인 강제 행동은 신경망 채점에서 제외한다.
- **[예상 승점](critic.ts)** · `value.before`, `value.a`, `value.b`는 분기 직전과 각 행동 뒤 다음 선택 시점의 예상 승점이다. 선택지가 하나뿐이면 강제 행동을 실행하고 `forcedSteps`에 횟수를 기록한다. 종료 시 실제 승점을 사용한다. 상대에게 결정권이 넘어가면 1에서 상대 예상 승점을 뺀다. 이때 상대 관점의 손패와 새로 뽑은 카드가 반영될 수 있다. 분석용 추정치로만 사용하며 기존 학습에서 받은 보상이나 행동별 정답은 알 수 없다.
- **[후속 대전](rollouts.ts)** · [기존 재대전 함수](../ai-training/policy/rollout.ts)로 현재 손패를 유지하고 남은 덱 순서와 이후 난수를 각 쌍에 동일하게 다시 설정한다. A와 B의 첫 수를 각각 실행한 뒤 같은 후속 정책으로 끝까지 진행한다. 멀리건은 제외한다. `rollout.outcomes`는 시드별 [A 승점, B 승점]이다. 소수 표본이나 승패가 바뀐 경기의 결과만으로 전체 성능을 추정할 수 없다.
- **[결과](report.ts)** · `report.md`는 요약, `summary.json`은 설정과 상대별 통계다. 승리 1점, 무승부 0.5점, 패배 0점으로 계산한다. 상대별 차이는 교체 구간 내 덱 쌍과 시드를 묶어 2만 번 복원 추출한다. 학습 시드 간 변동은 포함하지 않는다. 전술 검사에서 상대의 강제 선택은 [기존 도구](../ai-training/audit.ts)와 동일하게 기본 AI가 처리한다.
