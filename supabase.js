/* Supabase 云同步模块（零外部依赖，使用 Supabase Auth REST + PostgREST API，RLS 保护） */
(function () {
  'use strict';
  var CFG_KEY = 'gk_supabase_cfg_v1';
  var SES_KEY = 'gk_supabase_session_v1';
  var ST_KEY = 'gk_supabase_status_v1';

  var dirtyDates = {};
  var metaDirty = false;
  var debounceTimer = null;
  var syncing = false;
  var statusListeners = [];
  var hooks = null; // { getState, applyCloudState }

  function emitStatus() {
    statusListeners.forEach(function (fn) { try { fn(getSyncInfo()); } catch (e) {} });
  }

  function getSyncInfo() {
    var s = {};
    try { s = JSON.parse(localStorage.getItem(ST_KEY) || '{}'); } catch (e) {}
    return {
      configured: isConfigured(),
      loggedIn: isLoggedIn(),
      syncing: syncing,
      lastSyncAt: s.lastSyncAt || '',
      lastError: s.lastError || '',
      userEmail: (getSession() && getSession().user && getSession().user.email) || '',
      cloudDays: s.cloudDays || 0
    };
  }

  function setSyncInfo(patch) {
    var s = {};
    try { s = JSON.parse(localStorage.getItem(ST_KEY) || '{}'); } catch (e) {}
    for (var k in patch) if (patch.hasOwnProperty(k)) s[k] = patch[k];
    try { localStorage.setItem(ST_KEY, JSON.stringify(s)); } catch (e) {}
    emitStatus();
  }

  function getDefaultConfig() {
    var d = window.GK_SUPABASE_DEFAULT || {};
    return { url: d.url || '', anonKey: d.anonKey || '' };
  }

  var runtimeCfg = null; // 由本机 server.py 从运行环境注入（不进入代码仓库）

  async function loadRuntimeConfig() {
    try {
      var r = await fetch('/api/runtime-config', { cache: 'no-store' });
      if (r.ok) {
        var d = await r.json();
        if (d && d.url && d.anonKey) {
          runtimeCfg = { url: String(d.url).replace(/\/+$/, ''), anonKey: String(d.anonKey).trim() };
        }
      }
    } catch (e) { /* 非本机服务模式（如 GitHub Pages）走内置配置文件 */ }
    emitStatus();
    return runtimeCfg;
  }

  function getConfig() {
    // 优先级：本机运行环境注入 > 部署时注入的站点配置 > 旧版浏览器本地保存的配置
    if (runtimeCfg && runtimeCfg.url && runtimeCfg.anonKey) return runtimeCfg;
    var d = getDefaultConfig();
    if (d.url && d.anonKey) return { url: String(d.url).replace(/\/+$/, ''), anonKey: d.anonKey };
    try {
      var s = JSON.parse(localStorage.getItem(CFG_KEY) || 'null');
      if (s && s.url && s.anonKey) return { url: String(s.url).replace(/\/+$/, ''), anonKey: s.anonKey };
    } catch (e) {}
    return { url: '', anonKey: '' };
  }

  function setConfig(url, anonKey) {
    url = String(url || '').trim().replace(/\/+$/, '');
    anonKey = String(anonKey || '').trim();
    if (url && !/^https:\/\//i.test(url)) throw new Error('Project URL 需要以 https:// 开头');
    localStorage.setItem(CFG_KEY, JSON.stringify({ url: url, anonKey: anonKey }));
    setSyncInfo({ lastError: '' });
    emitStatus();
  }

  function isConfigured() {
    var c = getConfig();
    return !!(c.url && c.anonKey);
  }

  function getSession() {
    try { return JSON.parse(localStorage.getItem(SES_KEY) || 'null'); } catch (e) { return null; }
  }
  function saveSession(s) {
    if (!s) { localStorage.removeItem(SES_KEY); return; }
    var expiresIn = Number(s.expires_in) || 3600;
    localStorage.setItem(SES_KEY, JSON.stringify({
      access_token: s.access_token,
      refresh_token: s.refresh_token || (getSession() && getSession().refresh_token),
      expires_at: s.expires_at ? Number(s.expires_at) : (Math.floor(Date.now() / 1000) + expiresIn),
      user: s.user || (getSession() && getSession().user) || null
    }));
  }

  function isLoggedIn() {
    var s = getSession();
    return !!(s && s.user && (s.access_token || s.refresh_token));
  }

  async function fetchJson(url, opts) {
    var res = await fetch(url, opts);
    var text = await res.text();
    var data = null;
    try { data = text ? JSON.parse(text) : {}; } catch (e) { data = { message: text }; }
    if (!res.ok) {
      var msg = (data && (data.msg || data.message || data.error_description || data.error)) || ('HTTP ' + res.status);
      var err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async function authCall(endpoint, method, body) {
    var c = getConfig();
    if (!c.url) throw new Error('请先填写 Supabase Project URL 和 anon key');
    return fetchJson(c.url + '/auth/v1/' + endpoint, {
      method: method,
      headers: { 'Content-Type': 'application/json', 'apikey': c.anonKey },
      body: body ? JSON.stringify(body) : undefined
    });
  }

  async function signUp(email, password) {
    var d = await authCall('signup', 'POST', { email: email, password: password });
    if (d.access_token) {
      saveSession(d);
      setSyncInfo({ lastError: '' });
      return { ok: true, message: '注册并登录成功！' };
    }
    return { ok: true, needConfirm: true, message: '注册请求已提交。若项目开启了邮箱验证，请先到邮箱点击确认链接再回来登录；也可在 Supabase 后台 Authentication → Sign In / Providers → Email 关闭 Confirm email。' };
  }

  async function signIn(email, password) {
    var d = await authCall('token?grant_type=password', 'POST', { email: email, password: password });
    saveSession(d);
    setSyncInfo({ lastError: '', userEmail: email });
    return { ok: true };
  }

  async function signOut() {
    try {
      var c = getConfig();
      var s = getSession();
      if (c.url && s && s.access_token) {
        await fetch(c.url + '/auth/v1/logout', { method: 'POST', headers: { 'apikey': c.anonKey, 'Authorization': 'Bearer ' + s.access_token } });
      }
    } catch (e) { /* ignore */ }
    localStorage.removeItem(SES_KEY);
    dirtyDates = {};
    metaDirty = false;
    emitStatus();
  }

  async function getAccessToken() {
    var s = getSession();
    if (!s) throw new Error('未登录');
    var now = Math.floor(Date.now() / 1000);
    if (s.access_token && s.expires_at > now + 45) return s.access_token;
    if (!s.refresh_token) throw new Error('登录已过期，请重新登录');
    var d = await authCall('token?grant_type=refresh_token', 'POST', { refresh_token: s.refresh_token });
    saveSession(d);
    return d.access_token;
  }

  async function rest(path, opts) {
    opts = opts || {};
    var c = getConfig();
    var tok = await getAccessToken();
    var headers = {
      'apikey': c.anonKey,
      'Authorization': 'Bearer ' + tok,
      'Content-Type': 'application/json'
    };
    if (opts.headers) for (var k in opts.headers) headers[k] = opts.headers[k];
    var res = await fetch(c.url + '/rest/v1/' + path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined
    });
    if (res.status === 401) {
      // token invalid even after check -> try refresh once
      var s = getSession();
      s.expires_at = 0;
      saveSession(s);
      tok = await getAccessToken();
      headers['Authorization'] = 'Bearer ' + tok;
      res = await fetch(c.url + '/rest/v1/' + path, { method: opts.method || 'GET', headers: headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
    }
    if (!res.ok) {
      var txt = await res.text();
      var m = txt;
      try { var j = JSON.parse(txt); m = j.message || j.hint || j.code || txt; } catch (e) {}
      if (res.status === 404 && String(m).indexOf('Could not find the table') !== -1) {
        m = '数据库表尚未初始化，请联系站点维护者在 Supabase 运行一次 supabase/schema.sql。原提示：' + m;
        var terr = new Error('数据库请求失败 (' + res.status + ')：' + m);
        terr.missingTables = true;
        throw terr;
      }
      throw new Error('数据库请求失败 (' + res.status + ')：' + m);
    }
    var bodyTxt = await res.text();
    return bodyTxt ? JSON.parse(bodyTxt) : [];
  }

  function setHooks(h) { hooks = h; }
  function onStatus(fn) { statusListeners.push(fn); }

  function notifyLocalChange(dateStr) {
    if (!isConfigured() || !isLoggedIn()) return;
    if (dateStr) dirtyDates[dateStr] = true;
    else metaDirty = true;
    schedulePush();
  }

  function schedulePush() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(function () { pushDirty().catch(function () {}); }, 1800);
  }

  async function pushDirty() {
    if (!hooks || !isConfigured() || !isLoggedIn() || syncing) return false;
    syncing = true;
    emitStatus();
    try {
      var sess = getSession();
      var uid = sess.user.id;
      var st = hooks.getState();
      var nowIso = new Date().toISOString();
      var rows = [];
      var keys = Object.keys(dirtyDates);
      keys.forEach(function (dt) {
        var r = st.days[dt];
        if (r) {
          if (!r.updatedAt) r.updatedAt = nowIso;
          rows.push({ user_id: uid, day_date: dt, payload: r, updated_at: r.updatedAt || nowIso });
        } else {
          // deletion tombstone not needed for normal app flow; still upsert empty? skip
        }
      });
      // push in batches of 100
      for (var i = 0; i < rows.length; i += 100) {
        await rest('day_records?on_conflict=user_id,day_date', {
          method: 'POST',
          headers: { 'Prefer': 'resolution=merge-duplicates,return=minimal' },
          body: rows.slice(i, i + 100)
        });
      }
      if (metaDirty || true) {
        var metaRow = {
          user_id: uid,
          notes_read: st.notesRead || {},
          settings: st.settings || {},
          pdf_progress: st.pdfProgress || {},
          updated_at: st.metaUpdatedAt || nowIso
        };
        await rest('user_meta?on_conflict=user_id', {
          method: 'POST',
          headers: { 'Prefer': 'resolution=merge-duplicates,return=minimal' },
          body: [metaRow]
        });
      }
      dirtyDates = {};
      metaDirty = false;
      setSyncInfo({ lastSyncAt: nowIso, lastError: '' });
      return true;
    } catch (e) {
      setSyncInfo({ lastError: String(e.message || e) });
      return false;
    } finally {
      syncing = false;
      emitStatus();
    }
  }

  async function fullSync() {
    if (!hooks) throw new Error('内部钩子未就绪');
    if (!isConfigured()) throw new Error('请先填写 Supabase URL 和 anon key');
    if (!isLoggedIn()) throw new Error('请先登录 Supabase 账号');
    syncing = true;
    setSyncInfo({ lastError: '' });
    emitStatus();
    try {
      var sess = getSession();
      var uid = sess.user.id;
      var cloudRows = await rest('day_records?select=day_date,payload,updated_at&limit=10000');
      var cloudMetaArr = await rest('user_meta?select=*&user_id=eq.' + encodeURIComponent(uid));
      var cloudMeta = (cloudMetaArr && cloudMetaArr[0]) || null;

      var st = hooks.getState();
      var localDays = st.days || {};
      var cloudMap = {};
      cloudRows.forEach(function (r) { cloudMap[r.day_date] = r; });

      var allDates = {};
      Object.keys(localDays).forEach(function (d) { allDates[d] = true; });
      Object.keys(cloudMap).forEach(function (d) { allDates[d] = true; });

      var toUpload = [];
      Object.keys(allDates).forEach(function (dt) {
        var loc = localDays[dt];
        var c = cloudMap[dt];
        if (!loc && c) {
          st.days[dt] = c.payload || { done: {} };
        } else if (loc && !c) {
          toUpload.push({ user_id: uid, day_date: dt, payload: loc, updated_at: loc.updatedAt || loc.checkedAt || new Date().toISOString() });
        } else if (loc && c) {
          var lt = loc.updatedAt || loc.checkedAt || '';
          var ct = c.updated_at || (c.payload && (c.payload.updatedAt || c.payload.checkedAt)) || '';
          if (ct && lt && ct > lt) {
            st.days[dt] = c.payload;
          } else if (ct && lt && ct < lt) {
            toUpload.push({ user_id: uid, day_date: dt, payload: loc, updated_at: loc.updatedAt });
          } else {
            // merge union of checked items for same/missing timestamps
            var cp = c.payload || {};
            loc.done = Object.assign({}, cp.done || {}, loc.done || {});
            loc.habitsDone = Object.assign({}, cp.habitsDone || {}, loc.habitsDone || {});
            // if cloud had checkedIn true and local false, preserve cloud's check-in if local never checked
            if (cp.checkedIn && !loc.checkedIn && !loc.updatedAt) {
              loc.checkedIn = true; loc.checkedAt = cp.checkedAt || loc.checkedAt;
            }
            loc.updatedAt = new Date().toISOString();
            toUpload.push({ user_id: uid, day_date: dt, payload: loc, updated_at: loc.updatedAt });
          }
        }
      });
      for (var i = 0; i < toUpload.length; i += 100) {
        await rest('day_records?on_conflict=user_id,day_date', {
          method: 'POST',
          headers: { 'Prefer': 'resolution=merge-duplicates,return=minimal' },
          body: toUpload.slice(i, i + 100)
        });
      }

      // meta merge: notesRead OR union, pdfProgress newest, settings prefer local theme + newer updatedAt fields
      var mergedNotes = Object.assign({}, (cloudMeta && cloudMeta.notes_read) || {}, st.notesRead || {});
      Object.keys(mergedNotes).forEach(function (k) { mergedNotes[k] = !!(st.notesRead && st.notesRead[k]) || !!((cloudMeta && cloudMeta.notes_read) || {})[k]; });
      st.notesRead = mergedNotes;

      var locPdf = st.pdfProgress || {};
      var cldPdf = (cloudMeta && cloudMeta.pdf_progress) || {};
      var cPdfTs = cldPdf.updatedAt || '';
      var lPdfTs = locPdf.updatedAt || '';
      st.pdfProgress = (cPdfTs > lPdfTs) ? cldPdf : locPdf;

      // upload merged meta
      await rest('user_meta?on_conflict=user_id', {
        method: 'POST',
        headers: { 'Prefer': 'resolution=merge-duplicates,return=minimal' },
        body: [{ user_id: uid, notes_read: st.notesRead, settings: st.settings || {}, pdf_progress: st.pdfProgress, updated_at: new Date().toISOString() }]
      });

      dirtyDates = {};
      metaDirty = false;
      var nowIso = new Date().toISOString();
      setSyncInfo({ lastSyncAt: nowIso, lastError: '', cloudDays: cloudRows.length });
      hooks.applyCloudState();
      return { ok: true, dayCount: Object.keys(allDates).length, pushedCount: toUpload.length, lastSyncAt: nowIso };
    } catch (e) {
      setSyncInfo({ lastError: String(e.message || e) });
      throw e;
    } finally {
      syncing = false;
      emitStatus();
    }
  }

  async function checkTablesReady() {
    try {
      await rest('day_records?select=day_date&limit=1');
      return true;
    } catch (e) {
      if (e && e.missingTables) return false;
      // schema cache message variants not carrying tag (e.g. PGRST205)
      if (e && /schema cache|does not exist|Could not find/i.test(String(e.message))) return false;
      throw e;
    }
  }

  // Unauthenticated-friendly existence probe: returns true (exists), false (missing), 'invalid_key' or null (unknown)
  async function probeTablesExist() {
    var c = getConfig();
    if (!c.url || !c.anonKey) return null;
    try {
      var headers = { 'apikey': c.anonKey };
      if (isLoggedIn()) { try { headers['Authorization'] = 'Bearer ' + await getAccessToken(); } catch (e) {} }
      var r = await fetch(c.url + '/rest/v1/day_records?select=day_date&limit=1', { headers: headers });
      var txt = await r.text();
      if (/Could not find the table|schema cache/i.test(txt)) return false;
      if (r.status === 404) return false;
      if (/Invalid API key|Invalid authentication credentials/i.test(txt)) return 'invalid_key';
      if (r.status === 200 || r.status === 401 || r.status === 403) return true;
      return null;
    } catch (e) { return null; }
  }

  // 为私有存储桶里的教材分册申请临时签名访问链接（需已登录，RLS 仅允许 owner 读取）
  async function storageSignedUrl(bucket, file, expiresInSec) {
    var c = getConfig();
    var tok = await getAccessToken();
    var res = await fetch(c.url + '/storage/v1/object/sign/' + encodeURIComponent(bucket) + '/' + encodeURIComponent(file), {
      method: 'POST',
      headers: { 'apikey': c.anonKey, 'Authorization': 'Bearer ' + tok, 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiresIn: expiresInSec || 21600 })
    });
    var txt = await res.text();
    if (!res.ok) {
      var m = txt;
      try { var j = JSON.parse(txt); m = j.message || j.error || txt; } catch (e) {}
      throw new Error('获取教材分册链接失败 (' + res.status + ')：' + m);
    }
    var d = JSON.parse(txt);
    var su = d.signedURL || d.signedUrl;
    if (!su) throw new Error('未返回签名链接');
    return c.url + '/storage/v1' + su;
  }

  window.GKSupa = {
    getConfig: getConfig, setConfig: setConfig, isConfigured: isConfigured,
    isLoggedIn: isLoggedIn, getSession: getSession,
    signUp: signUp, signIn: signIn, signOut: signOut,
    setHooks: setHooks, onStatus: onStatus, notifyLocalChange: notifyLocalChange,
    fullSync: fullSync, pushDirty: pushDirty, getSyncInfo: getSyncInfo,
    checkTablesReady: checkTablesReady, probeTablesExist: probeTablesExist, loadRuntimeConfig: loadRuntimeConfig,
    storageSignedUrl: storageSignedUrl,
    isReady: function () { return isConfigured() && isLoggedIn(); }
  };
})();
