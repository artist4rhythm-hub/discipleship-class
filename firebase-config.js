// 제자의 삶 반 관리 — Firebase 설정 v1
// v1 (2026-12-02): Firebase 프로젝트 discipleship-class-f5551 연결.
// (이 값은 공개되어도 괜찮은 값입니다. 실제 보호는 Firestore 보안 규칙이 합니다.)
window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyANuBzTxi8HYqm7AFHcC3PHiU-L-rmu21c",
  authDomain: "discipleship-class-f5551.firebaseapp.com",
  projectId: "discipleship-class-f5551",
  storageBucket: "discipleship-class-f5551.firebasestorage.app",
  messagingSenderId: "105477304962",
  appId: "1:105477304962:web:24ef48232e7bb3fc5cba9b"
};

// 구글 캘린더 보내기에 쓰는 OAuth 클라이언트 ID (Google Cloud › API 및 서비스 › 사용자 인증 정보)
// 비워 두면 캘린더 보내기 단추만 꺼집니다.
window.GOOGLE_CLIENT_ID = "";
