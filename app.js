/* 高项每日计划与打卡学习网站 — 主逻辑（纯原生 JS，零外部依赖，支持 file:// 直接打开） */
(function () {
  'use strict';
  var D = window.GK_DATA || {};
  var MD = window.GKMarkdown;
  var esc = MD.esc;
  var STORE_KEY = 'gk_study_tracker_v1';

  var state = loadState();
  var storageOK = true;
  try {
    var k = '__gk_test__';
    localStorage.setItem(k, '1');
    localStorage.removeItem(k);
  } catch (e) {
    storageOK = false;
  }

  // UI runtime state
  var ui = {
    view: 'today',
    viewDate: todayStr(),
    calYear: parseInt(todayStr().slice(0, 4), 10),
    calMonth: parseInt(todayStr().slice(5, 7), 10), // 1-12
    planWeekNum: currentWeekNum(),
    noteId: 'ch00',
    noteTab: 'content', // content | quiz
    noteSearch: '',
    answersHidden: true,
    docKey: null,
    overdueExpanded: false,
    flashSecIdx: null,
    pendingNav: null
  };

  function defaultState() {
    return {
      version: 1,
      settings: {
        examDate: (D.meta && D.meta.defaultExamDate) || '2027-05-23',
        defaultMinutes: 90,
        theme: 'light'
      },
      days: {},
      notesRead: {},
      pdfProgress: { page: null, chapter: null, note: '', updatedAt: '' }
    };
  }

  function loadState() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        var s = JSON.parse(raw);
        var base = defaultState();
        for (var k in s) if (s.hasOwnProperty(k)) base[k] = s[k];
        base.settings = Object.assign(defaultState().settings, s.settings || {});
        return base;
      }
    } catch (e) { /* ignore corrupted */ }
    return defaultState();
  }

  function saveState(dirtyDate) {
    if (dirtyDate && state.days[dirtyDate]) state.days[dirtyDate].updatedAt = new Date().toISOString();
    state.metaUpdatedAt = new Date().toISOString();
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch (e) {
      storageOK = false;
    }
    if (window.GKSupa) GKSupa.notifyLocalChange(dirtyDate || null);
  }

  // ---------- Date helpers ----------
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function fmtDate(dt) { return dt.getFullYear() + '-' + pad2(dt.getMonth() + 1) + '-' + pad2(dt.getDate()); }
  function todayStr() { return fmtDate(new Date()); }
  function parseDate(s) {
    var p = s.split('-').map(Number);
    return new Date(p[0], p[1] - 1, p[2]);
  }
  function addDays(s, n) {
    var d = parseDate(s);
    d.setDate(d.getDate() + n);
    return fmtDate(d);
  }
  function diffDays(a, b) {
    return Math.round((parseDate(a) - parseDate(b)) / 86400000);
  }
  var WEEK_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  function weekCN(s) { return WEEK_CN[parseDate(s).getDay()]; }
  function prettyDate(s) {
    var p = s.split('-');
    return Number(p[1]) + '月' + Number(p[2]) + '日';
  }
  function currentWeekNum() {
    var t = todayStr();
    for (var i = 0; i < (D.weeks || []).length; i++) {
      var w = D.weeks[i];
      if (t >= w.start && t <= w.end) return w.num;
    }
    return t < ((D.weeks && D.weeks[0]) ? D.weeks[0].start : t) ? 0 : ((D.weeks[D.weeks.length - 1].num));
  }

  // ---------- Plan & per-day state helpers ----------
  function getDayRecord(dateStr, create) {
    if (!state.days[dateStr]) {
      if (!create) return null;
      state.days[dateStr] = { done: {}, habitsDone: {}, removedIds: [], customTasks: [], checkedIn: false, minutes: null, note: '', checkedAt: null };
    }
    var r = state.days[dateStr];
    if (!r.done) r.done = {};
    if (!r.habitsDone) r.habitsDone = {};
    if (!r.removedIds) r.removedIds = [];
    if (!r.customTasks) r.customTasks = [];
    return r;
  }

  function getPlanDay(dateStr) {
    if (D.days && D.days[dateStr]) return D.days[dateStr];
    var exam = state.settings.examDate;
    return {
      date: dateStr,
      weekNum: null,
      weekTitle: dateStr > exam ? '考后/超出原计划周期' : '计划外机动学习日',
      phase: dateStr < (D.meta ? D.meta.planStartDate : '2026-12-31') ? 'warmup' : 'sprint',
      weekGoal: dateStr > exam ? '自由安排或补做模拟练习' : '按计划外日期自由添加自定义任务学习',
      tasks: [],
      habits: [{ id: 'h49', title: '默写回顾 49 过程矩阵或十大领域（3–5 分钟）' }]
    };
  }

  function getTasks(dateStr) {
    var p = getPlanDay(dateStr);
    var rec = getDayRecord(dateStr, false);
    var removed = rec ? rec.removedIds : [];
    var tasks = p.tasks.filter(function (t) { return removed.indexOf(t.id) === -1; }).map(function (t) {
      var c = Object.assign({}, t);
      return c;
    });
    if (rec && rec.customTasks) {
      rec.customTasks.forEach(function (ct) {
        var c = Object.assign({ icon: '📌', type: '自定义' }, ct);
        c.custom = true;
        tasks.push(c);
      });
    }
    return tasks;
  }

  function getHabits(dateStr) {
    return getPlanDay(dateStr).habits || [];
  }

  function getStats(dateStr) {
    var tasks = getTasks(dateStr);
    var habits = getHabits(dateStr);
    var rec = getDayRecord(dateStr, false);
    var doneMap = rec ? rec.done : {};
    var hMap = rec ? rec.habitsDone : {};
    var doneT = tasks.filter(function (t) { return !!doneMap[t.id]; }).length;
    var doneH = habits.filter(function (h) { return !!hMap[h.id]; }).length;
    var total = tasks.length + habits.length;
    var done = doneT + doneH;
    return {
      totalTasks: tasks.length, doneTasks: doneT,
      totalHabits: habits.length, doneHabits: doneH,
      total: total, done: done,
      pct: total ? Math.round(done * 100 / total) : 0,
      allDone: tasks.length > 0 && doneT === tasks.length,
      checkedIn: !!(rec && rec.checkedIn),
      minutes: rec && rec.minutes ? Number(rec.minutes) : 0,
      note: (rec && rec.note) || '',
      checkedAt: rec ? rec.checkedAt : null
    };
  }

  function getGlobalStats() {
    var today = todayStr();
    var dates = Object.keys(state.days).sort();
    var totalCheckins = 0, totalMinutes = 0, totalDoneTasks = 0;
    var lastLogDates = [];
    dates.forEach(function (d) {
      var r = state.days[d];
      if (r.checkedIn) {
        totalCheckins++;
        totalMinutes += Number(r.minutes) || 0;
        lastLogDates.push(d);
      }
      var st = getStats(d);
      totalDoneTasks += st.doneTasks;
    });
    // current streak: if today not checked in, allow counting from yesterday
    var streak = 0;
    var cursor = state.days[today] && state.days[today].checkedIn ? today : addDays(today, -1);
    while (state.days[cursor] && state.days[cursor].checkedIn) {
      streak++;
      cursor = addDays(cursor, -1);
    }
    // longest streak
    var maxStreak = 0, run = 0, prev = null;
    lastLogDates.forEach(function (d) {
      if (prev && diffDays(d, prev) === 1) run++;
      else run = 1;
      if (run > maxStreak) maxStreak = run;
      prev = d;
    });
    var notesRead = Object.keys(state.notesRead || {}).filter(function (k) { return state.notesRead[k]; }).length;
    return { totalCheckins: totalCheckins, totalHours: (totalMinutes / 60).toFixed(1), totalMinutes: totalMinutes, streak: streak, maxStreak: maxStreak, totalDoneTasks: totalDoneTasks, notesRead: notesRead, lastLogDates: lastLogDates.reverse() };
  }

  function phaseInfo(pid) {
    var ps = (D.meta && D.meta.phases) || [];
    for (var i = 0; i < ps.length; i++) if (ps[i].id === pid) return ps[i];
    return { name: '备考期', color: '#0d9488', desc: '' };
  }

  // ---------- Mutations ----------
  function toggleTask(dateStr, taskId, forceVal) {
    var r = getDayRecord(dateStr, true);
    var cur = !!r.done[taskId];
    var val = typeof forceVal === 'boolean' ? forceVal : !cur;
    if (val) r.done[taskId] = true;
    else delete r.done[taskId];
    saveState(dateStr);
  }

  function toggleHabit(dateStr, habitId) {
    var r = getDayRecord(dateStr, true);
    if (r.habitsDone[habitId]) delete r.habitsDone[habitId];
    else r.habitsDone[habitId] = true;
    saveState(dateStr);
  }

  function moveTaskToDate(srcDate, taskId, destDate) {
    if (srcDate === destDate) return;
    var sr = getDayRecord(srcDate, true);
    var dr = getDayRecord(destDate, true);
    var found = null;
    var planTasks = getPlanDay(srcDate).tasks;
    for (var i = 0; i < planTasks.length; i++) {
      if (planTasks[i].id === taskId) { found = planTasks[i]; break; }
    }
    var wasCustom = false;
    sr.customTasks = sr.customTasks.filter(function (ct) {
      if (ct.id === taskId) { found = ct; wasCustom = true; return false; }
      return true;
    });
    if (found && !wasCustom && sr.removedIds.indexOf(taskId) === -1) sr.removedIds.push(taskId);
    if (!found) return;
    var copy = Object.assign({}, found, {
      id: 'mv-' + destDate + '-' + Date.now() + '-' + Math.floor(Math.random() * 999),
      origin: '由 ' + prettyDate(srcDate) + ' 移来'
    });
    dr.customTasks.push(copy);
    // also move done status if already checked
    if (sr.done[taskId]) {
      dr.done[copy.id] = true;
      delete sr.done[taskId];
    }
    saveState(srcDate);
    saveState(destDate);
    toast('任务已移到 ' + prettyDate(destDate));
  }

  function dismissOverdue(srcDate, taskId) {
    var sr = getDayRecord(srcDate, true);
    if (sr.removedIds.indexOf(taskId) === -1) sr.removedIds.push(taskId);
    sr.customTasks = sr.customTasks.filter(function (ct) { return ct.id !== taskId; });
    saveState(srcDate);
    toast('已忽略该逾期任务');
  }

  function addCustomTask(dateStr, title, minutes) {
    if (!title.trim()) return;
    var r = getDayRecord(dateStr, true);
    r.customTasks.push({
      id: 'c-' + dateStr + '-' + Date.now(),
      type: '自定义',
      icon: '📌',
      title: title.trim(),
      minutes: Number(minutes) || 30,
      detail: '自定义学习任务'
    });
    saveState(dateStr);
  }

  function removeCustomTask(dateStr, taskId) {
    var r = getDayRecord(dateStr, true);
    r.customTasks = r.customTasks.filter(function (ct) { return ct.id !== taskId; });
    delete r.done[taskId];
    saveState(dateStr);
  }

  function doCheckIn(dateStr) {
    var r = getDayRecord(dateStr, true);
    var minsEl = document.getElementById('ci-minutes');
    var noteEl = document.getElementById('ci-note');
    if (minsEl) r.minutes = Math.max(1, Number(minsEl.value) || state.settings.defaultMinutes);
    else if (!r.minutes) {
      var st = getStats(dateStr);
      var suggested = suggestMinutes(dateStr, st);
      r.minutes = suggested || state.settings.defaultMinutes;
    }
    if (noteEl) r.note = noteEl.value.trim();
    r.checkedIn = true;
    r.checkedAt = new Date().toISOString();
    saveState(dateStr);
    confetti();
    var st2 = getStats(dateStr);
    toast('🎉 打卡成功！' + (dateStr === todayStr() ? '今天已坚持打卡，继续保持！' : prettyDate(dateStr) + ' 补卡成功！') + '（记录学习 ' + r.minutes + ' 分钟）');
    render();
    updateSidebarStats();
    return st2;
  }

  function cancelCheckIn(dateStr) {
    if (!confirm('确定要取消这一天的打卡吗？（学习时长与心得仍会保留）')) return;
    var r = getDayRecord(dateStr, true);
    r.checkedIn = false;
    r.checkedAt = null;
    saveState(dateStr);
    render();
    updateSidebarStats();
  }

  function suggestMinutes(dateStr, st) {
    if (st.minutes) return st.minutes;
    var tasks = getTasks(dateStr);
    var r = getDayRecord(dateStr, false);
    var sum = 0;
    tasks.forEach(function (t) { if (r && r.done && r.done[t.id]) sum += Number(t.minutes) || 30; });
    if (sum === 0) {
      // default from unchecked plan total capped
      tasks.forEach(function (t) { sum += Number(t.minutes) || 30; });
      if (sum > 0) return Math.min(sum, 150);
      return state.settings.defaultMinutes;
    }
    return Math.max(10, sum);
  }

  function saveCheckInDraft(dateStr) {
    var r = getDayRecord(dateStr, true);
    var minsEl = document.getElementById('ci-minutes');
    var noteEl = document.getElementById('ci-note');
    if (minsEl) r.minutes = minsEl.value === '' ? null : Number(minsEl.value);
    if (noteEl) r.note = noteEl.value;
    saveState(dateStr);
  }

  // ---------- Router ----------
  function navigate(view, opts) {
    opts = opts || {};
    if (opts.date) ui.viewDate = opts.date;
    if (view === 'notes' && opts.id) ui.noteId = opts.id;
    if (view === 'notes') {
      ui.noteTab = opts.view === 'quiz' ? 'quiz' : (opts.keepTab ? ui.noteTab : 'content');
      ui.flashSecIdx = (typeof opts.secIdx === 'number') ? opts.secIdx : null;
    }
    if (view === 'docs' && opts.key) ui.docKey = opts.key;
    ui.view = view;
    var hash = '#' + view;
    if (view === 'today' && ui.viewDate !== todayStr()) hash += '/' + ui.viewDate;
    if (view === 'notes') hash = '#notes/' + ui.noteId + (ui.noteTab === 'quiz' ? '/quiz' : '');
    if (view === 'docs' && ui.docKey) hash = '#docs/' + ui.docKey;
    try { history.pushState(null, '', hash); } catch (e) { location.hash = hash; }
    closeMobileNav();
    render();
    window.scrollTo(0, 0);
    if (ui.flashSecIdx !== null) {
      setTimeout(function () {
        var el = document.querySelector('.md-h2[data-h2idx="' + ui.flashSecIdx + '"]');
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          el.classList.add('flash-sec');
        }
      }, 120);
    }
  }

  window.addEventListener('popstate', function () { parseHash(); render(); });
  window.addEventListener('hashchange', function () { parseHash(); render(); });

  function parseHash() {
    var h = (location.hash || '').replace(/^#/, '');
    if (!h) return;
    var parts = h.split('/');
    if (parts[0] === 'textbook') {
      ui.view = 'textbook';
      if (parts[1]) ui.pdfPage = Number(parts[1]) || ui.pdfPage;
    } else if (parts[0] === 'today') {
      ui.view = 'today';
      ui.viewDate = parts[1] || todayStr();
    } else if (parts[0] === 'notes') {
      ui.view = 'notes';
      if (parts[1]) ui.noteId = parts[1];
      ui.noteTab = parts[2] === 'quiz' ? 'quiz' : 'content';
    } else if (parts[0] === 'docs') {
      ui.view = 'docs';
      if (parts[1]) ui.docKey = parts[1];
    } else if (['calendar', 'plan'].indexOf(parts[0]) !== -1) {
      ui.view = parts[0];
    }
  }

  // ---------- Rendering ----------
  function iconSvg(name) {
    var icons = {
      today: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18M9 16l2 2 4-4"/></svg>',
      calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
      plan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 6h16M4 12h16M4 18h10"/><circle cx="19" cy="18" r="2"/></svg>',
      textbook: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 4h6a4 4 0 014 4v12a3 3 0 00-3-3H2zM22 4h-6a4 4 0 00-4 4v12a3 3 0 013-3h7z"/></svg>',
      notes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 19.5A2.5 2.5 0 016.5 17H20V3H6.5A2.5 2.5 0 004 5.5v14z"/><path d="M4 19.5A2.5 2.5 0 006.5 22H20v-5"/></svg>',
      docs: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V9z"/><path d="M13 2v7h7M8 13h8M8 17h6"/></svg>'
    };
    return icons[name] || icons.today;
  }

  function renderSidebar() {
    var gs = getGlobalStats();
    var todayDone = getStats(todayStr()).doneTasks > 0;
    var items = [
      { id: 'today', label: '今日学习与打卡' },
      { id: 'textbook', label: '教材PDF阅读' },
      { id: 'calendar', label: '打卡日历与统计' },
      { id: 'plan', label: '周计划与阶段' },
      { id: 'notes', label: '24章笔记自测' },
      { id: 'docs', label: '速记资料库' }
    ];
    var html = '<div class="brand"><div class="brand-logo">高</div><div><div class="brand-name">高项通关打卡</div><div class="brand-sub">软考高级 · 2027 备考</div></div></div><div class="nav-list">';
    items.forEach(function (it) {
      html += '<button class="nav-item ' + (ui.view === it.id ? 'active' : '') + '" data-nav="' + it.id + '">' + iconSvg(it.id) + '<span>' + it.label + '</span>';
      if (it.id === 'notes') html += '<span class="nav-badge" style="background:var(--bg-soft);color:var(--text-sub)">' + gs.notesRead + '/25</span>';
      html += '</button>';
    });
    html += '</div><div class="sidebar-foot"><div class="streak-mini">🔥 连续打卡 ' + gs.streak + ' 天</div>' +
      '<div>累计打卡 ' + gs.totalCheckins + ' 天 · 学习 ' + gs.totalHours + 'h</div>' +
      '<div style="margin-top:6px;color:var(--text-muted)">' + (storageOK ? '✓ 数据自动保存在本机' : '⚠ 本地存储受限，请定期导出备份') + '</div></div>';
    document.getElementById('sidebar').innerHTML = html;
    document.querySelectorAll('[data-nav]').forEach(function (b) {
      b.addEventListener('click', function () {
        var v = b.getAttribute('data-nav');
        if (v === 'today') ui.viewDate = todayStr();
        navigate(v);
      });
    });
  }

  function updateSidebarStats() { renderSidebar(); }

  function render() {
    renderSidebar();
    document.documentElement.setAttribute('data-theme', state.settings.theme || 'light');
    document.getElementById('themeBtn').textContent = state.settings.theme === 'dark' ? '☀️' : '🌙';
    var titles = { textbook: '第4版官方教材阅读', today: '今日学习与打卡', calendar: '打卡日历与统计', plan: '周计划与阶段进度', notes: '24章笔记与自测题', docs: '核心速记资料库' };
    document.getElementById('pageTitle').textContent = titles[ui.view] || '';
    var main = document.getElementById('mainContent');
    if (ui.view === 'textbook') main.innerHTML = renderTextbook();
    else if (ui.view === 'today') main.innerHTML = renderToday();
    else if (ui.view === 'calendar') main.innerHTML = renderCalendar();
    else if (ui.view === 'plan') main.innerHTML = renderPlan();
    else if (ui.view === 'notes') main.innerHTML = renderNotes();
    else if (ui.view === 'docs') main.innerHTML = renderDocs();
    bindViewEvents();
    if (ui.view === 'notes' && ui.noteTab === 'quiz') applyAnswerVisibility();
  }

  // ---------- Today View ----------
  function renderToday() {
    var dateStr = ui.viewDate;
    var today = todayStr();
    var st = getStats(dateStr);
    var p = getPlanDay(dateStr);
    var ph = phaseInfo(p.phase);
    var exam = state.settings.examDate;
    var daysLeft = diffDays(exam, today);
    var isToday = dateStr === today;
    var relLabel = isToday ? '今天' : (dateStr < today ? '往期回顾 / 补卡' : '未来计划预览');

    var ringR = 44, circ = 2 * Math.PI * ringR;
    var dash = (st.pct / 100) * circ;

    var html = '';
    // Hero
    html += '<div class="hero-grid">' +
      '<div class="hero-main"><div class="hero-kicker">📅 ' + prettyDate(dateStr) + ' · ' + weekCN(dateStr) + ' · ' + relLabel + '</div>' +
      '<h2 class="hero-title">' + esc(p.weekTitle || '每日学习') + '</h2>' +
      '<div class="hero-meta"><span class="pill">当前阶段：' + esc(ph.name) + '</span>' + (p.weekNum !== null ? '<span class="pill">' + (p.weekNum === 0 ? '预热周' : '第 ' + p.weekNum + ' 周') + '</span>' : '') +
      '<span class="pill">连续打卡 ' + getGlobalStats().streak + ' 天 🔥</span></div>' +
      '<div class="hero-goal">🎯 <b>本周目标：</b>' + esc(p.weekGoal || '') + '</div></div>' +
      '<div class="card countdown-card"><div style="min-width:0"><div class="cd-label">距离预计考试</div>' +
      '<div class="cd-num">' + (daysLeft >= 0 ? daysLeft : 0) + '<small>天</small></div>' +
      '<div class="cd-date" style="margin-top:8px">目标考期：' + exam + '</div>' +
      '<div class="cd-date" style="margin-top:4px;color:var(--text-muted);white-space:nowrap">预计日期（⚙️ 可改）</div></div>' +
      '<div class="ring-wrap" style="width:92px;height:92px"><svg width="92" height="92" viewBox="0 0 112 112"><circle cx="56" cy="56" r="' + ringR + '" fill="none" stroke="var(--bg-soft)" stroke-width="11"/>' +
      '<circle cx="56" cy="56" r="' + ringR + '" fill="none" stroke="var(--primary)" stroke-width="11" stroke-linecap="round" stroke-dasharray="' + dash + ' ' + circ + '"/></svg>' +
      '<div class="ring-text"><span>' + st.pct + '%</span><small>' + st.done + '/' + st.total + ' 项</small></div></div></div>' +
      '</div>';

    // Date bar
    html += '<div class="date-bar"><div class="date-bar-left">' +
      '<button class="btn btn-sm" id="prevDayBtn">◀ 前一天</button>' +
      '<input type="date" class="date-input" id="viewDateInput" value="' + dateStr + '">' +
      '<button class="btn btn-sm" id="nextDayBtn">后一天 ▶</button>' +
      (!isToday ? '<button class="btn btn-sm btn-primary" id="backTodayBtn">回到今天</button>' : '') +
      '</div><div class="date-bar-right">' +
      (st.checkedIn ? '<span class="tag-chip" style="font-size:13px;padding:6px 13px">✅ 已于 ' + formatTime(st.checkedAt) + ' 打卡</span>' : '<span class="muted text-xs">学完任务后，在下方填写学习时长并点击「打卡」</span>') +
      '</div></div>';

    // Overdue section (only on today view date = today or future dates near today)
    if (isToday) {
      var overdue = collectOverdue();
      if (overdue.length) {
        var showList = ui.overdueExpanded ? overdue : overdue.slice(0, 5);
        html += '<div class="card overdue-box" style="margin-bottom:20px"><div class="section-title" style="justify-content:space-between"><span>⏰ 近期未完成计划（近 21 天内共 ' + overdue.length + ' 项）</span>' +
          '<button class="btn btn-xs" id="adoptAllBtn">全部 ' + overdue.length + ' 项并入今天</button></div>' +
          '<div class="muted text-xs" style="margin-bottom:8px">落下的任务不用焦虑：点「并入今天」把它移到今天的清单里继续完成；不打算补的点「忽略」。</div>';
        showList.forEach(function (it, idx) {
          html += '<div class="overdue-item"><span class="type-chip">' + prettyDate(it.date) + '</span><span style="flex:1;min-width:200px">' + esc(it.task.title) + '</span>' +
            '<button class="btn btn-xs btn-primary" data-adopt-idx="' + idx + '" data-adopt-src="' + it.date + '" data-adopt-id="' + esc(it.task.id) + '">并入今天</button>' +
            '<button class="btn btn-xs btn-ghost" data-dismiss-src="' + it.date + '" data-dismiss-id="' + esc(it.task.id) + '">忽略</button></div>';
        });
        if (overdue.length > 5) {
          html += '<button class="btn btn-xs btn-ghost" id="toggleOverdueBtn" style="margin-top:8px">' + (ui.overdueExpanded ? '收起' : '展开全部 ' + overdue.length + ' 项 ▾') + '</button>';
        }
        html += '</div>';
      }
    }

    // Main two-column: tasks (left 1.65) + checkin card sticky (right 1)
    html += '<div style="display:grid;grid-template-columns:1.65fr 1fr;gap:18px;align-items:start" class="today-body-grid">' +
      '<div>';

    // Tasks list
    var tasks = getTasks(dateStr);
    html += '<div class="card" style="margin-bottom:16px"><div class="section-title" style="justify-content:space-between"><span>📚 今日学习任务（' + st.doneTasks + '/' + tasks.length + '）</span>' +
      '<span class="muted text-xs">预计约 ' + tasks.reduce(function (s, t) { return s + (Number(t.minutes) || 0); }, 0) + ' 分钟</span></div>';
    if (tasks.length === 0) {
      html += '<p class="muted">这一天暂无预设任务，你可以在下方添加自定义任务自由学习或休息。</p>';
    }
    tasks.forEach(function (tk) {
      var rec = getDayRecord(dateStr, false);
      var done = !!(rec && rec.done && rec.done[tk.id]);
      html += '<div class="task-card ' + (done ? 'done' : '') + '" data-task-card="' + esc(tk.id) + '">' +
        '<button class="check-btn" data-toggle-task="' + esc(tk.id) + '" title="点击标记完成/取消">' + (done ? '✓' : '') + '</button>' +
        '<div class="task-body"><div class="task-head">' +
        '<span class="type-chip type-' + esc(tk.type) + '">' + (tk.icon || '📌') + ' ' + esc(tk.type || '学习') + '</span>' +
        '<span class="task-title">' + esc(tk.title) + '</span>' +
        '<span class="task-min">⏱ ' + (tk.minutes || 30) + '分钟</span></div>';
      if (tk.origin) html += '<div style="margin-top:4px"><span class="origin-tag">' + esc(tk.origin) + '</span></div>';
      if (tk.detail) html += '<div class="task-detail">' + esc(tk.detail) + '</div>';
      html += '<div class="task-actions">';
      if (tk.ref) {
        html += '<button class="btn btn-xs btn-primary" data-open-ref="' + esc(JSON.stringify(tk.ref)) + '">' + refButtonText(tk.ref) + ' →</button>';
      }
      html += '<button class="btn btn-xs btn-ghost" data-toggle-task="' + esc(tk.id) + '">' + (done ? '取消完成' : '标记完成') + '</button>' +
        '<button class="btn btn-xs btn-ghost" data-move-task="' + esc(tk.id) + '" title="移到明天继续学">移到明天</button>';
      if (tk.custom) html += '<button class="btn btn-xs btn-ghost" data-del-custom="' + esc(tk.id) + '" style="color:var(--red)">删除</button>';
      html += '</div></div></div>';
    });
    // Add custom task
    html += '<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">' +
      '<input type="text" class="input" id="newTaskInput" placeholder="添加自定义任务，如：背第15章风险应对策略（20分钟）…" style="flex:1;min-width:200px">' +
      '<input type="number" class="input" id="newTaskMin" value="30" style="width:82px" title="预计分钟数">' +
      '<button class="btn" id="addTaskBtn">＋ 添加</button></div>';
    html += '</div>';

    // Habits
    var habits = getHabits(dateStr);
    if (habits.length) {
      html += '<div class="card"><div class="section-title">🌱 每日基本功（轻量小习惯）</div><div class="habit-grid">';
      var recH = getDayRecord(dateStr, false);
      habits.forEach(function (h) {
        var hd = !!(recH && recH.habitsDone && recH.habitsDone[h.id]);
        html += '<div class="habit-item ' + (hd ? 'done' : '') + '" data-toggle-habit="' + esc(h.id) + '">' +
          '<span class="habit-dot">' + (hd ? '✓' : '') + '</span><span>' + esc(h.title) + '</span></div>';
      });
      html += '</div></div>';
    }

    html += '</div>'; // end left column

    // Right checkin card (sticky)
    html += '<div class="card checkin-card" style="position:sticky;top:78px"><div class="section-title">🏁 今日打卡</div>';
    if (st.checkedIn) {
      html += '<div class="checked-banner"><div>🎉 <strong>已完成打卡！</strong><div class="text-xs muted" style="margin-top:2px">打卡时间：' + formatTime(st.checkedAt) + '</div></div>' +
        '<button class="btn btn-xs btn-ghost" id="cancelCheckInBtn">取消打卡</button></div>';
    } else {
      html += '<p class="muted text-xs" style="margin-top:0">不必等到全部做完才打卡：完成了当天一部分学习就可以打卡记录，积少成多。忘打卡的日子可以点上方日期或日历补卡。</p>';
    }
    html += '<div class="modal-row"><label class="form-label">今日学习时长（分钟）</label>' +
      '<input type="number" min="1" max="1200" class="input" id="ci-minutes" value="' + suggestMinutes(dateStr, st) + '"></div>' +
      '<div class="modal-row"><label class="form-label">学习心得 / 打卡备注</label>' +
      '<textarea class="textarea" id="ci-note" placeholder="今天完成了哪些内容？记住了什么口诀？哪里还卡壳明天再看？">' + esc(st.note) + '</textarea></div>' +
      '<button class="btn btn-primary" id="checkInBtn" style="width:100%;padding:12px;font-size:15.5px;border-radius:11px">' + (st.checkedIn ? '💾 更新打卡记录与心得' : '🏆 打卡完成今日学习') + '</button>' +
      '<div class="text-xs muted" style="margin-top:10px;line-height:1.5">💡 提示：右侧输入框里的内容会自动保存在本机浏览器，点打卡后计入连续天数与统计。</div>' +
      '<div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border);display:flex;flex-wrap:wrap;gap:8px">' +
      '<button class="btn btn-xs" data-open-doc-quick="itto49">📌 49过程速记表</button>' +
      '<button class="btn btn-xs" data-open-doc-quick="formula">🧮 计算公式表</button>' +
      '<button class="btn btn-xs" data-open-doc-quick="case">🔍 案例找茬金句</button>' +
      '</div></div>';

    html += '</div></div>';
    return html;
  }

  function formatTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function refButtonText(ref) {
    if (ref.tab === 'notes') return (ref.view === 'quiz' ? '✍️ 去自测' : '📖 学这一节');
    if (ref.tab === 'docs') return '📄 打开资料';
    if (ref.tab === 'external') return '🔗 打开在线资源';
    return '查看资料';
  }

  function openRef(ref) {
    try {
      if (typeof ref === 'string') ref = JSON.parse(ref);
    } catch (e) { return; }
    if (!ref) return;
    if (ref.tab === 'notes') {
      navigate('notes', { id: ref.id, view: ref.view, secIdx: ref.secIdx });
    } else if (ref.tab === 'docs') {
      navigate('docs', { key: ref.key });
    } else if (ref.tab === 'external') {
      window.open(ref.url, '_blank', 'noopener');
    }
  }

  // ---------- Calendar View ----------
  function renderCalendar() {
    var gs = getGlobalStats();
    var y = ui.calYear, m = ui.calMonth;
    var first = new Date(y, m - 1, 1);
    var startOffset = (first.getDay() + 6) % 7; // Monday first
    var daysInMonth = new Date(y, m, 0).getDate();
    var today = todayStr();

    var html = '<div class="stat-grid">' +
      statCard('累计打卡', gs.totalCheckins + '<small> 天</small>') +
      statCard('当前连续打卡', '🔥 ' + gs.streak + '<small> 天</small>') +
      statCard('历史最长连续', gs.maxStreak + '<small> 天</small>') +
      statCard('累计学习时长', gs.totalHours + '<small> 小时</small>') +
      statCard('累计完成主任务', gs.totalDoneTasks + '<small> 项</small>') +
      statCard('笔记已学完', gs.notesRead + '<small> / 25</small>') +
      '</div>';

    html += '<div class="cal-grid-layout"><div class="card"><div class="cal-head">' +
      '<button class="btn btn-sm" id="calPrev">◀ 上月</button>' +
      '<div style="font-weight:800;font-size:16.5px">' + y + ' 年 ' + m + ' 月</div>' +
      '<button class="btn btn-sm" id="calNext">下月 ▶</button></div>' +
      '<div style="text-align:center;margin-bottom:10px"><button class="btn btn-xs btn-ghost" id="calThisMonth">回到本月</button></div>' +
      '<div class="cal-weekdays"><div>一</div><div>二</div><div>三</div><div>四</div><div>五</div><div>六</div><div>日</div></div>' +
      '<div class="cal-days">';
    for (var e = 0; e < startOffset; e++) html += '<div class="cal-day empty"></div>';
    for (var d = 1; d <= daysInMonth; d++) {
      var ds = y + '-' + pad2(m) + '-' + pad2(d);
      var st = getStats(ds);
      var cls = 'cal-day';
      if (ds === today) cls += ' today';
      if (ds > today) cls += ' future';
      if (st.checkedIn) {
        cls += ' checked';
        if (st.pct >= 80) cls += ' checked-2';
      } else if (ds < today && ds >= (D.meta ? D.meta.planStartDate : '2026-12-30')) {
        if (st.pct > 0) cls += ' c2';
        else cls += ' past-un';
      }
      var meta = st.checkedIn ? '✅ 已打卡' : (ds < today ? (ds < (D.meta ? D.meta.planStartDate : '2026-12-30') ? '' : (st.done > 0 ? st.pct + '%' : '未打卡')) : '');
      html += '<button class="' + cls + '" data-cal-date="' + ds + '"><span class="cal-dnum">' + d + '</span><span class="cal-dmeta">' + meta + '</span></button>';
    }
    html += '</div><div class="legend">' +
      '<span><i class="lg-dot" style="background:var(--primary)"></i>已打卡（深绿=任务完成≥80%）</span>' +
      '<span><i class="lg-dot" style="background:rgba(13,148,136,.24)"></i>部分学习未打卡</span>' +
      '<span><i class="lg-dot" style="background:rgba(220,38,38,.12)"></i>漏卡日（点击可补卡）</span>' +
      '<span><i class="lg-dot" style="border:2px solid var(--primary)"></i>今天</span></div>' +
      '<div class="muted text-xs" style="margin-top:10px">点击任意日期即可进入那天的页面：查看任务、勾选完成或补打卡。</div></div>' +
      '<div class="card"><div class="section-title">📖 最近打卡记录（点击查看当天）</div><div id="recentLogs">';

    if (gs.lastLogDates.length === 0) {
      html += '<p class="muted text-xs">还没有打卡记录，去「今日学习与打卡」完成第一次打卡吧！</p>';
    } else {
      gs.lastLogDates.slice(0, 20).forEach(function (ds) {
        var st = getStats(ds);
        html += '<div class="log-item" data-cal-date="' + ds + '"><div class="log-head"><span class="log-date">' + ds + ' · ' + weekCN(ds) + '</span>' +
          '<span class="muted text-xs">⏱ ' + st.minutes + ' 分钟 · 完成 ' + st.done + '/' + st.total + '</span></div>' +
          (st.note ? '<div class="log-note">“' + esc(st.note) + '”</div>' : '') + '</div>';
      });
    }
    html += '</div></div></div>';
    return html;
  }

  function statCard(label, valHtml) {
    return '<div class="card stat-card"><div class="stat-lbl">' + label + '</div><div class="stat-val">' + valHtml + '</div></div>';
  }

  // ---------- Plan View ----------
  function renderPlan() {
    var phaseTotals = {};
    (D.weeks || []).forEach(function (w) {
      if (!phaseTotals[w.phase]) phaseTotals[w.phase] = { total: 0, done: 0 };
      w.dates.forEach(function (dt) {
        var st = getStats(dt);
        phaseTotals[w.phase].total += st.totalTasks;
        phaseTotals[w.phase].done += st.doneTasks;
      });
    });

    var html = '<div class="section-title">🗂 五大备考阶段进度（按主任务完成统计）</div><div class="phase-grid">';
    (D.meta.phases || []).forEach(function (p) {
      var t = phaseTotals[p.id] || { total: 0, done: 0 };
      var pct = t.total ? Math.round(t.done * 100 / t.total) : 0;
      html += '<div class="card phase-card"><div style="font-weight:800;font-size:14px;color:' + p.color + '">' + esc(p.name) + ' · ' + pct + '%</div>' +
        '<div class="pbar" style="margin:8px 0 6px"><span style="width:' + pct + '%;background:' + p.color + '"></span></div>' +
        '<div class="text-xs muted" style="line-height:1.45">' + esc(p.desc) + '</div></div>';
    });
    html += '</div>';

    var curW = null;
    for (var i = 0; i < D.weeks.length; i++) if (D.weeks[i].num === ui.planWeekNum) curW = D.weeks[i];
    if (!curW) { ui.planWeekNum = D.weeks[0].num; curW = D.weeks[0]; }
    var idx = D.weeks.indexOf(curW);

    var html2 = '<div class="card" style="margin-bottom:18px"><div class="date-bar" style="margin-bottom:8px"><div class="date-bar-left">' +
      '<button class="btn btn-sm" id="planPrevW" ' + (idx <= 0 ? 'disabled' : '') + '>◀ 上一周</button>' +
      '<select class="input" id="weekSelect" style="width:auto;font-weight:700">' +
      D.weeks.map(function (w) { return '<option value="' + w.num + '" ' + (w.num === ui.planWeekNum ? 'selected' : '') + '>' + (w.num === 0 ? '预热周' : '第' + w.num + '周') + '：' + esc(w.title) + '（' + prettyDate(w.start) + '起）</option>'; }).join('') +
      '</select><button class="btn btn-sm" id="planNextW" ' + (idx >= D.weeks.length - 1 ? 'disabled' : '') + '>下一周 ▶</button>' +
      '<button class="btn btn-sm btn-ghost" id="planThisW">回到本周</button></div>' +
      '<button class="btn btn-sm" id="printBtn">🖨️ 打印本周计划</button></div>' +
      '<div class="muted text-xs">' + curW.start + ' ~ ' + curW.end + ' ｜ 周目标：' + esc(curW.goal) + '</div></div>';

    html2 += '<div class="week-cards">';
    curW.dates.forEach(function (dt) {
      var st = getStats(dt);
      var tasks = getTasks(dt);
      var rec = getDayRecord(dt, false);
      html2 += '<div class="card wday-card"><div class="wday-head"><div><strong style="font-size:15.5px">' + prettyDate(dt) + ' ' + weekCN(dt) + '</strong>' +
        (dt === todayStr() ? ' <span class="tag-chip">今天</span>' : '') + '</div>' +
        (st.checkedIn ? '<span class="tag-chip">✅ 已打卡</span>' : '<button class="btn btn-xs btn-ghost" data-goto-day="' + dt + '">去打卡 →</button>') + '</div>' +
        '<div class="pbar" style="margin-bottom:8px"><span style="width:' + st.pct + '%"></span></div>' +
        '<div class="text-xs muted" style="margin-bottom:6px">主任务 ' + st.doneTasks + '/' + tasks.length + ' · 小习惯 ' + st.doneHabits + '/' + habitsLen(dt) + '</div>' +
        '<div style="flex:1">';
      tasks.forEach(function (tk) {
        var done = !!(rec && rec.done && rec.done[tk.id]);
        html2 += '<label class="mini-task" style="cursor:pointer"><input type="checkbox" data-wk-check="' + esc(dt) + '" data-task-id="' + esc(tk.id) + '" ' + (done ? 'checked' : '') + '><span style="' + (done ? 'text-decoration:line-through;color:var(--text-muted)' : '') + '">' + (tk.icon || '') + ' ' + esc(tk.title) + '</span></label>';
      });
      if (!tasks.length) html2 += '<div class="text-xs muted" style="padding:8px 0">无预设主任务</div>';
      html2 += '</div><div style="margin-top:10px"><button class="btn btn-xs btn-primary" data-goto-day="' + dt + '" style="width:100%">打开这天学习与打卡 →</button></div></div>';
    });
    html2 += '</div>';
    return html + html2;
  }

  function habitsLen(dt) { return getHabits(dt).length; }

  // ---------- Notes View ----------
  function renderNotes() {
    var note = null;
    (D.notes || []).forEach(function (n) { if (n.id === ui.noteId) note = n; });
    if (!note) note = D.notes[0];
    ui.noteId = note.id;

    var filter = ui.noteSearch.trim().toLowerCase();
    var listHtml = '<input type="search" class="input" id="noteSearchInput" placeholder="搜索章节名称…" value="' + esc(ui.noteSearch) + '" style="font-size:13px">' +
      '<div class="notes-list" id="notesListScroll">';
    (D.notes || []).forEach(function (n) {
      var label = n.id === 'ch00' ? '总览 · 49过程框架' : n.no + ' ' + n.title;
      if (filter && label.toLowerCase().indexOf(filter) === -1) return;
      var read = !!(state.notesRead && state.notesRead[n.id]);
      listHtml += '<button class="n-item ' + (n.id === note.id ? 'active' : '') + '" data-open-note="' + n.id + '">' +
        '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(label) + '</span>' +
        '<span class="n-dot ' + (read ? 'read' : '') + '" title="' + (read ? '已标记学完' : '未标记学完') + '"></span></button>';
    });
    listHtml += '</div>';

    var isRead = !!(state.notesRead && state.notesRead[note.id]);
    var chips = '';
    if (ui.noteTab === 'content') {
      note.sections.forEach(function (s, idx) {
        chips += '<button class="toc-chip" data-jump-h2="' + idx + '">' + esc(s.title) + '</button>';
      });
    }
    var bodyMd = ui.noteTab === 'quiz' ? (note.quizMd || '本章暂无自测题') : note.contentMd;
    // For quiz view, count the h2 (quiz title is 1st h2 -> fine)
    var contentHtml = '<div class="md-body" id="mdRenderArea">' + MD.render(bodyMd) + '</div>';

    var header = '<div class="reader-head"><div><h2 class="reader-title">' + esc(note.fullTitle) + '</h2>' +
      '<div class="text-xs muted">第 4 版教程配套笔记 · 共 ' + note.quizCount + ' 道自测题（含答案解析）</div></div>' +
      '<div style="display:flex;gap:7px;flex-wrap:wrap;align-items:center">' +
      '<button class="btn btn-sm ' + (ui.noteTab === 'content' ? 'btn-primary' : '') + '" id="noteTabContent">📖 章节笔记</button>' +
      '<button class="btn btn-sm ' + (ui.noteTab === 'quiz' ? 'btn-primary' : '') + '" id="noteTabQuiz">✍️ 自测题 (' + note.quizCount + ')</button>' +
      '<button class="btn btn-sm" id="toggleNoteRead">' + (isRead ? '✅ 已学完（点击取消）' : '标记本章已学完') + '</button>' +
      '</div></div>';

    if (ui.noteTab === 'quiz') {
      header += '<div style="margin-bottom:14px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">' +
        '<span class="muted text-xs">做题建议：先自己作答，再点击单条答案或「全部显示/隐藏」核对解析。</span>' +
        '<button class="btn btn-xs" id="toggleAllAnswers">' + (ui.answersHidden ? '👁 全部显示答案' : '🙈 全部隐藏答案') + '</button></div>';
    }

    return '<div class="notes-layout"><div class="card notes-sidebar">' + listHtml + '</div>' +
      '<div class="card reader-card">' + header +
      (chips ? '<div class="toc-chips">' + chips + '</div>' : '') + contentHtml + '</div></div>';
  }

  function applyAnswerVisibility() {
    document.querySelectorAll('#mdRenderArea blockquote.answer-block').forEach(function (bq) {
      if (!bq.getAttribute('data-full-html')) bq.setAttribute('data-full-html', bq.innerHTML);
      if (ui.answersHidden) {
        bq.innerHTML = '🔒 <b>答案与解析已隐藏</b> · 点击此处查看';
        bq.style.opacity = '0.8';
      } else {
        bq.innerHTML = bq.getAttribute('data-full-html');
        bq.style.opacity = '1';
      }
      bq.style.cursor = 'pointer';
    });
  }

  // ---------- Docs View ----------
  function renderDocs() {
    if (!ui.docKey) {
      var cards = (D.docs || []).map(function (doc) {
        return '<div class="card doc-card"><span class="tag-chip">' + esc(doc.tag) + '</span>' +
          '<div style="font-weight:800;font-size:16px">' + esc(doc.title) + '</div>' +
          '<div class="muted text-xs" style="flex:1;line-height:1.6">' + esc(doc.desc) + '</div>' +
          '<button class="btn btn-sm btn-primary" data-open-doc="' + doc.key + '" style="margin-top:8px">立即阅读 →</button></div>';
      }).join('');
      return '<div class="docs-grid">' + cards + '</div>';
    }
    var doc = null;
    (D.docs || []).forEach(function (d) { if (d.key === ui.docKey) doc = d; });
    if (!doc) { ui.docKey = null; return renderDocs(); }
    var h2List = doc.md.split('\n').filter(function (l) { return l.startsWith('## '); });
    var chips = '';
    h2List.forEach(function (h, idx) {
      chips += '<button class="toc-chip" data-jump-h2="' + idx + '">' + esc(h.replace(/^##\s+/, '').slice(0, 22)) + '</button>';
    });
    return '<div class="card reader-card">' +
      '<div class="reader-head"><div><span class="tag-chip">' + esc(doc.tag) + '</span><h2 class="reader-title" style="margin-top:8px">' + esc(doc.title) + '</h2>' +
      '<div class="text-xs muted">' + esc(doc.desc) + '</div></div>' +
      '<button class="btn btn-sm" id="backDocsList">← 返回资料列表</button></div>' +
      '<div class="toc-chips">' + chips + '</div><div class="md-body" id="mdRenderArea">' + MD.render(doc.md) + '</div></div>';
  }

  // ---------- Events ----------
  function bindViewEvents() {
    // generic ref buttons
    document.querySelectorAll('[data-open-ref]').forEach(function (b) {
      b.addEventListener('click', function () { openRef(b.getAttribute('data-open-ref')); });
    });
    document.querySelectorAll('[data-toggle-task]').forEach(function (b) {
      b.addEventListener('click', function () {
        toggleTask(ui.viewDate, b.getAttribute('data-toggle-task'));
        render();
      });
    });
    document.querySelectorAll('[data-toggle-habit]').forEach(function (el) {
      el.addEventListener('click', function () {
        toggleHabit(ui.viewDate, el.getAttribute('data-toggle-habit'));
        render();
      });
    });
    document.querySelectorAll('[data-move-task]').forEach(function (b) {
      b.addEventListener('click', function () {
        moveTaskToDate(ui.viewDate, b.getAttribute('data-move-task'), addDays(ui.viewDate, 1));
        render();
      });
    });
    document.querySelectorAll('[data-del-custom]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (confirm('删除这条自定义任务？')) { removeCustomTask(ui.viewDate, b.getAttribute('data-del-custom')); render(); }
      });
    });

    var addBtn = document.getElementById('addTaskBtn');
    if (addBtn) {
      var doAdd = function () {
        var inp = document.getElementById('newTaskInput');
        var min = document.getElementById('newTaskMin');
        if (!inp.value.trim()) { toast('请输入任务名称'); return; }
        addCustomTask(ui.viewDate, inp.value, min.value);
        toast('已添加自定义任务');
        render();
        var inp2 = document.getElementById('newTaskInput');
        if (inp2) inp2.focus();
      };
      addBtn.addEventListener('click', doAdd);
      document.getElementById('newTaskInput').addEventListener('keydown', function (e) { if (e.key === 'Enter') doAdd(); });
    }

    var prevB = document.getElementById('prevDayBtn');
    if (prevB) {
      prevB.addEventListener('click', function () { ui.viewDate = addDays(ui.viewDate, -1); navigate('today', { date: ui.viewDate }); });
      document.getElementById('nextDayBtn').addEventListener('click', function () { ui.viewDate = addDays(ui.viewDate, 1); navigate('today', { date: ui.viewDate }); });
      document.getElementById('viewDateInput').addEventListener('change', function (e) {
        if (e.target.value) { ui.viewDate = e.target.value; navigate('today', { date: ui.viewDate }); }
      });
    }
    var backT = document.getElementById('backTodayBtn');
    if (backT) backT.addEventListener('click', function () { ui.viewDate = todayStr(); navigate('today', { date: ui.viewDate }); });

    var ciBtn = document.getElementById('checkInBtn');
    if (ciBtn) {
      ciBtn.addEventListener('click', function () { doCheckIn(ui.viewDate); });
      document.getElementById('ci-minutes').addEventListener('input', function () { saveCheckInDraft(ui.viewDate); });
      document.getElementById('ci-note').addEventListener('input', function () { saveCheckInDraft(ui.viewDate); });
    }
    var canBtn = document.getElementById('cancelCheckInBtn');
    if (canBtn) canBtn.addEventListener('click', function () { cancelCheckIn(ui.viewDate); });

    document.querySelectorAll('[data-open-doc-quick]').forEach(function (b) {
      b.addEventListener('click', function () { navigate('docs', { key: b.getAttribute('data-open-doc-quick') }); });
    });

    // Overdue handlers
    var adoptAll = document.getElementById('adoptAllBtn');
    if (adoptAll) {
      adoptAll.addEventListener('click', function () {
        var all = collectOverdue();
        if (!all.length) return;
        if (!confirm('把全部 ' + all.length + ' 项近期未完成计划任务移到今天的清单里吗？')) return;
        all.forEach(function (p) { moveTaskToDateSilent(p.date, p.task.id, todayStr()); });
        all.forEach(function (p) { saveState(p.date); });
        saveState(todayStr());
        toast('已把 ' + all.length + ' 项逾期任务并入今天清单');
        render();
      });
      document.querySelectorAll('[data-adopt-src]').forEach(function (b) {
        b.addEventListener('click', function () {
          moveTaskToDate(b.getAttribute('data-adopt-src'), b.getAttribute('data-adopt-id'), todayStr());
          render();
        });
      });
      document.querySelectorAll('[data-dismiss-src]').forEach(function (b) {
        b.addEventListener('click', function () {
          dismissOverdue(b.getAttribute('data-dismiss-src'), b.getAttribute('data-dismiss-id'));
          render();
        });
      });
      var togOv = document.getElementById('toggleOverdueBtn');
      if (togOv) togOv.addEventListener('click', function () { ui.overdueExpanded = !ui.overdueExpanded; render(); });
    }

    // Calendar
    document.querySelectorAll('[data-cal-date]').forEach(function (el) {
      el.addEventListener('click', function () {
        ui.viewDate = el.getAttribute('data-cal-date');
        navigate('today', { date: ui.viewDate });
      });
    });
    var cp = document.getElementById('calPrev');
    if (cp) {
      cp.addEventListener('click', function () { ui.calMonth--; if (ui.calMonth < 1) { ui.calMonth = 12; ui.calYear--; } render(); });
      document.getElementById('calNext').addEventListener('click', function () { ui.calMonth++; if (ui.calMonth > 12) { ui.calMonth = 1; ui.calYear++; } render(); });
      document.getElementById('calThisMonth').addEventListener('click', function () {
        var t = todayStr(); ui.calYear = Number(t.slice(0, 4)); ui.calMonth = Number(t.slice(5, 7)); render();
      });
    }

    // Plan view
    var ws = document.getElementById('weekSelect');
    if (ws) {
      ws.addEventListener('change', function () { ui.planWeekNum = Number(ws.value); render(); });
      document.getElementById('planPrevW').addEventListener('click', function () { ui.planWeekNum = Math.max(0, ui.planWeekNum - 1); render(); });
      document.getElementById('planNextW').addEventListener('click', function () { ui.planWeekNum = Math.min(20, ui.planWeekNum + 1); render(); });
      document.getElementById('planThisW').addEventListener('click', function () { ui.planWeekNum = currentWeekNum(); render(); });
      document.getElementById('printBtn').addEventListener('click', function () { window.print(); });
      document.querySelectorAll('[data-wk-check]').forEach(function (cb) {
        cb.addEventListener('change', function () {
          toggleTask(cb.getAttribute('data-wk-check'), cb.getAttribute('data-task-id'), cb.checked);
          render();
        });
      });
      document.querySelectorAll('[data-goto-day]').forEach(function (b) {
        b.addEventListener('click', function () { ui.viewDate = b.getAttribute('data-goto-day'); navigate('today', { date: ui.viewDate }); });
      });
    }

    // Notes
    document.querySelectorAll('[data-open-note]').forEach(function (b) {
      b.addEventListener('click', function () { navigate('notes', { id: b.getAttribute('data-open-note'), view: ui.noteTab, keepTab: true }); });
    });
    var nsi = document.getElementById('noteSearchInput');
    if (nsi) {
      nsi.addEventListener('input', function () {
        ui.noteSearch = nsi.value;
        // re-render only sidebar list portion to keep input focus
        var pos = nsi.selectionStart;
        render();
        var n2 = document.getElementById('noteSearchInput');
        if (n2) { n2.focus(); try { n2.setSelectionRange(pos, pos); } catch (e) {} }
      });
    }
    var tc = document.getElementById('noteTabContent');
    if (tc) {
      tc.addEventListener('click', function () { ui.noteTab = 'content'; navigate('notes', { id: ui.noteId }); });
      document.getElementById('noteTabQuiz').addEventListener('click', function () { ui.noteTab = 'quiz'; ui.answersHidden = true; navigate('notes', { id: ui.noteId, view: 'quiz' }); });
      document.getElementById('toggleNoteRead').addEventListener('click', function () {
        state.notesRead = state.notesRead || {};
        state.notesRead[ui.noteId] = !state.notesRead[ui.noteId];
        saveState();
        render();
        toast(state.notesRead[ui.noteId] ? '已标记本章学完 👍' : '已取消标记');
      });
    }
    var taa = document.getElementById('toggleAllAnswers');
    if (taa) {
      taa.addEventListener('click', function () {
        ui.answersHidden = !ui.answersHidden;
        taa.textContent = ui.answersHidden ? '👁 全部显示答案' : '🙈 全部隐藏答案';
        applyAnswerVisibility();
      });
      document.querySelectorAll('#mdRenderArea blockquote.answer-block').forEach(function (bq) {
        bq.addEventListener('click', function () {
          var full = bq.getAttribute('data-full-html');
          var isHidden = bq.innerHTML.indexOf('答案与解析已隐藏') !== -1;
          if (isHidden) { bq.innerHTML = full; bq.style.opacity = '1'; }
          else { bq.innerHTML = '🔒 <b>答案与解析已隐藏</b> · 点击此处查看'; bq.style.opacity = '0.8'; }
        });
      });
    }
    document.querySelectorAll('[data-jump-h2]').forEach(function (b) {
      b.addEventListener('click', function () {
        var el = document.querySelector('.md-h2[data-h2idx="' + b.getAttribute('data-jump-h2') + '"]');
        if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); el.classList.remove('flash-sec'); void el.offsetWidth; el.classList.add('flash-sec'); }
      });
    });

    // Textbook events
    bindTextbookEvents();

    // Docs
    document.querySelectorAll('[data-open-doc]').forEach(function (b) {
      b.addEventListener('click', function () { navigate('docs', { key: b.getAttribute('data-open-doc') }); });
    });
    var bdl = document.getElementById('backDocsList');
    if (bdl) bdl.addEventListener('click', function () { navigate('docs'); });

    // Internal links inside rendered markdown
    document.querySelectorAll('[data-internal-note]').forEach(function (a) {
      a.addEventListener('click', function (e) {
        e.preventDefault();
        navigate('notes', { id: a.getAttribute('data-internal-note') });
      });
    });
  }

  function collectOverdue() {
    var list = [];
    var today = todayStr();
    for (var back = 1; back <= 21; back++) {
      var pd = addDays(today, -back);
      if (pd < (D.meta ? D.meta.planStartDate : '2026-12-31')) break;
      var tks = getTasks(pd);
      var pr = getDayRecord(pd, false);
      tks.forEach(function (tk) {
        if (!(pr && pr.done && pr.done[tk.id])) list.push({ date: pd, task: tk });
      });
    }
    return list;
  }

  function moveTaskToDateSilent(srcDate, taskId, destDate) {
    if (srcDate === destDate) return;
    var sr = getDayRecord(srcDate, true);
    var dr = getDayRecord(destDate, true);
    var found = null, wasCustom = false;
    var planTasks = getPlanDay(srcDate).tasks;
    for (var i = 0; i < planTasks.length; i++) if (planTasks[i].id === taskId) { found = planTasks[i]; break; }
    sr.customTasks = sr.customTasks.filter(function (ct) { if (ct.id === taskId) { found = ct; wasCustom = true; return false; } return true; });
    if (!found) return;
    if (found && !wasCustom && sr.removedIds.indexOf(taskId) === -1) sr.removedIds.push(taskId);
    var copy = Object.assign({}, found, { id: 'mv-' + Date.now() + '-' + Math.floor(Math.random() * 99999), origin: '由 ' + prettyDate(srcDate) + ' 移来' });
    dr.customTasks.push(copy);
  }

  // ---------- Modals ----------
  function showModal(html) {
    closeModal();
    var mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.id = 'modalMask';
    mask.innerHTML = '<div class="modal">' + html + '</div>';
    mask.addEventListener('click', function (e) { if (e.target === mask) closeModal(); });
    document.body.appendChild(mask);
  }
  function closeModal() {
    var m = document.getElementById('modalMask');
    if (m) m.remove();
  }

  function openSettings() {
    var s = state.settings;
    showModal('<div class="modal-head"><h3 class="modal-title">⚙️ 设置与数据备份</h3><button class="btn btn-sm btn-ghost" id="closeModalBtn">✕</button></div>' +
      '<div class="modal-row"><label class="form-label">预计考试日期（官方公布后在此修改倒计时）</label><input type="date" class="input" id="setExamDate" value="' + esc(s.examDate) + '"></div>' +
      '<div class="modal-row"><label class="form-label">默认每日学习时长（分钟，打卡时自动填入参考）</label><input type="number" class="input" id="setDefMin" value="' + esc(s.defaultMinutes) + '"></div>' +
      '<div class="modal-row" style="padding:12px;border-radius:10px;background:var(--bg-soft)"><b style="font-size:13px">💾 打卡数据备份与恢复</b>' +
      '<div class="text-xs muted" style="margin:4px 0 10px">数据存在当前浏览器本地。换电脑、换浏览器或清理缓存前，建议先导出备份 JSON 文件。</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-sm btn-primary" id="exportBtn">⬇ 导出备份文件</button>' +
      '<button class="btn btn-sm" id="importBtn">⬆ 导入备份恢复</button>' +
      '<input type="file" id="importFile" accept=".json,application/json" style="display:none"></div></div>' +
      '<div class="modal-row"><button class="btn btn-sm btn-danger" id="resetAllBtn">清空全部打卡与学习记录（不可恢复）</button></div>' +
      '<div class="modal-actions"><button class="btn" id="openSupaFromSettingsBtn">☁️ Supabase 云同步设置</button><button class="btn btn-primary" id="saveSettingsBtn">保存设置</button></div>');

    document.getElementById('closeModalBtn').addEventListener('click', closeModal);
    document.getElementById('saveSettingsBtn').addEventListener('click', function () {
      var d = document.getElementById('setExamDate').value;
      if (d) state.settings.examDate = d;
      state.settings.defaultMinutes = Math.max(10, Number(document.getElementById('setDefMin').value) || 90);
      saveState();
      closeModal();
      render();
      toast('设置已保存');
    });
    document.getElementById('exportBtn').addEventListener('click', function () { exportBackup(); });
    document.getElementById('openSupaFromSettingsBtn').addEventListener('click', function () { openSupabaseModal(); });
    document.getElementById('importBtn').addEventListener('click', function () { document.getElementById('importFile').click(); });
    document.getElementById('importFile').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var obj = JSON.parse(reader.result);
          if (!obj || typeof obj !== 'object' || !obj.days) throw new Error('格式不正确');
          if (confirm('导入备份将覆盖当前的打卡记录，确定继续吗？（建议先导出当前备份）')) {
            state = obj;
            state.settings = Object.assign(defaultState().settings, obj.settings || {});
            saveState();
            closeModal();
            render();
            toast('备份恢复成功！');
          }
        } catch (err) { alert('备份文件无法解析：' + err.message); }
      };
      reader.readAsText(f, 'utf-8');
    });
    document.getElementById('resetAllBtn').addEventListener('click', function () {
      if (confirm('确定清空全部打卡与学习记录吗？此操作不可恢复！')) {
        if (confirm('再次确认：真的要删除所有打卡记录吗？')) {
          state.days = {};
          state.notesRead = {};
          saveState();
          closeModal();
          render();
          toast('已清空记录');
        }
      }
    });
  }

  function exportBackup() {
    var payload = JSON.stringify(state, null, 2);
    var blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = '高项打卡备份_' + todayStr() + '.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 100);
    toast('备份文件已开始下载');
  }

  function openQuizTools() {
    showModal('<div class="modal-head"><h3 class="modal-title">📚 刷题工具与在线资源</h3><button class="btn btn-sm btn-ghost" id="closeModalBtn2">✕</button></div>' +
      '<div class="text-xs muted" style="margin-bottom:12px">点击下面链接会在新标签页打开对应资源（官方模拟平台仅考前约 2 周向报名考生开放）。</div>' +
      (D.meta.links || []).map(function (l) {
        if (l.url.indexOf('.md') !== -1) return '';
        return '<a href="' + esc(l.url) + '" target="_blank" rel="noopener noreferrer" class="btn" style="width:100%;justify-content:flex-start;margin-bottom:8px;padding:10px 13px">' + esc(l.name) + ' ↗</a>';
      }).join('') +
      '<div style="margin-top:12px;padding:12px;border-radius:10px;background:var(--bg-soft);font-size:12.5px;line-height:1.6" class="muted">' +
      '<b>本地离线刷题站（错题自动记录，无需联网）：</b><br>打开文件夹「软考高项-信息系统项目管理师 → 07_开源资源索引 → 离线刷题备考站」，双击里面的 <b>一键启动离线刷题站.bat</b> 即可启动，支持 49 过程闯关与 1092 题错题本。</div>' +
      '<div class="modal-actions"><button class="btn btn-sm" id="closeModalBtn3">关闭</button></div>');
    document.getElementById('closeModalBtn2').addEventListener('click', closeModal);
    document.getElementById('closeModalBtn3').addEventListener('click', closeModal);
  }

  // ---------- Toast & Confetti & Lightbox ----------
  function toast(msg) {
    var box = document.getElementById('toastBox');
    var el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 3200);
  }

  function confetti() {
    var colors = ['#14b8a6', '#4f46e5', '#f59e0b', '#ec4899', '#22c55e'];
    for (var i = 0; i < 36; i++) {
      var p = document.createElement('div');
      p.className = 'confetti-piece';
      p.style.left = (Math.random() * 100) + 'vw';
      p.style.background = colors[i % colors.length];
      p.style.animationDelay = (Math.random() * 0.4) + 's';
      document.body.appendChild(p);
      setTimeout(function (node) { return function () { if (node.parentNode) node.parentNode.removeChild(node); }; }(p), 2300);
    }
  }

  // ---------- Textbook PDF Reading View ----------
  function defaultPdfPage() {
    if (state.pdfProgress && state.pdfProgress.page) return Number(state.pdfProgress.page);
    var tb = D.textbook;
    if (tb && tb.chapters && tb.chapters.length) return tb.chapters[0].pdfPage || 16;
    return 16;
  }
  function activeChapterForPdfPage(p) {
    var tb = D.textbook;
    var cur = 0;
    if (tb && tb.chapters) {
      tb.chapters.forEach(function (c) { if (c.pdfPage && p >= c.pdfPage) cur = c.no; });
    }
    return cur;
  }
  function probeLocalPdfServer() {
    if (ui._probingPdf) return;
    ui._probingPdf = true;
    fetch('/api/local-pdf-info', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : { exists: false }; })
      .then(function (d) {
        window.__pdfServerMode = true;
        ui.localPdfReady = !!(d && d.exists);
        ui.localPdfInfo = d;
      })
      .catch(function () {
        window.__pdfServerMode = false;
        ui.localPdfReady = false;
      })
      .finally(function () {
        ui._probingPdf = false;
        if (ui.view === 'textbook') render();
      });
  }

  function cloudPartsMeta() {
    var pm = window.GK_TEXTBOOK_PARTS;
    return (pm && pm.parts && pm.parts.length) ? pm : null;
  }
  function findCloudPartForPage(p) {
    var pm = cloudPartsMeta(); if (!pm) return null;
    for (var k = 0; k < pm.parts.length; k++) {
      var pt = pm.parts[k];
      if (p >= pt.startPage && p <= pt.endPage) return { idx: k, part: pt, localPage: p - pt.startPage + 1 };
    }
    return null;
  }
  function updatePdfPageUi() {
    var hit = findCloudPartForPage(ui.pdfPage);
    var lbl = document.getElementById('curPdfPageLabel');
    if (lbl) {
      var extra = '';
      if (ui.localPdfReady === false && hit && hit.part) extra = ' · ' + hit.part.label + ' 第 ' + hit.localPage + ' 页';
      lbl.textContent = '当前跳转到：PDF 第 ' + ui.pdfPage + ' 页（书页约 ' + Math.max(1, ui.pdfPage - 15) + ' 页）' + extra;
    }
    var inp = document.getElementById('jumpPageInput'); if (inp) inp.value = ui.pdfPage;
    var rinp = document.getElementById('readPageInput'); if (rinp) rinp.value = ui.pdfPage;
    document.querySelectorAll('[data-pdf-ch]').forEach(function (b) {
      b.classList.toggle('active', Number(b.getAttribute('data-pdf-ch')) === activeChapterForPdfPage(ui.pdfPage));
    });
    document.querySelectorAll('[data-cloud-part]').forEach(function (b) {
      b.classList.toggle('btn-primary', Number(b.getAttribute('data-cloud-part')) === ui.cloudPartIdx);
    });
  }
  async function getCloudSignedPartUrl(idx) {
    var pm = cloudPartsMeta(); if (!pm) throw new Error('云端分册未配置');
    var part = pm.parts[idx];
    ui._cloudSigned = ui._cloudSigned || {};
    var cached = ui._cloudSigned[idx];
    var now = Date.now();
    if (cached && cached.exp > now + 120000) return cached.url;
    if (!window.GKSupa || !GKSupa.isLoggedIn()) throw new Error('请先登录云同步');
    var url = await GKSupa.storageSignedUrl(pm.bucket || 'textbook', part.file, pm.expiresIn || 21600);
    ui._cloudSigned[idx] = { url: url, exp: now + Math.max(60, (pm.expiresIn || 21600) - 300) * 1000 };
    return url;
  }
  async function openCloudPdfPage(p) {
    var pm = cloudPartsMeta(); if (!pm) return;
    var tb = D.textbook || { totalPages: 752 };
    p = Math.max(1, Math.min(tb.totalPages || 752, parseInt(p, 10) || 1));
    var hit = findCloudPartForPage(p);
    if (!hit) { ui.cloudError = '页码超出分册范围'; if (ui.view === 'textbook') render(); return; }
    ui.pdfPage = p;
    ui.cloudPartIdx = hit.idx;
    ui.cloudLocalPage = hit.localPage;
    ui.cloudError = '';
    ui._cloudLoading = true;
    if (ui.view === 'textbook') {
      updatePdfPageUi();
      var st = document.getElementById('cloudPdfStatus');
      if (st) st.textContent = '⏳ 正在向 Supabase 私有存储申请分册阅读链接…';
    }
    try {
      var url = await getCloudSignedPartUrl(hit.idx);
      ui.cloudUrl = url + '#page=' + hit.localPage + '&view=FitH';
      ui._cloudLoading = false;
      if (ui.view !== 'textbook') return;
      var f = document.getElementById('pdfViewerFrame');
      if (f) {
        f.style.display = 'block';
        f.src = ui.cloudUrl;
        var ph = document.getElementById('cloudPdfPlaceholder');
        if (ph) ph.style.display = 'none';
        updatePdfPageUi();
      } else {
        render();
      }
    } catch (e) {
      ui._cloudLoading = false;
      ui.cloudError = String((e && e.message) || e);
      if (ui.view === 'textbook') render();
    }
  }

  function renderTextbook() {
    var tb = D.textbook || { totalPages: 752, chapters: [] };
    if (ui.localPdfReady === undefined && !ui._probingPdf) probeLocalPdfServer();
    if (!ui.pdfPage) ui.pdfPage = defaultPdfPage();
    var lastP = state.pdfProgress && state.pdfProgress.page;
    var progPct = lastP ? Math.round(lastP * 100 / tb.totalPages) : 0;
    var pm = cloudPartsMeta();
    var cloudLogged = !!(window.GKSupa && GKSupa.isLoggedIn());
    var localKnown = ui.localPdfReady !== undefined;
    var cloudMode = localKnown && !ui.localPdfReady && !!pm && cloudLogged;
    var cloudLoggedOut = localKnown && !ui.localPdfReady && !!pm && !cloudLogged;

    var chListHtml = '<input type="search" class="input" id="pdfChSearch" placeholder="搜索章名…" style="font-size:12.5px;margin-bottom:8px">';
    chListHtml += '<div class="pdf-chapter-list" id="pdfChList">';
    tb.chapters.forEach(function (c) {
      var cid = 'ch' + (c.no < 10 ? '0' + c.no : '' + c.no);
      var isActive = activeChapterForPdfPage(ui.pdfPage) === c.no;
      chListHtml += '<div style="display:flex;align-items:center;gap:3px">' +
        '<button class="pdf-ch-btn ' + (isActive ? 'active' : '') + '" data-pdf-ch="' + c.no + '" data-pdf-p="' + c.pdfPage + '" data-pdf-title="' + esc(c.title) + '" style="flex:1;min-width:0">' +
        '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">第' + c.no + '章 ' + esc(c.title) + '</span>' +
        '<span class="text-xs" style="color:var(--text-muted);flex-shrink:0">P' + c.pdfPage + '</span></button>' +
        '<button class="btn btn-xs btn-ghost" data-pdf-note-link="' + cid + '" title="打开本章配套学习笔记" style="padding:3px 5px">笔记</button></div>';
    });
    chListHtml += '</div>';

    var canJump = ui.localPdfReady === true || cloudMode;
    var headerBar = '<div class="pdf-toolbar">' +
      '<span class="tag-chip" style="font-size:12.5px" id="curPdfPageLabel">当前跳转到：PDF 第 ' + ui.pdfPage + ' 页（书页约 ' + Math.max(1, ui.pdfPage - 15) + ' 页）</span>' +
      (canJump ? '<input type="number" class="input pdf-page-input" id="jumpPageInput" min="1" max="' + tb.totalPages + '" value="' + ui.pdfPage + '" title="输入PDF页码">'
        + '<button class="btn btn-xs btn-primary" id="jumpPageBtn">跳转页码</button>'
        + '<button class="btn btn-xs" id="prevPdfPageBtn">◀ 上一页</button>'
        + '<button class="btn btn-xs" id="nextPdfPageBtn">下一页 ▶</button>'
        + '<button class="btn btn-xs" id="quickSavePdfPageBtn" title="把上方当前跳到的页码保存为阅读进度并同步">💾 记录当前页码</button>'
        + (ui.localPdfReady ? '<a class="btn btn-xs" href="/textbook.pdf#page=' + ui.pdfPage + '" target="_blank" rel="noopener" id="openPdfNewTab">↗ 新标签页全屏看 PDF</a>'
          : '<button class="btn btn-xs" id="openCloudPdfNewTabBtn">↗ 新标签页看本分册</button>')
        : '') +
      '</div>';

    var viewerHtml = '';
    if (ui.localPdfReady === true) {
      viewerHtml = '<div class="pdf-frame-wrap"><iframe id="pdfViewerFrame" class="pdf-frame" src="/textbook.pdf#page=' + ui.pdfPage + '&view=FitH" title="教材PDF阅读器"></iframe></div>' +
        '<div class="text-xs muted" style="margin-top:8px">提示：PDF 阅读器是浏览器原生组件，支持 Ctrl+F 全文搜索、左侧目录/缩放。在网页里翻页后，在下方输入“实际读到第几页”保存进度（也可点上方「记录当前页码」一键记当前页）。</div>';
    } else if (!localKnown) {
      viewerHtml = '<div style="padding:28px;text-align:center;border-radius:12px;background:var(--bg-soft);color:var(--text-sub);font-size:13px">⏳ 正在检测本地教材服务…</div>';
    } else if (cloudMode) {
      var partBtns = '';
      pm.parts.forEach(function (pt, idx) {
        if (pt.chapterNo) return; // 章节分册由左侧 24 章目录直接选择
        partBtns += '<button class="btn btn-xs ' + (ui.cloudPartIdx === idx ? 'btn-primary' : '') + '" data-cloud-part="' + idx + '">' +
          esc(pt.label) + '（PDF ' + pt.startPage + '–' + pt.endPage + '页）</button>';
      });
      var hit = findCloudPartForPage(ui.pdfPage);
      var hasUrl = !!ui.cloudUrl;
      viewerHtml =
        '<div class="pdf-toolbar" style="margin-bottom:8px;align-items:center;gap:6px;justify-content:space-between"><span class="text-xs muted" style="font-weight:700">☁️ 云端教材按章分册（每册约几 MB：点左侧 24 章目录加载对应章节 · 私有存储桶仅你账号可读）</span>' + partBtns + '</div>' +
        (ui.cloudError ? '<div style="color:var(--red);font-size:12.5px;margin-bottom:8px">获取阅读链接失败：' + esc(ui.cloudError) + ' <button class="btn btn-xs" id="retryCloudPdfBtn">重试</button></div>' : '') +
        '<div class="pdf-frame-wrap" style="position:relative">' +
        '<div id="cloudPdfPlaceholder" style="padding:28px;text-align:center;' + (hasUrl ? 'display:none;' : '') + 'background:#525659;color:#e2e8f0;font-size:13px;line-height:1.8">' +
        '<div style="font-size:26px">📖</div><div id="cloudPdfStatus">' + (ui._cloudLoading ? '⏳ 正在获取分册签名链接…' : '点击左侧章节目录或上方分册按钮开始阅读') + '</div></div>' +
        '<iframe id="pdfViewerFrame" class="pdf-frame" ' + (hasUrl ? '' : 'style="display:none"') + ' src="' + (hasUrl ? esc(ui.cloudUrl) : 'about:blank') + '" title="云端教材PDF阅读器"></iframe></div>' +
        '<div class="text-xs muted" style="margin-top:8px">当前分册：' + esc(hit ? (hit.part.label + ' 第 ' + hit.localPage + ' 页（全书 PDF 第 ' + ui.pdfPage + ' 页）' + (hit.part.sizeMB ? ' · 本册约 ' + hit.part.sizeMB + ' MB' : '')) : '—') + '。分册存放在你的 Supabase 私有存储桶 <code>' + esc(pm.bucket || 'textbook') + '</code>，凭登录账号临时签发访问链接；代码仓库和公开网页里不包含教材 PDF 本体。</div>';
    } else if (cloudLoggedOut) {
      viewerHtml = '<div style="padding:22px;border-radius:12px;background:var(--bg-soft);border:1px dashed var(--border)">' +
        '<div style="font-weight:800;font-size:15.5px;margin-bottom:8px">📕 云端教材分册已就绪：登录云同步后即可在线内嵌阅读</div>' +
        '<p class="muted text-xs" style="margin:0 0 10px;line-height:1.65">整套教材已按章节拆分为 25 个分册（卷首 + 24 章，每册仅几 MB），存放在你的私有 Supabase 存储桶，仅你本人账号登录后可读；登录后点左侧任一章节目录只加载该章 PDF，手机和线上网页也能直接在本页内嵌阅读，阅读进度自动同步。</p>' +
        '<button class="btn btn-sm btn-primary" id="textbookLoginBtn" style="margin-bottom:12px">☁️ 登录云同步后在线阅读</button>' +
        '<ul class="text-xs muted" style="margin:0;padding-left:18px;line-height:1.7">' +
        '<li>本机电脑打开桌面「高项每日打卡」快捷方式时自动优先使用本地完整 PDF，无需登录。</li>' +
        '<li>点左侧每章右边的「笔记」按钮，可直接在线阅读配套的第 4 版精编笔记。</li></ul></div>';
    } else {
      var reason = (location.protocol === 'file:')
        ? '当前是用双击 index.html（file://）方式打开的，浏览器安全限制不允许在页面内直接跨目录内嵌 PDF。'
        : '当前环境没有检测到教材文件，云端分册也尚未配置。';
      viewerHtml = '<div style="padding:22px;border-radius:12px;background:var(--bg-soft);border:1px dashed var(--border)">' +
        '<div style="font-weight:800;font-size:15.5px;margin-bottom:8px">📕 教材 PDF 内嵌阅读说明</div>' +
        '<p class="muted text-xs" style="margin:0 0 10px;line-height:1.65">' + esc(reason) + '</p>' +
        '<ul class="text-xs muted" style="margin:0 0 12px;padding-left:18px;line-height:1.7">' +
        '<li><b>在电脑网页里直接内嵌看 PDF：</b>双击桌面「高项每日打卡」快捷方式，或双击网站目录里的 <b>一键启动网站.bat</b>。</li>' +
        '<li><b>在手机上或线上网页看进度：</b>下方的 24 章页码速查表和「阅读进度记录」照常可用，进度会同步到 Supabase。</li></ul>' +
        (location.protocol === 'file:' ? '<button class="btn btn-sm" onclick="window.open(\'../软考高项-信息系统项目管理师/02_考纲与教材/' + encodeURIComponent(tb.fileName) + '#page=' + ui.pdfPage + '\', \'_blank\')">在新窗口用浏览器自带阅读器打开本地 PDF ↗</button>' : '') +
        '</div>';
    }

    var progressCard = '<div class="card" style="margin-top:16px;background:var(--card)">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:10px">' +
      '<div style="font-weight:800;font-size:15px">📌 我的教材阅读进度（云端同步）</div>' +
      (lastP ? '<span class="tag-chip">上次记录：PDF 第 ' + lastP + ' 页（书页第 ' + Math.max(1, lastP - 15) + ' 页）· 全书 ' + progPct + '%</span>' : '<span class="muted text-xs">还没有记录过教材阅读页码</span>') +
      '</div>' +
      '<div class="pbar" style="margin-bottom:12px"><span style="width:' + progPct + '%"></span></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">' +
      '<label class="text-xs muted">我读到 PDF 第</label>' +
      '<input type="number" class="input pdf-page-input" id="readPageInput" min="1" max="' + tb.totalPages + '" value="' + (lastP || ui.pdfPage) + '">' +
      '<label class="text-xs muted">页（书页页码 = PDF 页码 − 15）</label>' +
      '<button class="btn btn-xs btn-primary" id="savePdfProgressBtn">💾 保存阅读进度</button>' +
      (lastP && canJump ? '<button class="btn btn-xs" id="resumeLastPdfBtn">📖 跳回上次页码 (' + lastP + ')</button>' : '') +
      '</div>' +
      '<textarea class="textarea" id="pdfNoteInput" style="margin-top:10px;min-height:56px" placeholder="教材阅读备注（可选，也会云同步），如：第10章 CPM 网络图那几页明天再复习一遍…">' + esc((state.pdfProgress && state.pdfProgress.note) || '') + '</textarea>' +
      '</div>';

    return '<div class="pdf-layout">' +
      '<div class="card notes-sidebar" style="height:calc(78vh + 150px)">' + chListHtml + '</div>' +
      '<div>' + headerBar + viewerHtml + progressCard + '</div>' +
      '</div>';
  }

  function jumpPdfToPage(n) {
    var tb = D.textbook || { totalPages: 752 };
    n = Math.max(1, Math.min(tb.totalPages, parseInt(n, 10) || 1));
    ui.pdfPage = n;
    if (ui.localPdfReady !== true) {
      // 云端分册模式
      if (ui.localPdfReady === false && cloudPartsMeta() && window.GKSupa && GKSupa.isLoggedIn()) {
        updatePdfPageUi();
        openCloudPdfPage(n);
      } else {
        updatePdfPageUi();
      }
      return;
    }
    var f = document.getElementById('pdfViewerFrame');
    if (f) {
      var hashStr = 'page=' + n + '&view=FitH';
      try {
        // same-origin local server: update hash directly so PDF plugin jumps page without reloading
        if (f.contentWindow && f.contentWindow.location && location.protocol !== 'file:') {
          f.contentWindow.location.hash = hashStr;
        } else {
          f.src = '/textbook.pdf#' + hashStr;
        }
      } catch (e) {
        f.src = '/textbook.pdf#' + hashStr;
      }
      var nt = document.getElementById('openPdfNewTab');
      if (nt) nt.href = '/textbook.pdf#' + hashStr;
    }
    updatePdfPageUi();
  }

  function savePdfProgress(pageNum) {
    var n = parseInt(pageNum, 10);
    if (!n || n < 1 || n > ((D.textbook && D.textbook.totalPages) || 752)) { toast('请输入 1–' + ((D.textbook && D.textbook.totalPages) || 752) + ' 之间的页码'); return; }
    var noteEl = document.getElementById('pdfNoteInput');
    state.pdfProgress = {
      page: n,
      chapter: activeChapterForPdfPage(n),
      note: noteEl ? noteEl.value : ((state.pdfProgress && state.pdfProgress.note) || ''),
      updatedAt: new Date().toISOString()
    };
    saveState();
    toast('已保存教材阅读进度：PDF 第 ' + n + ' 页' + (window.GKSupa && GKSupa.isReady() ? '（将自动同步到云端）' : '（登录云同步后自动多设备同步）'));
    render();
  }

  function bindTextbookEvents() {
    if (ui.view !== 'textbook') return;
    document.querySelectorAll('[data-pdf-ch]').forEach(function (b) {
      b.addEventListener('click', function () {
        jumpPdfToPage(Number(b.getAttribute('data-pdf-p')));
      });
    });
    document.querySelectorAll('[data-pdf-note-link]').forEach(function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        navigate('notes', { id: b.getAttribute('data-pdf-note-link') });
      });
    });
    document.querySelectorAll('[data-cloud-part]').forEach(function (b) {
      b.addEventListener('click', function () {
        var pm = cloudPartsMeta(); if (!pm) return;
        var idx = Number(b.getAttribute('data-cloud-part'));
        var pt = pm.parts[idx]; if (!pt) return;
        jumpPdfToPage(pt.startPage);
      });
    });
    var ps = document.getElementById('pdfChSearch');
    if (ps) {
      ps.addEventListener('input', function () {
        var q = ps.value.trim();
        document.querySelectorAll('#pdfChList > div').forEach(function (row) {
          row.style.display = !q || row.textContent.indexOf(q) !== -1 ? '' : 'none';
        });
      });
    }
    var jb = document.getElementById('jumpPageBtn');
    if (jb) {
      jb.addEventListener('click', function () { jumpPdfToPage(document.getElementById('jumpPageInput').value); });
      document.getElementById('prevPdfPageBtn').addEventListener('click', function () { jumpPdfToPage(ui.pdfPage - 1); });
      document.getElementById('nextPdfPageBtn').addEventListener('click', function () { jumpPdfToPage(ui.pdfPage + 1); });
      var qs = document.getElementById('quickSavePdfPageBtn');
      if (qs) qs.addEventListener('click', function () { savePdfProgress(ui.pdfPage); });
    }
    var oc = document.getElementById('openCloudPdfNewTabBtn');
    if (oc) {
      oc.addEventListener('click', function () {
        var hit = findCloudPartForPage(ui.pdfPage);
        if (!hit) return;
        var w = window.open('about:blank', '_blank');
        getCloudSignedPartUrl(hit.idx).then(function (u) {
          if (w) w.location = u + '#page=' + hit.localPage;
        }).catch(function (e) { if (w) w.close(); toast('打开失败：' + e.message); });
      });
    }
    var tl = document.getElementById('textbookLoginBtn');
    if (tl) tl.addEventListener('click', function () { openSupabaseModal(); });
    var rc = document.getElementById('retryCloudPdfBtn');
    if (rc) rc.addEventListener('click', function () { openCloudPdfPage(ui.pdfPage); });
    var sp = document.getElementById('savePdfProgressBtn');
    if (sp) {
      sp.addEventListener('click', function () { savePdfProgress(document.getElementById('readPageInput').value); });
      var rl = document.getElementById('resumeLastPdfBtn');
      if (rl) rl.addEventListener('click', function () { jumpPdfToPage(state.pdfProgress.page); });
    }
    // 云端分册模式：首次进入自动打开上次进度页
    if (ui.localPdfReady === false && cloudPartsMeta() && window.GKSupa && GKSupa.isLoggedIn() && !ui.cloudUrl && !ui._cloudLoading && !ui.cloudError) {
      openCloudPdfPage(ui.pdfPage || defaultPdfPage());
    }
  }

  // ---------- Supabase Cloud Sync UI ----------
  function syncBadgeHtml(info) {
    var b = document.getElementById('syncBadgeBtn');
    if (!b || !info) return;
    b.classList.remove('ok', 'warn', 'err');
    if (info.syncing) { b.textContent = '☁️ 同步中…'; b.classList.add('warn'); return; }
    if (!info.configured) { b.textContent = '☁️ 云同步未配置'; return; }
    if (!info.loggedIn) { b.textContent = '☁️ 登录同步'; b.classList.add('warn'); return; }
    if (info.lastError) { b.textContent = '⚠️ 同步异常(点击)'; b.classList.add('err'); return; }
    var t = '';
    if (info.lastSyncAt) { var d = new Date(info.lastSyncAt); t = pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
    b.textContent = '☁️ 已同步' + (t ? ' ' + t : ''); b.classList.add('ok');
  }

  function initSupabaseIntegration() {
    if (!window.GKSupa) return;
    GKSupa.setHooks({
      getState: function () { return state; },
      applyCloudState: function () {
        try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) {}
        render();
      }
    });
    GKSupa.onStatus(syncBadgeHtml);
    syncBadgeHtml(GKSupa.getSyncInfo());
    document.getElementById('syncBadgeBtn').addEventListener('click', openSupabaseModal);
    function initialSyncIfReady() {
      if (GKSupa.isReady()) {
        GKSupa.fullSync().catch(function () { /* badge shows error */ });
      }
    }
    // 本机服务模式下，从运行环境注入 Supabase 配置（不进入代码仓库）
    var onLocal = (location.hostname === '127.0.0.1' || location.hostname === 'localhost');
    if (onLocal && GKSupa.loadRuntimeConfig) {
      GKSupa.loadRuntimeConfig().then(function () {
        syncBadgeHtml(GKSupa.getSyncInfo());
        initialSyncIfReady();
      }).catch(initialSyncIfReady);
    } else {
      initialSyncIfReady();
    }
  }

  function openSupabaseModal() {
    if (!window.GKSupa) return;
    var info = GKSupa.getSyncInfo();
    var bodyHtml = '<div class="modal-head"><h3 class="modal-title">☁️ 云同步</h3><button class="btn btn-sm btn-ghost" id="closeSupaBtn">✕</button></div>';

    if (!GKSupa.isConfigured()) {
      bodyHtml += '<div style="padding:12px 14px;border-radius:10px;background:var(--amber-soft);font-size:13px;line-height:1.7">' +
        '⚠️ <b>云同步尚未启用</b>：站点还没有内置 Supabase 连接配置。<br>' +
        '<span class="muted">维护者请在 <code>data/supabase-config.js</code> 中填入 Project URL 与 anon public key 后重新部署（详见《Supabase与上线指南.md》）；普通用户无需任何配置，启用后直接用邮箱注册/登录即可。</span></div>' +
        '<div class="modal-actions"><button class="btn btn-sm" id="closeSupaBtn2">关闭</button></div>';
      showModal(bodyHtml);
      document.getElementById('closeSupaBtn').addEventListener('click', closeModal);
      document.getElementById('closeSupaBtn2').addEventListener('click', closeModal);
      return;
    }

    bodyHtml += '<div style="padding:11px 13px;border-radius:10px;background:var(--bg-soft);font-size:12.5px;line-height:1.65" class="muted">' +
      '用<b>邮箱注册 / 登录</b>即可在电脑、手机和 GitHub Pages 网页之间同步打卡、心得和教材阅读进度。<br>' +
      '每位用户的数据通过数据库行级安全策略（RLS）<b>严格互相隔离</b>：只有你本人能读写自己的记录。</div>';

    bodyHtml += '<div style="margin-top:14px">';
    if (!isLoggedInSafe()) {
      bodyHtml += '<div style="font-weight:800;margin-bottom:8px">邮箱登录 / 注册</div>' +
        '<input type="email" class="input" id="sbEmail" placeholder="邮箱地址" value="' + esc(info.userEmail || '') + '" style="margin-bottom:9px">' +
        '<input type="password" class="input" id="sbPass" placeholder="密码（至少 6 位）">' +
        '<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">' +
        '<button class="btn btn-primary btn-sm" id="sbLoginBtn">登录</button>' +
        '<button class="btn btn-sm" id="sbSignupBtn">注册新账号</button>' +
        '</div><div id="sbMsg" class="text-xs muted" style="margin-top:10px;line-height:1.6">第一次使用请点「注册新账号」；你本地的打卡记录会在首次登录后自动合并上传。</div></div>';
    } else {
      bodyHtml += '<div style="padding:12px;border-radius:10px;background:var(--green-soft)">' +
        '<div style="font-weight:700;font-size:13.5px">✅ 已登录：<b>' + esc(info.userEmail) + '</b></div>' +
        '<div class="text-xs muted" style="margin-top:4px">上次同步：' + (info.lastSyncAt ? new Date(info.lastSyncAt).toLocaleString() : '尚未全量同步') + (info.syncing ? '（同步进行中…）' : '') + '</div>' +
        (info.lastError ? '<div class="text-xs" style="color:var(--red);margin-top:6px">错误：' + esc(info.lastError) + '</div>' : '') +
        '<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">' +
        '<button class="btn btn-primary btn-sm" id="sbSyncNowBtn">🔄 立即同步（双向合并）</button>' +
        '<button class="btn btn-sm" id="sbUploadOnlyBtn">⬆ 把本机记录上传到云端</button>' +
        '<button class="btn btn-sm btn-ghost" id="sbLogoutBtn">退出登录</button>' +
        '</div></div><div id="sbMsg" class="text-xs muted" style="margin-top:10px"></div>';
    }
    bodyHtml += '<div class="modal-actions"><button class="btn btn-sm" id="closeSupaBtn2">关闭</button></div>';
    showModal(bodyHtml);

    document.getElementById('closeSupaBtn').addEventListener('click', closeModal);
    document.getElementById('closeSupaBtn2').addEventListener('click', closeModal);

    function getCreds() {
      var em = document.getElementById('sbEmail').value.trim();
      var pw = document.getElementById('sbPass').value;
      if (!em || !pw) { alert('请输入邮箱和密码'); return null; }
      return { em: em, pw: pw };
    }

    if (!isLoggedInSafe()) {
      document.getElementById('sbLoginBtn').addEventListener('click', async function () {
        var cr = getCreds(); if (!cr) return;
        setMsg('正在登录…');
        try {
          await GKSupa.signIn(cr.em, cr.pw);
          setMsg('登录成功，正在合并本地与云端数据…');
          await GKSupa.fullSync();
          refreshModalIfOpen();
          toast('云同步成功！');
        } catch (e) { setMsg('登录/同步失败：' + e.message); }
      });
      document.getElementById('sbSignupBtn').addEventListener('click', async function () {
        var cr = getCreds(); if (!cr) return;
        if (cr.pw.length < 6) { alert('密码至少 6 位'); return; }
        setMsg('正在注册…');
        try {
          var r = await GKSupa.signUp(cr.em, cr.pw);
          setMsg(r.message);
          if (!r.needConfirm) {
            await GKSupa.fullSync();
            refreshModalIfOpen();
            toast('注册并同步成功！');
          }
        } catch (e) { setMsg('注册失败：' + e.message); }
      });
    } else {
      document.getElementById('sbSyncNowBtn').addEventListener('click', async function () {
        setMsg('正在同步（合并两边较新记录）…');
        try {
          var r = await GKSupa.fullSync();
          refreshModalIfOpen();
          toast('同步完成！共同管理 ' + r.dayCount + ' 天记录（本次上传 ' + r.pushedCount + ' 天）');
        } catch (e) { setMsg('同步失败：' + e.message); }
      });
      document.getElementById('sbUploadOnlyBtn').addEventListener('click', async function () {
        setMsg('正在全量上传本机记录到云端…');
        try {
          Object.keys(state.days || {}).forEach(function (dt) { GKSupa.notifyLocalChange(dt); });
          GKSupa.notifyLocalChange(null);
          await GKSupa.pushDirty();
          var st = GKSupa.getSyncInfo();
          if (!st.lastError) setMsg('上传完成！共上传 ' + Object.keys(state.days || {}).length + ' 天的本地记录。');
          toast(st.lastError ? ('上传失败：' + st.lastError) : '本机记录已全部上传到云端');
        } catch (e) { setMsg('上传失败：' + e.message); }
      });
      document.getElementById('sbLogoutBtn').addEventListener('click', async function () {
        await GKSupa.signOut();
        render();
        openSupabaseModal();
      });
    }
  }

  function setMsg(t) { var m = document.getElementById('sbMsg'); if (m) m.textContent = t; }
  function refreshModalIfOpen() { if (document.getElementById('modalMask')) { render(); openSupabaseModal(); } else { render(); } }

  function isLoggedInSafe() {
    try { return window.GKSupa && GKSupa.isLoggedIn(); } catch (e) { return false; }
  }

  window.__previewImg = function (src) {
    var mask = document.createElement('div');
    mask.className = 'lightbox-mask';
    mask.innerHTML = '<img src="' + esc(src) + '" alt="大图预览">';
    mask.addEventListener('click', function () { mask.remove(); });
    document.body.appendChild(mask);
  };

  function closeMobileNav() {
    var sb = document.getElementById('sidebar');
    if (sb) sb.classList.remove('open');
  }

  // ---------- Init ----------
  function init() {
    document.documentElement.setAttribute('data-theme', state.settings.theme || 'light');
    parseHash();
    render();
    document.getElementById('themeBtn').addEventListener('click', function () {
      state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
      saveState();
      render();
    });
    document.getElementById('settingsBtn').addEventListener('click', openSettings);
    document.getElementById('backupBtn').addEventListener('click', exportBackup);
    document.getElementById('quizToolsBtn').addEventListener('click', openQuizTools);
    initSupabaseIntegration();
    document.getElementById('mobileMenuBtn').addEventListener('click', function () {
      document.getElementById('sidebar').classList.toggle('open');
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeModal(); });
    if (!storageOK) {
      setTimeout(function () { toast('⚠️ 当前浏览器限制了本地存储，请用「一键启动网站.bat」打开'); }, 600);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
