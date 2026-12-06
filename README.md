# capstone_code_FE

CAPSTONE 노트 앱의 앱 쪽 코드. 1주차는 웹 앱(Vite + React + TypeScript)으로 브라우저에서 개발하고, 데스크톱 포장(Electron·Tauri)은 이후에 정한다.
담당: 손의권 · 할 일과 API 계약은 [capstone_docs](https://github.com/CAUCapstoneDesignPipeline/capstone_docs)에 있다.

## 실행

필요한 것: Node.js 20.19 이상. 아래 경로는 `docs`, `fe`, `be`, `ai`를 한 폴더에 나란히 클론했다고 가정한다.

```bash
npm install
cp .env.example .env.local       # API 주소 설정
npm run mock                     # 가짜 서버 http://localhost:4010 (BE 없이 개발할 때, 터미널 따로)
npm run dev                      # http://localhost:5173
```

API 주소는 `.env.local`의 `VITE_API_BASE_URL`로 정한다.

디버그용 "분석 요청 (debug)" 버튼(`POST /notes/{noteId}/analysis`)은 `npm run dev`에서 늘 보이고, 빌드에서는 `VITE_DEBUG_ANALYSIS=true`일 때만 보인다 (사용자 기능 아님). 배포 이미지는 [Dockerfile](Dockerfile)에서 이 값을 켜고 빌드하므로 프로덕션에서도 보인다.

| 연결 대상                | `VITE_API_BASE_URL`         | 준비                           |
| ------------------------ | --------------------------- | ------------------------------ |
| 가짜 서버 (BE 없이 개발) | `http://localhost:4010`     | `npm run mock`                 |
| 실제 백엔드              | `http://localhost:8080/api` | capstone_be README의 실행 방법 |

로그인: 앱을 열면 `POST /auth/refresh`로 로그인을 이어 가고, 안 되면 로그인 화면이 뜬다.

- 가짜 서버(`npm run mock`)는 "개발용 로그인" 버튼만 있다. 누르면 바로 들어간다.
- 실제 백엔드는 BE의 `CAPSTONE_APP_URL`이 앱 주소(`http://localhost:5173`)와 정확히 같아야 한다. `127.0.0.1:5173`으로 열면 refresh가 403 `FORBIDDEN`이다. "개발용 로그인"은 BE `local` 프로필에서 `CAPSTONE_DEV_TOKEN_ENABLED=true`일 때만 보인다.

가짜 서버 두 가지:

- `npm run mock`: `mock/server.mjs`. 데이터를 메모리에 기억하고 계약의 규칙(제목 중복, `/` 금지, version 충돌, 주제 삭제 충돌)을 따른다. 화면 흐름은 이것으로 확인한다. 끄면 데이터가 사라진다. `npm run mock -- --delay 500`으로 응답을 늦출 수 있다.
  - 분석·개념·관계(draft)도 흉내 낸다. 본문에서 `**굵게**` 쓴 말이 개념이고, 한 문장 안의 개념끼리 관계가 된다. 저장하면 5초 뒤 분석을 시작해 1.5초 뒤 끝난다 (`--analysis-debounce 1000 --analysis-run 500`으로 바꾼다).
  - `npm run mock -- --fail-analysis`: AI 서버가 꺼진 것처럼 분석이 모두 실패한다. 추천 작업도 분석 실패(`RECOMMENDATION_FAILED`)로 끝난다.
  - `npm run mock -- --external-knowledge`: 추천 카드에 예시 외부 지식을 넣는다. 기본은 지금 AI처럼 `null`이다.
  - 추천 챗봇(SSE)은 카드 결론을 넣은 예시 답을 몇 글자씩 보낸다. 질문에 `끊김`을 넣으면 답 중간에 `CHAT_INTERRUPTED`로 끊긴다. `npm run mock -- --chat-off`면 챗봇이 503 `AI_UNAVAILABLE`이다.
  - 가짜 서버도 주제 계층(docs `Topic.parentId`, BE #141)을 따른다: 하위 주제 만들기(`POST /topics` `parentId`), 다른 주제로 옮기기(`PUT /topics/{id}/parent`), 부모마다의 순서(`PUT /topics/order` `{parentId, topicIds}`), 삭제 시 하위 주제·노트를 한 단계 위로.
  - `npm run mock -- --galaxy-demo`면 Galaxy 그래프(주제 단계 그래프, `GET /graph/topics`, 계약 `TopicGraph`)를 준다. 시작할 때 데모 주제(하위 주제 포함)·노트를 저장소에 만들어 사이드바 트리에도 보인다. 키워드·연결은 `mock/fakeGalaxy.mjs`의 고정 데이터이고, Galaxy의 주제 계층은 저장소를 따른다(사이드바에서 하위 주제를 만들거나 옮기거나 지우면 Galaxy에도 반영된다. 지운 주제의 키워드는 노트처럼 부모 주제로, 최상위면 미분류로 올라간다). Galaxy 검색(`GET /graph/search?q=`, 계약 `GraphSearch`)도 이 옵션일 때만 있다(같은 이름 '타임아웃'이 두 경로에, 3단계 깊이 '패킷 페이싱' ◆, 미분류 '캐시', "이해 안 됨"(`confused`) 키워드 '3-way 핸드셰이크'·'TTL'). 이 옵션이 없으면 경로가 404라 그래프 화면은 페이지 그래프를 보인다.
  - 다른 주제 키워드(손님, docs #33 · BE #157 `external`·`homePath`, 선의 `relationCount`·`evidence`): 네트워크 단계에 DB의 '트랜잭션'·'데드락', DB 단계에 네트워크의 '재시도'·'멱등성'·'타임아웃'이 빈 원과 점선으로 보인다. 손님을 누르면 관계·근거 문장·노트 열기와 "DB에서 보기 →"가 있는 팝업(W3-23b)이 열린다.
  - “이해가 안 됨”으로 답한 지식(계약 반영 전 가정 BE #170 `understanding`, 챗봇용 `recommendation`): 시작할 때 데모 추천(재시도 + 트랜잭션)을 “이해가 안 됨”으로 등록해 네트워크 단계에 ◇ '트랜잭션 재실행 조건'이 보인다. ◇를 누르면 그래프 위에 챗봇(W3-03)이 열린다. 직접 만든 추천에 “이해가 안 됨”·“이해함”으로 답해도 지식 노드(◇·◆)가 생기고, “알고 있던 내용”이나 근거 소실이면 없어진다.
  - Galaxy의 “이해 안 됨”은 노드의 빨간 바깥 링과 라벨 아래 빨간 `? 이해 안 됨` 문구, 검색 결과·키워드 문서 목록의 같은 빨간 문구로 구분한다 (#49, 12/01 결정·W3-23c). 노드의 모양·색(◆·주제 색·추천 점)은 그대로 둔다.
  - `--galaxy-demo`는 TTL·3-way 핸드셰이크에 예시 표시를 준다. 기존 데모 키워드(예: WAL)를 `**WAL**`처럼 두 노트에 써 추천을 만든 뒤 “이해가 안 됨”으로 답하면 그래프·검색에도 반영된다. 같은 추천에 “이해함”·“알고 있던 내용”으로 답하면 해제되고, 같은 키워드에 다른 confused 추천이 남으면 유지된다. 고정 예시도 해당 키워드에 실제 mock 피드백이 생기면 그 상태를 우선한다. 근거 문장은 요청마다 지금 본문과 대조하므로, 지웠다가 되돌리면 표시가 되살아난다.
  - `npm run mock -- --graph-v2-demo`면 전체 그래프 v2(`GET /graph/bridges`, 계약 `BridgeGraph`)와 기능 플래그(`GET /features`, `GET /developer/features`, `PUT /developer/features/graph_v2`)를 준다. 플래그는 꺼진 채로 시작한다. `/dev/logs`의 "기능 설정"에서 켜면 사이드바에 "전체 그래프 v2"가 나타나고, 끄면 `/graph/bridges`가 404라 v1 그래프로 돌아간다. 데이터는 `mock/fakeBridges.mjs`의 고정 연결(알고 있던 내용·근거 소실 포함)과 답 대기 추천(확인 전 연결)이다. 답 대기 추천은 `GET /recommendations`에도 나오고, 앱에서 답하면 그 종류의 연결이 된다. `--graph-v2-demo empty|pending|one|single|many`로 연결 0개, 확인 전 연결만, 연결 1개, 주제 1개, 주제 12개에 연결 40개 이상을 고른다. 이 옵션이 없으면 `/features`는 `graphV2Enabled: false`다.
  - 캔버스만 따로 볼 때는 `npm run dev`에서 `/bridge-demo.html`을 연다(테마, 데이터 변형, 들어올 때의 애니메이션 다시 재생). 운영 빌드에는 들어가지 않는다.
  - `npm run mock -- --analogy`면 비슷한 개념 추천(제안 단계, docs #55)이 켜진다. `GET /features`에 `analogyEnabled: true`, 추천 작업·`GET /recommendations`에 새 결론 카드 뒤로 `kind: "analogy"` 카드 3장(이더넷↔CPU 스케줄링, 버퍼 풀 교체↔가상 메모리, ARP와 주소 캐시↔가상 메모리)이 나온다. 시작할 때 가짜 노트 5개(네트워크·운영체제·데이터베이스 주제)를 만들고 근거 위치는 그 본문과 맞다. 답하기·챗봇은 기존 카드처럼 동작하고, `--graph-v2-demo`와 함께 쓰면 연결에 `kind`·`analogy`가 오며, `--developer-demo`와 함께 쓰면 작업 상세에 실행 기록(`analogy`)이 붙는다. 기능 플래그 `analogy`는 켜진 채 시작하고 `PUT /developer/features/analogy`(`audience` 포함)로 끄고 켠다. 끄면 이 옵션이 없을 때와 같은 응답이다. 이 옵션이 없으면 응답은 이전과 같다. 자세한 내용은 `mock/fakeAnalogy.mjs` 맨 위 주석.
  - `npm run mock -- --reminder`면 전에 배운 내용 알림(제안 단계, docs #59)이 켜진다. `GET /features`에 `reminderEnabled: true`가 오고, 시작할 때 가짜 노트 6개(컴퓨터구조·자료구조·운영체제·네트워크·데이터베이스 주제와 미분류)를 만든다. 알림은 "프로세스 스케줄러 메모"(캐시 메모리가 본문에 여러 번 나오는 노트, 미분류 예전 노트가 설명한 Round Robin)와 "웹 서버 구조"(해시 테이블이 코드 블록 안에서 먼저 나오는 노트)에 있고, 위치는 요청마다 지금 본문에서 찾는다. `POST /reminders/dismissals`로 그만 보기를 보내면 그 키워드가 모든 노트의 조회에서 빠지고, `POST /reminders/events`의 열람 기록은 메모리에만 쌓인다. 데모 주제 일부에는 수강 학기(`termYear`·`term`, docs #61)가 들어 있고 알림의 `timing`은 그 학기로 가린다(예전 과목이 앞이면 `earlier`, 같거나 한쪽이 없으면 `unknown`, 뒤면 표시하지 않음). 기능 플래그 `reminder`는 켜진 채 시작하고 `PUT /developer/features/reminder`(`audience` 포함)로 끄고 켠다. 끄면 조회는 빈 목록, 그만 보기·열람 기록은 404다. 이 옵션이 없으면 응답은 이전과 같고 새 경로 셋은 404다. 자세한 내용은 `mock/fakeReminder.mjs` 맨 위 주석.
  - `npm run mock -- --connections-home --folder-link --conversion`이면 연결한 노트(제안 단계, docs #63)가 켜진다. 세 옵션은 따로 쓸 수 있다. `--connections-home`은 예시 노트(`POST /example-notes`), 분석 진행 현황·일괄 접수(`GET /analysis/progress`, `POST /analysis/batch`), 추천 목록의 `noteCardLimit`(`--note-card-limit`으로 1~5, 기본 1)·`checkRank`를 주고, `--folder-link`는 폴더 연결과 동기화(`/note-links`)를, `--conversion`은 `conversionEnabled`(가져오기 창의 "PDF 올리기" 입구)와 PDF 가져오기 변환을 준다. 파일 이름에 "스캔"이 들어 있으면 글자를 읽을 수 없는 파일(`NO_TEXT`), "실패"·"시간초과"가 들어 있으면 변환 실패로 끝난다. 연결된 노트는 읽기 전용이라 고치기·옮기기가 409 `NOTE_READ_ONLY`다. 연결 목록·끊기, 예시 노트 지우기, 내보내기(`GET /account/export`), 탈퇴(`POST /account/delete`)는 옵션 없이도 있다. 플래그는 `PUT /developer/features/{connections_home|folder_link}`로 끄고 켜며, 끄면 만드는 요청은 404다. 일괄 접수한 노트는 한 번에 하나씩 분석한다. 자세한 내용은 `mock/fakeConnections.mjs`·`mock/fakeConversion.mjs` 맨 위 주석.
  - `npm run mock -- --convert-handwriting`이면 필기 변환(제안 단계, docs #73)이 켜진다(`--conversion`도 함께 켜진다). `convertHandwritingEnabled`, `GET /conversion-usage`, `handwritten: true`로 시작하는 변환(쪽마다 진행하다가 `[읽지 못함]`이 든 결과와 실패한 쪽 하나)을 준다. `--conversion-page-limit <n>`으로 한 달 쪽 수 한도(기본 0, 한도 없음), `--conversion-used-pages <n>`으로 이미 쓴 쪽, `--conversion-no-provider`로 외부 모델 회사가 없는 서버를 만든다. `--in-note-find`와 함께 `PUT /developer/features/{in_note_find|convert_handwriting}`로 끄고 켠다. 자세한 내용은 `mock/fakeConversion.mjs` 맨 위 주석.
  - `npm run mock -- --fail-feedback`면 추천 카드의 답(feedback)이 모두 500 `INTERNAL`이다. 카드를 노트에 끌어다 놓은 뒤 '이해함'을 보내지 못하는 경우(다시 보내기 → 카드 위 안내)를 본다.
  - `npm run mock -- --fail-note-save`면 노트 저장(`PUT /notes/{id}`)이 모두 500 `INTERNAL`이다. 카드를 넣은 뒤 저장이 실패하는 경우(카드 위 "아직 저장되지 않았어요" → 다시 시도)를 본다.
  - `npm run mock -- --fail-export`·`--fail-account-delete`면 내보내기·탈퇴가 모두 500 `INTERNAL`이다. 내보내기 창의 실패 안내와 다시 내려받기, 탈퇴가 실패해도 계정이 그대로인지를 본다.
  - `--cut-export`면 내보내기가 받기 시작한 뒤 중간에 끊긴다(끊긴 받기 안내). `--batch-max-waiting <n>`은 일괄 분석 대기 상한을 줄여 일부만 접수되는 경우를 본다.
  - `npm run mock -- --ai-off`: 지금 BE(AI-off)와 같게 `GET /capabilities`가 모두 `false`이고, 분석 요청은 503 `AI_UNAVAILABLE`, 그래프 경로는 404다. 앱은 이때 분석 상태를 조회하지 않고 패널·그래프 화면에 "아직 사용할 수 없습니다"를 보인다.
- `npm run mock:prism`: Prism. 계약의 예시 응답만 돌려주고 데이터를 저장하지 않는다. 응답 모양만 확인할 때 쓰고, 오류 응답은 요청 헤더 `Prefer: code=409`처럼 상태 코드를 지정해 받아 본다.

`mock`과 `dev`는 터미널을 나눠 띄운다. 한 터미널에서 Ctrl+Z로 멈추면 서버가 응답하지 않는다.

그 밖의 명령:

```bash
npm run gen:api                  # ../docs/api/openapi.yaml → src/api/schema.gen.ts (계약이 바뀌면 실행)
npm run typecheck                # 타입 검사
npm test                         # vitest
npm run lint                     # oxlint
npm run format                   # prettier로 정리 (확인만: npm run format:check)
npm run build                    # 배포용 빌드 (dist/)
```

## 지켜야 할 것

- API 요청·응답은 `docs/api/openapi.yaml`, 동작은 `docs/api/rules.md`를 따른다. 계약과 다른 응답을 받으면 바로 BE에 공유한다.
- 오류 처리는 HTTP 상태가 아니라 `error.code`로 분기한다.
- 수정 충돌: 저장 요청은 한 번에 하나, 응답의 `version`을 반영, 409·404를 받으면 자동 저장을 멈춘다.

## 협업 규칙

- `main`은 보호한다. 직접 push하지 않고 PR로만 합친다. 1명 이상 승인 후 Squash merge.
- 브랜치: `feat/<영역>-<내용>`, `fix/<영역>-<내용>` (예: `feat/sidebar-topic-tree`)
- 커밋 메시지: `[fe] 주제 트리 펼치기·접기`
- `.env`, `.env.local`은 커밋하지 않는다.

## 개발자 로그 대시보드 (FE #50)

`/dev/logs`에서 분석 작업 목록·상세를 조회한다. 일반 사용자 앱에는 진입 버튼이 없고, 기존 로그인 뒤 BE의 개발자 권한 검사(`FORBIDDEN`)를 통과해야 한다. 실제 계정 허용 목록은 BE의 `CAPSTONE_DEVELOPER_EMAILS` 설정을 따른다(FE에는 이메일 목록을 넣지 않음). OAuth 로그인 후에도 이 경로로 돌아온다. 작업 기록은 조회만 하며 계정 분석 초기화·삭제 버튼은 넣지 않는다. 쓰기 동작은 통계 줄 위 "기능 설정" 카드의 기능 플래그뿐이다. 켜기·끄기 스위치(전체 그래프 v2 등, `PUT /developer/features/graph_v2`)와, 서버가 `analogy` 행을 주면 비슷한 개념 추천의 꺼짐·개발자 계정만·전체 세 단계 줄(`PUT /developer/features/analogy`)이 있다. 바꾸면 그 범위의 사용자에게 바로 적용되므로 어느 것이든 확인 창을 거친다.

- 상태·기간은 `GET /developer/analysis-jobs`의 `status`, `from`, `to`, `limit=50`으로 거른다. 목록은 요청 시각(`createdAt`) 최신순이다.
- 통계와 사용자·노트·작업 ID 검색은 **현재 페이지 기준**이다. 전체 작업 수·노트 제목·멈춘 단계·추천 수는 목록 API가 주지 않아 지어내지 않는다. 단계·추천 집계는 작업 상세에서 확인한다.
- 상세는 `GET /developer/analysis-jobs/{jobId}`로 받으며 입력 노트별 사실 추출 캐시, 단계·operation·시도 횟수·소요, 분석 결과·추천 가능 수와 피드백 기록 수를 보인다. 미완료 단계의 `durationMs=0`은 실제 소요가 아니므로 `—`로 표시한다. 반복 피드백 이벤트가 포함되어 `답 없음` 수를 역산하지 않는다.
- 다음 페이지는 계약대로 마지막 행의 `createdAt`을 `to`(제외)에 넣는다. 같은 `createdAt`이 페이지 경계에 걸리면 항목이 누락될 수 있는 API 한계가 있으며, 완전한 순회에는 BE의 복합 커서 계약이 필요하다. 필터 변경·새로 고침은 첫 페이지로 돌아간다.
- 개발자 응답은 서버 `no-store`, FE 쿼리는 사용자별 키·`staleTime=0`·`gcTime=0`을 사용한다. 요청 실패·권한 거부·오프라인 재조회 대기 때 과거 기록을 숨기고 세션 만료 시 로그 화면을 내린다. 만료 안내의 “다시 로그인”은 현재 URL을 새로 열어 상세 경로를 유지한다.

mock 확인:

```bash
npm run mock -- --developer-demo  # 합성 작업 56건, 성공·실패·진행·대기·null 기록 포함
VITE_API_BASE_URL=http://localhost:4010 npm run dev
# http://localhost:5173/dev/logs → 개발용 로그인
```

기본 `npm run mock`는 개발자 API가 `403 FORBIDDEN`이다. `--developer-empty`는 빈 목록이며 `--delay 500`을 함께 쓰면 로딩 화면을 확인한다. 이 mock은 실제 사용자·운영 로그를 사용하지 않으며 AI-off와 독립적으로 조회된다.

디자인: Figma `06 Wireframes · 개발자 도구`의 WD-01·WD-02·WD-03·빈 결과·로딩·실패 필터·성공 상세·Dark. 실제 계약에 없는 예시 정보와 미정 초기화 화면 WD-04는 제외했다. 토큰·Button·Icon·StatusPill은 기존 구현을 재사용하고 refresh 아이콘은 Figma 제공 SVG를 저장했다. 새로운 안내 문구는 이 절의 계약 차이·조회 범위를 설명하기 위해 기존 말투에 맞췄다.
