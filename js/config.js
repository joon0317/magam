// 기기 간 동기화 설정 (Supabase)
// 두 값 모두 브라우저에 공개되는 값이라 저장소에 올려도 됩니다.
// 내 일기를 지키는 건 Supabase 보안 규칙(supabase/setup.sql)과 일기 비밀번호 암호화예요.
window.MAGAM_CONFIG = {
  supabaseUrl: '',      // 예: https://abcdefgh.supabase.co
  supabaseAnonKey: ''   // Project Settings → API → anon public 키
};
