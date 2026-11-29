# Graph Confused Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Issue #49의 노드·주제·검색 표시와 피드백 후 갱신을 구현한다.

**Architecture:** 기존 API boolean을 Cytoscape 라벨·클래스와 검색 문구에 반영한다. 피드백 성공 때 쿼리를 무효화하고 mock은 추천 큐의 최신 피드백을 조회한다.

**Tech Stack:** React, TypeScript, Cytoscape, TanStack Query, Vitest, Node mock.

**Spec:** `docs/superpowers/specs/2026-11-29-graph-confused-design.md`

## Global Constraints

- ◆·주제 색 유지, ? 및 “이해 안 됨” 문구 추가. FE만 수정하고 기존 TODO를 보존한다.
- 계약 boolean이 false로 돌아오면 표시를 제거한다. 사용자 데이터·운영 설정은 변경하지 않는다.

## Review Focus

- generated + confused가 동시에 참이어도 ◆를 유지.
- 미분류·하위 포함 주제의 라벨과 키워드 문서 목록에도 표시.
- 피드백 실패 시 갱신/낙관적 표식으로 서버 상태를 덮지 않음.
- 같은 키워드를 여러 confused 추천이 참조하면 하나의 최종 답으로 모두 지우지 않음.
- evidence_lost와 삭제된 근거는 mock에서도 표시하지 않음.

## Tasks

- [x] `galaxy.test.ts`, `galaxySearch.test.ts`에 true/false·◆ 중첩·미분류 라벨 검증 추가 → 실패 확인 → `galaxy.ts`, `GalaxyCanvas.tsx`, `GalaxyView.tsx` 최소 수정 → 통과 확인.
- [x] `galaxyRefresh.test.ts`에 confused·known 성공과 실패 시 Galaxy/검색 무효화 검증 추가 → 실패 확인 → `queries.ts` 수정 → 관련 전체 테스트 통과.
- [x] `mock/server.test.ts`에 confused → known/understood, 중복 추천·근거 삭제 HTTP 검증 추가 → 실패 확인 → `fakeRecommend.mjs`, `server.mjs`, `fakeGalaxy.mjs` 연결 → 통과 확인.
- [x] TODO·README를 현행화하고 typecheck, 전체 npm test, lint, build, 변경 파일 prettier·diff 검사. mock 브라우저 확인을 시도했으나 browser access host unavailable로 시각 검증은 미완료로 기록.
- [x] 독립 코드 리뷰 후 중요한 지적을 수정하고 관련 테스트와 전체 검증. 초기 구현 범위에서는 커밋·push·Issue 종료를 하지 않으며, 사용자의 후속 명시 요청이 있으면 커밋·push·PR 생성으로 진행한다.

## Execution record

- Baseline: sandbox 밖 `npm test`: 44 files / 491 tests PASS. sandbox 안에서 시작 후 멈췄던 현상은 같은 기존 테스트의 밖 실행과 대조해 확인했다.

- Tests: 표시·캐시 갱신 7 failures → PASS. mock 피드백 3 failures → PASS. 고정 demo 해제 1 failure → PASS.
- Review: 독립 리뷰 P2 두 건(조회 경합, 근거 복원 부활)을 각각 실패 테스트로 재현 후 수정. 이전 조회 취소, 노트 변경 시 evidence_lost 기록 및 같은 revision 재수신 시 소실 유지.
- Browser: 임시 mock/Vite 서버 기동 후 CUA로 시도했으나 browser access host unavailable. UI 시각 확인을 완료로 주장하지 않는다.

- Final verification: `npm test` 45 files / 506 tests PASS; `npm run typecheck`, `npm run lint`, `npm run build`, changed-file Prettier and `git diff --check` PASS. Build reports the existing >500 kB chunk warning. Temporary mock/Vite servers stopped. 초기 검증 시 커밋·push·PR·Issue 종료는 수행하지 않았고, 사용자가 이후 커밋·push·PR 생성을 명시적으로 요청했다.
