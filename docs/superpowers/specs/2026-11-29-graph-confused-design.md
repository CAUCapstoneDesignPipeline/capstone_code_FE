# Issue #49: 이해 안 됨 키워드 표시

Issue: https://github.com/CAUCapstoneDesignPipeline/capstone_code_FE/issues/49

사용자가 선택한 방식은 기존 ◆·주제 색 유지 + ? 표식과 “이해 안 됨” 문구 추가다. 색·모양 교체는 기존 지식 출처를 가리므로 선택하지 않았다.

- 키워드는 `confused`, 주제·미분류는 하위 포함 `hasConfused`를 표시한다. 노드 라벨에 `? 이해 안 됨`을 별도 줄로 붙이고 점선 테두리를 더한다. ◆ 및 주제 추천 점은 유지한다.
- 검색 키워드 및 열린 키워드 문서 목록에도 같은 문구를 표시한다. 검색의 주제 결과 `confused`는 계약상 false다.
- 피드백 성공 후 Galaxy와 검색을 무효화한다. 실패 시 화면의 서버 상태를 유지한다. confused 뒤 known·understood 성공 시 다시 받아 표시를 해제한다.
- mock의 기존 예시 표시는 유지하고, 새 추천의 관련 키워드에도 피드백 상태를 반영한다. evidence_lost·삭제된 근거는 제외하고 같은 키워드의 다른 confused 추천은 유지한다.
- API·BE·AI, 폴더 트리, 3D, 새 색 토큰·라이브러리는 변경하지 않는다. 코드는 최신 FE main `361a61c`에서 시작한다. 이전 TODO 문서 수정은 보존한다.
