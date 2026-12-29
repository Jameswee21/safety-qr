// ===============================================
// 앱 설정 파일 — 운영에 필요한 값은 이 파일에서만 바꿉니다.
// ===============================================
window.APP_CONFIG = {
  appName: "병원 안전 QR",
  orgName: "",                       // 기관명 (QR 인쇄물과 TBM 일지에 표시, 비워도 됩니다)

  // QR에 들어갈 주소. 비워 두면 지금 접속한 주소를 씁니다. (올린 사이트의 관리자 화면에서 인쇄하면 비워 둬도 됩니다)
  publicUrl: "",

  // 위험요소를 발견했을 때 연결할 신고 화면 (비워 두면 버튼이 나오지 않습니다)
  reportUrl: "https://jameswee21.github.io/facility-safety-report/start.html",

  // 장소에 연락처가 따로 없을 때 보여 줄 기본 연락처. 공개되는 파일이므로 비워 두었습니다.
  // 장소별 연락처는 관리자 화면 → 장소 관리에서 넣습니다. (QR 화면에 보입니다)
  defaultContact: null,

  // 관리자 화면 로그인 계정 (비밀번호는 적지 않습니다. Supabase → Authentication 에 있습니다)
  accounts: {
    master: { label: "마스터", email: "master@hospital.local" },
    safety_staff: { label: "안전보건 담당", email: "safety@hospital.local" },
    manager: { label: "시설팀장 (열람만)", email: "manager@hospital.local" }
  },

  // 시설 신고 시스템과 같은 Supabase 프로젝트입니다.
  // 이 PC(localhost)에서 열거나 주소 끝에 ?demo=1 을 붙이면 DB 대신 브라우저에만 저장하는 시험 모드입니다.
  supabaseUrl: "https://ndhicnagwfsulgdehbqg.supabase.co",
  supabaseAnonKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5kaGljbmFnd2ZzdWxnZGVoYnFnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODQ4Mzc2MTgsImV4cCI6MjEwMDQxMzYxOH0.ZZ-FnIKHNzsERJp06e62cF2sej480bqJJdm7PM5P-Ow"   // 공개용(anon) 키. 실제 권한은 DB 함수가 확인합니다
};
