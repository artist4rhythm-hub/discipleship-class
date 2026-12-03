# 제자의 삶 반 관리 (v4)

제자의 삶 강사가 반의 **출석 · 과제 · 일정 · 간식 · 수강생(셀·셀리더·후원자)** 을 기록하고,
**최종 출석부 PDF** 를 뽑아 보고하는 앱입니다. 휴대폰·아이패드·컴퓨터에서 홈 화면에 설치(PWA)해 쓸 수 있어요.

- 화면: 홈 · 수강생 · 출석 · 일정 · 출석부
- 보고 문서: 최종 출석부(A4 가로) · 수강생 명단과 행사 기록(A4 세로) · 빈 출석부
- 구글 로그인, Firebase 저장, 타임머신(최근 15개 되돌리기), 오류 알림판, 구글 캘린더 보내기
- 디자인: 테라코타 아치(E안) · 밝게/어둡게/기기 따라 · 글자 크기 3단계

> 개인정보(연락처 등)는 이 저장소에 넣지 않습니다. 자료는 Firebase에만 저장돼요.

## 처음 세팅 (한 번만)

1. **Firebase 프로젝트** 만들기 → 웹 앱 추가 → 받은 설정값을 `firebase-config.js` 에 붙여 넣기
2. **Authentication** › 로그인 방법 › **Google** 사용 설정 → 승인된 도메인에 `artist4rhythm-hub.github.io` 추가
3. **Firestore Database** 만들기(위치: asia-northeast3 서울) → 규칙 탭에 `firestore.rules` 전문 붙여 넣고 게시
4. Firestore에 문서 두 개 만들기
   - `config/admins` → 필드 `emails` (배열) = 수퍼관리자 구글 메일
   - `config/instructors` → 필드 `emails` (배열) = 기수를 만들 수 있는 강사 구글 메일
5. GitHub › Settings › Pages › Branch `main` / root 로 게시
6. (선택) 구글 캘린더 보내기: Google Cloud › Calendar API 사용 → OAuth 클라이언트 ID(웹) 만들기 → `firebase-config.js` 의 `GOOGLE_CLIENT_ID` 에 넣기

## 바뀐 기록

- v4 (2026-12-03) 소감문 파일 이름·크기 표시, 미리보기, 전체 압축 내려받기
- v3 (2026-12-03) 관제탑 통계 단추를 왼쪽 메뉴·서랍으로, 인쇄 화면에서 숨김
- v2 (2026-12-03) 넓은 화면 배치, 출석부 자동 맞춤, 단추 줄바꿈 정리, 소감문 파일 보관
- v1 (2026-12-02) 첫 버전
