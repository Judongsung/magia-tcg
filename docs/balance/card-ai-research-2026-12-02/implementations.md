# 디지털 카드 게임의 대전 AI 구현

같은 카드 게임에서도 연습 상대, 모험 보스, 대회용 에이전트는 서로 다른 문제를 푼다. 다음은 제작자 발표, 원문 기술 기사, 연구자가 공개한 실험을 판본별로 대조한 결과다.

| 게임·판본 | 공개 자료에서 확인한 방식 | 마기아에서 검증할 질문 |
|---|---|---|
| 하스스톤 초기 대전 AI, GDC 2014 | 플레이어와 같은 행동 목록, 가벼운 점수 평가, 제한적인 처치 연계 탐색 | 매번 깊이 읽는 비용에 비해 승률이 얼마나 오르는가? |
| 매직 *Duels of the Planeswalkers*, 2009 | 자신의 행동과 상대 대응을 전개해 미래 점수를 첫 수에 반영하고 실제 상태가 변하면 다시 판단 | 공개된 상대 대응에 계산을 배정할 가치가 있는가? |
| 매직 *Arena*, Sparky | 신규 플레이어가 조작을 익히고 덱을 시험하는 봇 대전 | 용도와 난이도를 어떤 지표로 구분할 것인가? |
| 레전드 오브 룬테라, 초기 AI 대전·챔피언의 길 | 초반 매칭·드로우·행동을 별도로 조정하고 PvE 전투를 덱·능력·성장과 함께 설계 | 정책을 교체하는 효과와 적 전투 조건을 조정하는 효과의 크기는 어떻게 다른가? |
| 프리즈마타 | 국면별 전략을 조합해 완성된 턴 후보를 만들고 상위 탐색에서 비교 | 모든 합법 수를 같은 깊이로 펼치는 대신 계산을 어디에 집중할 것인가? |

## 하스스톤

초기 개발을 담당한 Brian Schwab은 여러 실력대의 플레이어를 인터뷰해 중급 플레이어의 판단을 목표로 삼았고, 플레이어에게 제공하는 행동 선택지를 AI에도 전달했다고 설명했다. 일반 행동은 단순 점수로 골랐고 미리 짜 둔 연계는 두 장으로 처치하는 경우로 한정했다. 난이도 조절에는 응답·멀리건·덱 구성·일부 평가 요인을 사용했다. 특히 실제 손패나 다음 난수를 몰래 읽지 않는다는 원칙을 발표 자료에 명시했다. 이 설명의 범위는 2014년 발표 당시의 시스템이다. [Schwab의 GDC 발표 자료, 6·8쪽](https://media.gdcvault.com/GDC2014/Presentations/Brian_Schwab_AI_Postmortem_Hearthstone.pdf#page=8)

연구 대회인 *Hearthstone AI Competition*은 별도 시뮬레이터 SabberStone에서 부분 관측 상태와 합법 행동을 제공한다. 따라서 대회에서 시험한 탐색·예측 기법은 마기아 실험의 근거로 사용할 수 있으나, 블리자드가 서비스에 채택했는지는 별도 근거가 필요하다. [대회 주최 측 튜토리얼](https://hearthstoneai.github.io/tutorial.html) · [Dockhorn·Mostaghim의 대회 논문](https://arxiv.org/abs/1906.04238)

## 매직 더 개더링

Stainless Games의 Patrick Buckland가 설명한 2009년 *Duels*에서는 후보 행동을 시험하고, 상대의 선택과 그 이후 결과를 평가해 최초 행동을 정한다. 예컨대 작은 생물로 공격한 후 상대가 막으면 강화 주문으로 이기는 수순이 있다. 첫 공격 시점에는 후속 주문의 가치가 반영되고, 실제 방어가 결정되면 다시 선택한다. 탐색용 게임 상태를 되돌리는 버퍼와 실제 전투에 재동기화하는 절차를 사용했다. 제작자는 덱별 전략 지식에 의존하는 행동에는 한계가 있다고도 설명했다. 아래 링크는 Wizards 발행 기술 기사의 보존본이다. [Buckland, *All about AI*, 2009-06-22](https://github.com/maxmakesmagic/ormos/blob/38de5beb47adf77ca603d1252d22720d9845b768/content/en/articles/feature/2009/06-22-duels-of-the-planeswalkers-all-about-ai.md) · [Stainless의 제품 설명](https://www.stainlessgames.com/games/magic-the-gathering)

Wizards의 *Arena* 안내서는 Sparky를 덱과 조작을 연습하는 봇으로 소개한다. 확인한 안내서에는 행동 평가식이나 탐색 방식이 공개되어 있지 않다. 또 Cowling·Ward·Powley가 여러 숨은 상태를 표본화하고 몬테카를로 트리 탐색(MCTS)을 시험한 대상은 연구용 제한판 매직이다. *Duels*, Sparky, 이 논문을 하나의 제품 구현으로 합칠 수 없다. [Arena 공식 가이드](https://magic.wizards.com/en/news/mtg-arena/magic-gathering-arena-starter-guide-2020-01-17) · [연구 논문과 원문](https://eprints.whiterose.ac.uk/id/eprint/75050/)

## 레전드 오브 룬테라

2019년 탐험 프리뷰 패치에서는 명백한 치명 피해를 방어하는 빈도를 높이고, 체력이 가득 찬 유닛을 회복하는 등 이득 없는 주문 사용을 줄였다고 설명한다. 공식 패치 글을 옮긴 보존본의 Miscellaneous 항목에서 해당 동작을 확인했다. 이는 전술 선택을 수정한 구체적 사례이며 내부 평가 점수나 탐색 깊이는 제시하지 않는다. [Riot 패치 노트 보존본](https://outof.games/devtracker/legends-of-runeterra/riot-blog/runeterra-blog/4663)

Riot의 1.0 패치 노트에는 초반 AI 대전의 상대 덱을 지정하고 드로우와 AI 행동을 조정한 사례가 있다. 1.4에서는 플레이어가 AI전에서 항상 선공하던 조건을 변경했다. 챔피언의 길 소개 자료에서는 시작 덱, 전투 보상, 능력, 보스전이 함께 난이도를 만든다. 대진이나 시작 조건이 바뀐 승률을 행동 알고리즘의 향상으로 해석하면 이 세 효과를 혼동한다. [1.0 패치 노트](https://playruneterra.com/en-us/news/patch-1-0-notes/) · [1.4 패치 노트](https://playruneterra.com/en-us/news/patch-1-4-notes-the-season-of-fortune/) · [챔피언의 길 소개](https://playruneterra.com/en-us/news/game-updates/the-path-of-champions-in-depth-look)

Riot 엔지니어들은 카드 설계자가 효과를 구현하는 도구와 실험용 빌드 환경을 별도로 설명했다. 이번에 확인한 이 자료와 패치 노트만으로는 대전 봇이 MCTS, 빔 탐색, 강화학습 중 무엇을 사용하는지 특정할 수 없다. 여기서 마기아로 가져온 아이디어는 AI 정책과 전투 조건을 독립 변수로 시험하는 것이다. [Riot 카드 제작 도구](https://www.riotgames.com/en/work-with-us/disciplines/engineering/engineering-tools-designers-legends-runeterra) · [Riot 실험 환경](https://www.riotgames.com/en/news/bringing-features-life-legends-runeterra)

## 프리즈마타

개발팀은 상용판에 사용된 AI와 규칙 엔진, 대전 시험 도구를 공개했다. David Churchill은 방어, 능력 사용, 구매, 돌파 등 국면마다 여러 부분 전략을 두고, 그 조합이 만든 후보 턴을 상위 탐색에서 비교하는 방식을 설명한다. 카드 한 장의 모든 대상과 순서를 열거할 때 분기 수가 커지는 문제를 줄인다. 게임 규칙이 다른 마기아에서는 공개된 아이디어와 마기아 고유의 탐색 예산을 각각 명시해야 한다. [개발팀 소스 저장소](https://github.com/davechurchill/PrismataAI) · [Churchill의 연구, 5.4.2절](https://davechurchill.ca/publications/pdf/DavidChurchill_phd_thesis.pdf#page=98)
