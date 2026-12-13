/* ============================================================
   하루담 HaruDam — 키 없는 AI 프록시 연결 (proxy.js)
   ------------------------------------------------------------
   유료 이용권(Google Play 월/연/평생·7일 무료체험, 이용권 코드)을 가진
   사용자는 내 Gemini API 키가 없어도 이 프록시로 AI를 쓴다.
   · 무료 사용자도 내 키를 넣으면 그대로 AI 무제한 (기존 경로)
   · 본인 키가 있으면 항상 본인 키를 먼저 쓴다 (ai.js 가 판단)

   ▸ 배포가 끝나면 아래 두 값만 채우면 된다. 비어 있으면 프록시를 쓰지 않고
     지금과 똑같이 동작한다(기능이 깨지지 않는다).
   ============================================================ */
(function (global) {
  'use strict';

  /* ── 배포 후 채우는 값 ─────────────────────────────────────
     AI_PROXY_URL   : Cloudflare Worker 주소 (work/ai-proxy 를 배포한 주소)
     AI_PROXY_TOKEN : 워커의 APP_TOKEN 과 같은 값 (앱 식별용, 비밀 키 아님) */
  var AI_PROXY_URL = 'https://harudam-aikey-proxy.uuyt556.workers.dev';
  var AI_PROXY_TOKEN = 'hd-ak-app-2026-1';

  var APP = 'harudam';
  var APP_VERSION = '1.1.15';
  var K_CLIENT = 'harudam.clientId';
  var K_QUOTA = 'harudam.proxyQuota';

  function lsGet(k) {
    try { var v = localStorage.getItem(k); return v == null ? null : JSON.parse(v); } catch (e) { return null; }
  }
  function lsSet(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; }
  }

  /* 설치(브라우저)마다 하나 — 프록시가 이 값으로 하루 사용 횟수를 센다 */
  function newId() {
    var s = '';
    try {
      if (global.crypto && global.crypto.getRandomValues) {
        var a = new Uint8Array(12);
        global.crypto.getRandomValues(a);
        for (var i = 0; i < a.length; i++) s += ('0' + a[i].toString(16)).slice(-2);
      }
    } catch (e) { s = ''; }
    if (!s) s = Math.random().toString(36).slice(2) + Date.now().toString(36);
    return 'hd-' + s;
  }
  function clientId() {
    var id = lsGet(K_CLIENT);
    if (typeof id === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(id)) return id;
    id = newId();
    lsSet(K_CLIENT, id);
    return id;
  }

  function saveQuota(q) {
    if (!q || typeof q !== 'object') return;
    var at = new Date().toISOString();
    lsSet(K_QUOTA, { limit: Number(q.limit) || 0, left: Number(q.left) || 0, used: Number(q.used) || 0, at: at });
  }

  /* 프록시 호출 — HTTP 오류여도 reject 하지 않고 {ok,status,json,text} 로 돌려준다.
     (네트워크·시간 초과만 reject) */
  function post(body, opts) {
    return new Promise(function (resolve, reject) {
      if (!AI_PROXY_URL) { reject(new Error('no-proxy')); return; }
      var ms = (opts && opts.timeout) || 24000;
      var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var timer = setTimeout(function () {
        try { if (ctrl) ctrl.abort(); } catch (e) {}
        reject(new Error('timeout'));
      }, Math.max(1000, ms));
      var headers = {
        'Content-Type': 'application/json',
        'X-Client-Id': clientId(),
        'X-App': APP,
        'X-App-Version': APP_VERSION
      };
      if (AI_PROXY_TOKEN) headers['X-App-Token'] = AI_PROXY_TOKEN;
      var init = { method: 'POST', headers: headers, body: JSON.stringify(body || {}) };
      if (ctrl) init.signal = ctrl.signal;
      fetch(AI_PROXY_URL, init).then(function (res) {
        return res.text().then(function (txt) {
          clearTimeout(timer);
          var j = null;
          try { j = JSON.parse(txt); } catch (e) {}
          if (j && j.quota) saveQuota(j.quota);
          resolve({ ok: !!res.ok, status: res.status, json: j, text: txt });
        }, function (e) { clearTimeout(timer); reject(e); });
      }, function (e) { clearTimeout(timer); reject(e); });
    });
  }

  global.HDProxy = {
    APP: APP,
    url: function () { return AI_PROXY_URL; },
    /* 배포 주소가 채워져 있으면 프록시를 쓸 수 있다 */
    ready: function () { return !!AI_PROXY_URL; },
    clientId: clientId,
    post: post,
    /* 마지막으로 서버가 알려 준 오늘 사용량 */
    quota: function () { return lsGet(K_QUOTA); },
    /* 배포·테스트용 — AI_PROXY_URL/TOKEN 을 코드에서 바꾸지 않고 넣을 때 */
    configure: function (o) {
      if (o && o.url != null) AI_PROXY_URL = String(o.url || '');
      if (o && o.token != null) AI_PROXY_TOKEN = String(o.token || '');
      return { url: AI_PROXY_URL, token: !!AI_PROXY_TOKEN };
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
