# Developer Logs Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans for inline implementation.

**Goal:** Issue #50의 개발자 분석 로그 조회 화면을 Figma와 공개 계약에 맞춘다.

**Architecture:** 기존 인증 내부의 별도 lazy 경로에 대시보드를 연결한다. API 클라이언트·순수 필터/표시 함수·화면·mock을 분리한다.

**Tech Stack:** React, TypeScript, CSS Modules, TanStack Query, Vitest, Node mock. 새 의존성 없음.

**Spec:** `docs/superpowers/specs/2026-11-29-developer-logs-design.md`

## Constraints / Review focus

- 조회 전용, BE FORBIDDEN 기준, 세션 만료·권한 회수 시 이전 데이터 비노출.
- null 소요·캐시를 0·false로 바꾸지 않기. 미완료 단계를 확정 실패로 표시하는 것은 실패 작업일 때만.
- 현재 페이지 통계·검색임을 명시. 존재하지 않는 total·noteTitle·추천 결론·답 없음 수를 만들지 않기.
- 필터 변경·새로고침 시 페이지 경계 초기화, 요청 취소 및 오래된 결과 비노출.
- 날짜 경계는 createdAt 하한 포함/상한 제외. 기본 mock은 권한 없음.

## Tasks

- [x] API 요청 경로·쿼리·FORBIDDEN, 기간·검색·통계·실패 단계 함수 테스트를 먼저 작성하고 실패 확인 → `api/developer.ts`, `features/developer/developerLogs.ts` 구현 → 통과.
- [x] mock 인증·권한·목록·필터·페이지 경계·상세 테스트 실패 확인 → `mock/fakeDeveloper.mjs`, `server.mjs` 연결 → 통과.
- [x] SSR 화면 테스트(권한 없음·로딩·빈 결과·상세/null·반복 피드백)를 먼저 작성 → Figma 기반 CSS Modules 화면 구현 및 기존 인증·직접 경로 연결 → 통과.
- [x] README·TODO 갱신. typecheck·전체 테스트·lint·build·변경 파일 Prettier·diff 검사. 브라우저 시각 검증은 시도했으나 browser access host unavailable로 미완료 기록.
- [x] 독립 리뷰로 권한·페이지 경계·null/집계 의미를 확인하고 중요한 지적은 실패 테스트부터 수정. 커밋·push·PR 생성은 후속 요청 전 수행하지 않음.

## Evidence

- FE base `361a61c`, baseline `npm test`: 44 files / 491 tests PASS (sandbox 밖 실행).

- RED→GREEN: API·필터·집계 7 tests, mock 4 tests, SSR 4 tests. 날짜 경계 보강 1 test와 리뷰 회귀 3 tests 추가.
- 독립 리뷰에서 전달된 세 건: 오프라인 paused 캐시 노출(P1), BE의 밀리초 미만 createdAt 경계(P2), 만료 창을 닫은 뒤 재로그인 진입 부재(P2). 모두 실패 테스트로 확인 후 수정했다. 리뷰 에이전트는 이후 사용량 제한으로 종료되어 전체 최종 평가는 받지 못했고, 변경 부분은 작성자가 추가 점검했다.
- 최종 검증: `npm test` 48 files / 510 tests PASS, `npm run typecheck`, `npm run lint`, `npm run build`, 변경 텍스트 파일 Prettier, `git diff --check` PASS. Figma refresh.svg는 원본 16×16·비어 있지 않음을 XML 메타데이터로 확인. 원본 SVG는 포맷 변환하지 않는다.
- 실제 BE/AI와 브라우저 시각·키보드·history 상호작용 검증은 미완료. 브라우저 접근 호스트가 없어 UI 확인을 완료로 주장하지 않는다. 로컬 Nginx 설정의 SPA fallback은 `/dev/logs`를 허용한다.
