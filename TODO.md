# TODO (FE)

- 기준일: 2026-12-01
- 확인 범위: FE PR·Issue 상태는 GitHub에서 직접 조회했다(`gh`). BE·docs의 Issue(#157·#166·#170)와 PR도 GitHub에서 읽었다. BE #157은 BE PR #171로 `main`에 병합됐고 계약은 docs #33(`66e38b7`)이다. 로컬 `be/` 체크아웃은 오래되어 BE 코드는 GitHub 기준으로 본다. 실제 서버·운영 배포 검증은 하지 않았다.
- 확인한 source: FE `origin/main` **`89e79a3`** (#60 병합). 11/29 현행화의 BE `origin/main` `5e70c84`, AI `develop` `c9e8d52`, docs `main` `9c6cb86` 대조 결과는 그대로 둔다.
- 열린 FE PR: #61 → #62 → #63 (12/01 Galaxy 결정, 차례로 쌓음. B5-1). 이 TODO 갱신 PR은 `main`에서 따로 시작했다.
- 기존 문서에 기록된 파이널 데모 일정은 **2026-12-04(금)**이다 (`../docs/product/overview.md`, `../docs/team/current-decisions.md`). 일정 변경 여부는 별도 확인이 필요하다.

체크된 항목은 로컬 source에 구현이 있다는 뜻이다. mock·단위 테스트·실제 BE/AI·운영 검증을 서로 구분한다. 아래 우선순위는 이번 현행화의 제안이며 새로운 팀 합의를 뜻하지 않는다.

## A. 현재 연결 상태와 완료한 작업

### 연결 상태

| 영역                         | 현재 로컬 상태                                                                | 남은 확인                                                  |
| ---------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------- |
| FE API 주소                  | 점검 당시 `.env.local`은 `http://localhost:8080/api`                          | 개인 설정이며 커밋하지 않음. 실제 BE 실행·응답은 별도 확인 |
| 로그인·주제·노트·검색        | FE와 BE 구현 있음                                                             | 실제 브라우저에서 인증·저장·재접속·충돌 검증               |
| 분석·추천·챗봇·페이지 그래프 | BE `dev`에 API와 처리 코드 있음                                               | 실제 AI 연결 및 FE 통합 검증                               |
| AI 활성화                    | BE 기본값 `CAPSTONE_AI_ENABLED=false`. 점검 당시 BE `.env`에는 해당 변수 없음 | 실행 환경의 override·설정·readiness와 `/capabilities` 확인 |
| Galaxy 그래프·검색           | BE `origin/main`과 docs `main`에 경로·계약 구현됨. 로컬 BE `dev`에는 없음     | 최신 BE 실행 기준 선택, FE 타입·표시·실제 데이터 연결      |
| 폴더 계층                    | BE `origin/main`에 생성·이동·부모별 정렬·삭제 시 한 단계 올리기 구현          | FE의 평면 목록·전체 정렬·삭제 안내를 트리 계약에 맞추기    |
| OCR                          | BE 업로드·변환 API와 worker 기반 있음. 기본 `DocumentConverter` 구현 없음     | 실제 엔진·FE 흐름 연결. 환경변수만으로 엔진이 생기지 않음  |

기존의 “BE에는 그래프·추천·변환 API가 없고 분석은 항상 503” 설명은 위 BE source에는 맞지 않는다. `/analysis`와 `/recommendation-jobs`는 각각 구현되어 있으므로 호출 경로 신설 요청을 다시 할 필요는 없다. AI-off 또는 설정·readiness 실패 시에는 계속 `AI_UNAVAILABLE`이 가능하다.

### 구현 완료 (기존 병합 대기·이전 계획 정리)

- [x] 페이지 그래프의 주제별 묶음 배치 제거 — `72e6fda` (#26). 주제별 색·필터에 필요한 데이터 유지 여부는 D에 남김.
- [x] 재분석 시 카드 유지·새 추천 합치기·현재 카드와 앞 순서 고정·최대 5장 — `b24d3ec` (#28), `src/lib/recommendations.ts`.
- [x] stale·evidence_lost 안내와 응답 차단, revision 갱신 처리 — `5f49630`, `0374e33`, `066958f` (#29·#33 관련).
- [x] 공통 `EvidenceQuote` — `f4a20fc` (#30), `src/components/EvidenceQuote.tsx`.
- [x] 분석 요청 debug 버튼 — `915a0fa`, `a4cb3b3` (#40·#42). 현재 Dockerfile은 배포 빌드에서도 표시하도록 설정함. 최종 사용자 기능·위치는 C에서 결정.
- [x] Galaxy 2D·단계 이동·검색의 FE/mock 구현 — `cac31dd`, `54cceca` (#44·#46 관련). 실제 BE 연결 완료를 뜻하지 않음.
- [x] 그래프 "이해 안 됨" 표시(#49), 개발자 로그 대시보드(#50), MCP 연결 동의 화면(#54)과 로그인 경로 통합 — #60으로 병합(`89e79a3`). #56·#59는 #60과 중복이라 닫음. OAuth 메타데이터 프록시(#55)는 #58로 병합.
- [ ] Issue #49·#50이 아직 OPEN이다(#60 본문이 `Closes`로 잇지 않아 자동으로 닫히지 않음). 사람이 확인 후 닫는다.

#26·#28·#29·#30·#32·#45·#53·#57·#58·#60은 GitHub에서 MERGED를 확인했다(2026-12-01).

## B. 다음 작업

권장 순서: **B2 계약·타입 갱신 → B5 폴더 정렬·삭제 호환 및 Galaxy 연결 → B1 실제 BE/AI 통합 → B3 복구·사용성**. B4 OCR·3D는 데모 범위 결정 후 진행하고 B6은 통합 검증에 활용한다. 기존 코드가 참조하는 B3·B5 번호는 유지한다.

### B1. 실제 BE·AI 연결 검증

- [x] 입력 기준 추천 트리거: 마지막 입력 후 5초, 계속 입력하면 첫 입력부터 최대 30초. 저장 완료 후 요청·동일 version 생략·노트 이동 후 타이머 유지·가져오기 즉시 요청 — `src/data/recommendTrigger.ts`, 관련 테스트 (#32).
- [x] FE의 추천 요청 경로와 BE `RecommendationController` 경로 일치: `POST /notes/{id}/recommendation-jobs`, `GET /recommendation-jobs/{id}`.
- [ ] 실제 BE에서 로그인 → refresh → 주제·노트 생성 → 자동 저장 → 새로고침 → 검색·이동·삭제 확인. 저장 409·삭제 404·로그인 만료 시 자동 저장 중단도 확인.
- [ ] BE/AI 담당과 실제 AI 설정·인증·profile·정책·attestation·예산·readiness를 맞추고 `/capabilities`의 세 boolean을 확인. `CAPSTONE_AI_ENABLED=true` 하나만 바꾸면 완료되는 구조가 아님.
- [ ] 실제 AI로 입력 → 저장 → 분석·추천 완료 → 카드 표시 → 챗봇 → 삽입·피드백 → 그래프 반영을 확인. 자동 분석과 추천 요청이 함께 발생할 때 작업 중복 여부도 확인.
- [ ] AI-off·연결 실패·시간 초과·추천 없음·오래된 근거 응답을 확인하고 mock 결과와 실제 연동 결과를 따로 기록.

근거: `../be/src/main/java/com/example/capstone/analysis/service/AiActivationService.java`, `../be/src/main/java/com/example/capstone/candidate/controller/RecommendationController.java`, [AI 설정 문서](../docs/development/ai-runtime-configuration.md). 기존 로컬·합성 대역 인수 기록은 실제 provider·모델 품질·운영 활성화 증거가 아니다.

### B2. 추천 계약과 오류 상태 대조

- [x] `RecommendationJob.outcome`으로 추천 있음·추천 없음·분석 실패 구분 (#33). mock의 `--fail-analysis`, `--ai-off` 지원.
- [x] FE는 생성 타입의 `freshness`·`revision`, `RECOMMENDATION_STALE`·`REVIEW_CONFLICT`를 사용. 과거 가정 필드 `status` 추가 계획과 중복 docs PR 초안 작업은 제거.
- [x] 챗봇 FE SSE 처리와 BE 공개 `POST /recommendations/{id}/chat` 구현 있음. 실제 연결 확인은 B1에 포함.
- [ ] FE 생성 타입의 기준 계약과 현재 docs/BE 계약을 대조하고 추천·챗봇·그래프 응답 및 오류 코드 차이를 정리. docs `main` `9c6cb86`에는 추천·챗봇·Galaxy·검색·폴더 계층 계약이 들어왔다(docs #28~#31). 이전의 “추천 경로 없음” 차단 사유는 해소됐다. 일부 `fe-draft` 표시와 미결 항목은 남아 있으므로 구현 상태와 승인 상태를 구분한다.
- [ ] docs `main` `9c6cb86`을 기준으로 `DOCS_CONTRACT_PATH=../docs/api/openapi.yaml npm run gen:api` 실행 후 타입·mock·호출부를 함께 맞추기. `Topic.parentId`, `TopicMove`, 부모별 `TopicOrder`, Galaxy·검색의 confused 관련 필드가 핵심이다. 이 현행화에서는 생성 파일을 바꾸지 않음. PR 설명에 계약 source를 기록.

관련 기록: docs PR #17·#22, BE #74·#75·#77·#78. 과거 결정 기록과 현재 원격 PR 상태는 구분한다. `gen:api` 기본 경로는 `../capstone_docs/api/openapi.yaml`이므로 이 작업 공간에서는 명시적인 경로가 필요하다.

### B3. 추천 카드 삽입의 복구·사용성

- [x] 기존 TODO에 기록된 11/18 변경 반영: “이해함” 버튼 대신 카드를 블록 사이에 삽입 → `PUT /notes/{id}` 저장 성공 → `feedback {action: understood}` (#43·#45).
- [x] 키보드로 집기·위치 이동·삽입·취소, 저장 실패·피드백 실패 시 다시 시도 흐름 구현.
- [ ] 미완료 삽입 상태의 복구 방식 결정·구현. `src/features/recommend/insertFlow.ts`는 메모리에만 보관하므로 새로고침 후 같은 카드 재삽입으로 본문이 중복될 수 있음. 저장 성공·피드백 실패 후 새로고침하는 경우를 검증.
- [ ] 해당 노트가 닫혀 있거나 다른 노트가 열려 있을 때, 대상 노트를 여는 안내 등 삽입 경로 결정·구현.
- [ ] 긴 노트에서 dragover마다 `blockBoundaries`를 다시 계산하는 비용 실측 (`src/features/editor/recommendDrop.ts`). 지연이 확인되면 문서 변경을 고려한 캐시 등 최소 수정 후 재검증.
- [ ] 삽입한 인용 블록이 다음 분석에서 중복 추출되는지 실제 AI로 확인하고 FE·BE·AI 처리 범위 결정 (BE #142 관련).
- [ ] `understood`의 그래프 반영을 실제 연결로 확인. BE에는 accept 검토 기록 코드가 있으므로 “그래프 반영 코드 없음”으로 단정하지 않음.

본문 형식은 결론·A·B·외부 지식·URL의 인용 블록이며 첫 줄은 `**새로 이해한 지식**`이다. 이전의 별도 “문서에 추가할까요?” 허용 화면 계획은 현재 작업에서 제외한다.

### B4. 파일 가져오기·OCR 연결

- [x] FE는 `.md`·`.markdown`·`.txt`를 UTF-8로 읽어 노트 생성. 제목 중복 번호 처리·완료 후 추천 요청 구현 (`src/features/import/`).
- [ ] OCR을 이번 데모에 포함할지 및 지원 형식 확정 후 FE 작업 범위 결정.
- [ ] OCR 포함 시 원본 업로드 → 변환 접수·상태 조회 → 결과 확인·수정 → 노트 확정 흐름 구현. 현재 FE에는 변환 API 클라이언트·해당 화면이 없음.
- [ ] 실제 OCR 엔진 adapter와 실행 환경 준비를 BE/AI 담당에게 확인하고 PDF·이미지 성공·실패·취소·만료를 통합 검증.

근거: [OCR 설정·로컬 인수](../docs/development/ocr-runtime-configuration.md). BE 기본 변환은 꺼짐이며, 공개 업로드·변환 기반과 실제 OCR 엔진 인수는 별개다. 지원 형식은 C와 함께 결정한다.

### B5. Galaxy 그래프 (FE #44)

- [x] 2D·단계 이동·검색, mock `npm run mock -- --galaxy-demo`.
- [x] `GALAXY_REFRESH_REASONS`·`refreshGalaxy`로 갱신 사유 통합: 추천 완료·모든 피드백 성공·주제 생성/삭제/이름 변경·노트 삭제/주제 이동. 본문 저장만으로 갱신하지 않음.
- [x] BE #141·#143·#144의 구현과 docs 계약을 원격 main 이력에서 확인. 더 이상 API 신설·계약 작성 대기가 아님. 단, 실제 서비스에 배포됐는지는 확인하지 않음.
- [ ] 최신 BE 실행 기준을 정하고 실제 Galaxy·검색 연결 검증. 로컬 `be/dev`에는 없으므로 pull 성공만으로 이 경로를 사용할 수 있다고 보고하지 않음.
- [ ] **운영(https://capsnote.art)의 실제 BE로 Galaxy 단계 이동(최상위 → 하위 주제 → 키워드)과 검색(도착·미분류·같은 이름 경로)을 확인 (#52).** #52는 로그인이 필요해 실제 BE로 확인하지 못했다. 데모(12/04) 전에 한다.
- [x] FE main #53에서 `src/api/topicGraph.ts`·`src/api/graphSearch.ts` 및 mock을 Galaxy 계약에 맞추고 오래된 주석 정리. 전체 schema 재생성은 B2에 남김. 기존 FE 추가 가정이던 `childTopicCount`, `hasRecommended`, `topicId`, `unassigned`, `/graph/topics/none`, 검색 `origin`·미분류 `path`는 docs 계약에 반영됨.
- [x] Issue #49: 주제·미분류 `hasConfused`, 키워드·검색 결과 `confused` 표시 구현. 사용자가 선택한 “기존 ◆·주제 색 유지 + ?·이해 안 됨 문구”를 적용하고 점선 테두리 및 키워드 문서 목록 문구를 추가. API 타입·mock 필드는 선행 #53에 포함됨. 점선 테두리는 12/01 결정으로 빨간 바깥 링으로 바뀐다(B5-1, #61).
- [x] Issue #49: 모든 피드백 성공 후 이전 Galaxy·검색 조회를 취소하고 무효화. 실패 시 서버 상태 유지. mock에서 confused → known/understood 해제·다중 추천 유지·근거 소실을 검증. 실제 BE/AI 통합·브라우저 시각 검증은 미완료(이번 실행의 브라우저 접근 호스트 불가).
- [ ] 폴더 사이드바 트리: `Topic.parentId`로 구성, 하위 폴더 생성·이동·펼치기 구현. 생성은 `parentId`, 이동은 `PUT /topics/{id}/parent {parentId}`를 사용하며 자기 자신·자손으로 이동 오류도 처리.
- [ ] **폴더 정렬 계약 우선 수정**: 현재 `reorderTopics(topicIds)`는 전체 목록을 보내지만 BE는 `{parentId, topicIds}`로 같은 부모의 직계 자식 전체만 받음. 계층 데이터에서 전체 ID를 보내면 `TOPIC_ORDER_CONFLICT`가 날 수 있음. 409의 `details.current`로 트리를 갱신하는 흐름도 확인.
- [ ] 폴더 삭제 안내·캐시 갱신 수정: 이제 직계 하위 폴더와 소속 노트를 지운 폴더의 부모로 한 단계 올림. 최상위 삭제 때만 노트가 미분류로 감. `NOTE_TITLE_TAKEN` 및 `TOPIC_NAME_TAKEN` 충돌을 처리하고 기존 “항상 미분류로 이동” 안내를 바꾸기.
- [ ] 주제 이동 API 연결 시 mutation 성공 뒤 `refreshGalaxy(qc, 'topicMoved')` 호출. 현재는 자리만 있음 (`src/data/queries.ts`).
- [ ] 노드 키보드 선택 구현. 현재 경로·줌 버튼과 검색의 키보드 이동은 가능하지만 그래프 노드 직접 선택은 불가. 페이지 그래프도 확인.
- [ ] 줌·검색 이동 실측 후 필요할 때 조정: `GALAXY_LEVEL_ZOOM=1.8`, `GALAXY_LEVEL_QUIET_MS=400`, `GALAXY_WHEEL_FRESH_MS=300`, `GALAXY_SEARCH_STEP_MS=350`, `GALAXY_ARRIVAL_ZOOM=1.4`.
- [ ] 2D/3D 토글과 라이브러리 검토 — 기본 연동 이후 우선순위·데모 포함 여부 결정.

#### B5-1. 12/01 Galaxy 결정 (Figma `05 Wireframes · 3단 레이아웃` W3-23a·b·c)

결정: 선 = 두 키워드의 개념 사이에 AI가 뽑은 관계(evidence_lost 제외)가 하나 이상. 주제–하위 주제 계층은 선으로 그리지 않고 단계 이동으로 둔다. 아래 PR은 차례로 쌓여 있다(#61 → #62 → #63). 앞 PR이 병합되면 다음 PR의 base를 `main`으로 바꾼다.

- [ ] **#61 이해 안 됨 표시 변경** (BE 의존 없음): 노드 모양·색은 그대로 두고 빨간 바깥 링 + 라벨 아래 빨간 `? 이해 안 됨`(`color-status-danger`, 전역 토큰으로 옮김). 검색 결과·키워드 팝업 문구도 빨강. 리뷰·병합 대기.
- [ ] **#62 다른 주제 키워드(손님, B안)** (계약 확정: docs #33 · BE #171, BE `main`에 있음): 빈 원 + home 주제 색 테두리 + `DB ↗`, 손님과의 선은 점선, 손님끼리 선 없음. 손님 팝업(관계·근거 문장·노트 열기·`DB에서 보기 →`), 누른 손님의 선 진하게, 상단 요약 `다른 주제 키워드 N`. 리뷰·병합 대기.
- [ ] **#63 "이해가 안 됨" 지식 노드 ◇** (mock): 빈 마름모 + 빨간 테두리·이름 + `? 이해 안 됨`. 경로 키워드와 실선(주제 안)·점선(손님). understood면 ◆, known·근거 소실이면 BE가 뺀다. ◇를 누르면 그래프 위 팝업에 기존 챗봇(W3-03). 검색은 `키워드 ◇`. 리뷰·병합 대기.
- [x] **손님 키워드 계약 확정 (BE #157 → BE PR #171, docs #33)**: `KeywordNode.external`·`homePath`, `Edge.relationCount`·`evidence`(최대 3개). 이름·모양이 #62의 가정과 같아 코드 변경 없이 주석·mock만 정리했다. 손님은 관계 수가 많은 순으로 최대 20개. FE 타입은 이전 BE 대비 선택 필드로 둔다.
- [ ] **운영에서 손님 키워드 확인 (#62 병합 후)**: 손님 빈 원·점선, 팝업의 근거 문장·노트 열기(강조), `DB에서 보기 →`.
- [ ] **계약 반영 전 가정 (BE #170)** — 계약 PR이 나오면 `src/api/topicGraph.ts`·`src/api/graphSearch.ts`의 필드와 읽기 함수(`keywordUnderstanding`·`keywordRecommendation`)만 고친다. 모두 선택 필드라 지금 BE에서는 전처럼 그린다.
  - `KeywordNode.understanding`, `GraphSearchResult.understanding` (#63)
  - `KeywordNode.recommendation` (#63): **BE #170 제안에 없는 값**. ◇의 챗봇에 추천 id·내용이 필요하고 계약에 추천 단건 조회가 없어 사용자 결정으로 가정했다. BE #170에 덧붙일 요청 초안은 #63 설명에 있다(이슈에는 올리지 않음).
- [ ] BE #170 논의 항목의 결과 반영: ◇의 소속 주제(근거 노트가 두 주제에 걸칠 때), known 처리(제거/숨김).
- [ ] 다크 테마에서 주제 색 topic-2(`#f08257`)와 `color-status-danger`(`#f0796c`)가 비슷하다. 링을 띄워 구분은 되지만 색은 디자인 확인 (#61).
- [ ] 챗봇 팝업 크기(380×600)와 손님 팝업 문구 일부는 Figma 값이 아니라 패널·기존 말투에 맞췄다. 디자인 확인 (#62·#63).
- [ ] 기존 문제: 개발 모드(StrictMode)에서 아직 열리지 않은 노트로 근거 이동(W3-12)하면 강조가 바로 사라진다. 노트를 받은 뒤 처음 그려지는 본문 편집기만 StrictMode가 다시 만들고 `NotePane`의 강조 effect는 다시 돌지 않는다. 운영 빌드에서는 유지된다(`vite preview`로 확인). 추천 카드의 근거 이동도 같은 경로다 (#62에서 발견).

근거: docs `api/openapi.yaml`의 `Topic`·`TopicMove`·`TopicOrder`·`TopicGraph`·`GraphSearch`, BE `origin/main:concept/controller/GraphController.java` 및 주제·그래프 DTO. Galaxy 404 시 페이지 그래프 fallback, 검색 404 시 비활성 안내는 구버전 BE 대응으로 유지할 수 있다. 최신 BE에서의 실제 응답·탐색·검색 도착·미분류·동일 이름 경로는 별도 검증한다.

### B6. 최신 AI·개발자 API를 고려한 연동 검증

- [ ] 최신 AI profile 선택을 BE 담당과 확인. AI `develop`에는 학생 모델·Decisions·관계 pairs·LLM 2단계 추출과 `extract-default`, 내부 `/pipeline` 조회·변경 API가 추가됨. BE `origin/main`의 코드 기본 추출 profile은 여전히 `extract-det-3`이며 설정으로 바꿀 수 있음. AI pull만으로 BE가 새 profile을 쓴다고 가정하지 않음.
- [ ] 점진적 추출을 채택하는 경우 빠른 결과 → 정밀 결과 교체 중 카드·그래프·원문 근거의 version·revision 갱신을 검증. 채택·BE 대응 여부를 먼저 확인하며 FE가 내부 AI API를 직접 호출하는 기능은 추가하지 않음.
- [ ] 카드 외부 지식 통합 확인: BE `origin/main`에 외부 지식 비동기 조회·저장이 있고 AI에도 `/external-knowledge`가 구현됨. AI는 기본 꺼짐이며 FE는 summary·sourceUrl 표시 코드가 있음. null·지연 후 추가·출처 링크 표시를 실제 연결로 확인. 과거 FE 주석의 “AI는 항상 null”은 후속 코드 작업에서 정리.
- [ ] 통합 점검 시 필요하면 BE의 개발자 전용 분석 작업 목록·상세 API(#159)를 이용해 실패 단계를 확인. 계정 분석 초기화 API(#158)는 별도 명시적 요청이 있을 때만 사용. 사용자용 화면 추가는 이번 작업 범위가 아님.

근거: [AI BE 연동 가이드](../ai/docs/be-integration.md), [AI 외부 지식 문서](../ai/docs/external-knowledge.md), docs `api/openapi.yaml`의 `/developer/analysis-jobs`·상세·`analysis-reset`. AI `/pipeline`은 AI 쪽 제안 operation이며 공개 FE API가 아니다. 최신 release manifest·배포 workflow 존재는 현재 운영 상태 검증과 구분한다.

## C. 다른 쪽 결정·확인 대기

- [ ] 동시성 S1~S4 — BE·팀. 기존 11/04 회의 기록 이후 확정·구현 여부를 담당자에게 확인. 코드 존재만으로 합의 완료를 주장하지 않음.
- [ ] 분석 버튼의 최종 위치·노출 여부 — 팀. 현재 개발 모드 및 Docker 배포 빌드에는 debug 버튼이 표시됨.
- [ ] 지원 파일 형식·OCR 데모 범위 — 팀·BE·AI. 현재 FE 텍스트 가져오기와 BE PNG/JPEG/PDF 원본 업로드의 범위가 다름.
- [ ] 추천 후보 지문·순서·근거 갱신 규칙의 남은 초안·미결 항목 — BE·docs. docs `main`에 계약은 합류했으며 실제 응답 정합성은 B2에서 확인.
- [ ] 글꼴 최종 결정 — 디자인. 현재 적용된 글꼴과 최종 합의 여부를 구분.
- [ ] 챗봇 답변 중·실패 상태 디자인 — 디자인. 현재 기존 Banner·말풍선으로 최소 표시.

이전의 “분석/추천 경로 신설 대기”, “outcome 미정”, “이해함의 문서 반영 방식 미정”, “챗봇 공개 API 없음”은 현재 코드와 맞지 않아 제거했다. 남은 통합 확인은 B1~B3에 둔다.

### C-MCP. MCP 연결 동의 (FE #54, BE #163)

- 계약 반영 전 가정: `GET /oauth/requests/{request}`(`clientName`, `redirectHost`, `localClient`, `scopes`, `expiresAt`)와 `POST /oauth/requests/{request}/decision`(`approve`, `allowWrite` → `redirectUrl`)은 BE PR #165를 따랐고 docs `api/openapi.yaml`에 아직 없다. 계약에 들어가면 `src/api/oauth.ts`를 맞춘다.
- 동의 화면(`/oauth/consent`)은 Figma에 없어 로그인 카드의 틀과 말투를 썼다. 디자인이 정해지면 바꾼다.

## D. FE가 정할 것

- [ ] 그래프 데이터의 `topics` 유지 여부. 묶음 배치는 제거됐지만 주제 색·필터와 `GraphNode.topicId` 사용을 고려해 판단. `src/api/schema.gen.ts`의 `TBD: topics 유지 여부`는 계약 확정 뒤 재생성으로 정리. docs 변경은 초안으로 제안하며 다른 저장소를 직접 수정하지 않음.
- [x] 추천 30초 상한의 시작점: 마지막 요청(또는 처음) 뒤 첫 입력부터 (#32), `src/data/recommendTrigger.ts`.

## E. 작업 검증·기록

- 코드 변경 뒤 필수: `npm run typecheck && npm test && npm run lint`.
- 문서 형식 확인: `npx prettier --check TODO.md`, 변경 범위 확인: `git diff --check`.
- mock 시나리오는 [README.md](README.md)의 옵션을 사용하고 실행 옵션·확인 결과를 기록.
- 실제 연동 검증에는 FE·BE·AI 커밋, 계약 source, 활성 기능, 검증 시나리오와 결과를 기록. secret 값은 기록하지 않음.
- 이 현행화는 문서 수정이다. 실제 브라우저·BE/AI 통합·운영 배포 검증을 완료 처리하지 않는다. AGENTS.md·README.md의 오래된 BE/API 설명은 별도 현행화 대상으로 남긴다.

## F. 개발자 로그 대시보드 (FE #50)

- [x] 사용자가 `/dev/logs` 별도 경로 + 조회 전용을 선택. 일반 앱의 진입 버튼·초기화/삭제 기능은 추가하지 않음.
- [x] Figma WD-01·WD-02·WD-03·로딩·빈 결과·실패 필터·성공 상세·Dark의 design context와 screenshot 확인.
- [x] docs `main` `9c6cb86`의 개발자 목록·상세 API 클라이언트, 상태·기간 필터, 현재 페이지 검색·통계·이전/다음·새로 고침 구현. 상세에는 단계·실패 위치·입력 캐시·결과·피드백 이벤트 집계를 표시.
- [x] 기존 로그인과 OAuth 복귀 연결, BE `FORBIDDEN` 처리. 오류·권한 거부·오프라인 재조회 대기 시 과거 데이터 비노출. 세션 만료 시 개발자 로그를 내리고 다시 로그인 버튼 제공.
- [x] 기본 mock은 FORBIDDEN, `--developer-demo`·`--developer-empty`에서 합성 목록·상세 제공. AI-off와 독립이며 실사용자 데이터는 없음.
- [x] #60에서 임시 DB의 실제 BE로 `/dev/logs` 빈 목록·refresh 재접속·비개발자 권한 거부 화면을 브라우저로 확인. mock으로 목록·실패 상세·필터·페이지 이동도 확인.
- [ ] 운영 배포에서 실제 개발자 계정으로 BE 연동·권한 회수·로그인 복귀를 검증.
- [ ] 키보드·뒤로 가기 검증 (#60은 클릭 동작만 확인).
- 미결: 계정 분석 초기화 버튼은 이번 범위에서 제외. 추천 결론·답 없음 수·전체 통계·노트 제목은 현재 조회 계약이 제공하지 않음. 같은 createdAt의 페이지 경계 누락은 복합 커서 계약 후속 필요(README 참조).
- #50 검증: 48개 파일·510개 테스트, typecheck·lint·build·변경 텍스트 파일 Prettier·diff 검사 통과. 리뷰의 오프라인 캐시 노출·밀리초 미만 날짜 경계·만료 후 재진입 지적을 회귀 테스트로 보완. 빌드의 기존 500 kB 초과 청크 경고는 남음.
