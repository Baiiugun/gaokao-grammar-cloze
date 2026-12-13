/**
 * 高考英语语法填空 · 云端 Supabase REST / Auth 客户端
 * 严格只调用 gf_* 独立 RPC 函数，不触碰任何其他项目表。
 */
(function (global) {
  "use strict";

  var TEACHER_AUTH_KEY = "gf_teacher_auth_v1";

  function pad2(n) {
    return n < 10 ? "0" + n : String(n);
  }

  function cleanCode(raw) {
    return String(raw || "")
      .normalize("NFKC")
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, "")
      .slice(0, 24);
  }

  function validateCode(raw) {
    var code = cleanCode(raw);
    if (!/^[A-Z0-9][A-Z0-9_-]{1,23}$/.test(code)) {
      throw new Error("请填写 2–24 位姓名拼音缩写（可用字母、数字、横线，例如 LXM、ZS2）。");
    }
    return code;
  }

  function makeSubmissionCode(studentCode, dateObj) {
    var d = dateObj || new Date();
    return (
      cleanCode(studentCode) +
      pad2(d.getMonth() + 1) +
      pad2(d.getDate()) +
      pad2(d.getHours()) +
      pad2(d.getMinutes())
    );
  }

  function formatTime(iso) {
    if (!iso) return "—";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return (
      d.getFullYear() + "-" +
      pad2(d.getMonth() + 1) + "-" +
      pad2(d.getDate()) + " " +
      pad2(d.getHours()) + ":" +
      pad2(d.getMinutes())
    );
  }

  function parseHashParams() {
    var raw = (window.location.hash || "").replace(/^#/, "");
    var out = {};
    if (!raw) return out;
    raw.split("&").forEach(function (pair) {
      var idx = pair.indexOf("=");
      if (idx === -1) return;
      var k = decodeURIComponent(pair.slice(0, idx));
      var v = decodeURIComponent(pair.slice(idx + 1));
      out[k] = v;
    });
    return out;
  }

  function getStudentBaseUrl() {
    var u = new URL("./", window.location.href);
    u.hash = "";
    u.search = "";
    return u.href;
  }

  function getStudentLink(studentCode, assignmentId) {
    var u = new URL("./", window.location.href);
    u.search = "";
    var parts = ["student=" + encodeURIComponent(cleanCode(studentCode))];
    if (assignmentId) parts.push("assign=" + encodeURIComponent(assignmentId));
    u.hash = parts.join("&");
    return u.href;
  }

  async function request(path, options) {
    options = options || {};
    var cfg = global.GFConfig;
    var method = options.method || "POST";
    var token = options.token || cfg.ANON_KEY;
    var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, 18000) : null;

    try {
      var res = await fetch(cfg.SUPABASE_URL + path, {
        method: method,
        signal: controller ? controller.signal : undefined,
        headers: {
          apikey: cfg.ANON_KEY,
          Authorization: "Bearer " + token,
          "Content-Type": "application/json"
        },
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        keepalive: Boolean(options.keepalive)
      });

      var text = await res.text();
      var data = null;
      try { data = text ? JSON.parse(text) : null; } catch (e) {}

      if (!res.ok) {
        var msg = (data && (data.message || data.error_description || data.msg)) || ("网络请求失败（" + res.status + "）");
        var err = new Error(msg);
        err.status = res.status;
        err.code = data && data.code;
        if (res.status === 404 || (data && data.code === "PGRST202")) {
          err.isMissingSql = true;
        }
        throw err;
      }
      return data;
    } catch (err) {
      if (err && err.name === "AbortError") {
        throw new Error("连接云端超时，请检查网络后重试。");
      }
      throw err;
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  }

  function rpc(name, params, token, keepalive) {
    return request("/rest/v1/rpc/" + name, {
      method: "POST",
      body: params || {},
      token: token,
      keepalive: keepalive
    });
  }

  // 老师登录会话管理（sessionStorage）
  function loadTeacherAuth() {
    try {
      return JSON.parse(sessionStorage.getItem(TEACHER_AUTH_KEY) || "null");
    } catch (e) {
      return null;
    }
  }

  function saveTeacherAuth(session) {
    var saved = Object.assign({}, session, {
      expires_at: session.expires_at || Math.floor(Date.now() / 1000) + (session.expires_in || 3600)
    });
    try {
      sessionStorage.setItem(TEACHER_AUTH_KEY, JSON.stringify(saved));
    } catch (e) {}
    return saved;
  }

  function clearTeacherAuth() {
    try { sessionStorage.removeItem(TEACHER_AUTH_KEY); } catch (e) {}
  }

  async function teacherLogin(email, password) {
    var session = await request("/auth/v1/token?grant_type=password", {
      method: "POST",
      body: { email: email, password: password }
    });
    return saveTeacherAuth(session);
  }

  async function teacherLogout() {
    var auth = loadTeacherAuth();
    clearTeacherAuth();
    if (auth && auth.access_token) {
      try {
        await request("/auth/v1/logout", { method: "POST", body: {}, token: auth.access_token });
      } catch (e) {}
    }
  }

  async function getValidTeacherToken() {
    var auth = loadTeacherAuth();
    if (!auth || !auth.access_token) {
      var err = new Error("请先登录老师账号");
      err.status = 401;
      throw err;
    }
    if (auth.expires_at && auth.expires_at < Date.now() / 1000 + 60) {
      if (!auth.refresh_token) {
        clearTeacherAuth();
        var expErr = new Error("登录已过期，请重新登录");
        expErr.status = 401;
        throw expErr;
      }
      var refreshed = await request("/auth/v1/token?grant_type=refresh_token", {
        method: "POST",
        body: { refresh_token: auth.refresh_token }
      });
      auth = saveTeacherAuth(refreshed);
    }
    return auth.access_token;
  }

  async function teacherRpc(name, params) {
    var tok = await getValidTeacherToken();
    return rpc(name, params, tok);
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () {
        return fallbackCopy(text);
      });
    }
    return Promise.resolve(fallbackCopy(text));
  }

  function fallbackCopy(text) {
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch (e) {
      return false;
    }
  }

  global.GFCloud = {
    cleanCode: cleanCode,
    validateCode: validateCode,
    makeSubmissionCode: makeSubmissionCode,
    formatTime: formatTime,
    parseHashParams: parseHashParams,
    getStudentBaseUrl: getStudentBaseUrl,
    getStudentLink: getStudentLink,
    copyText: copyText,
    // 学生端公开 RPC
    studentEnter: function (code) {
      return rpc("gf_student_enter", { p_code: code });
    },
    studentStartTest: function (code, assignmentId) {
      return rpc("gf_student_start_test", { p_code: code, p_assignment_id: assignmentId });
    },
    studentStartPractice: function (code, title, itemIds) {
      return rpc("gf_student_start_practice", { p_code: code, p_title: title, p_item_ids: itemIds });
    },
    studentSaveDraft: function (code, attemptId, answers, answeredCount, keepalive) {
      return rpc("gf_student_save_draft", {
        p_code: code,
        p_attempt_id: attemptId,
        p_answers: answers,
        p_answered_count: answeredCount
      }, undefined, keepalive);
    },
    studentSubmitAttempt: function (code, attemptId, answers, answeredCount, correctCount, submissionCode) {
      return rpc("gf_student_submit_attempt", {
        p_code: code,
        p_attempt_id: attemptId,
        p_answers: answers,
        p_answered_count: answeredCount,
        p_correct_count: correctCount,
        p_submission_code: submissionCode
      });
    },
    // 老师端鉴权与 RPC
    loadTeacherAuth: loadTeacherAuth,
    clearTeacherAuth: clearTeacherAuth,
    teacherLogin: teacherLogin,
    teacherLogout: teacherLogout,
    teacherOverview: function () {
      return teacherRpc("gf_teacher_overview", {});
    },
    teacherCreateAssignment: function (title, targetCodes, itemIds, sourceDesc) {
      return teacherRpc("gf_teacher_create_assignment", {
        p_title: title,
        p_target_codes: targetCodes,
        p_item_ids: itemIds,
        p_source_desc: sourceDesc || ""
      });
    },
    teacherDeleteAssignment: function (assignmentId) {
      return teacherRpc("gf_teacher_delete_assignment", { p_assignment_id: assignmentId });
    },
    teacherDeleteStudent: function (studentId, confirmCode) {
      return teacherRpc("gf_teacher_delete_student", {
        p_student_id: studentId,
        p_confirm_code: confirmCode
      });
    }
  };
})(window);
