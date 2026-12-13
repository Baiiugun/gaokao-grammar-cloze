/**
 * 高考英语语法填空专题 · 老师登录版本主逻辑
 * 沿用现有 Supabase Auth + is_teacher()，严格调用 gf_* 独立 RPC，不触碰其他项目数据。
 */
(function () {
  "use strict";

  var BANK_PAGE_SIZE = 20;

  var state = {
    data: { students: [], assignments: [], attempts: [], server_time: null },
    loading: false,
    activeTab: "monitor",
    modeFilter: "all",
    studentFilter: "ALL",
    selectedAttemptId: null,
    detailFilter: "all",
    assignSelectedSubs: new Set(Object.keys(GFData.SUB_MAP)),
    assignCount: 10,
    assignTargetSet: new Set(["ALL"]),
    bankSelectedSubs: new Set(["c01_presp", "c02_pred"]),
    bankPage: 1,
    deletingStudent: null
  };

  function $(id) { return document.getElementById(id); }

  function showDashBanner(html, type) {
    var el = $("dashBanner");
    if (!html) {
      el.hidden = true;
      return;
    }
    el.className = "banner" + (type ? " " + type : "");
    el.innerHTML = html;
    el.hidden = false;
  }

  function updateBankMetaLabels() {
    var realCnt = 0;
    var mockCnt = 0;
    GFData.ITEMS.forEach(function (it) {
      if (GFData.PASSAGES[it.passageId].source === "real") realCnt++;
      else mockCnt++;
    });
    $("aSrcRealLabel").textContent = "高考真题（" + realCnt + " 题）";
    $("aSrcMockLabel").textContent = "模拟题·金考卷2026（" + mockCnt + " 题）";
    $("teacherSubMeta").textContent =
      "题库共 " + Object.keys(GFData.PASSAGES).length + " 套 · " + GFData.ITEMS.length +
      " 题（真题 " + realCnt + " + 模拟 " + mockCnt + "）｜ 布置测试 · 实时看作答状态与解析 · 备课直查";
  }

  function initDefaultAssignTitle() {
    var now = new Date();
    var inp = $("aTitle");
    if (!inp.value.trim()) {
      inp.value = (now.getMonth() + 1) + "月" + now.getDate() + "日 语法填空专项测试";
    }
  }

  function setLoggedIn(flag) {
    $("viewLogin").hidden = flag;
    $("viewDashboard").hidden = !flag;
    $("headerActions").hidden = !flag;
    if (flag) {
      initDefaultAssignTitle();
      refreshOverview();
    }
  }

  async function refreshOverview() {
    if (!GFCloud.loadTeacherAuth() || state.loading) return;
    state.loading = true;
    try {
      state.data = await GFCloud.teacherOverview();
      showDashBanner("");
      $("lastSyncText").textContent = "最近刷新：" + GFCloud.formatTime(state.data.server_time || new Date().toISOString()) + " · 每 20 秒自动刷新";
      renderCurrentTab();
    } catch (err) {
      if (err && (err.status === 401 || err.status === 403)) {
        GFCloud.clearTeacherAuth();
        setLoggedIn(false);
        $("loginErr").textContent = "登录已过期，或当前账号没有老师查看权限，请重新登录。";
        $("loginErr").hidden = false;
      } else if (err && err.isMissingSql) {
        showDashBanner(
          '<span><strong>云端尚未启用语法填空数据表：</strong>请先在 Supabase Studio 的 SQL Editor 运行本仓库的 <code>sql/14-高考语法填空-学生作答与老师布置.sql</code>，运行完成后点击「刷新最新状态」即可使用。</span>' +
          '<a class="btn-link sm" href="./docs/启用数据库-给老师.html" target="_blank">打开一键复制启用指引</a>',
          "error"
        );
      } else {
        showDashBanner("同步失败：" + GFData.escapeHtml(err.message || "网络异常"), "error");
      }
    } finally {
      state.loading = false;
    }
  }

  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll(".nav-tab").forEach(function (btn) {
      btn.classList.toggle("active", btn.getAttribute("data-tab") === tab);
    });
    $("tabMonitor").hidden = tab !== "monitor";
    $("tabAssign").hidden = tab !== "assign";
    $("tabBank").hidden = tab !== "bank";
    renderCurrentTab();
  }

  function renderCurrentTab() {
    if (state.activeTab === "monitor") renderMonitorTab();
    else if (state.activeTab === "assign") renderAssignTab();
    else if (state.activeTab === "bank") renderBankTab();
  }

  // =========================================================================
  // 1. 页签 1：学生状态与作答解析
  // =========================================================================
  function renderMonitorTab() {
    var students = state.data.students || [];
    var assignments = state.data.assignments || [];
    var attempts = state.data.attempts || [];

    var inProg = attempts.filter(function (a) { return a.status === "in_progress"; }).length;
    var subm = attempts.filter(function (a) { return a.status === "submitted"; }).length;
    $("statStudents").textContent = students.length;
    $("statAssignments").textContent = assignments.length;
    $("statInProgress").textContent = inProg;
    $("statSubmitted").textContent = subm;

    // 学生名册与专属链接表
    var stuTbody = $("studentTableBody");
    stuTbody.innerHTML = "";
    if (students.length === 0) {
      stuTbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--ink-muted);padding:24px;">还没有学生登记。请点击右上角「复制通用学生链接」发给同学，同学填完姓名缩写后会自动出现在这里。</td></tr>';
    } else {
      students.forEach(function (stu) {
        var stuAtts = attempts.filter(function (a) { return a.student_code === stu.code; });
        var latest = stuAtts[0];
        var statusBadge = '<span class="badge muted">已登记 · 尚未开始</span>';
        if (latest) {
          if (latest.status === "in_progress") {
            statusBadge = '<span class="badge doing">作答中 · 已填 ' + latest.answered_count + "/" + latest.total_count + " 题</span>";
          } else {
            var pct = latest.total_count ? Math.round((latest.correct_count / latest.total_count) * 100) : 0;
            statusBadge = '<span class="badge ok">最近交卷 · ' + latest.correct_count + "/" + latest.total_count + "（" + pct + "%）</span>";
          }
        }

        var stuUrl = GFCloud.getStudentLink(stu.code);
        var tr = document.createElement("tr");
        tr.innerHTML =
          "<td><strong>" + GFData.escapeHtml(stu.code) + "</strong></td>" +
          "<td>" +
            '<span class="mono-link" title="' + GFData.escapeHtml(stuUrl) + '">#student=' + GFData.escapeHtml(stu.code) + "</span>" +
            '<button type="button" class="sm" data-copy-url="' + GFData.escapeHtml(stuUrl) + '">复制专属链接</button>' +
          "</td>" +
          "<td>" + statusBadge + "</td>" +
          '<td class="num-cell">' + GFCloud.formatTime(stu.last_active_at || stu.created_at) + "</td>" +
          '<td><div class="inline-options">' +
            '<button type="button" class="sm" data-filter-stu="' + GFData.escapeHtml(stu.code) + '">看 TA 记录</button>' +
            '<button type="button" class="sm" data-assign-stu="' + GFData.escapeHtml(stu.code) + '">给 TA 布置</button>' +
            '<button type="button" class="sm danger" data-del-stu="' + GFData.escapeHtml(stu.id) + '">删除</button>' +
          "</div></td>";
        stuTbody.appendChild(tr);
      });
    }

    stuTbody.querySelectorAll("[data-copy-url]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        GFCloud.copyText(btn.getAttribute("data-copy-url")).then(function (ok) {
          btn.textContent = ok ? "已复制！" : "请手动复制";
          setTimeout(function () { btn.textContent = "复制专属链接"; }, 1600);
        });
      });
    });

    stuTbody.querySelectorAll("[data-filter-stu]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.studentFilter = btn.getAttribute("data-filter-stu");
        renderMonitorTab();
      });
    });

    stuTbody.querySelectorAll("[data-assign-stu]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.assignTargetSet = new Set([btn.getAttribute("data-assign-stu")]);
        switchTab("assign");
      });
    });

    stuTbody.querySelectorAll("[data-del-stu]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var id = btn.getAttribute("data-del-stu");
        var stu = students.find(function (s) { return s.id === id; });
        if (stu) openDeleteDialog(stu);
      });
    });

    // 平铺按学生筛选按钮（零下拉）
    var pillWrap = $("studentFilterPills");
    pillWrap.innerHTML = "";
    var allBtn = document.createElement("button");
    allBtn.type = "button";
    allBtn.className = "sm" + (state.studentFilter === "ALL" ? " active-pill" : "");
    allBtn.textContent = "全部学生";
    allBtn.addEventListener("click", function () {
      state.studentFilter = "ALL";
      renderMonitorTab();
    });
    pillWrap.appendChild(allBtn);

    students.forEach(function (stu) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "sm" + (state.studentFilter === stu.code ? " active-pill" : "");
      b.textContent = stu.code;
      b.addEventListener("click", function () {
        state.studentFilter = stu.code;
        renderMonitorTab();
      });
      pillWrap.appendChild(b);
    });

    // 作答记录明细
    var filtered = attempts.filter(function (a) {
      var modeOk = state.modeFilter === "all" || a.mode === state.modeFilter;
      var stuOk = state.studentFilter === "ALL" || a.student_code === state.studentFilter;
      return modeOk && stuOk;
    });

    var attTbody = $("attemptTableBody");
    attTbody.innerHTML = "";
    if (filtered.length === 0) {
      attTbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--ink-muted);padding:24px;">当前筛选条件下暂无做题记录。</td></tr>';
    } else {
      filtered.forEach(function (att) {
        var modeTag = att.mode === "test"
          ? '<span class="badge brand">老师测试</span>'
          : '<span class="badge muted">自我练习</span>';
        var statusCell = att.status === "submitted"
          ? '<span class="badge ok">已交卷 · ' + att.correct_count + "/" + att.total_count + " 题（" + (att.total_count ? Math.round((att.correct_count / att.total_count) * 100) : 0) + "%）</span>"
          : '<span class="badge doing">作答中 · 已填 ' + att.answered_count + "/" + att.total_count + " 题</span>";

        var isSelected = state.selectedAttemptId === att.id;
        var tr = document.createElement("tr");
        if (isSelected) tr.className = "selected-row";
        tr.innerHTML =
          "<td><strong>" + GFData.escapeHtml(att.student_code) + "</strong></td>" +
          "<td>" + modeTag + "</td>" +
          "<td>" + GFData.escapeHtml(att.title) + "</td>" +
          '<td class="num-cell"><code>' + GFData.escapeHtml(att.submission_code || "作答中") + "</code></td>" +
          "<td>" + statusCell + "</td>" +
          '<td class="num-cell">' + GFCloud.formatTime(att.updated_at) + "</td>" +
          '<td><button type="button" class="sm ' + (isSelected ? "active-pill" : "primary") + '" data-view-att="' + GFData.escapeHtml(att.id) + '">' +
            (isSelected ? "正在查看" : "查看作答与解析") +
          "</button></td>";
        attTbody.appendChild(tr);
      });
    }

    attTbody.querySelectorAll("[data-view-att]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.selectedAttemptId = btn.getAttribute("data-view-att");
        state.detailFilter = "all";
        renderMonitorTab();
        var panel = $("detailPanel");
        if (panel && !panel.hidden) panel.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });

    renderAttemptDetail();
  }

  function renderAttemptDetail() {
    var panel = $("detailPanel");
    var att = (state.data.attempts || []).find(function (a) { return a.id === state.selectedAttemptId; });
    if (!att) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;

    var isSubmitted = att.status === "submitted";
    var pureLecture = $("chkPureLecture").checked;
    var pct = (isSubmitted && att.total_count) ? Math.round((att.correct_count / att.total_count) * 100) : null;

    $("detailTitle").textContent =
      "【" + att.student_code + "】" + att.title + " — " + (isSubmitted ? "已交卷逐题解析" : "实时作答草稿与解析");
    $("detailMeta").textContent = isSubmitted
      ? "提交编号：" + (att.submission_code || "—") + " ｜ 成绩：" + att.correct_count + "/" + att.total_count + " 题（" + pct + "%） ｜ 交卷时间：" + GFCloud.formatTime(att.submitted_at)
      : "当前状态：作答中（已填 " + att.answered_count + "/" + att.total_count + " 题） ｜ 最后保存：" + GFCloud.formatTime(att.updated_at);

    var statsWrap = $("detailStatsWrap");
    if (isSubmitted && !pureLecture) {
      statsWrap.hidden = false;
      var rows = GFData.computeSubpointStats(att.item_ids || [], att.answers || {});
      var sb = $("detailStatsBody");
      sb.innerHTML = "";
      rows.forEach(function (r) {
        var tr = document.createElement("tr");
        tr.innerHTML =
          "<td>" + GFData.escapeHtml(r.catName) + "</td>" +
          "<td>" + GFData.escapeHtml(r.subName) + "</td>" +
          '<td class="num-cell">' + r.total + "</td>" +
          '<td class="num-cell">' + r.correct + "</td>" +
          '<td class="num-cell"><strong>' + r.wrong + "</strong></td>" +
          '<td class="num-cell">' + r.rate + "%</td>";
        sb.appendChild(tr);
      });
    } else {
      statsWrap.hidden = true;
    }

    var listEl = $("detailQuestionList");
    listEl.innerHTML = "";

    (att.item_ids || []).forEach(function (itemId, idx) {
      var item = GFData.ITEM_MAP[itemId];
      if (!item) return;
      var num = idx + 1;
      var passage = GFData.PASSAGES[item.passageId];
      var subInfo = GFData.SUB_MAP[item.subId];
      var rawAns = (att.answers && att.answers[itemId]) || "";
      var graded = GFData.gradeItem(item, rawAns);

      var card = document.createElement("article");
      card.className = "q-card";
      if (state.detailFilter === "wrong" && graded.isCorrect) {
        card.classList.add("hidden-by-filter");
      }

      var studentBlockHtml = "";
      if (!pureLecture) {
        if (isSubmitted) {
          var vText = graded.isCorrect ? "✓ 学生答对" : (graded.isEmpty ? "✗ 学生未答（判错）" : "✗ 学生答错");
          var caseWarn = graded.caseOnlyError
            ? '<div class="case-warn">大小写失分：拼写正确但大小写不符（高考严判为错）</div>'
            : "";
          studentBlockHtml =
            '<div class="verdict ' + (graded.isCorrect ? "ok" : "err") + '">' + vText + "</div>" +
            caseWarn +
            '<div class="fb-row"><span class="fb-label">学生原答：</span><strong>' + (graded.isEmpty ? "（未填）" : GFData.escapeHtml(graded.userVal)) + "</strong></div>";
        } else {
          var draftStatus = graded.isEmpty
            ? '<div class="verdict pending">⏳ 尚未作答</div>'
            : '<div class="verdict ' + (graded.isCorrect ? "ok" : "err") + '">✎ 草稿已填（' + (graded.isCorrect ? "目前正确" : (graded.caseOnlyError ? "大小写有误" : "目前有误")) + "）</div>";
          studentBlockHtml =
            draftStatus +
            '<div class="fb-row"><span class="fb-label">当前草稿：</span><strong>' + (graded.isEmpty ? "（空白）" : GFData.escapeHtml(graded.userVal)) + "</strong></div>";
        }
      }

      card.innerHTML =
        '<div class="q-head">' +
          "<div>" +
            '<span class="q-index">第 ' + num + " 题</span>" +
            "<span>" + GFData.escapeHtml(passage.sourceLabel) + " · " + GFData.escapeHtml(passage.paper) + " · 原第 " + item.origNum + " 题</span>" +
          "</div>" +
          '<span class="tag-box">' + GFData.escapeHtml(subInfo.catName) + " → " + GFData.escapeHtml(subInfo.name) + "</span>" +
        "</div>" +
        '<div class="q-body">' +
          '<div class="q-passage">' + GFData.renderPassageHtml(item, num, { showAnswerInBlank: true, blankIdPrefix: "dblank_" }) + "</div>" +
          '<div class="q-answer-col">' +
            studentBlockHtml +
            '<div class="fb-row"><span class="fb-label">括号提示：</span>' + (item.prompt ? "(" + GFData.escapeHtml(item.prompt) + ")" : "无提示词") + "</div>" +
            '<div class="fb-row"><span class="fb-label">标准答案：</span><strong>' + GFData.escapeHtml(item.answers.join(" / ")) + "</strong></div>" +
            '<div class="fb-row"><span class="fb-label">考点归类：</span>' + GFData.escapeHtml(subInfo.catName) + " → " + GFData.escapeHtml(subInfo.name) + "</div>" +
            '<div class="fb-row"><span class="fb-label">详细解析：</span>' + GFData.escapeHtml(item.analysis) + "</div>" +
          "</div>" +
        "</div>";

      listEl.appendChild(card);
    });

    $("btnDetAll").classList.toggle("active-pill", state.detailFilter === "all");
    $("btnDetWrong").classList.toggle("active-pill", state.detailFilter === "wrong");
  }

  // =========================================================================
  // 2. 页签 2：布置测试
  // =========================================================================
  function getResolvedAssignTargets() {
    var targets = Array.from(state.assignTargetSet);
    var newRaw = $("aNewStudents").value.trim();
    if (newRaw) {
      var extras = newRaw.split(/[\s,，、;；]+/).map(GFCloud.cleanCode).filter(Boolean);
      if (extras.length > 0) {
        targets = targets.filter(function (x) { return x !== "ALL"; }).concat(extras);
      }
    }
    var uniq = [];
    targets.forEach(function (c) { if (uniq.indexOf(c) === -1) uniq.push(c); });
    if (uniq.length === 0) uniq = ["ALL"];
    return uniq;
  }

  function getAssignRepeatMode() {
    var el = document.querySelector('input[name="aRepeatMode"]:checked');
    return el ? el.value : "allow";
  }

  function hasAttemptProgress(att) {
    if (!att) return false;
    if (att.status === "submitted") return true;
    if (att.mode === "test") return true;
    if (att.answered_count > 0) return true;
    var ans = att.answers || {};
    return Object.keys(ans).some(function (k) { return String(ans[k] || "").trim() !== ""; });
  }

  function collectStudentDoneSet(studentCode) {
    var set = new Set();
    (state.data.attempts || []).forEach(function (att) {
      if (att.student_code !== studentCode || !hasAttemptProgress(att)) return;
      (att.item_ids || []).forEach(function (id) {
        if (GFData.ITEM_MAP[id]) set.add(id);
      });
    });
    return set;
  }

  function computeAssignExcludeInfo() {
    var repeatMode = getAssignRepeatMode();
    var includePending = $("aExcludePendingAssign").checked;
    var targets = getResolvedAssignTargets();
    var isAll = targets.indexOf("ALL") !== -1;

    var scopeSet = new Set();
    if (isAll) {
      (state.data.students || []).forEach(function (s) { scopeSet.add(s.code); });
      (state.data.attempts || []).forEach(function (a) { if (a.student_code) scopeSet.add(a.student_code); });
    } else {
      targets.forEach(function (c) { scopeSet.add(c); });
    }
    var scopeCodes = Array.from(scopeSet);

    var attemptedSet = new Set();
    (state.data.attempts || []).forEach(function (att) {
      if (!scopeSet.has(att.student_code) || !hasAttemptProgress(att)) return;
      (att.item_ids || []).forEach(function (id) {
        if (GFData.ITEM_MAP[id]) attemptedSet.add(id);
      });
    });

    var pendingAssignSet = new Set();
    (state.data.assignments || []).forEach(function (assign) {
      var tc = assign.target_codes || [];
      var applies = tc.indexOf("ALL") !== -1 || tc.some(function (c) { return scopeSet.has(c); });
      if (!applies) return;
      (assign.item_ids || []).forEach(function (id) {
        if (GFData.ITEM_MAP[id] && !attemptedSet.has(id)) {
          pendingAssignSet.add(id);
        }
      });
    });

    var excludeSet = new Set();
    if (repeatMode === "exclude") {
      attemptedSet.forEach(function (id) { excludeSet.add(id); });
      if (includePending) {
        pendingAssignSet.forEach(function (id) { excludeSet.add(id); });
      }
    }

    return {
      repeatMode: repeatMode,
      includePending: includePending,
      targets: targets,
      isAll: isAll,
      scopeCodes: scopeCodes,
      attemptedSet: attemptedSet,
      pendingAssignSet: pendingAssignSet,
      excludeSet: excludeSet
    };
  }

  function updateAssignPoolAndMatrix() {
    var useReal = $("aSrcReal").checked;
    var useMock = $("aSrcMock").checked;
    var orderMode = document.querySelector('input[name="aOrderMode"]:checked').value;
    var exInfo = computeAssignExcludeInfo();
    var activeExclude = exInfo.repeatMode === "exclude" ? exInfo.excludeSet : null;

    $("aExcludePendingWrap").hidden = exInfo.repeatMode !== "exclude";

    GFData.renderTaxonomyMatrix($("aTaxonomyGrid"), {
      selectedSet: state.assignSelectedSubs,
      useReal: useReal,
      useMock: useMock,
      excludeItemIds: activeExclude,
      onChange: updateAssignPoolAndMatrix
    });

    var selectedSubIds = Array.from(state.assignSelectedSubs);
    var totalMatched = GFData.pickItems({
      useReal: useReal,
      useMock: useMock,
      selectedSubIds: selectedSubIds,
      count: 9999,
      orderMode: "seq"
    });
    var availMatched = activeExclude
      ? GFData.pickItems({
          useReal: useReal,
          useMock: useMock,
          selectedSubIds: selectedSubIds,
          excludeItemIds: activeExclude,
          count: 9999,
          orderMode: "seq"
        })
      : totalMatched;

    var excludedInSelection = totalMatched.length - availMatched.length;
    var willPick = Math.min(availMatched.length, state.assignCount);

    var hintEl = $("aRepeatHint");
    var targetText = exInfo.isAll
      ? ("全班（ALL，当前已登记 " + exInfo.scopeCodes.length + " 人）")
      : (exInfo.targets.length === 1
          ? ("同学 " + exInfo.targets[0])
          : ("所选 " + exInfo.targets.length + " 位同学（" + exInfo.targets.join("、") + "）"));

    if (exInfo.repeatMode === "allow") {
      hintEl.className = "repeat-hint";
      if (exInfo.attemptedSet.size === 0 && exInfo.pendingAssignSet.size === 0) {
        hintEl.textContent = "当前对象：" + targetText + "，暂无历史做题记录。当前设置为「允许重复出现」。";
      } else {
        var extraPend = exInfo.pendingAssignSet.size > 0
          ? "，另有已布置待开始 " + exInfo.pendingAssignSet.size + " 题"
          : "";
        hintEl.textContent =
          "当前对象：" + targetText + "（已有作答记录 " + exInfo.attemptedSet.size + " 题" + extraPend +
          "）。当前允许重复出现；如需避开，请切换为「不出现」。";
      }
    } else {
      var detailParts = ["已作答 " + exInfo.attemptedSet.size + " 题"];
      if (exInfo.includePending && exInfo.pendingAssignSet.size > 0) {
        detailParts.push("已布置未开始 " + exInfo.pendingAssignSet.size + " 题");
      }
      var unexcludedPendNote = (!exInfo.includePending && exInfo.pendingAssignSet.size > 0)
        ? "，另有已布置未开始 " + exInfo.pendingAssignSet.size + " 题未排除"
        : "";
      var allTip = exInfo.isAll ? "（若只需避开某一位同学做过的题，请在上方勾选该同学）" : "";
      if (availMatched.length === 0 && totalMatched.length > 0) {
        hintEl.className = "repeat-hint warn";
        hintEl.textContent =
          "已针对" + targetText + "排除全库共 " + exInfo.excludeSet.size + " 题（" + detailParts.join(" + ") + unexcludedPendNote +
          "）。当前所选考点下的 " + totalMatched.length + " 题均已做过，可切换「允许重复出现」或勾选更多考点/题源。" + allTip;
      } else {
        hintEl.className = "repeat-hint active";
        hintEl.textContent =
          "已针对" + targetText + "自动排除全库共 " + exInfo.excludeSet.size + " 题（" + detailParts.join(" + ") + unexcludedPendNote +
          "），下方考点括号内数字已实时更新为剩余未做新题数。" + allTip;
      }
    }

    var orderLabel = orderMode === "seq" ? "按题库顺序，不限同文重复" : "随机打乱";
    if (exInfo.repeatMode === "exclude") {
      if (availMatched.length === 0 && totalMatched.length > 0) {
        $("aPoolSummary").innerHTML =
          "题库命中：<strong>" + totalMatched.length + "</strong> 题 → 已排除 <strong>" + excludedInSelection +
          "</strong> 题，剩余未做新题：<strong>0</strong> 题（请切换「允许重复出现」或增加考点/题源）";
      } else {
        var shortageNote = willPick < state.assignCount && state.assignCount < 9999
          ? "，可用新题仅剩 " + availMatched.length + " 题"
          : "";
        $("aPoolSummary").innerHTML =
          "题库命中：<strong>" + totalMatched.length + "</strong> 题 → 排除已做 <strong>" + excludedInSelection +
          "</strong> 题后剩余：<strong>" + availMatched.length + "</strong> 题 ｜ 本次将布置：<strong>" + willPick +
          "</strong> 题（不出现已做题 · " + orderLabel + shortageNote + "）";
      }
    } else {
      $("aPoolSummary").innerHTML =
        "题库命中：<strong>" + totalMatched.length + "</strong> 题 ｜ 本次将布置：<strong>" + willPick +
        "</strong> 题（允许重复出现 · " + orderLabel + "）";
    }

    $("aBtnPublish").disabled = willPick === 0;
    $("aBtnPreview").disabled = willPick === 0;
  }

  function renderAssignTab() {
    var students = state.data.students || [];
    var assignments = state.data.assignments || [];
    var attempts = state.data.attempts || [];

    var box = $("aStudentCheckboxes");
    box.innerHTML = "";

    var allLbl = document.createElement("label");
    allLbl.className = "check-inline";
    var allCb = document.createElement("input");
    allCb.type = "checkbox";
    allCb.checked = state.assignTargetSet.has("ALL");
    allCb.addEventListener("change", function () {
      if (allCb.checked) state.assignTargetSet = new Set(["ALL"]);
      else state.assignTargetSet.delete("ALL");
      renderAssignTab();
    });
    allLbl.appendChild(allCb);
    allLbl.appendChild(document.createTextNode("全班所有学生（ALL）"));
    box.appendChild(allLbl);

    students.forEach(function (stu) {
      var lbl = document.createElement("label");
      lbl.className = "check-inline";
      var cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = state.assignTargetSet.has(stu.code);
      cb.addEventListener("change", function () {
        if (cb.checked) {
          state.assignTargetSet.delete("ALL");
          state.assignTargetSet.add(stu.code);
        } else {
          state.assignTargetSet.delete(stu.code);
        }
        renderAssignTab();
      });
      lbl.appendChild(cb);
      lbl.appendChild(document.createTextNode(stu.code));
      var doneCnt = collectStudentDoneSet(stu.code).size;
      if (doneCnt > 0) {
        var doneSpan = document.createElement("span");
        doneSpan.className = "stu-done-cnt";
        doneSpan.textContent = "（已做 " + doneCnt + " 题）";
        lbl.appendChild(doneSpan);
      }
      box.appendChild(lbl);
    });

    updateAssignPoolAndMatrix();

    // 已布置测试总表
    var tbody = $("assignedTableBody");
    tbody.innerHTML = "";
    if (assignments.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--ink-muted);padding:24px;">还没有布置过测试。</td></tr>';
    } else {
      assignments.forEach(function (assign) {
        var related = attempts.filter(function (a) { return a.mode === "test" && a.assignment_id === assign.id; });
        var doneCnt = related.filter(function (a) { return a.status === "submitted"; }).length;
        var doingCnt = related.filter(function (a) { return a.status === "in_progress"; }).length;
        var targets = assign.target_codes || [];
        var targetLabel = targets.indexOf("ALL") !== -1 ? "全班（ALL）" : targets.join("、");

        var tr = document.createElement("tr");
        tr.innerHTML =
          "<td><strong>" + GFData.escapeHtml(assign.title) + "</strong></td>" +
          "<td>" + GFData.escapeHtml(targetLabel) + "</td>" +
          '<td class="num-cell">' + (assign.item_ids || []).length + " 题</td>" +
          '<td class="num-cell">已交卷 ' + doneCnt + " 人 / 作答中 " + doingCnt + " 人</td>" +
          '<td class="num-cell">' + GFCloud.formatTime(assign.created_at) + "</td>" +
          '<td><div class="inline-options">' +
            '<button type="button" class="sm" data-preview-assign="' + GFData.escapeHtml(assign.id) + '">原题与解析</button>' +
            (targets.length === 1 && targets[0] !== "ALL"
              ? '<button type="button" class="sm" data-copy-assign="' + GFData.escapeHtml(GFCloud.getStudentLink(targets[0], assign.id)) + '">复制直达链接</button>'
              : "") +
            '<button type="button" class="sm danger" data-del-assign="' + GFData.escapeHtml(assign.id) + '">撤销</button>' +
          "</div></td>";
        tbody.appendChild(tr);
      });

      tbody.querySelectorAll("[data-preview-assign]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var id = btn.getAttribute("data-preview-assign");
          var target = assignments.find(function (a) { return a.id === id; });
          if (target) showAssignPreview(target.title + "（已布置 · 原题与解析）", target.item_ids || []);
        });
      });

      tbody.querySelectorAll("[data-copy-assign]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          GFCloud.copyText(btn.getAttribute("data-copy-assign")).then(function (ok) {
            btn.textContent = ok ? "已复制！" : "请手动复制";
            setTimeout(function () { btn.textContent = "复制直达链接"; }, 1600);
          });
        });
      });

      tbody.querySelectorAll("[data-del-assign]").forEach(function (btn) {
        btn.addEventListener("click", async function () {
          if (!window.confirm("确定撤销这份测试布置吗？（已经交卷的学生成绩和记录仍会保留）")) return;
          btn.disabled = true;
          try {
            await GFCloud.teacherDeleteAssignment(btn.getAttribute("data-del-assign"));
            await refreshOverview();
          } catch (err) {
            showDashBanner("撤销失败：" + GFData.escapeHtml(err.message || ""), "error");
            btn.disabled = false;
          }
        });
      });
    }
  }

  function computeCurrentAssignPick() {
    var useReal = $("aSrcReal").checked;
    var useMock = $("aSrcMock").checked;
    var orderMode = document.querySelector('input[name="aOrderMode"]:checked').value;
    var exInfo = computeAssignExcludeInfo();
    return GFData.pickItems({
      useReal: useReal,
      useMock: useMock,
      selectedSubIds: Array.from(state.assignSelectedSubs),
      excludeItemIds: exInfo.repeatMode === "exclude" ? exInfo.excludeSet : null,
      count: state.assignCount,
      orderMode: orderMode
    });
  }

  function renderAnalysisCards(containerEl, itemIds, prefix, startIdx) {
    startIdx = startIdx || 0;
    containerEl.innerHTML = "";
    if (!itemIds || itemIds.length === 0) {
      containerEl.innerHTML = '<div class="empty-state">当前筛选条件下没有匹配题目。</div>';
      return;
    }
    itemIds.forEach(function (id, i) {
      var item = GFData.ITEM_MAP[id];
      if (!item) return;
      var num = startIdx + i + 1;
      var passage = GFData.PASSAGES[item.passageId];
      var subInfo = GFData.SUB_MAP[item.subId];
      var card = document.createElement("article");
      card.className = "q-card";
      card.innerHTML =
        '<div class="q-head">' +
          "<div>" +
            '<span class="q-index">第 ' + num + " 题</span>" +
            "<span>" + GFData.escapeHtml(passage.sourceLabel) + " · " + GFData.escapeHtml(passage.paper) + " · 原第 " + item.origNum + " 题</span>" +
          "</div>" +
          '<span class="tag-box">' + GFData.escapeHtml(subInfo.catName) + " → " + GFData.escapeHtml(subInfo.name) + "</span>" +
        "</div>" +
        '<div class="q-body">' +
          '<div class="q-passage">' + GFData.renderPassageHtml(item, num, { showAnswerInBlank: true, blankIdPrefix: prefix }) + "</div>" +
          '<div class="q-answer-col">' +
            '<div class="fb-row"><span class="fb-label">括号提示：</span>' + (item.prompt ? "(" + GFData.escapeHtml(item.prompt) + ")" : "无提示词") + "</div>" +
            '<div class="fb-row"><span class="fb-label">标准答案：</span><strong>' + GFData.escapeHtml(item.answers.join(" / ")) + "</strong></div>" +
            '<div class="fb-row"><span class="fb-label">考点归类：</span>' + GFData.escapeHtml(subInfo.catName) + " → " + GFData.escapeHtml(subInfo.name) + "</div>" +
            (item.excelSub ? '<div class="fb-row"><span class="fb-label">细分标签：</span>' + GFData.escapeHtml(item.excelSub) + "</div>" : "") +
            '<div class="fb-row"><span class="fb-label">解析分析：</span>' + GFData.escapeHtml(item.analysis) + "</div>" +
          "</div>" +
        "</div>";
      containerEl.appendChild(card);
    });
  }

  function showAssignPreview(title, itemIds) {
    var panel = $("aPreviewPanel");
    panel.hidden = false;
    $("aPreviewTitle").textContent = title + "（共 " + itemIds.length + " 题）";
    renderAnalysisCards($("aPreviewList"), itemIds, "pblank_", 0);
    panel.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function publishAssignment() {
    var picked = computeCurrentAssignPick();
    if (picked.length === 0) return;

    var title = $("aTitle").value.trim() || "语法填空专项测试";
    var uniq = getResolvedAssignTargets();
    var exInfo = computeAssignExcludeInfo();
    var repeatLabel = exInfo.repeatMode === "exclude" ? "排除已做" : "允许重复";

    var btn = $("aBtnPublish");
    btn.disabled = true;
    btn.textContent = "正在布置到云端...";
    try {
      var assign = await GFCloud.teacherCreateAssignment(
        title,
        uniq,
        picked.map(function (it) { return it.id; }),
        picked.length + " 题 · " + repeatLabel
      );
      $("aNewStudents").value = "";

      var notice = $("aPublishedNotice");
      var linksHtml = "";
      if (assign.target_codes.indexOf("ALL") !== -1) {
        var baseUrl = GFCloud.getStudentBaseUrl();
        linksHtml = '<div style="margin-top:6px;">全班通用学生入口：<button type="button" class="sm" data-copy-pub="' + GFData.escapeHtml(baseUrl) + '">复制通用学生链接</button></div>';
      } else {
        linksHtml = assign.target_codes.map(function (stuCode) {
          var directUrl = GFCloud.getStudentLink(stuCode, assign.id);
          return '<div style="margin-top:6px;">同学 <strong>' + GFData.escapeHtml(stuCode) +
            '</strong> 专属直达链接：<button type="button" class="sm" data-copy-pub="' + GFData.escapeHtml(directUrl) + '">复制发给 ' + GFData.escapeHtml(stuCode) + "</button></div>";
        }).join("");
      }

      notice.innerHTML =
        '<div><strong>✓ 测试已成功布置至云端：</strong>' + GFData.escapeHtml(assign.title) +
        "（共 " + assign.item_ids.length + " 题 · " + repeatLabel + "，布置对象：" +
        GFData.escapeHtml(assign.target_codes.indexOf("ALL") !== -1 ? "全班" : assign.target_codes.join("、")) + "）" + linksHtml + "</div>";
      notice.hidden = false;

      notice.querySelectorAll("[data-copy-pub]").forEach(function (b) {
        b.addEventListener("click", function () {
          var orig = b.textContent;
          GFCloud.copyText(b.getAttribute("data-copy-pub")).then(function (ok) {
            b.textContent = ok ? "已复制！" : "请手动复制";
            setTimeout(function () { b.textContent = orig; }, 1600);
          });
        });
      });

      await refreshOverview();
    } catch (err) {
      showDashBanner("布置失败：" + GFData.escapeHtml(err.message || ""), "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "确认布置测试";
    }
  }

  // =========================================================================
  // 3. 页签 3：全量题库与解析直查（带分页）
  // =========================================================================
  function renderBankTab() {
    var useReal = $("bSrcReal").checked;
    var useMock = $("bSrcMock").checked;

    GFData.renderTaxonomyMatrix($("bTaxonomyGrid"), {
      selectedSet: state.bankSelectedSubs,
      useReal: useReal,
      useMock: useMock,
      onChange: function () {
        state.bankPage = 1;
        renderBankTab();
      }
    });

    var matched = GFData.pickItems({
      useReal: useReal,
      useMock: useMock,
      selectedSubIds: Array.from(state.bankSelectedSubs),
      count: 9999,
      orderMode: "seq"
    });

    var totalPages = Math.max(1, Math.ceil(matched.length / BANK_PAGE_SIZE));
    if (state.bankPage > totalPages) state.bankPage = totalPages;
    var start = (state.bankPage - 1) * BANK_PAGE_SIZE;
    var slice = matched.slice(start, start + BANK_PAGE_SIZE);

    $("bSummary").innerHTML =
      "已选 <strong>" + state.bankSelectedSubs.size + "</strong> 个二级考点 ｜ 命中 <strong>" +
      matched.length + "</strong> 题 ｜ 当前第 <strong>" + state.bankPage + " / " + totalPages + "</strong> 页（每页 " + BANK_PAGE_SIZE + " 题）";

    renderAnalysisCards(
      $("bankQuestionList"),
      slice.map(function (it) { return it.id; }),
      "bblank_",
      start
    );

    renderBankPager($("bPagerTop"), totalPages);
    renderBankPager($("bPagerBottom"), totalPages);
  }

  function renderBankPager(el, totalPages) {
    el.innerHTML = "";
    if (totalPages <= 1) return;

    var prev = document.createElement("button");
    prev.type = "button";
    prev.className = "sm";
    prev.textContent = "上一页";
    prev.disabled = state.bankPage <= 1;
    prev.addEventListener("click", function () {
      state.bankPage -= 1;
      renderBankTab();
      $("bankQuestionList").scrollIntoView({ behavior: "smooth", block: "start" });
    });

    var info = document.createElement("span");
    info.style.fontSize = "12.5px";
    info.style.color = "var(--ink-muted)";
    info.textContent = "第 " + state.bankPage + " / " + totalPages + " 页";

    var next = document.createElement("button");
    next.type = "button";
    next.className = "sm";
    next.textContent = "下一页";
    next.disabled = state.bankPage >= totalPages;
    next.addEventListener("click", function () {
      state.bankPage += 1;
      renderBankTab();
      $("bankQuestionList").scrollIntoView({ behavior: "smooth", block: "start" });
    });

    el.appendChild(prev);
    el.appendChild(info);
    el.appendChild(next);
  }

  // =========================================================================
  // 4. 删除学生二次确认
  // =========================================================================
  function openDeleteDialog(stu) {
    state.deletingStudent = stu;
    $("deleteDesc").textContent = "即将删除学生「" + stu.code + "」及其在本语法填空专题的全部记录。";
    var inp = $("deleteConfirmInput");
    inp.value = "";
    $("deleteConfirmBtn").disabled = true;
    $("deleteDialog").showModal();
    inp.focus();
  }

  $("deleteConfirmInput").addEventListener("input", function () {
    var typed = GFCloud.cleanCode(this.value);
    $("deleteConfirmBtn").disabled = !state.deletingStudent || typed !== state.deletingStudent.code;
  });

  $("deleteCancelBtn").addEventListener("click", function () {
    $("deleteDialog").close();
    state.deletingStudent = null;
  });

  $("deleteForm").addEventListener("submit", async function (e) {
    e.preventDefault();
    if (!state.deletingStudent) return;
    var confirmCode = $("deleteConfirmInput").value;
    $("deleteConfirmBtn").disabled = true;
    try {
      await GFCloud.teacherDeleteStudent(state.deletingStudent.id, confirmCode);
      if (state.studentFilter === state.deletingStudent.code) state.studentFilter = "ALL";
      state.selectedAttemptId = null;
      $("deleteDialog").close();
      state.deletingStudent = null;
      await refreshOverview();
    } catch (err) {
      showDashBanner("删除失败：" + GFData.escapeHtml(err.message || ""), "error");
      $("deleteDialog").close();
      state.deletingStudent = null;
    }
  });

  // =========================================================================
  // 5. 事件绑定与启动
  // =========================================================================
  updateBankMetaLabels();

  $("loginForm").addEventListener("submit", async function (e) {
    e.preventDefault();
    var btn = $("loginBtn");
    var errEl = $("loginErr");
    errEl.hidden = true;
    btn.disabled = true;
    btn.textContent = "登录中...";
    try {
      await GFCloud.teacherLogin($("loginEmail").value.trim(), $("loginPwd").value);
      $("loginPwd").value = "";
      setLoggedIn(true);
    } catch (err) {
      errEl.textContent = err.message || "登录失败，请检查邮箱和密码。";
      errEl.hidden = false;
    } finally {
      $("loginPwd").value = "";
      btn.disabled = false;
      btn.textContent = "登录并进入";
    }
  });

  $("btnLogout").addEventListener("click", async function () {
    await GFCloud.teacherLogout();
    state.data = { students: [], assignments: [], attempts: [] };
    state.selectedAttemptId = null;
    setLoggedIn(false);
  });

  $("btnCopyBaseStudentLink").addEventListener("click", function () {
    var btn = this;
    GFCloud.copyText(GFCloud.getStudentBaseUrl()).then(function (ok) {
      btn.textContent = ok ? "已复制通用链接！" : "请手动复制";
      setTimeout(function () { btn.textContent = "复制通用学生链接"; }, 1800);
    });
  });

  $("btnRefreshAll").addEventListener("click", refreshOverview);

  document.querySelectorAll(".nav-tab").forEach(function (btn) {
    btn.addEventListener("click", function () { switchTab(btn.getAttribute("data-tab")); });
  });

  document.querySelectorAll("#attemptModeFilters button[data-mode-filter]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      state.modeFilter = btn.getAttribute("data-mode-filter");
      document.querySelectorAll("#attemptModeFilters button[data-mode-filter]").forEach(function (b) {
        b.classList.toggle("active-pill", b === btn);
      });
      renderMonitorTab();
    });
  });

  $("btnDetAll").addEventListener("click", function () { state.detailFilter = "all"; renderAttemptDetail(); });
  $("btnDetWrong").addEventListener("click", function () { state.detailFilter = "wrong"; renderAttemptDetail(); });
  $("chkPureLecture").addEventListener("change", renderAttemptDetail);
  $("btnCloseDetail").addEventListener("click", function () {
    state.selectedAttemptId = null;
    $("detailPanel").hidden = true;
    renderMonitorTab();
  });

  $("aSrcReal").addEventListener("change", updateAssignPoolAndMatrix);
  $("aSrcMock").addEventListener("change", updateAssignPoolAndMatrix);
  document.querySelectorAll('input[name="aOrderMode"]').forEach(function (r) {
    r.addEventListener("change", updateAssignPoolAndMatrix);
  });
  document.querySelectorAll('input[name="aRepeatMode"]').forEach(function (r) {
    r.addEventListener("change", updateAssignPoolAndMatrix);
  });
  $("aExcludePendingAssign").addEventListener("change", updateAssignPoolAndMatrix);
  $("aNewStudents").addEventListener("input", updateAssignPoolAndMatrix);

  var aCountBtns = document.querySelectorAll("#aCountPills button[data-count]");
  var aCustomInput = $("aCustomCount");
  aCountBtns.forEach(function (btn) {
    btn.addEventListener("click", function () {
      aCountBtns.forEach(function (b) { b.classList.remove("active-pill"); });
      btn.classList.add("active-pill");
      var v = parseInt(btn.getAttribute("data-count"), 10);
      state.assignCount = v;
      if (v < 9999) aCustomInput.value = v;
      updateAssignPoolAndMatrix();
    });
  });

  aCustomInput.addEventListener("input", function () {
    var v = parseInt(aCustomInput.value, 10);
    if (!isNaN(v) && v >= 1) {
      state.assignCount = v;
      aCountBtns.forEach(function (b) {
        b.classList.toggle("active-pill", parseInt(b.getAttribute("data-count"), 10) === v);
      });
      updateAssignPoolAndMatrix();
    }
  });

  $("aBtnSelectAll").addEventListener("click", function () {
    Object.keys(GFData.SUB_MAP).forEach(function (id) { state.assignSelectedSubs.add(id); });
    updateAssignPoolAndMatrix();
  });

  $("aBtnClearAll").addEventListener("click", function () {
    state.assignSelectedSubs.clear();
    updateAssignPoolAndMatrix();
  });

  $("aBtnPreview").addEventListener("click", function () {
    var picked = computeCurrentAssignPick();
    showAssignPreview("拟布置题目预览：" + ($("aTitle").value.trim() || "未命名测试"), picked.map(function (it) { return it.id; }));
  });

  $("aBtnClosePreview").addEventListener("click", function () { $("aPreviewPanel").hidden = true; });
  $("aBtnPublish").addEventListener("click", publishAssignment);

  $("bSrcReal").addEventListener("change", function () { state.bankPage = 1; renderBankTab(); });
  $("bSrcMock").addEventListener("change", function () { state.bankPage = 1; renderBankTab(); });
  $("bBtnSelectAll").addEventListener("click", function () {
    Object.keys(GFData.SUB_MAP).forEach(function (id) { state.bankSelectedSubs.add(id); });
    state.bankPage = 1;
    renderBankTab();
  });
  $("bBtnClearAll").addEventListener("click", function () {
    state.bankSelectedSubs.clear();
    state.bankPage = 1;
    renderBankTab();
  });

  // 启动与 20 秒自动刷新
  var hasAuth = Boolean(GFCloud.loadTeacherAuth());
  setLoggedIn(hasAuth);
  setInterval(function () {
    if (GFCloud.loadTeacherAuth() && document.visibilityState === "visible" && state.activeTab === "monitor") {
      refreshOverview();
    }
  }, 20000);
})();
