/* ============================================================
   하루담 — Gemini 연결 (사용자 본인 API 키)
   · /v1beta/models 동적 탐색(4초) + 후보 7개 — 3.x lite 우선(v1.1.16)
     · 2026-12 실측: gemini-3.5-flash-lite·flash-lite-latest 가 0.7~0.9초로 가장 빠르고,
       2.5-flash-lite·2.0-flash·2.5-flash 는 404('no longer available to new users')라
       첫 후보로 두면 매번 실패한 뒤에야 다음 모델로 넘어간다
   · 429(무료 한도) · 5xx · timeout 에서도 다음 모델로 자동 폴백
   · 5xx(503 혼잡)는 후보를 넘길 때 0.5초 쉬고, 전부 5xx면 첫 후보로 0.7초 뒤 한 번 더 (v1.1.13)
   · 모델당 타임아웃: 목록 4초 / 연결 테스트 8초 / AI 정리 12초(녹음 파일은 9초)
   · 모든 요청은 본문을 읽는 것까지 시간 안에 끝난다 — 멈춤 없이 반드시 끝난다 (v1.1.10)
   · 메모가 비어 있고 녹음 파일이 있으면 오디오를 Gemini에 직접 넣어 음성을 받아적는다 (v1.1.10)
   · 녹음 파일 변환(디코딩·샘플링)도 시간 한도를 둔다 — 기기에서 멈춰도 6초 안에 포기한다 (v1.1.11)
   · JSON 정리가 안 되는 모델이면 "받아적기만" 하는 단순 요청으로 한 번 더 시도한다 (v1.1.11)
   · 생각(thinking) 시간을 꺼서 5초 녹음에 20~40초를 기다리지 않는다 (v1.1.11)
   · 1차(JSON 정리)가 시간 초과·혼잡·JSON 실패로 끝나도 2차(받아적기)까지 반드시 간다 (v1.1.12)
   · 실패 시 규칙 기반 정리로 즉시 대체 (v1.1.6) — 단 5xx 안내문에는 '규칙 기반' 문구를 넣지 않는다 (v1.1.13)
   · 429(무료 한도)와 5xx(서버 혼잡)를 구분해 안내 — 섞여 실패해도 마지막 오류로 덮지 않는다 (v1.1.14)
   · 본인 키가 없고 이용권(프리미엄)이 있으면 서버 프록시로 AI를 쓴다 (v1.1.15)
     - 본인 키가 있으면 언제나 본인 키를 먼저 쓴다
     - 프록시 경로도 실패 안내·2차 받아적기 흐름은 그대로다
   ============================================================ */
(function (global) {
  'use strict';

  var BASE = 'https://generativelanguage.googleapis.com/v1beta';
  var TIMEOUT = 12000;            /* 모델당 호출 한도 (AI 정리) */
  var TIMEOUT_AUDIO = 12000;      /* 모델당 호출 한도 (녹음 파일 업로드 포함) — 모바일 회선에서 9초는 너무 짧다 (v1.1.12) */
  var TEST_TIMEOUT = 8000;        /* 모델당 호출 한도 (연결 테스트) */
  var DISCOVER_TIMEOUT = 4000;    /* 모델 목록 조회 — 느리면 바로 정적 후보로 */
  var BUDGET_ORGANIZE = 25000;    /* AI 정리 전체 대기 한도 (후보 7개를 다 돌아도 이 시간 안) */
  var BUDGET_ORGANIZE_AUDIO = 22000; /* 1차 녹음 받아쓰기(JSON 정리) 전체 한도 — 모델 2개는 돌 수 있게 (v1.1.12) */
  var BUDGET_TRANSCRIBE = 14000;     /* 받아적기만 하는 2차 시도 전체 한도 (v1.1.12) */
  var TIMEOUT_TRANSCRIBE = 10000;    /* 받아적기 2차 시도 — 모델당 한도 (v1.1.12) */
  var CONVERT_LIMIT = 6000;          /* 녹음 파일 → WAV 변환 전체 한도 */
  var DECODE_LIMIT = 3500;           /* decodeAudioData 한도 — 안드로이드에서 멈추는 경우가 있다 */
  var MAX_SEC = 180;                 /* 받아적기용 녹음 길이 상한(3분) — 메모리·요청 크기 보호 */
  var BUDGET_TEST = 20000;        /* 연결 테스트 전체 대기 한도 */
  var MAX_B64 = 13 * 1024 * 1024; /* 한 요청에 넣는 오디오(base64) 상한 — Gemini 20MB 한도 여유 */
  var TIMEOUT_MSG = '응답이 지연돼 연결하지 못했어요. 잠시 후 다시 시도해 주세요. (timeout)';
  /* 키 없는 AI(프록시) 안내 — 유료 이용권 사용자 */
  var PROXY_OFF_MSG = '이용권 AI 연결이 아직 준비되지 않았어요. 설정에서 내 Gemini 키를 넣거나 잠시 후 다시 시도해 주세요.';
  var PROXY_LIMIT_MSG = '오늘 무료 AI 사용 횟수를 다 썼어요. 내일 다시 쓰시거나, 설정에서 내 Gemini API 키를 넣으면 바로 무제한으로 쓸 수 있어요. (429)';
  var PROXY_AUTH_MSG = '이용권 AI 연결을 확인하지 못했어요. 앱을 최신 버전으로 업데이트한 뒤 다시 시도해 주세요. (401)';
  var PROXY_BUSY_MSG = 'AI 요청이 잠시 몰려 응답하지 않아요. 잠시 후 다시 시도해 주세요. (429)';
  var NET_MSG = '인터넷 연결을 확인해 주세요. 네트워크 상태를 확인하고 다시 시도해 주세요.';
  var MAX_TRY = 7;               /* 503·429가 여러 모델에 겹쳐도 살아 있는 모델을 만나도록 후보를 넓힌다 (v1.1.13) */
  var CACHE_KEY = 'harudam.models';
  var GOOD_KEY = 'harudam.modelGood';
  var TTL = 6 * 60 * 60 * 1000;
  var GOOD_TTL = 7 * 24 * 60 * 60 * 1000;

  /* 목록 조회가 실패해도 시도할 정적 후보 (2026-12 실측 순서 — 빠른 것부터) */
  var FALLBACK = [
    'gemini-3.5-flash-lite',
    'gemini-flash-lite-latest',
    'gemini-3.6-flash',
    'gemini-3.5-flash',
    'gemini-3.8-flash',
    'gemini-flash-latest',
    'gemini-2.5-flash-lite',
    'gemini-2.0-flash'
  ];
  var SKIP = /(tts|image|imagen|embedding|embed|vision|learnlm|aqa|veo|native-audio|audio)/i;

  function sget(k) { try { return JSON.parse(sessionStorage.getItem(k)); } catch (e) { return null; } }
  function sset(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function fp(key) { return String(key || '').slice(-6); }

  /* ── 키 없는 AI (프록시) ──────────────────────────────────
     proxy.js 가 배포 주소(AI_PROXY_URL)를 채우면 ready() 가 true 다.
     본인 키가 없을 때만 쓴다 — 키가 있으면 예전처럼 본인 키로 직접 부른다. */
  function proxyOn() {
    try { return !!(global.HDProxy && global.HDProxy.ready && global.HDProxy.ready()); } catch (e) { return false; }
  }
  function isProxyMsg(m) {
    return /이용권 AI 연결|무료 AI 사용 횟수/.test(String(m || ''));
  }
  /* 프록시 한 번 호출 — 성공하면 Gemini 봉투(text)를 돌려준다.
     결과는 tryModels 와 같은 모양({model, text})이라 부르는 쪽은 구분하지 않는다. */
  async function proxyCall(body, opts) {
    if (!proxyOn()) throw new Error(PROXY_OFF_MSG);
    var ms = Math.max(6000, (opts && opts.ms ? opts.ms : TIMEOUT) + 8000);
    var r = null;
    try {
      r = await global.HDProxy.post(body, { timeout: ms });
    } catch (e) {
      if (e && e.message === 'timeout') throw new Error(TIMEOUT_MSG);
      throw new Error(NET_MSG);
    }
    var st = (r && r.status) || 0;
    var code = (r && r.json && r.json.error && r.json.error.code) || '';
    if (r && r.ok && r.json && typeof r.json.text === 'string') {
      return { model: r.json.model || 'proxy', text: r.json.text, viaProxy: true, quota: r.json.quota || null };
    }
    if (st === 429) throw new Error(code === 'DAILY_LIMIT' ? PROXY_LIMIT_MSG : PROXY_BUSY_MSG);
    if (st === 401 || st === 403) throw new Error(PROXY_AUTH_MSG);
    if (st === 413) throw new Error('녹음이 너무 커요. 3분이 넘는 녹음은 나눠서 해 주세요.');
    if (st === 504) throw new Error(TIMEOUT_MSG);
    if (st === 503) throw new Error('지금 쓸 수 있는 AI 모델이 없어요. 잠시 후 다시 시도해 주세요. (503)');
    throw new Error('AI 서버가 잠시 혼잡해 응답하지 않아요. 잠시 후 다시 시도해 주세요. (' + (st || 'network') + ')');
  }

  /* 성공 모델 기억: 세션은 물론 localStorage에도 남겨 앱을 다시 열어도 바로 그 모델부터 */
  function gget(k) {
    try { var v = sessionStorage.getItem(k); if (v) return JSON.parse(v); } catch (e) {}
    try { var w = localStorage.getItem(k); if (w) return JSON.parse(w); } catch (e) {}
    return null;
  }
  function gset(k, v) {
    try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {}
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {}
  }

  function rank(id) {
    var n = String(id || '').replace(/^models\//, '');
    var s = 0;
    var m = n.match(/^gemini-(\d+)(?:\.(\d+))?/);
    if (m) s += Number(m[1]) * 100 + Number(m[2] || 0) * 10;
    else if (/^gemini/.test(n)) s += 60;
    if (/flash-lite/.test(n)) s += 9;
    else if (/flash/.test(n)) s += 12;
    else if (/pro/.test(n)) s += 5;
    if (/latest/.test(n)) s += 3;
    if (/preview|experimental|exp-|thinking/.test(n)) s -= 15;
    return s;
  }

  function modelId(x) { return String(x || '').replace(/^models\//, ''); }
  /* 세대 번호 — gemini-2.5-flash-lite → 205, gemini-3.8-flash → 308 */
  function gen(id) {
    var m = String(id || '').match(/^gemini-(\d+)(?:\.(\d+))?/);
    return m ? Number(m[1]) * 100 + Number(m[2] || 0) : 0;
  }
  function kind(id) {
    var s = String(id || '');
    if (/flash-lite/.test(s)) return 'lite';
    if (/pro/.test(s)) return 'pro';
    if (/flash/.test(s)) return 'flash';
    return 'other';
  }
  /* 무료 등급 한도가 넉넉한 세대(2.x 이하)인지 — 3.x는 무료 키에서 429가 잦다 */
  function isFreeGenerous(id) { var g = gen(id); return g > 0 && g < 300; }
  function isPreview(id) { return /preview|experimental|exp-|thinking/i.test(String(id || '')); }

  /* ── 생각(thinking) 끄기 (v1.1.11) ──────────────────────────
     2.5 이상 flash 계열은 생각(thinking)이 기본으로 켜지는 경우가 있어
     5초짜리 녹음 하나에 20~40초를 쏟는다. 짧은 받아적기에는 필요 없으니
     0으로 꺼서 보낸다. (지원하지 않는 모델은 필드를 다시 빼고 재시도) */
  function canThink(id) { return gen(id) >= 205 && kind(id) !== 'pro'; }
  /* thinkingConfig 를 거절한 모델은 기억해 두고 다시는 붙이지 않는다 (v1.1.16) */
  var NOTHINK_KEY = 'harudam.noThink';
  function noThinkList() { var v = gget(NOTHINK_KEY); return (v && v.list) || []; }
  function noteNoThink(id) {
    id = modelId(id);
    if (!id) return;
    var l = noThinkList();
    if (l.indexOf(id) !== -1) return;
    l.push(id);
    gset(NOTHINK_KEY, { list: l.slice(-12) });
  }
  /* 3.x lite(gemini-3.5-flash-lite·gemini-flash-lite-latest)는 thinkingConfig{thinkingBudget:0}를
     400 "Request contains an invalid argument." 로 거절한다(2026-12 실측). lite 는 생각이 짧아
     끌 필요도 없으니 아예 붙이지 않는다. 그 밖의 모델이 거절하면 그때 필드를 빼고 한 번 더 부른다. */
  function wantsThinking(id) {
    if (!canThink(id)) return false;
    if (gen(id) >= 300 && kind(id) === 'lite') return false;
    return noThinkList().indexOf(modelId(id)) === -1;
  }
  function withThinking(body, model) {
    if (!wantsThinking(model) || !body || !body.generationConfig) return body;
    var gc = Object.assign({}, body.generationConfig, { thinkingConfig: { thinkingBudget: 0 } });
    return Object.assign({}, body, { generationConfig: gc });
  }
  function stripThinking(body) {
    if (!body || !body.generationConfig || !body.generationConfig.thinkingConfig) return null;
    var gc = Object.assign({}, body.generationConfig);
    delete gc.thinkingConfig;
    return Object.assign({}, body, { generationConfig: gc });
  }
  /* 우리가 붙인 thinkingConfig 가 원인일 수 있는 400 — 필드를 빼고 같은 모델을 한 번 더 부른다.
     3.5-flash-lite 의 문구는 "Request contains an invalid argument." 라 이름으로는 알 수 없다 (v1.1.16) */
  function thinkingRejected(status, msg) {
    if (status !== 400) return false;
    if (/invalid argument/i.test(msg || '')) return true;
    return /thinking|thinkingBudget|Unknown name|Invalid JSON payload|budget 0|must be greater/i.test(msg || '');
  }
  function newestFirst(a, b) {
    var ga = gen(a), gb = gen(b);
    if (ga !== gb) return gb - ga;
    return (isPreview(a) ? 1 : 0) - (isPreview(b) ? 1 : 0);
  }
  /* 풀에서 조건에 맞는 모델 하나. preferFree면 무료 한도가 넉넉한 세대를 먼저. */
  function pickModel(pool, match, preferFree) {
    var list = (pool || []).filter(match);
    if (preferFree) {
      var free = list.filter(isFreeGenerous).sort(newestFirst);
      if (free.length) return free[0];
    }
    return list.sort(newestFirst)[0] || '';
  }

  function pick(list) {
    var seen = {}, out = [];
    (list || []).forEach(function (m) {
      var id = modelId(m && m.name);
      if (!id || seen[id] || SKIP.test(id)) return;
      var methods = (m && m.supportedGenerationMethods) || [];
      if (methods.indexOf('generateContent') === -1) return;
      seen[id] = true;
      out.push({ id: id, s: rank(id) });
    });
    out.sort(function (a, b) { return b.s - a.s; });
    return out.map(function (x) { return x.id; });
  }

  /* ── 요청 한 번을 시간 안에 끝내기 (v1.1.10) ─────────────
     헤더만이 아니라 **본문(res.text())까지** 같은 시간 안에 읽어야 합니다.
     본문 읽기를 시간 밖에 두면(예전 fetchWithTimeout) 응답이 중간에 멈출 때
     Promise가 영영 대기해 'AI 정리' 버튼이 '정리하는 중…'에서 풀리지 않습니다.
     → {res, txt} 를 돌려줍니다. */
  function fetchWithTimeout(url, opts, ms) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer;
    var o = Object.assign({}, opts || {});
    if (ctrl) o.signal = ctrl.signal;
    var work = fetch(url, o).then(function (res) {
      return res.text().then(function (txt) { return { res: res, txt: txt }; });
    });
    var limit = new Promise(function (_, reject) {
      timer = setTimeout(function () {
        try { if (ctrl) ctrl.abort(); } catch (e) {}
        reject(new Error('timeout'));
      }, Math.max(50, ms || TIMEOUT));
    });
    return Promise.race([work, limit]).then(function (v) {
      clearTimeout(timer);
      return v;
    }, function (err) {
      clearTimeout(timer);
      throw err;
    });
  }

  /* 시간 한도를 둔 대기 — 끝나지 않으면 null 로 넘어간다(멈춤 방지) */
  /* 잠깐 쉬기 — 5xx(서버 혼잡)가 가라앉을 시간을 준다 (v1.1.13) */
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, Math.max(0, ms || 0)); }); }

  function withLimit(p, ms) {
    return new Promise(function (resolve) {
      var done = false;
      var t = setTimeout(function () { if (!done) { done = true; resolve(null); } }, Math.max(50, ms));
      Promise.resolve(p).then(function (v) { if (!done) { done = true; clearTimeout(t); resolve(v); } },
        function () { if (!done) { done = true; clearTimeout(t); resolve(null); } });
    });
  }

  async function discover(key, force) {
    var f = fp(key);
    var c = sget(CACHE_KEY);
    if (!force && c && c.fp === f && c.list && c.list.length && (Date.now() - (c.t || 0)) < TTL) return c.list;
    var found = [];
    /* 목록은 4초 안에 — 느리면 기다리지 않고 정적 후보(FALLBACK)로 바로 넘어간다 */
    var deadline = Date.now() + DISCOVER_TIMEOUT;
    try {
      var token = '';
      for (var page = 0; page < 3; page++) {
        var left = deadline - Date.now();
        if (left <= 200) break;
        var url = BASE + '/models?pageSize=1000&key=' + encodeURIComponent(key) +
          (token ? '&pageToken=' + encodeURIComponent(token) : '');
        var r = await fetchWithTimeout(url, { method: 'GET' }, left);
        if (!r.res.ok) break;
        var json;
        try { json = JSON.parse(r.txt); } catch (e1) { break; }
        found = found.concat(pick(json.models));
        token = json.nextPageToken || '';
        if (!token) break;
      }
    } catch (e) { /* 목록 실패 → 정적 후보 */ }
    if (found.length) sset(CACHE_KEY, { t: Date.now(), fp: f, list: found });
    return found;
  }

  /* ── 모델 후보 조합 (v1.1.6) ─────────────────────────────
     무료 키는 모델마다 한도가 따로 잡혀 있고 3.x 계열은 무료 한도가 0이거나
     매우 낮아 429·응답 지연이 잦다. 모바일에서 1~2초 안에 답을 받으려면
     빠르고 무료 한도가 넉넉한 모델을 앞에 둬야 한다.
     → 후보 7개를 이 순서로 고른다 (v1.1.16 — 2026-12 실측 기준).
       1) 이전에 성공한 모델(goodId)
       2) 3.x lite (gemini-3.5-flash-lite 등, 실측 0.7~0.9초)
       3) gemini-flash-lite-latest (lite 별칭)
       4) gemini-3.6-flash → 최신 3.x flash
       5) gemini-flash-latest
       6) gemini-2.5-flash-lite · gemini-2.0-flash (새 키에는 404 — 옛 키용으로 맨 뒤에만) */
  async function candidates(key) {
    var f = fp(key);
    var found = await discover(key, false);
    var good = gget(GOOD_KEY);
    var goodId = good && good.fp === f && (!good.t || Date.now() - good.t < GOOD_TTL) ? modelId(good.id) : '';

    var known = [], seen = {};
    (found || []).concat(FALLBACK).forEach(function (raw) {
      var id = modelId(raw);
      if (!id || seen[id] || SKIP.test(id)) return;
      seen[id] = true;
      known.push(id);
    });
    var live = [];
    var seenLive = {};
    (found || []).forEach(function (raw) {
      var id = modelId(raw);
      if (!id || seenLive[id] || SKIP.test(id)) return;
      seenLive[id] = true;
      live.push(id);
    });

    var out = [], used = {};
    function add(id) {
      id = modelId(id);
      if (!id || used[id] || SKIP.test(id)) return false;
      used[id] = true;
      out.push(id);
      return true;
    }

    /* 1) 이전에 성공한 모델 — 같은 키면 가장 믿을 만하다 */
    add(goodId);
    /* 2) 3.x lite — 가장 빠르고 JSON 스키마도 그대로 받는다 (2026-12 실측 0.7~0.9초).
       실제 제공 목록에 있는 lite → 알려진 이름 → 별칭 순서 */
    function is3Lite(id) { return kind(id) === 'lite' && gen(id) >= 300 && !isPreview(id); }
    add(pickModel(live, is3Lite, false) || pickModel(known, is3Lite, false) || 'gemini-3.5-flash-lite');
    /* 3) lite 별칭 — 같은 계열 최신 lite 를 가리킨다 */
    add('gemini-flash-lite-latest');
    /* 4) 3.x flash — 3.8-flash 는 혼잡(503), 3.7-flash 는 40초 넘게 지연이 있어,
       실측으로 1초 안에 답한 3.6-flash 를 먼저 두고 그다음 최신 3.x flash */
    add('gemini-3.6-flash');
    add(pickModel(live, function (id) { return kind(id) === 'flash' && gen(id) >= 300; }, false) ||
        pickModel(known, function (id) { return kind(id) === 'flash' && gen(id) >= 300; }, false));
    /* 5) flash 별칭 — 30초 넘게 걸릴 때가 있어 뒤에 둔다 */
    add('gemini-flash-latest');
    /* 6) 예전 세대 — 2026-12 부로 새 키에는 404. 옛 키에서는 살아 있을 수 있어 맨 뒤에만 둔다 */
    add('gemini-2.5-flash-lite');
    add('gemini-2.0-flash');

    /* 자리가 남으면 무료 한도가 넉넉한 모델 → 그다음 lite·flash 계열로 채운다.
       gemini-4-*, omni, nano-banana 같은 다른 계열은 글 정리에 쓸 수 없다 */
    for (var i = 0; i < known.length && out.length < MAX_TRY; i++) {
      if (isFreeGenerous(known[i]) && kind(known[i]) !== 'pro') add(known[i]);
    }
    for (var j = 0; j < known.length && out.length < MAX_TRY; j++) {
      if (kind(known[j]) === 'lite' || kind(known[j]) === 'flash') add(known[j]);
    }
    return { list: out.slice(0, MAX_TRY), all: out };
  }

  function errText(txt) {
    try { var j = JSON.parse(txt); return (j.error && j.error.message) || ''; } catch (e) { return ''; }
  }
  function modelGone(status, msg) {
    if (status === 404) return true;
    if (status !== 400) return false;
    return /no longer available|not found|not supported|does not exist|unsupported model|is not available|is not supported/i.test(msg || '');
  }
  /* 이 모델이 지금 붐비거나 무료 할당량이 찬 상태(429·5xx) — 다른 모델로 넘어갈 신호 */
  function modelBusy(status, msg) {
    if (status === 429 || status >= 500) return true;
    return /RESOURCE_EXHAUSTED|rate.?limit|quota|too many requests|overloaded|temporarily unavailable|service unavailable|internal error/i.test(msg || '');
  }
  function apiError(status, txt) {
    var msg = errText(txt);
    if (status === 400 && /API key not valid|API_KEY_INVALID|invalid api key/i.test(msg)) return 'API 키가 올바르지 않아요. AI Studio에서 키를 다시 확인해 주세요.';
    if (status === 403) return '이 API 키로는 호출 권한이 없어요. (403) ' + msg;
    if (status === 429) return '오늘 무료 호출 한도를 넘었어요. 잠시 후 다시 시도해 주세요. (429)';
    if (status >= 500) return 'AI 서버가 잠시 혼잡해 응답하지 않아요. 잠시 후 다시 시도해 주세요. (' + status + ')';
    return msg || ('Gemini 오류 (' + status + ')');
  }

  /* ── 429(무료 한도) 와 5xx(서버 혼잡) 구분 (v1.1.14) ────────
     둘은 사용자가 할 일이 다르다.
       · 429 → 오늘 무료 호출 한도를 다 씀 → 내일 다시 / 새 키
       · 5xx → 서버가 잠시 붐빔 → 몇 분 뒤 다시
     그래서 후보를 돌다가 마지막 오류 하나로 덮어쓰지 않고, 원인별로 따로 기억해
     전부 429면 429, 전부 5xx면 5xx, 섞이면 두 원인을 함께 알린다. */
  function quotaBusy(status, msg) {
    if (status === 429) return true;
    return /RESOURCE_EXHAUSTED|rate.?limit|quota|too many requests/i.test(msg || '');
  }
  function busyError(quota, server) {
    if (quota && server) {
      return '오늘 무료 호출 한도를 넘었거나 AI 서버가 잠시 혼잡해 응답하지 않아요. 잠시 후 다시 시도해 주세요. (' +
        quota.status + '·' + server.status + ')';
    }
    if (quota) return '오늘 무료 호출 한도를 넘었어요. 잠시 후 다시 시도해 주세요. (' + quota.status + ')';
    if (server) return 'AI 서버가 잠시 혼잡해 응답하지 않아요. 잠시 후 다시 시도해 주세요. (' + server.status + ')';
    return '';
  }

  /* ── 모델별 호출 + 자동 폴백 (v1.1.6) ────────────────────
     · 404 / 400(modelGone) → 다음 모델
     · 429(무료 한도) / 5xx(서버 혼잡) → 마지막 후보가 아니면 다음 모델
     · timeout(응답 지연) → 다음 모델 (v1.1.6에서 새로 폴백)
     · 오프라인·네트워크 단절 등 비-타임아웃 fetch 예외 → 다른 모델도 소용없으니 즉시 중단
     · 400 invalid key / 403 등 인증·키 오류 → 즉시 중단
     · 모두 실패하면 실제 원인 순서(busy → timeout → gone)로 한국어 안내
     opts: { ms: 모델당 한도, deadline: 전체 마감 시각(Date.now() 기준 ms) } */
  async function tryModels(key, body, models, opts) {
    opts = opts || {};
    /* 키 없는 AI — 본인 키가 없을 때만 프록시로 (모델 폴백은 서버가 한다) */
    if (opts.proxy) return proxyCall(body, opts);
    var perModel = opts.ms || TIMEOUT;
    var deadline = opts.deadline || 0;
    var busy = null, gone = null, timedOut = false;
    var list = models || [];
    var saw5xx = false, only5xx = true;   /* 후보 전부가 5xx(서버 혼잡)로만 막혔는지 (v1.1.13) */
    /* 429(한도)와 5xx(혼잡)를 따로 기억 — 마지막 오류로 덮어쓰지 않는다 (v1.1.14) */
    var quota = null, server = null;
    function noteBusy(status, txt) {
      busy = { status: status, txt: txt };
      if (quotaBusy(status, errText(txt))) quota = busy; else server = busy;
    }
    for (var i = 0; i < list.length; i++) {
      var model = list[i];
      var ms = perModel;
      if (deadline) {
        var left = deadline - Date.now();
        if (left <= 300) { timedOut = true; break; }
        if (left < ms) ms = left;
      }
      var payload = withThinking(body, model);
      var res, txt;
      try {
        var got = await fetchWithTimeout(BASE + '/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key), {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
        }, ms);
        res = got.res;
        txt = got.txt;
      } catch (e) {
        if (e && e.message === 'timeout') {
          /* 응답 지연 — 마지막 후보가 아니면 다음 모델로 넘어간다 */
          timedOut = true;
          only5xx = false;
          continue;
        }
        /* 오프라인·네트워크 단절: 다른 모델을 시도해도 같으므로 바로 알린다 */
        throw new Error(NET_MSG);
      }
      /* 생각 끄기 필드를 모르는 모델 — 필드를 빼고 같은 모델을 한 번 더.
         거절한 모델은 기억해 두어 다음 호출부터는 붙이지 않는다 (v1.1.16) */
      if (!res.ok && payload !== body && thinkingRejected(res.status, errText(txt))) {
        noteNoThink(model);
        var plain = stripThinking(payload);
        if (plain && (!deadline || deadline - Date.now() > 800)) {
          try {
            var got2 = await fetchWithTimeout(BASE + '/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key), {
              method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(plain)
            }, ms);
            res = got2.res;
            txt = got2.txt;
          } catch (e2) {
            if (e2 && e2.message === 'timeout') { timedOut = true; only5xx = false; continue; }
            throw new Error(NET_MSG);
          }
        }
      }
      if (res.ok) {
        gset(GOOD_KEY, { fp: fp(key), id: model, t: Date.now() });
        return { model: model, text: txt };
      }
      var msg = errText(txt);
      if (modelBusy(res.status, msg)) {
        noteBusy(res.status, txt);
        if (res.status >= 500) {
          /* 503 같은 서버 혼잡은 몇 초 안에 풀린다 — 다음 모델로 넘어가기 전에 잠깐 쉰다 (v1.1.13) */
          saw5xx = true;
          if (!deadline || deadline - Date.now() >= 2500) await sleep(500);
        } else {
          only5xx = false;
        }
        continue;
      }
      if (modelGone(res.status, msg)) { gone = { status: res.status, txt: txt }; only5xx = false; continue; }
      /* 그 모델만 요청 형식을 거절한 400("Request contains an invalid argument.") → 다음 모델로.
         예: thinkingConfig·스키마·오디오 조합을 받지 않는 모델 (v1.1.16) */
      if (res.status === 400 && /invalid argument/i.test(msg)) { gone = { status: res.status, txt: txt }; only5xx = false; continue; }
      /* 오디오를 못 읽는 모델(400: audio/inline 미지원) → 다음 모델로 */
      if (opts.audio && res.status === 400 &&
          /audio|inline|media|modality|mime|not supported|unsupported|invalid argument/i.test(msg)) {
        gone = { status: res.status, txt: txt };
        only5xx = false;
        continue;
      }
      throw new Error(apiError(res.status, txt));
    }
    /* 후보가 전부 5xx(503 등)로 막혔고 시간이 남아 있으면, 첫 후보로 한 번만 더.
       503은 같은 모델이 몇 초 뒤에는 받아 주는 경우가 많다 (v1.1.13) */
    if (saw5xx && only5xx && busy && list.length && (!deadline || deadline - Date.now() >= 4500)) {
      await sleep(700);
      var ms2 = perModel;
      if (deadline) {
        var left2 = deadline - Date.now();
        if (left2 > 300 && left2 < ms2) ms2 = left2;
      }
      if (ms2 > 300) {
        try {
          var retry = await fetchWithTimeout(BASE + '/models/' + encodeURIComponent(list[0]) + ':generateContent?key=' + encodeURIComponent(key), {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(withThinking(body, list[0]))
          }, ms2);
          if (retry.res.ok) {
            gset(GOOD_KEY, { fp: fp(key), id: list[0], t: Date.now() });
            return { model: list[0], text: retry.txt };
          }
          if (modelBusy(retry.res.status, errText(retry.txt))) noteBusy(retry.res.status, retry.txt);
        } catch (e3) {
          if (e3 && e3.message === 'timeout') timedOut = true;
          else throw new Error(NET_MSG);
        }
      }
    }
    /* 모두 실패 — 실제 원인에 맞는 안내 (한도/혼잡 → 지연 → 모델 없음).
       전부 429면 한도, 전부 5xx면 혼잡, 섞였으면 두 원인을 함께 (v1.1.14) */
    if (busy) throw new Error(busyError(quota, server) || apiError(busy.status, busy.txt));
    if (timedOut) throw new Error(TIMEOUT_MSG);
    return { gone: true, msg: gone ? errText(gone.txt) : '', tried: list };
  }

  function extractJson(txt) {
    var t = String(txt || '').trim();
    t = t.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
    try { return JSON.parse(t); } catch (e) {}
    var s = t.indexOf('{'), e2 = t.lastIndexOf('}');
    if (s >= 0 && e2 > s) {
      try { return JSON.parse(t.slice(s, e2 + 1)); } catch (e3) {}
    }
    throw new Error('AI 응답을 읽지 못했어요.');
  }

  /* Gemini 응답 봉투에서 실제 답변 텍스트를 꺼내 JSON 으로 */
  function readAnswer(txt) {
    var env = extractJson(txt);
    if (env && env.candidates && env.candidates.length) {
      var c = env.candidates[0] || {};
      var parts = (c.content && c.content.parts) || [];
      var body = parts.map(function (p) { return p && p.text ? p.text : ''; }).join('').trim();
      if (body) return extractJson(body);
      if (c.finishReason === 'SAFETY' || c.finishReason === 'BLOCKED') {
        throw new Error('이 내용은 AI가 정리할 수 없다고 판단했어요. 다른 표현으로 다시 시도해 주세요.');
      }
    }
    if (env && env.promptFeedback && env.promptFeedback.blockReason) {
      throw new Error('이 내용은 AI가 정리할 수 없다고 판단했어요.');
    }
    if (env && (env.title || env.summary)) return env;
    throw new Error('AI 응답 형식이 예상과 달랐어요.');
  }

  /* ── 녹음 파일 → Gemini inlineData (v1.1.10) ───────────────
     Android 의 MediaRecorder 는 보통 audio/webm;codecs=opus 로 녹음합니다.
     Gemini 가 바로 읽는 형식(wav·mp3·aiff·aac·ogg·flac)이 아니면 브라우저에서
     받아 풀어(decodeAudioData) 16kHz 모노 WAV 로 바꿔 보냅니다.
     오디오만 있으면 이 파일로 음성을 직접 받아적습니다. */
  function parseDataURL(data) {
    var s = String(data || '');
    var i = s.indexOf(',');
    if (i < 0) return null;
    var head = s.slice(0, i), b64 = s.slice(i + 1).replace(/\s+/g, '');
    if (!/;base64$/i.test(head) || !b64) return null;
    var mime = head.replace(/^data:/i, '').split(';')[0].toLowerCase();
    return { mime: mime, b64: b64 };
  }

  function bytesToBase64(bytes) {
    var out = '', step = 0x8000;
    for (var i = 0; i < bytes.length; i += step) {
      out += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
    }
    return btoa(out);
  }

  function base64ToBytes(b64) {
    var raw = atob(b64);
    var bytes = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return bytes;
  }

  /* 16비트 모노 PCM → WAV(base64) */
  function wavBase64(samples, rate) {
    var n = samples.length;
    var buf = new ArrayBuffer(44 + n * 2);
    var v = new DataView(buf);
    function str(off, s) { for (var i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); }
    str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE');
    str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    str(36, 'data'); v.setUint32(40, n * 2, true);
    var o = 44;
    for (var i = 0; i < n; i++) {
      var s = samples[i];
      s = s < -1 ? -1 : (s > 1 ? 1 : s);
      v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
    return bytesToBase64(new Uint8Array(buf));
  }

  /* 모노로 내리고 rate 로 다시 샘플링 (단순 보간) — OfflineAudioContext 를 쓰지 않는다.
     v1.1.11: 안드로이드에서 startRendering() 이 영영 끝나지 않는 경우가 있어
     계산만으로 끝나는 방식(선형 보간)으로 바꿨다. 계산량은 짧은 메모에선 무시할 수준. */
  function toMono(buffer, rate) {
    var ch = buffer.numberOfChannels || 1;
    var n = buffer.length;
    var srcRate = buffer.sampleRate || rate;
    var len = Math.max(1, Math.round((buffer.duration || 0) * rate));
    var mono = new Float32Array(len);
    var data = [];
    for (var c = 0; c < ch; c++) data.push(buffer.getChannelData(c));
    var step = srcRate / rate;
    for (var i = 0; i < len; i++) {
      var pos = i * step;
      var i0 = pos | 0;
      if (i0 >= n) i0 = n - 1;
      var i1 = i0 + 1 < n ? i0 + 1 : i0;
      var f = pos - i0;
      var sum = 0;
      for (var k = 0; k < ch; k++) sum += data[k][i0] * (1 - f) + data[k][i1] * f;
      mono[i] = sum / ch;
    }
    return mono;
  }

  /* 변환 결과 진단 — 화면에 보여 주려고 남긴다 */
  var lastConvert = { at: 0, ok: false, ms: 0, mime: '', note: '', sec: 0 };
  function convNote(ok, t0, mime, note, sec) {
    lastConvert = { at: Date.now(), ok: !!ok, ms: Date.now() - t0, mime: mime || '', note: note || '', sec: sec || 0 };
  }

  /* Gemini 가 공식으로 읽는 형식 */
  function nativeAudio(mime) {
    return /^audio\/(wav|x-wav|wave|mpeg|mp3|aiff|aac|ogg|flac)$/.test(String(mime || '').toLowerCase());
  }

  /* 녹음 길이 추정 — 길면 메모리·요청 크기가 커져 기기가 버티지 못한다 */
  function audioSeconds(audio, parsed) {
    var s = Number(audio && audio.duration) || 0;
    if (s > 0) return s;
    var bytes = parsed && parsed.b64 ? Math.floor(parsed.b64.length * 3 / 4) : 0;
    return bytes > 0 ? bytes / 4000 : 0;   /* opus ~32kbps ≈ 4KB/s */
  }

  /* ── 녹음 파일 → inlineData (v1.1.10 / 한도 강화 v1.1.11) ────────
     모든 단계에 시간 한도를 둔다. 변환이 늦거나 실패하면 null 로 끝나고
     부르는 쪽(organize)이 바로 안내한다 — '받아 적는 중…'에서 멈추지 않는다. */
  async function toInlineAudio(audio) {
    var t0 = Date.now();
    if (!audio || !audio.data) { convNote(false, t0, '', 'no-data'); return null; }
    var parsed = parseDataURL(audio.data);
    if (!parsed) { convNote(false, t0, '', 'bad-data-url'); return null; }
    var mime = parsed.mime || String(audio.mime || '').toLowerCase();
    var sec = audioSeconds(audio, parsed);
    if (sec > MAX_SEC) { convNote(false, t0, mime, 'too-long', sec); return null; }
    /* Gemini 가 바로 읽는 형식은 그대로 보낸다 */
    if (nativeAudio(mime) && parsed.b64.length <= MAX_B64) {
      convNote(true, t0, mime, 'native', sec);
      return { inlineData: { mimeType: mime, data: parsed.b64 } };
    }
    var failNote = function (note) {
      /* 변환에 실패하면 webm/mp4 를 그대로 보내지 않는다 — Gemini 가 읽는 형식이 아니라
         요청만 낭비하고 실패 안내도 늦어진다. 바로 null 로 끝나고 화면이 안내한다. */
      convNote(false, t0, mime, note, sec);
      return null;
    };
    var AC = global.AudioContext || global.webkitAudioContext;
    if (!AC) return failNote('no-audiocontext');
    var ctx = null, buffer = null;
    try {
      ctx = new AC();
      try { if (ctx.state === 'suspended' && ctx.resume) ctx.resume(); } catch (e) {}
      var bytes = base64ToBytes(parsed.b64);
      buffer = await withLimit(ctx.decodeAudioData(bytes.buffer.slice(0)), Math.min(DECODE_LIMIT, CONVERT_LIMIT));
    } catch (e) {
      buffer = null;
    }
    if (!buffer) {
      try { ctx && ctx.close(); } catch (e2) {}
      return failNote('decode-failed');
    }
    try {
      var dur = buffer.duration || sec || 0;
      var rate = dur > 180 ? 8000 : 16000;   /* 길면 8kHz — 요청 크기 안으로 */
      var samples = toMono(buffer, rate);
      var wav = wavBase64(samples, rate);
      if (wav.length > MAX_B64) throw new Error('audio-too-big');
      convNote(true, t0, 'audio/wav', 'ok', dur);
      return { inlineData: { mimeType: 'audio/wav', data: wav } };
    } catch (e3) {
      return failNote('wav-failed');
    } finally {
      try { ctx && ctx.close(); } catch (e4) {}
    }
  }

  /* 메모 정리 요청 → {ok, data, model} 또는 throw
     audio: {data: dataURL, mime: string, duration: sec} — 있으면 음성을 직접 받아적는다.
     text 가 비어 있고 audio 가 있으면 오디오만으로 받아쓰기 + 정리. */
  function buildParts(prompt, text, audioPart) {
    var parts = [{ text: prompt + (text ? '\n\n[메모]\n' + text : '') }];
    if (audioPart) parts.push(audioPart);
    return parts;
  }

  /* 진행 상황 알림 — 화면이 멈춘 것처럼 보이지 않게 한다 */
  var onEvent = null;
  function emit(stage, model, extra) {
    try { if (typeof onEvent === 'function') onEvent({ stage: stage, model: model || '', at: Date.now(), extra: extra || {} }); } catch (e) {}
  }

  /* ── 받아적기만 (스키마 없이) — v1.1.11 ─────────────────────
     responseSchema + inlineData 조합을 모델이 거절하거나 JSON 이 아닌 답을
     돌려주는 경우를 위한 2차 경로. 스키마·MIME 지정 없이 "그대로 받아 적기"만
     시키므로 오디오 입력과의 궁합이 가장 좋다. 받아쓴 글만 돌려준다. */
  function envelopeText(txt) {
    var t = String(txt || '').trim();
    try {
      var env = JSON.parse(t);
      if (env && env.candidates && env.candidates.length) {
        var parts = (env.candidates[0].content && env.candidates[0].content.parts) || [];
        return parts.map(function (p) { return p && p.text ? p.text : ''; }).join('').trim();
      }
    } catch (e) {}
    return t;
  }
  async function transcribe(key, part, deadline, useProxy) {
    var body = {
      contents: [{ role: 'user', parts: [
        { text: '첨부한 오디오를 한국어로 그대로 받아 적어 줘. 설명·머리말·따옴표 없이 들린 말만 적고, 끝에 마침표까지 적어. 잘 안 들리는 부분은 …로 표시해.' },
        part
      ] }],
      generationConfig: { temperature: 0, maxOutputTokens: 1024 }
    };
    var c = useProxy ? { list: ['proxy'], all: ['proxy'] } : await candidates(key);
    if (!(deadline - Date.now() > 500)) return '';
    var r = await tryModels(key, body, c.list, { ms: TIMEOUT_TRANSCRIBE, deadline: deadline, audio: true, proxy: !!useProxy });
    if (!r.model) return '';
    var out = envelopeText(r.text).replace(/^["'“”]+|["'“”]+$/g, '').trim();
    if (out.replace(/[^0-9A-Za-z가-힣]/g, '').length < 2) return '';
    return out;
  }

  /* ── 실패 원인 구분 (v1.1.12) ───────────────────────────────
     1차(JSON 정리)가 실패해도 2차(받아적기)로 넘어갈 실패인지 판단한다.
     · 다시 시도해도 같은 결과인 실패(키·권한·오프라인·안전 차단)만 즉시 중단.
     · timeout(응답 지연)·429(한도)·5xx(혼잡)·JSON 형식 실패는 2차 경로로 넘긴다. */
  function fatalAiError(e) {
    var m = String((e && e.message) || '');
    if (!m) return false;
    if (m === NET_MSG) return true;                              /* 오프라인·네트워크 단절 */
    if (/API 키가 올바르지|403|권한이 없어요/.test(m)) return true;  /* 키·권한 */
    if (isProxyMsg(m)) return true;                                  /* 프록시 인증·하루 상한 */
    if (/AI가 정리할 수 없다고 판단/.test(m)) return true;          /* 안전 차단 */
    return false;
  }
  function isTimeoutMsg(m) { return /timeout|지연/.test(String(m || '')); }
  function isBusyMsg(m) {
    return /429|한도를 넘|무료 호출|RESOURCE_EXHAUSTED|호출이 막혔|서버가 잠시/.test(String(m || ''));
  }
  /* 1·2차가 모두 실패했을 때 사용자에게 보여 줄 원인을 고른다 (한도·혼잡 → 지연 순) */
  function pickFatal(e1, e2) {
    if (e1 && isBusyMsg(e1.message)) return e1;
    if (e2 && isBusyMsg(e2.message)) return e2;
    if (e1 && isTimeoutMsg(e1.message)) return e1;
    if (e2) return e2;
    return e1;
  }

  async function organize(key, text, today, audio) {
    var started = Date.now();
    /* 본인 키가 없고 이용권이 있으면 프록시 — 앱이 고른 경로를 그대로 따른다 */
    var useProxy = !key && proxyOn();
    var isAudio = !!(audio && audio.data);
    var budget = isAudio ? BUDGET_ORGANIZE_AUDIO : BUDGET_ORGANIZE;
    var deadline = started + budget;
    var part = null;
    if (isAudio) {
      emit('convert');
      part = await withLimit(toInlineAudio(audio), CONVERT_LIMIT);
      if (!part) {
        var note = lastConvert.note || '';
        if (note === 'too-long') {
          throw new Error('3분이 넘는 녹음은 받아적기가 어려워요. 짧게 나눠 녹음해 주세요.');
        }
        if (!String(text || '').trim()) {
          throw new Error(/decode|data/.test(note)
            ? '이 녹음을 이 기기에서 읽지 못했어요. 다시 한 번 녹음하거나 내용을 직접 적어 주세요.'
            : '녹음 파일을 읽지 못했어요. 내용을 직접 적어 주세요.');
        }
        isAudio = false;   /* 글이 있으면 오디오 없이 정리 */
      }
    }
    var tmpl = (isAudio && (global.HDEngine && global.HDEngine.PROMPT_AUDIO)) ? global.HDEngine.PROMPT_AUDIO
      : (global.HDEngine ? global.HDEngine.PROMPT : '');
    var prompt = String(tmpl || '').replace('{{TODAY}}', today || '');
    var body = {
      contents: [{ role: 'user', parts: buildParts(prompt, String(text || '').trim(), part) }],
      generationConfig: {
        temperature: 0.35,
        maxOutputTokens: 2048,
        responseMimeType: 'application/json',
        responseSchema: global.HDEngine ? global.HDEngine.SCHEMA : undefined
      }
    };
    var c = null, r = null, e1 = null;
    /* 1차: JSON 정리 — 오디오가 있어도 이 경로를 먼저 시도한다.
       실패(시간 초과·혼잡·JSON 형식)해도 여기서 organize()를 빠져나가지 않고
       2차(받아적기)까지 간다 (v1.1.12 — 예전에는 timeout 이 나면 2차를 아예 못 갔다) */
    try {
      c = useProxy ? { list: ['proxy'], all: ['proxy'] } : await candidates(key);
      if (deadline - Date.now() <= 300) throw new Error(TIMEOUT_MSG);
      emit('organize', c.list[0]);
      r = await tryModels(key, body, c.list, { ms: isAudio ? TIMEOUT_AUDIO : TIMEOUT, deadline: deadline, audio: !!part, proxy: useProxy });
      if (!r.model) {
        /* 후보가 전부 사라진 모델이면 목록을 새로 받아 새 모델까지 한 번 더 시도.
           429·5xx·timeout·오디오 미지원은 목록을 새로 받아도 달라지지 않으므로 여기 오지 않는다. */
        var left = deadline - Date.now();
        if (left > DISCOVER_TIMEOUT + 500) {
          await discover(key, true);
          var c2 = await candidates(key);
          var fresh = c2.all.filter(function (id) { return c.list.indexOf(id) === -1; }).slice(0, MAX_TRY);
          if (fresh.length) r = await tryModels(key, body, fresh, { ms: isAudio ? TIMEOUT_AUDIO : TIMEOUT, deadline: deadline, audio: !!part, proxy: useProxy });
        }
      }
      if (r.model) {
        var json = readAnswer(r.text);
        return { data: json, model: r.model };
      }
    } catch (eCatch) {
      e1 = eCatch;
      if (fatalAiError(eCatch)) throw eCatch;   /* 키·권한·오프라인 — 2차도 소용없다 */
      if (!part) throw eCatch;
      emit('organize-json-failed', (r && r.model) || '');
    }
    /* 2차: 받아적기만 (스키마 없이) — 여기서 성공하면 화면이 규칙 정리로 마무리한다 */
    if (part) {
      emit('transcribe');
      var t2 = '', e2 = null;
      try {
        t2 = await transcribe(key, part, Date.now() + BUDGET_TRANSCRIBE, useProxy);
      } catch (eT) {
        e2 = eT;
        if (fatalAiError(eT)) throw eT;
      }
      if (t2) return { data: { transcript: t2 }, model: 'transcribe', transcriptOnly: true };
      /* 두 경로 모두 실패 — 원인(한도·혼잡 / 응답 지연)을 살려 안내한다 */
      var fatal = pickFatal(e1, e2);
      if (fatal) throw fatal;
    }
    if (isAudio) throw new Error('이 녹음은 AI가 읽지 못했어요. 내용을 직접 적어 주세요.');
    throw new Error('이 키로 쓸 수 있는 Gemini 모델을 찾지 못했어요. AI Studio에서 새 키를 만들어 주세요.');
  }

  /* 연결 테스트: 후보 전부를 끝까지 시도해 1개라도 되면 연결됨 */
  async function test(key) {
    var body = {
      contents: [{ role: 'user', parts: [{ text: '연결 확인. "하루담 연결됨"이라고만 답해.' }] }],
      generationConfig: { temperature: 0, maxOutputTokens: 32 }
    };
    /* 키가 없어도 이용권(프록시)이 있으면 그 연결을 확인한다 */
    if (!key) {
      if (!proxyOn()) throw new Error('API 키를 먼저 입력해 주세요.');
      var rp = await proxyCall(body, { ms: TEST_TIMEOUT });
      return { model: rp.model, candidates: 0, viaProxy: true };
    }
    if (key.length < 20) throw new Error('API 키를 먼저 입력해 주세요.');
    var c = await candidates(key);
    if (!c.list.length) throw new Error('모델 목록을 받지 못했어요. 키와 인터넷 연결을 확인해 주세요.');
    var r = await tryModels(key, body, c.list, { ms: TEST_TIMEOUT, deadline: Date.now() + BUDGET_TEST });
    if (!r.model) throw new Error('모델은 보이지만 호출이 막혔어요. 새 API 키를 만들어 주세요.');
    return { model: r.model, candidates: c.all.length };
  }

  global.HDGemini = {
    TIMEOUT: TIMEOUT, TIMEOUT_AUDIO: TIMEOUT_AUDIO, TEST_TIMEOUT: TEST_TIMEOUT, DISCOVER_TIMEOUT: DISCOVER_TIMEOUT,
    BUDGET_ORGANIZE: BUDGET_ORGANIZE, BUDGET_ORGANIZE_AUDIO: BUDGET_ORGANIZE_AUDIO,
    BUDGET_TRANSCRIBE: BUDGET_TRANSCRIBE, TIMEOUT_TRANSCRIBE: TIMEOUT_TRANSCRIBE, CONVERT_LIMIT: CONVERT_LIMIT, MAX_SEC: MAX_SEC,
    organize: organize, test: test, transcribe: transcribe,
    discover: discover, candidates: candidates, extractJson: extractJson, readAnswer: readAnswer,
    tryModels: tryModels, toInlineAudio: toInlineAudio, wavBase64: wavBase64, toMono: toMono,
    lastConvert: function () { return lastConvert; },
    onEvent: function (fn) { onEvent = fn; },
    proxyOn: proxyOn,
    FALLBACK: FALLBACK, MAX_TRY: MAX_TRY
  };
})(typeof window !== 'undefined' ? window : globalThis);
