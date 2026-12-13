// Public browser configuration (shared Volcengine Supabase instance).
// Only contains the public anon key — zero passwords and zero service_role keys.
(function (global) {
  "use strict";
  global.GFConfig = {
    SUPABASE_URL: "https://br-cute-tahr-8eff7472.supabase.aidap-global.cn-beijing.volces.com",
    ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1wbGF0Zm9ybSIsInJvbGUiOiJhbm9uIiwiZXhwIjozNjg2OTI1NzYzfQ.y45vSsbxFjV9k-psYujSR2YMtDOeZW_IDZS6eBlbRFc",
    STUDENT_PAGE: "index.html",
    TEACHER_PAGE: "语法填空作答与布置-老师登录版本.html"
  };
})(window);
