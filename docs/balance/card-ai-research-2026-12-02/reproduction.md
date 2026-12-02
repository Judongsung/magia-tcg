# 실험 재현과 검증 범위

기준 커밋은 `51efcdd`다. 이 커밋의 게임 코드와 직전 AI 전적 문서의 기준 `2dcbc27`은 동일하다. 실험용 정책은 프로젝트의 전투 엔진·카드 정의·합법 행동 열거를 가져와 실행한다. 난이도·카드·실전 전략 파일은 수정하지 않았다.

## 실행 자료

[재현 묶음](reproduction.zip)에는 당시 사용한 실험 스크립트, 조건·결과 JSON, 금서 오류의 단일 전장과 수순을 넣었다. 반복 실행하면 생성되는 대용량 경기별 로그와 브라우저 프로필은 제외했다. 원시 로그는 측정 PC의 아래 두 폴더에 있다. 묶음도 이와 같은 상대 경로로 구성했다.

- `temp/ai-simulations/mulligan-curve-20261202-184620/` — 멀리건 계수 탐색과 23개 덱 확장.
- `temp/ai-simulations/card-ai-study-20261202-185908/` — 덱 추정·탐색·응답 시간·전투 중 가중치·재현 전장.

다른 체크아웃에서는 기준 커밋에 프로젝트 의존성을 설치하고 저장소 루트에 묶음을 푼다. 실행 환경은 Node 24.11.1, Python 3, Windows의 PowerShell이다. 다음 명령은 각각 해당 실험 폴더에서 실행한다. 입력 전장을 같은 파일명으로 만드는 단계가 있으므로 새 체크아웃에서 시작하면 원시 조사 기록을 보존할 수 있다.

| 대상 | 실행 순서 |
|---|---|
| 1. 멀리건 | 작은 폴더에서 `node experiment.mjs` → `node broad.mjs` → `node recheck.mjs` |
| 2·3. 턴 탐색·상대 응수 | 큰 폴더에서 `node search.mjs` → `python stats.py search`. 깊이 대조는 `node depth.mjs` → `python controls.py depth`. 첫 수 교차 재대전은 `node first-action.mjs` |
| 4. 상대 덱 예측 | `node prediction.mjs` → `node evaluate-prediction.mjs` |
| 5. 난수 표본 | `node sampling.mjs` → `python stats.py sampling` |
| 6. 모험 난이도 | `node encounters.mjs`. 각 기록의 `stage`, `hp`, `policy`로 묶어 `winner === 1`인 대전을 집계 |
| 7. 추정한 손패로 대전 | 4번 이후 `node belief.mjs` → `python belief-stats.py` → `node belief-fairness.mjs` |
| 8. 예산 선택과 새 덱 | 2번 이후 `node cap.mjs` → `python run-third.py`. 선택 기준과 별도의 16개 검증 시드는 `cap-validation-protocol.json` 참조 |
| 8. 브라우저 | 2번 이후 `node browser-cases.mjs` → `node bundle.mjs` → `node thread-build.mjs` → `.\measure-browser.ps1` → `python browser-stats.py`. Chrome 실행 경로는 PowerShell 및 `thread-driver.mjs`에서 확인 |
| 8. 분기·기록 길이가 큰 국면 | `node stress-cases.mjs` → `.\measure-browser.ps1 -Stress` → `python stress-stats.py` |
| 9. 턴 내 예산 배정 | 2·8번 이후 `node cadence.mjs` → `python controls.py cadence` |
| 10. 금서 연속 공격 | `node minimal-rampage.mjs`로 최소 사례 재현. 실제 대전은 `node resolution-probe.mjs` → `node resolution-controls.mjs` |
| 11. 전투 중 커브별 가중치 | `node curve-weight.mjs fit` → `python curve-weight.py fit` → `node curve-weight.mjs test` → `python curve-weight.py test`. 두 장 변경 검사는 `node curve-edits.mjs` → `python curve-edits.py` |
| 12. 두 행동 내 처치 | 8번 이후 `node tactical-cases.mjs` → `node tactics.mjs` → `node tactics.mjs near`. 새 대진은 `node lethal.mjs` → `python lethal-stats.py`. 최소 전장은 `node lethal-controls.mjs` |

## 중복 집계와 정보 경계

- **같은 시드**라도 선공, 조종 좌석, 덱 순서, 상대 전략이 다르면 별도 조건이다. 정책만 바꾼 비교는 이 값들을 일치시켰다. 양측이 같은 정책인 리그에서는 한 실제 대전이 서로 반대인 두 측정 시점에 해당할 수 있다.
- 첫 수 재대전은 최초 분기 국면에서 다시 둔 **후속 수순**이다. 덱 추정 자료는 보통 전투가 끝나기 전에 얻은 **관측 궤적**이다. 두 수치를 신규 완주 경기 수에 합산하지 않았다.
- 경기 수를 늘리는 것과 **새 덱·새 상대**를 늘리는 것은 다르다. 멀리건과 커브별 가중치에서 새 시드만으로는 보이지 않던 덱 간 차이가 있었다. 특정 고정 상대에게 얻은 결과를 전체 메타의 승률로 해석할 수 없다.
- 전략은 실제 전장의 합법 수를 선택한다. 추론·탐색은 플레이어 시야의 전장과 별도 난수로 수행한다. 경기 결과나 실제 숨은 손패를 사용하는 재생·진단 코드는 측정 정책 외부에 있다.

## 검증

기존 자동 테스트는 211개 모두 통과했다. 대전 원장에는 실제 경기의 승패·시드·덱·좌석과 행동 순서를 저장했다. **기록된 행동 재생**은 각 대전 집단·정책의 첫 경기와 마지막 경기를 실제 전투 엔진에 다시 입력하고 최종 상태 SHA-256, 승자, 턴을 대조한다. **정책 재계산**은 AI에 같은 상태를 다시 주어 행동 순서까지 같은지 확인하는 별도 검사다. 대용량 원장과 행동 로그의 키·행 수·실패 건도 전수 대조했다.

- `node audit.mjs search sampling encounters belief depth`, `node audit.mjs cap cadence third`, `node audit.mjs lethal`의 대상 원장은 35,712경기(완주 35,711건·예외 1건)였다. 그중 완주 648경기의 70,507개 행동을 다시 입력해 최종 해시·승자·턴 일치를 확인했다.
- `node recheck.mjs`는 멀리건 24경기·2,756개 행동을 다시 결정했다. `node curve-audit.mjs curve-weight-fit curve-weight-test curve-edits`는 가중치 실험 18,560경기의 원장·행동 로그를 대조하고, 덱·가중치별 표본 162경기·17,240개 행동의 실제 AI 판단과 최종 해시를 재현했다.
- 정보 가림 검사는 적의 실제 비공개 카드·덱 순서·실제 난수의 변형에 대한 행동 불변성을 확인한다. 브라우저 측정은 격리된 실제 Chrome의 자동 실행이다. 사람의 수동 플레이와 UI 렌더링의 부드러움은 시험하지 않았다.

재현 묶음의 105개 항목을 원본 파일과 바이트 단위로 대조했다. 새 폴더에 풀어 금서 최소 전장·실전 수순·난수 대조, 직접 공격 전술 검사, 덱 두 장 교체 설계를 다시 실행해 결과 JSON 네 개가 일치했다. 멀리건 독립 시드 중 두 개로 128경기·14,122개 행동도 처음부터 다시 계산해 기존 원장과 대조했다.

같은 새 폴더에서 턴 탐색·상대 응수도 기록된 행동을 입력하지 않고 재대전했다. `search.mjs`의 두 집단에서 각 목록의 첫 두 측정 덱과 첫 두 시드를 사용했다. 상대 세 덱·좌석·선공·측정 정책 네 가지·상대 정책 두 가지는 원래 조건대로 유지했다. 재계산한 768경기의 **82,865개 행동 전체**, 경기별 승자·턴·예산 사용량·최종 상태 해시가 원장과 일치했다.
