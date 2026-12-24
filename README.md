# 마기의 나라 TCG

마기의 나라 TCG는 브라우저에서 AI 상대와 겨루는 턴제 카드 게임이다. 영웅과 덱을 선택하고, 마나를 사용해 하수인을 배치하거나 주문과 장비를 사용한다. 일부 하수인의 능력은 배치 위치에 따라 달라지며, 프로젝트는 카드에 지정된 조건을 충족하면 완료 효과를 발동한다.

전투 시스템은 **하스스톤**을 기반으로 하며, 세계관과 설정의 원작은 **마기의 나라 CYOA**다. 이 프로젝트는 CYOA 원작자가 만든 TCG 앱을 인계받아 개발하였다. 당시 앱은 원본 구현과 데이터를 확인할 수 있도록 보존하였다. [원본 앱](original-app/)

개발 과정에서 OpenAI의 GPT 모델과 Google의 Gemini 모델을 보조 도구로 활용하였다.

## 게임 모드

- **튜토리얼**에서 카드 사용, 하수인 배치와 공격 등 기본 조작을 익힌다.
- **자유 대전**에서 기본 덱을 선택하거나 직접 편성한 덱으로 AI와 대전한다.
- **모험 모드**에서 시작 덱으로 출발해 대전 보상으로 덱을 보강한다. 저장된 모험은 이어서 진행할 수 있다.
- **해리의 바다**에서 카드와 영웅을 제작하고 제작 정보를 담은 이미지로 내보내거나 다시 불러온다.

덱, 제작 항목, 모험 진행 상황과 설정은 사용 중인 브라우저에 저장한다.

## 로컬 실행

저장소 루트에서 Node.js 24와 npm으로 의존성을 설치하고 개발 서버를 실행한다.

```sh
npm ci
npm run dev
```

터미널에 출력된 로컬 주소로 접속한다. 개발 서버에서는 도전 모드와 개발자 도구를 사용할 수 있다. 개발자 도구에서는 공식 카드와 영웅, 상대 덱, 모험 시작 덱을 편집하고 AI 대전을 시뮬레이션할 수 있다.

개발 서버에서 직접 대전할 때는 [E10 기준 모델](scripts/ai-training/baseline/e10.json.gz)을 사용한다. 4,800판을 사전학습한 모델 중 검증 손실이 가장 낮은 7에포크 저장본이다. 압축 해제한 JSON의 SHA-256은 `1a6eefcd2c2df012c7d61bbfa307e3c6fc9cb07101e0ba6b68589197d27cd6ea`이다.

- 주소 뒤에 `?ai=beam`을 붙이면 배포판과 같은 빔 AI를 사용한다.
- `?ai=local`은 로컬 실험용 `temp/ai-policy/opponent.json`을 사용한다. 파일이 없으면 빔 AI로 동작한다.
- 카드나 영웅의 규칙이 모델에 등록된 정의와 다르면 콘솔에 경고를 남기고 빔 AI로 판단한다. 배포 빌드에는 모델과 학습 코드가 포함되지 않는다.

카드 일러스트와 배경 이미지는 `public/assets/`에서 로컬로 관리한다. 체크아웃한 저장소만으로 게임을 실행할 수 있으며, 이미지 파일이 없는 경우 대체 이미지가 표시될 수 있다.

## 검증 및 빌드

```sh
npm run check
```

린트, 전체 테스트, 빌드를 순서대로 실행한다. GitHub Actions도 `main` 브랜치 푸시와 풀 리퀘스트에서 같은 명령을 실행한다. [CI 설정](.github/workflows/check.yml)

빌드만 실행하려면 `npm run build`를 사용한다. 타입과 번역을 검사한 뒤 `dist/`에 정적 파일을 생성한다. `npm run preview`로 빌드 결과를 로컬에서 확인할 수 있다.

## 개발용 대전 기록

`npm run dev`로 로컬에서 플레이하면 완료된 자유 대전·모험·도전의 학습용 원본을 `temp/ai-human-battles/`에 저장한다. 양쪽의 시작 패와 덱 순서, 비공개 정보, 멀리건부터 종료까지 확정한 행동과 승패가 포함된다. 튜토리얼, 테스트 전장, 개발자 강제 승리와 중도 이탈은 제외한다. 배포 빌드에서는 수집하지 않는다.

`npm run ai:human:extract`는 기록을 다시 재생해 전투에 나온 카드·영웅 규칙과 최종 상태가 일치하는지 확인한다. 플레이어가 직접 고른 행동 중 후보가 둘 이상인 선택을 `temp/ai-policy/` 아래 새 폴더로 추출한다. 전체 카드 목록이 바뀐 후 재검증한 기록과 제외 사유는 출력 폴더의 `manifest.json`에 남는다. 이 명령은 모델을 학습하거나 교체하지 않는다.

여러 장을 고를 때 AI는 상태와 처리 순서가 같은 사본 조합을 하나로 묶는다. 학습용으로 추출할 때 실제 선택이 출처별 48개 표본에 없으면 같은 출처와 배치 칸의 표본 하나를 교체한다. `manifest.json`의 `restored`는 교체 횟수이며 각 경기의 `restoredSteps`에 해당 행동 번호를 기록한다. 실전 정책의 선택 일치율을 평가할 때는 이 항목을 따로 구분한다.

두 폴더는 Git 추적 대상에서 제외되며 브라우저 전적과 별도로 보관된다. 브라우저의 데이터 삭제나 전적 20판 제한으로는 지워지지 않는다.

### AI 학습 대전 검색

자가 대전 원본을 로컬 SQLite 파일 `datasets/catalog.sqlite`에 등록하면 덱·선후공·턴·카드·전장 상태를 조합해 판단을 찾을 수 있다. 아래는 PowerShell에서 등록된 훈련 자료 중 후공 8번째 자기 턴부터 덱이 빈 상황을 조회하는 예다.

```powershell
npm.cmd run ai:catalog -- stats
npm.cmd run ai:catalog -- search --split train --seat second --timing active --from-turn 8 --max-deck 0 --limit 1
```

DB와 데이터셋은 Git 추적에서 제외한다. 처음 등록할 때는 [등록·검색·학습용 추출 안내](scripts/ai-training/README.md#sqlite-대전-검색)를 참고한다. 직접 SQL로 조회할 때는 [DB 명세와 예제](scripts/ai-training/catalog/SCHEMA.md)에서 키와 각 열의 의미를 확인할 수 있다.

### LLM 대전 CLI

`npm run ai:play`로 대화형 CLI를 열면 한쪽은 입력한 명령으로, 상대는 지옥불 난이도 빔 AI로 플레이한다. 별도 서버나 모델 API 호출은 없다. CLI에서 플레이한 모든 경기는 LLM 자료로 분류된다.

```text
decks
start deck-empire hellfire-abraham
mulligan
state
```

- `help`로 명령을 확인한다. 매 턴 처음에는 전체 전장을, 같은 턴에는 변경된 줄과 다음 명령을 표시한다. `state`로 전체 전장을 다시 본다.
- `H1`은 패의 첫 카드, `A1`과 `E1`은 아군과 적군의 첫 칸이다. `inspect H1`은 영어 규칙 데이터를, `inspect H1 ko`는 한국어 효과를 보여준다. `inspect A`와 `inspect E`로 영웅 능력을 확인한다. `deck`, `grave`, `exile`로 남은 덱 구성과 무덤, 유폐 공간을 본다.
- `mulligan H1 H3`은 두 장을 교체한다. `mulligan`은 전부 유지한다. `play H1 3`은 하수인을 3번 칸에 낸다. 효과 대상을 고를 때는 `choose E2`, `choose H2 H4`처럼 입력한다. 숫자만 쓰면 화면의 선택지 번호다. 선택이 선택 사항이면 `choose done`으로 건너뛴다. `cancel`은 확정 전 입력을 취소한다.
- `attack 3 hero`는 3번 칸에서 적 영웅을 공격한다. `end`로 턴을 넘긴다. 상대가 행동하는 도중에도 내 선택이 필요하면 입력을 기다린다.
- `quit` 후 `resume`으로 이어서 플레이한다. 한 번에 한 세션만 실행한다. `archive`는 현재 저장본을 별도 파일로 옮겨 새 대전을 시작할 수 있게 한다. 미완료 기록은 학습에 포함되지 않는다.
- 완료한 경기는 자동 재생 검증 후 `temp/ai-llm-battles/records/`에 저장된다. `extract`로 `temp/ai-llm-battles/datasets/`에 학습 자료를 생성한다. 원본과 자동 저장 파일은 비공개 정보가 포함된 재생용 자료이므로 플레이 중에는 CLI로만 전장을 조회한다.

### 판단 국면 추출 및 풀이

공식 덱으로 진행한 빔 대전 로그와 현재 버전의 정책망을 사용한다. 아래 경로는 예시다.

```sh
npm run ai:cases -- temp/run temp/model.json mixed 100
npm run ai:cases -- temp/run temp/model.json lethal 20
npm run ai:play -- case temp/ai-cases/CASE_DIRECTORY
```

- `mixed`는 훈련 시드의 대전에서 행동 불일치 25%, 다른 행동과의 점수 차이가 작은 판단 20%, 드문 효과 25%, 연계 가능성 20%, 무작위 10%를 목표로 추출한다. 부족한 수는 무작위로 보충한다. 한 경기당 최대 한 문제를 추출하고 덱별로 나누어 고른다.
- `lethal`은 빔이 승리한 턴의 처음부터 지정한 정책망을 실행해 그 턴에 이기지 못한 국면을 추출한다. 무작위 효과를 포함한 원래 전투 상태에서의 결과이므로 다른 난수에서도 승리가 보장되지는 않는다.
- 출력된 국면집 경로로 CLI를 열고 `next`로 시작한다. 일반 대전 명령을 사용해 한 행동이나 한 턴을 풀고 `submit`으로 제출한다. `skip`은 건너뛰고 `progress`는 진행률을 표시한다. 선택 중에 종료해도 같은 경로에서 재개한다. 원본 파일은 비공개 정보를 포함하므로 풀이 중에는 CLI 출력만 사용한다.
- `npm run ai:cases:export -- temp/ai-cases/CASE_DIRECTORY`는 제출한 수순을 재생해 해당 턴의 행동으로 승리한 경우만 국면집의 `datasets/`에 저장한다. 턴 종료 후 다음 입력 전에 자동으로 확정된 승리도 포함한다. 학습 라벨에는 풀이자 선택만 포함하고 Attention 입력은 `entities/`에 따로 저장한다. 학습과 실전 모델 교체는 자동 실행하지 않는다.

## 기술 스택

| 영역 | 기술 |
| --- | --- |
| 화면 | React, TypeScript, CSS |
| 전투 엔진과 AI | TypeScript |
| 개발 서버와 빌드 | Node.js 24, npm, Vite |
| 검증과 CI | `node:test`, Oxlint, TypeScript 컴파일러, GitHub Actions |

## 데이터 중심 설계

카드·영웅·덱은 JSON으로 정의한다. 카드 효과의 발동 시점, 조건, 대상, 수치와 실행 순서를 데이터에 명시하고, 전투 엔진은 공용 효과 처리기로 판정한다. 기존 효과를 조합해 표현할 수 있는 카드는 데이터 정의만으로 추가할 수 있다. [효과 개발 가이드](docs/effect-development-guide.md)

전투 화면은 엔진이 제공하는 합법 행동을 표시하고 사용자 선택을 엔진에 전달한다. 브라우저 게임과 Node.js 테스트·AI 시뮬레이션은 같은 전투 엔진과 카드 데이터를 사용한다. [전투 규칙](docs/battle-rules.md)

## 프로젝트 구성

| 경로 | 역할 |
| --- | --- |
| `src/game/` | 전투 엔진, 덱 규칙, 모험 진행과 AI |
| `src/ui/` | React 화면과 입력 처리 |
| `src/data/`, `src/catalog/` | 카드·영웅·덱 JSON과 데이터 로딩 |
| `src/locales/` | 게임 화면과 카드 설명의 번역 데이터 |
| `src/workshop/`, `src/storage/` | 카드·영웅 제작 규칙과 브라우저 저장 |
| `scripts/`, `tests/` | 개발 도구, AI 시뮬레이션과 자동 테스트 |

## 참고 문서

- [전투 규칙](docs/battle-rules.md)
- [효과 개발 가이드](docs/effect-development-guide.md)
- [게임 문구 작성 지침](docs/text-style-guide.md)
- [AI 평가 가중치](docs/ai/ai-weights.md)

## 라이선스

마기의 나라 TCG는 원작자 이르메의 2차 창작 가이드라인을 따르며, 그에 따라 이 프로젝트의 상업적 이용을 금지한다. [마기의 나라 CYOA](https://thelandsofmagi.neocities.org/landsofmagi/)

이 프로젝트의 자체 소스 코드에는 **PolyForm Noncommercial License 1.0.0**을 적용한다. `original-app/`에 보존된 원본과 인계받은 원작 자료, 폰트와 아이콘 등 제3자 리소스에는 각각의 권리자가 정한 이용 조건을 적용한다. [라이선스 전문](LICENSE)

## 리소스 출처

### 카드 종류 아이콘

- 하수인 · [Hood designed by Magnific from Flaticon](https://www.flaticon.com/kr/free-icon/hood_3786543)
- 프로젝트 · [Map designed by adriansyah from Flaticon](https://www.flaticon.com/kr/free-icon/map_4671636)
- 장비 · [Breastplate by Lorc, Game-icons.net](https://game-icons.net/1x1/lorc/breastplate.html) · [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)

하수인과 프로젝트 아이콘은 화면에서 밝은 색으로 표시한다. [아이콘별 라이선스 및 배포본 출처 표기](public/assets/ATTRIBUTIONS.txt)

### 글꼴

- [나눔손글씨 와일드 라이선스](public/fonts/nanum-wairdeu/OFL.txt)
- [Pretendard 라이선스](public/fonts/pretendard/OFL.txt)
