/**
 * 高考英语语法填空专题 · 学生端主逻辑
 * 1. 第一步填写姓名拼音缩写 → 地址栏生成 #student=XXX 专属链接并同步云端
 * 2. 测试版：接收老师布置的抽查测试，实时保存进度草稿，交卷严判大小写并上传成绩
 * 3. 自我练习版：零下拉 11×33 平铺选题 → 开始做题后彻底隐藏选题面板与所有考点标签（防剧透盲测）
 */
(function () {
  "use strict";

  var state = {
    studentCode: "",
    assignments: [],
    attempts: [],
    activeMode: "test",           // "test" | "practice"
    activeAttempt: null,          // 当前正在作答或回看的 attempt
    draftAnswers: {},
    dirty: false,
    saveTimer: null,
    viewFilter: "all",
    practiceSelectedSubs: new Set(Object.keys(GFData.SUB_MAP)),
    practiceCount: 10
  };

  function $(id) { return document.getElementById(id); }

  function showBanner(msg, type) {
    var el = $("globalBanner");
    if (!msg) {
      el.hidden = true;
      return;
    }
    el.className = "banner" + (type ? " " + type : "");
    el.innerHTML = msg;
    el.hidden = false;
  }

  function updateBankMetaLabels() {
    var realCnt = 0;
    var mockCnt = 0;
    GFData.ITEMS.forEach(function (it) {
      if (GFData.PASSAGES[it.passageId].source === "real") realCnt++;
      else mockCnt++;
    });
    $("pSrcRealLabel").textContent = "高考真题（" + realCnt + " 题）";
    $("pSrcMockLabel").textContent = "模拟题·金考卷2026（" + mockCnt + " 题）";
    $("bankHeaderMeta").textContent =
      "题库共 " + Object.keys(GFData.PASSAGES).length + " 套短文 · " + GFData.ITEMS.length +
      " 题（真题 " + realCnt + " + 模拟 " + mockCnt + "）｜ 单点挖空还原语篇 ｜ 高考严判大小写";
  }

  // =========================================================================
  // 1. URL 入口与学生缩写登记
  // =========================================================================
  function initFromHash() {
    var params = GFCloud.parseHashParams();
    var code = GFCloud.cleanCode(params.student || "");
    if (!code) {
      showOnboarding();
      return;
    }
    enterAsStudent(code, params.assign || null, false);
  }

  function showOnboarding() {
    state.studentCode = "";
    state.activeAttempt = null;
    $("viewOnboard").hidden = false;
    $("viewApp").hidden = true;
    $("onboardInput").value = "";
    $("onboardErr").hidden = true;
    $("onboardInput").focus();
  }

  async function enterAsStudent(rawCode, autoAssignId, updateHash) {
    var errEl = $("onboardErr");
    errEl.hidden = true;

    var code;
    try {
      code = GFCloud.validateCode(rawCode);
    } catch (e) {
      errEl.textContent = e.message;
      errEl.hidden = false;
      return;
    }

    var btn = $("onboardBtn");
    btn.disabled = true;
    btn.textContent = "正在连接云端...";

    try {
      var res = await GFCloud.studentEnter(code);
      state.studentCode = res.student.code;
      state.assignments = res.assignments || [];
      state.attempts = res.attempts || [];
      showBanner("");

      if (updateHash !== false) {
        var newHash = "#student=" + encodeURIComponent(state.studentCode);
        if (autoAssignId) newHash += "&assign=" + encodeURIComponent(autoAssignId);
        window.location.hash = newHash;
      }

      $("viewOnboard").hidden = true;
      $("viewApp").hidden = false;
      $("stuCodeBadge").textContent = state.studentCode;
      $("myLinkInput").value = GFCloud.getStudentLink(state.studentCode);

      renderPracticeConfig();

      if (autoAssignId) {
        await startOrOpenTest(autoAssignId);
        return;
      }

      switchMode("test");
    } catch (err) {
      if (err && err.isMissingSql) {
        showBanner(
          '<span><strong>云端数据库尚未启用：</strong>请提醒老师先在 Supabase 运行 <code>14-高考语法填空-学生作答与老师布置.sql</code>。</span>' +
          '<a class="btn-link sm" href="./docs/启用数据库-给老师.html" target="_blank">查看启用说明（给老师）</a>',
          "error"
        );
      } else {
        errEl.textContent = err.message || "进入失败，请检查网络连接后重试。";
        errEl.hidden = false;
      }
    } finally {
      btn.disabled = false;
      btn.textContent = "确认并生成专属链接";
    }
  }

  async function refreshStudentData() {
    if (!state.studentCode) return;
    var btn = $("btnRefreshStudent");
    btn.disabled = true;
    btn.textContent = "刷新中...";
    try {
      var res = await GFCloud.studentEnter(state.studentCode);
      state.assignments = res.assignments || [];
      state.attempts = res.attempts || [];
      showBanner("");
      updateTabsUi();
      if (!state.activeAttempt && state.activeMode === "test") renderTestList();
      if (!state.activeAttempt && state.activeMode === "practice") renderPracticeHistory();
    } catch (err) {
      showBanner("刷新失败：" + (err.message || "请检查网络"), "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "刷新老师布置";
    }
  }

  // =========================================================================
  // 2. 双模式切换（测试版 / 自我练习版）
  // =========================================================================
  function updateTabsUi() {
    var pendingCount = 0;
    state.assignments.forEach(function (a) {
      var att = state.attempts.find(function (x) {
        return x.mode === "test" && x.assignment_id === a.id;
      });
      if (!att || att.status !== "submitted") pendingCount += 1;
    });

    var badge = $("pendingBadge");
    badge.textContent = pendingCount + " 待完成";
    badge.classList.toggle("has-pending", pendingCount > 0);
    $("tabTestMode").classList.toggle("active", state.activeMode === "test");
    $("tabPracticeMode").classList.toggle("active", state.activeMode === "practice");
  }

  async function switchMode(mode) {
    await flushDraftNow(false);
    state.activeMode = mode;
    state.activeAttempt = null;
    $("modeTabs").hidden = false;
    $("viewRunner").hidden = true;
    $("viewTestList").hidden = mode !== "test";
    $("viewPracticeConfig").hidden = mode !== "practice";

    updateTabsUi();
    if (mode === "test") {
      renderTestList();
    } else {
      renderPracticeConfig();
      renderPracticeHistory();
    }
  }

  // =========================================================================
  // 3. 测试版：渲染老师布置的测试列表
  // =========================================================================
  function renderTestList() {
    var listEl = $("assignList");
    listEl.innerHTML = "";

    if (state.assignments.length === 0) {
      listEl.innerHTML =
        '<div class="empty-state">老师目前还没有给你布置测试。<br/>你可以先点击上方「<strong>自我练习版</strong>」自选考点盲测练习，或等待老师布置后点击右上角「刷新老师布置」。</div>';
      return;
    }

    state.assignments.forEach(function (assign) {
      var att = state.attempts.find(function (x) {
        return x.mode === "test" && x.assignment_id === assign.id;
      });

      var statusHtml = '<span class="badge">待开始</span>';
      var btnLabel = "开始测试";
      var btnClass = "primary";

      if (att && att.status === "submitted") {
        var pct = att.total_count ? Math.round((att.correct_count / att.total_count) * 100) : 0;
        statusHtml = '<span class="badge ok">已交卷 · ' + att.correct_count + "/" + att.total_count + " 题（" + pct + "%）</span>";
        btnLabel = "查看成绩与解析";
        btnClass = "";
      } else if (att && att.status === "in_progress") {
        statusHtml = '<span class="badge doing">作答中 · 已填 ' + att.answered_count + "/" + att.total_count + " 题</span>";
        btnLabel = "继续作答";
        btnClass = "primary";
      }

      var card = document.createElement("div");
      card.className = "assign-card";
      card.innerHTML =
        "<div>" +
          '<div class="assign-title">' + GFData.escapeHtml(assign.title) + "</div>" +
          '<div class="assign-meta">' +
            "<span>题量：<strong>" + assign.item_ids.length + " 题</strong></span>" +
            "<span>布置时间：" + GFCloud.formatTime(assign.created_at) + "</span>" +
            (att && att.submitted_at ? "<span>交卷时间：" + GFCloud.formatTime(att.submitted_at) + "</span>" : "") +
          "</div>" +
        "</div>" +
        '<div class="inline-options">' +
          statusHtml +
          '<button type="button" class="' + btnClass + '" data-open-assign="' + GFData.escapeHtml(assign.id) + '">' + btnLabel + "</button>" +
        "</div>";

      card.querySelector("[data-open-assign]").addEventListener("click", function () {
        startOrOpenTest(assign.id);
      });
      listEl.appendChild(card);
    });
  }

  async function startOrOpenTest(assignmentId) {
    try {
      showBanner("");
      var att = await GFCloud.studentStartTest(state.studentCode, assignmentId);
      upsertLocalAttempt(att);
      state.activeMode = "test";
      updateTabsUi();
      openAttemptRunner(att);
    } catch (err) {
      showBanner("无法打开测试：" + (err.message || "请刷新后重试"), "error");
      switchMode("test");
    }
  }

  function upsertLocalAttempt(att) {
    var idx = state.attempts.findIndex(function (x) { return x.id === att.id; });
    if (idx >= 0) state.attempts[idx] = att;
    else state.attempts.unshift(att);
  }

  // =========================================================================
  // 4. 自我练习版：阶段 A（选题配置屏，开始做题后彻底隐藏）
  // =========================================================================
  function renderPracticeConfig() {
    var useReal = $("pSrcReal").checked;
    var useMock = $("pSrcMock").checked;

    GFData.renderTaxonomyMatrix($("pTaxonomyGrid"), {
      selectedSet: state.practiceSelectedSubs,
      useReal: useReal,
      useMock: useMock,
      onChange: renderPracticeConfig
    });

    var matched = GFData.pickItems({
      useReal: useReal,
      useMock: useMock,
      selectedSubIds: Array.from(state.practiceSelectedSubs),
      count: 9999,
      orderMode: "seq"
    });

    var totalSubs = Object.keys(GFData.SUB_MAP).length;
    var selSubs = state.practiceSelectedSubs.size;
    var willDraw = Math.min(matched.length, state.practiceCount);
    var modeLabel = selSubs === totalSubs ? "全部 / 综合考点" : "已选 " + selSubs + " / " + totalSubs + " 个二级考点";

    $("pPoolSummary").innerHTML =
      "<strong>" + modeLabel + "</strong> ｜ 题库命中：<strong>" + matched.length +
      "</strong> 题 ｜ 本次抽取：<strong>" + willDraw + "</strong> 题";

    var btn = $("pBtnStart");
    btn.disabled = willDraw === 0;
    btn.textContent = willDraw > 0 ? "开始自我练习（" + willDraw + " 题 · 隐藏考点盲测）" : "请先勾选有题的考点";
  }

  function renderPracticeHistory() {
    var list = state.attempts.filter(function (a) { return a.mode === "practice"; });
    var box = $("practiceHistoryBox");
    var wrap = $("practiceHistoryList");
    if (list.length === 0) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    wrap.innerHTML = "";

    list.forEach(function (att) {
      var card = document.createElement("div");
      card.className = "assign-card";
      var statusHtml = att.status === "submitted"
        ? '<span class="badge ok">已交卷 · ' + att.correct_count + "/" + att.total_count + " 题（" + Math.round((att.correct_count / att.total_count) * 100) + "%）</span>"
        : '<span class="badge doing">未交卷 · 已填 ' + att.answered_count + "/" + att.total_count + " 题</span>";

      card.innerHTML =
        "<div>" +
          '<div class="assign-title">' + GFData.escapeHtml(att.title) + "</div>" +
          '<div class="assign-meta">' +
            "<span>开始时间：" + GFCloud.formatTime(att.started_at) + "</span>" +
            (att.submitted_at ? "<span>提交时间：" + GFCloud.formatTime(att.submitted_at) + "</span>" : "") +
          "</div>" +
        "</div>" +
        '<div class="inline-options">' +
          statusHtml +
          '<button type="button" class="sm" data-open-prac="' + GFData.escapeHtml(att.id) + '">' +
            (att.status === "submitted" ? "查看解析" : "继续练习") +
          "</button>" +
        "</div>";

      card.querySelector("[data-open-prac]").addEventListener("click", function () {
        openAttemptRunner(att);
      });
      wrap.appendChild(card);
    });
  }

  async function startSelfPractice(overrideItemIds) {
    var itemIds = overrideItemIds;
    if (!itemIds) {
      var useReal = $("pSrcReal").checked;
      var useMock = $("pSrcMock").checked;
      var orderMode = document.querySelector('input[name="pOrderMode"]:checked').value;
      var picked = GFData.pickItems({
        useReal: useReal,
        useMock: useMock,
        selectedSubIds: Array.from(state.practiceSelectedSubs),
        count: state.practiceCount,
        orderMode: orderMode
      });
      if (picked.length === 0) return;
      itemIds = picked.map(function (it) { return it.id; });
    }

    var startBtn = $("pBtnStart");
    startBtn.disabled = true;
    startBtn.textContent = "正在生成盲测练习...";
    try {
      // 标题绝不写入学生勾选的考点名，彻底杜绝剧透！
      var blindTitle = "自我练习（" + itemIds.length + " 题）";
      var att = await GFCloud.studentStartPractice(state.studentCode, blindTitle, itemIds);
      upsertLocalAttempt(att);
      openAttemptRunner(att);
    } catch (err) {
      showBanner("创建练习失败：" + (err.message || "请检查网络"), "error");
      renderPracticeConfig();
    }
  }

  // =========================================================================
  // 5. 纯净做题屏（测试版 & 自练盲测共用 —— 彻底隐藏选题面板与考点标签！）
  // =========================================================================
  function openAttemptRunner(attempt) {
    state.activeAttempt = attempt;
    state.draftAnswers = Object.assign({}, attempt.answers || {});
    state.dirty = false;
    state.viewFilter = "all";

    // 关键：彻底隐藏测试列表与自练选题配置屏，避免看到自己勾选的考点
    $("viewTestList").hidden = true;
    $("viewPracticeConfig").hidden = true;
    $("viewRunner").hidden = false;

    var prefix = attempt.mode === "test" ? "【老师测试】" : "【自我练习】";
    $("runnerTitle").textContent = prefix + attempt.title + "（共 " + attempt.item_ids.length + " 题）";
    $("btnBackFromRunner").textContent = attempt.mode === "test" ? "返回测试列表" : "返回自我练习选题";

    renderRunnerContent();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function setSyncBadge(text, cls) {
    var b = $("runnerSyncBadge");
    b.textContent = text;
    b.className = "badge " + (cls || "muted");
  }

  function scheduleDraftSave() {
    state.dirty = true;
    setSyncBadge("待同步...", "doing");
    if (state.saveTimer) clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(function () {
      flushDraftNow(false);
    }, 750);
  }

  async function flushDraftNow(keepalive) {
    if (state.saveTimer) {
      clearTimeout(state.saveTimer);
      state.saveTimer = null;
    }
    var att = state.activeAttempt;
    if (!att || att.status === "submitted" || !state.dirty) return;

    var filled = countFilled(att.item_ids, state.draftAnswers);
    state.dirty = false;
    setSyncBadge("同步中...", "doing");
    try {
      var res = await GFCloud.studentSaveDraft(state.studentCode, att.id, state.draftAnswers, filled, keepalive);
      if (res && res.saved) {
        att.answers = Object.assign({}, state.draftAnswers);
        att.answered_count = res.answered_count;
        att.updated_at = res.updated_at;
        upsertLocalAttempt(att);
        setSyncBadge("✓ 已同步云端", "ok");
      }
    } catch (err) {
      state.dirty = true;
      setSyncBadge("同步待重试", "doing");
    }
  }

  function countFilled(itemIds, answerMap) {
    var n = 0;
    itemIds.forEach(function (id) {
      if (String(answerMap[id] || "").trim() !== "") n += 1;
    });
    return n;
  }

  function renderRunnerContent() {
    var att = state.activeAttempt;
    if (!att) return;

    var isSubmitted = att.status === "submitted";
    var listEl = $("runnerQuestionList");
    var reportEl = $("runnerReport");
    var bottomBar = $("runnerBottomBar");

    $("runnerSaveHint").textContent = isSubmitted
      ? "已于 " + GFCloud.formatTime(att.submitted_at) + " 交卷（提交编号：" + (att.submission_code || "—") + "）｜ 以下为标准答案与考点解析"
      : "盲测作答中（不显示考点标签）· 输入自动保存至云端，老师实时可见 · 按 Enter 跳下一题";

    listEl.innerHTML = "";

    att.item_ids.forEach(function (itemId, idx) {
      var item = GFData.ITEM_MAP[itemId];
      if (!item) return;
      var num = idx + 1;
      var passage = GFData.PASSAGES[item.passageId];
      var subInfo = GFData.SUB_MAP[item.subId];
      var savedVal = state.draftAnswers[itemId] || "";
      var graded = isSubmitted ? GFData.gradeItem(item, savedVal) : null;

      var card = document.createElement("article");
      card.className = "q-card";
      card.id = "run_card_" + itemId;

      // 未交卷时卡片上绝不出现任何考点名称或标签
      var rightHeaderHtml = isSubmitted
        ? '<span class="tag-box">' + GFData.escapeHtml(subInfo.catName) + " · " + GFData.escapeHtml(subInfo.name) + "</span>"
        : "";

      var promptLabel = item.prompt
        ? "括号提示词：<strong>(" + GFData.escapeHtml(item.prompt) + ")</strong>"
        : "无提示词（根据上下文填 <strong>1 个词</strong>）";

      var feedbackHtml = "";
      if (isSubmitted) {
        var verdictText = graded.isCorrect
          ? "✓ 回答正确"
          : (graded.isEmpty ? "✗ 未作答（判错）" : "✗ 回答错误");
        var caseWarn = graded.caseOnlyError
          ? '<div class="case-warn">大小写失分：拼写正确，但<strong>大小写有误</strong>（按高考标准严判为错，注意句首大写/句中小写）。</div>'
          : "";
        feedbackHtml =
          '<div class="feedback-box">' +
            '<div class="verdict ' + (graded.isCorrect ? "ok" : "err") + '">' + verdictText + "</div>" +
            caseWarn +
            '<div class="fb-row"><span class="fb-label">你的作答：</span>' + (graded.isEmpty ? "（空）" : GFData.escapeHtml(graded.userVal)) + "</div>" +
            '<div class="fb-row"><span class="fb-label">标准答案：</span><strong>' + GFData.escapeHtml(item.answers.join(" / ")) + "</strong></div>" +
            '<div class="fb-row"><span class="fb-label">考点归类：</span>' + GFData.escapeHtml(subInfo.catName) + " → " + GFData.escapeHtml(subInfo.name) + "</div>" +
            '<div class="fb-row"><span class="fb-label">解析分析：</span>' + GFData.escapeHtml(item.analysis) + "</div>" +
          "</div>";
      }

      card.innerHTML =
        '<div class="q-head">' +
          "<div>" +
            '<span class="q-index">第 ' + num + " 题</span>" +
            "<span>" + GFData.escapeHtml(passage.sourceLabel) + " · " + GFData.escapeHtml(passage.paper) + " · 原第 " + item.origNum + " 题</span>" +
          "</div>" +
          "<div>" + rightHeaderHtml + "</div>" +
        "</div>" +
        '<div class="q-body">' +
          '<div class="q-passage">' + GFData.renderPassageHtml(item, num, { showAnswerInBlank: isSubmitted, blankIdPrefix: "rblank_" }) + "</div>" +
          '<div class="q-answer-col">' +
            '<div class="prompt-info">' + promptLabel + "</div>" +
            '<input type="text" class="answer-input" id="rinp_' + itemId + '" placeholder="在此输入答案..." autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" />' +
            '<div class="input-hint">按高考标准严格区分句首与单词大小写</div>' +
            feedbackHtml +
          "</div>" +
        "</div>";

      listEl.appendChild(card);

      var inp = card.querySelector("#rinp_" + itemId);
      var blankSpan = card.querySelector("#rblank_" + itemId);
      inp.value = savedVal;
      inp.disabled = isSubmitted;

      if (!isSubmitted) {
        inp.addEventListener("focus", function () { if (blankSpan) blankSpan.classList.add("active-focus"); });
        inp.addEventListener("blur", function () { if (blankSpan) blankSpan.classList.remove("active-focus"); });
        inp.addEventListener("input", function () {
          state.draftAnswers[itemId] = inp.value;
          updateRunnerProgress();
          scheduleDraftSave();
        });
        inp.addEventListener("keydown", function (e) {
          if (e.key === "Enter") {
            e.preventDefault();
            var nextId = att.item_ids[idx + 1];
            if (nextId) {
              var nextInp = $("rinp_" + nextId);
              if (nextInp && !nextInp.disabled) nextInp.focus();
            }
          }
        });
      }
    });

    if (isSubmitted) {
      reportEl.hidden = false;
      bottomBar.hidden = true;
      var pct = att.total_count ? Math.round((att.correct_count / att.total_count) * 100) : 0;
      var wrongCount = att.total_count - att.correct_count;
      $("runnerScoreLine").textContent =
        "本次成绩：正确 " + att.correct_count + " / " + att.total_count + " 题（错误 " + wrongCount + " 题，正确率 " + pct + "%）";

      var statsRows = GFData.computeSubpointStats(att.item_ids, state.draftAnswers);
      var tbody = $("runnerReportBody");
      tbody.innerHTML = "";
      statsRows.forEach(function (r) {
        var tr = document.createElement("tr");
        tr.innerHTML =
          "<td>" + GFData.escapeHtml(r.catName) + "</td>" +
          "<td>" + GFData.escapeHtml(r.subName) + "</td>" +
          '<td class="num-cell">' + r.total + "</td>" +
          '<td class="num-cell">' + r.correct + "</td>" +
          '<td class="num-cell"><strong>' + r.wrong + "</strong></td>" +
          '<td class="num-cell">' + r.rate + "%</td>";
        tbody.appendChild(tr);
      });

      $("btnRunRetryWrong").hidden = !(att.mode === "practice" && wrongCount > 0);
      applyRunnerFilter("all");
    } else {
      reportEl.hidden = true;
      bottomBar.hidden = false;
      setSyncBadge("已同步云端", "ok");
      updateRunnerProgress();
    }
  }

  function updateRunnerProgress() {
    var att = state.activeAttempt;
    if (!att) return;
    var filled = countFilled(att.item_ids, state.draftAnswers);
    $("runnerProgressText").textContent = "已作答：" + filled + " / " + att.item_ids.length + " 题";
  }

  function applyRunnerFilter(mode) {
    state.viewFilter = mode;
    $("btnRunViewAll").classList.toggle("active-pill", mode === "all");
    $("btnRunViewWrong").classList.toggle("active-pill", mode === "wrong");
    var att = state.activeAttempt;
    if (!att) return;
    att.item_ids.forEach(function (id) {
      var card = $("run_card_" + id);
      if (!card) return;
      var g = GFData.gradeItem(GFData.ITEM_MAP[id], state.draftAnswers[id] || "");
      card.classList.toggle("hidden-by-filter", mode === "wrong" && g.isCorrect);
    });
  }

  async function submitCurrentAttempt() {
    var att = state.activeAttempt;
    if (!att || att.status === "submitted") return;

    var filled = countFilled(att.item_ids, state.draftAnswers);
    var unanswered = att.item_ids.length - filled;
    if (unanswered > 0) {
      if (!window.confirm("还有 " + unanswered + " 道题未填写，确定现在交卷吗？")) return;
    }

    if (state.saveTimer) {
      clearTimeout(state.saveTimer);
      state.saveTimer = null;
    }

    var correct = 0;
    att.item_ids.forEach(function (id) {
      var it = GFData.ITEM_MAP[id];
      if (it && GFData.gradeItem(it, state.draftAnswers[id] || "").isCorrect) correct += 1;
    });

    var subCode = GFCloud.makeSubmissionCode(state.studentCode, new Date());
    var btn = $("btnRunnerSubmit");
    btn.disabled = true;
    btn.textContent = "正在提交交卷...";

    try {
      var submitted = await GFCloud.studentSubmitAttempt(
        state.studentCode,
        att.id,
        state.draftAnswers,
        filled,
        correct,
        subCode
      );
      state.dirty = false;
      state.activeAttempt = submitted;
      upsertLocalAttempt(submitted);
      updateTabsUi();
      renderRunnerContent();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      showBanner("交卷失败，请检查网络后重试：" + (err.message || ""), "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "提交交卷并查看解析";
    }
  }

  // =========================================================================
  // 6. 事件绑定与启动
  // =========================================================================
  updateBankMetaLabels();

  $("onboardForm").addEventListener("submit", function (e) {
    e.preventDefault();
    enterAsStudent($("onboardInput").value, null, true);
  });

  $("btnCopyMyLink").addEventListener("click", function () {
    var btn = this;
    GFCloud.copyText($("myLinkInput").value).then(function (ok) {
      btn.textContent = ok ? "已复制！" : "请手动复制";
      setTimeout(function () { btn.textContent = "复制链接"; }, 1800);
    });
  });

  $("btnRefreshStudent").addEventListener("click", refreshStudentData);

  $("btnSwitchStudent").addEventListener("click", async function () {
    await flushDraftNow(false);
    window.location.hash = "";
    showOnboarding();
  });

  $("tabTestMode").addEventListener("click", function () { switchMode("test"); });
  $("tabPracticeMode").addEventListener("click", function () { switchMode("practice"); });

  $("pSrcReal").addEventListener("change", renderPracticeConfig);
  $("pSrcMock").addEventListener("change", renderPracticeConfig);

  var pCountBtns = document.querySelectorAll("#pCountPills button[data-count]");
  var pCustomInput = $("pCustomCount");
  pCountBtns.forEach(function (btn) {
    btn.addEventListener("click", function () {
      pCountBtns.forEach(function (b) { b.classList.remove("active-pill"); });
      btn.classList.add("active-pill");
      var v = parseInt(btn.getAttribute("data-count"), 10);
      state.practiceCount = v;
      if (v < 9999) pCustomInput.value = v;
      renderPracticeConfig();
    });
  });

  pCustomInput.addEventListener("input", function () {
    var v = parseInt(pCustomInput.value, 10);
    if (!isNaN(v) && v >= 1) {
      state.practiceCount = v;
      pCountBtns.forEach(function (b) {
        b.classList.toggle("active-pill", parseInt(b.getAttribute("data-count"), 10) === v);
      });
      renderPracticeConfig();
    }
  });

  $("pBtnSelectAll").addEventListener("click", function () {
    Object.keys(GFData.SUB_MAP).forEach(function (id) { state.practiceSelectedSubs.add(id); });
    renderPracticeConfig();
  });

  $("pBtnClearAll").addEventListener("click", function () {
    state.practiceSelectedSubs.clear();
    renderPracticeConfig();
  });

  $("pBtnStart").addEventListener("click", function () { startSelfPractice(null); });

  $("btnBackFromRunner").addEventListener("click", async function () {
    var mode = state.activeAttempt && state.activeAttempt.mode === "practice" ? "practice" : "test";
    await switchMode(mode);
  });

  $("btnRunnerSubmit").addEventListener("click", submitCurrentAttempt);
  $("btnRunViewAll").addEventListener("click", function () { applyRunnerFilter("all"); });
  $("btnRunViewWrong").addEventListener("click", function () { applyRunnerFilter("wrong"); });

  $("btnRunRetryWrong").addEventListener("click", function () {
    var att = state.activeAttempt;
    if (!att) return;
    var wrongIds = att.item_ids.filter(function (id) {
      return !GFData.gradeItem(GFData.ITEM_MAP[id], state.draftAnswers[id] || "").isCorrect;
    });
    if (wrongIds.length > 0) startSelfPractice(wrongIds);
  });

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") flushDraftNow(true);
  });
  window.addEventListener("pagehide", function () { flushDraftNow(true); });
  window.addEventListener("hashchange", initFromHash);

  initFromHash();
})();
