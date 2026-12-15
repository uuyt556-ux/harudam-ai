/* ============================================================
   하루담 HaruDam — app
   음성메모 · 할 일 · 다이어리(스티커/사진/음성) · 보관함 · 설정
   모든 기록은 이 기기(브라우저)에만 저장됩니다.
   ============================================================ */
(function () {
  'use strict';

  var APP = { name: '하루담', en: 'HaruDam', version: '1.1.16', contact: 'uuyt556@gmail.com' };
  var ST = window.HDStickers;
  var ENG = window.HDEngine;
  var TH = window.HDTheme;

  /* ─────────── 구글 플레이(TWA) 빌드 여부 ───────────
     플레이 정책상 앱 안에서 계좌이체 같은 외부 결제를 팔 수 없습니다.
     ?channel=play 로 열리거나, Digital Goods API(getDigitalGoodsService)가 있는
     플레이 앱 환경이면 '플레이 모드'로 보고 계좌이체·이용권 코드 UI 대신
     Google Play 인앱결제(billing.js)를 씁니다. (웹은 종전과 똑같이 동작)
     · PLAY_PAID_GATE = false 로 두면 예전처럼 플레이 빌드도 전 기능 무료로 돌아갑니다(비상 스위치). */
  var PLAY_PAID_GATE = true;
  var PLAY = (function () {
    var v = '';
    try { v = new URLSearchParams(location.search).get('channel') || ''; } catch (e) { v = ''; }
    if (v === 'play') return true;
    /* 안전망: 주소의 channel 파라미터가 사라져도 플레이 앱 안이면 플레이 모드 유지 */
    return !!(window.getDigitalGoodsService && window.PaymentRequest);
  })();
  var PLAY_FREE = PLAY && !PLAY_PAID_GATE;
  if (PLAY) { try { document.documentElement.classList.add('channel-play'); } catch (e) {} }

  var FREE_LIMIT = 5;
  /* 예전 플레이 빌드(결제 모듈이 없는 v1.0.x)는 결제를 열 수 없으므로 잠그지 않고 그대로 무료로 둡니다.
     → 그런 앱은 "최신 버전으로 업데이트하면 결제할 수 있어요" 안내를 보여 줍니다. 새 빌드(v1.1.10)는 영향 없음. */
  var PLAY_LEGACY_FREE = true;
  function playBillingReady() { return !!(window.HDBilling && window.HDBilling.supported()); }
  var K = {
    state: 'harudam.state.v1',
    pass: 'harudam.pass',
    quota: 'harudam.quota',
    used: 'harudam.usedCodes',
    key: 'harudam.apiKey',
    nick: 'harudam.nickname'
  };
  var PLANS = {
    monthly: { id: 'monthly', name: '월간 이용권', price: 4900, unit: '월', cycle: '한 달 · 자동결제 없음', months: 1, badge: '' },
    annual: { id: 'annual', name: '연간 이용권', price: 39000, unit: '년', cycle: '12개월 · 월 3,250원꼴', months: 12, badge: '가장 인기' },
    lifetime: { id: 'lifetime', name: '평생 이용권', price: 69000, unit: '1회', cycle: '평생 · 추가 결제 없음', months: 0, badge: '한 번이면 끝' }
  };
  var BANK = { bank: '카카오뱅크', account: '3333-06-3329778', holder: '이원철' };
  var VOUCHER = {
    alpha: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
    salt: 'HARUDAM-2026',
    prefix: {
      M: { plan: 'monthly', label: '월간 이용권' },
      Y: { plan: 'annual', label: '연간 이용권' },
      L: { plan: 'lifetime', label: '평생 이용권' },
      F: { plan: 'monthly', label: '무료 체험 이용권(1개월)' }
    }
  };

  /* ─────────── 저장소 ─────────── */
  function get(k, d) {
    try { var raw = localStorage.getItem(k); return raw == null ? d : JSON.parse(raw); }
    catch (e) { return d; }
  }
  function set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function $(s, root) { return (root || document).querySelector(s); }
  function $$(s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function uid() { return 'h' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function todayStr() { return ENG.ymd(new Date()); }
  function nowISO() { return new Date().toISOString(); }
  function pad2(n) { return ('0' + n).slice(-2); }
  function fmtDate(iso) {
    var d = new Date(iso); return d.getFullYear() + '. ' + (d.getMonth() + 1) + '. ' + d.getDate() + '.';
  }
  function fmtDateTime(iso) {
    var d = new Date(iso);
    return fmtDate(iso) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function fmtDuration(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    return pad2(Math.floor(sec / 60)) + ':' + pad2(sec % 60);
  }
  function won(n) { return Number(n || 0).toLocaleString('ko-KR'); }
  function addMonths(date, n) {
    var d = new Date(date.getTime()); var day = d.getDate();
    d.setDate(1); d.setMonth(d.getMonth() + n);
    var last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, last)); return d;
  }
  function daysLeft(iso) {
    if (!iso) return null;
    return Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000));
  }
  function toast(msg, bad, ms) {
    var t = $('#toast'); if (!t) return;
    t.textContent = msg;
    t.classList.toggle('bad', !!bad);
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove('show'); }, ms || (bad ? 4400 : 2400));
  }

  /* ─────────── IndexedDB (사진·음성) ─────────── */
  var DB = { p: null };
  function idb() {
    if (DB.p) return DB.p;
    DB.p = new Promise(function (resolve, reject) {
      if (!window.indexedDB) return reject(new Error('no-idb'));
      var req = indexedDB.open('harudam-media', 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains('media')) db.createObjectStore('media', { keyPath: 'id' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
    return DB.p;
  }
  async function mediaPut(rec) {
    var db = await idb();
    return new Promise(function (resolve, reject) {
      var tx = db.transaction('media', 'readwrite');
      tx.objectStore('media').put(rec);
      tx.oncomplete = function () { resolve(rec.id); };
      tx.onerror = function () { reject(tx.error); };
    });
  }
  async function mediaGet(id) {
    if (!id) return null;
    var db = await idb();
    return new Promise(function (resolve) {
      var tx = db.transaction('media', 'readonly');
      var rq = tx.objectStore('media').get(id);
      rq.onsuccess = function () { resolve(rq.result || null); };
      rq.onerror = function () { resolve(null); };
    });
  }
  async function mediaDel(id) {
    if (!id) return;
    var db = await idb();
    return new Promise(function (resolve) {
      var tx = db.transaction('media', 'readwrite');
      tx.objectStore('media').delete(id);
      tx.oncomplete = function () { resolve(); };
      tx.onerror = function () { resolve(); };
    });
  }
  var mediaCache = {};

  /* ─────────── 상태 ─────────── */
  var state = {
    view: 'record',
    memos: [],
    todos: [],
    diary: [],
    apiKey: get(K.key, '') || '',
    nickname: get(K.nick, '') || '',
    pass: null,
    organize: null,
    lastMemoText: '',
    todoFilter: 'today',
    archiveCat: 'all',
    query: '',
    calMonth: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
    selectedDate: todayStr(),
    diarySeg: 'calendar',
    editing: null,
    decoSel: null,
    editTab: 'summary',
    payPlan: 'monthly',
    paySku: ''
  };

  function loadState() {
    var s = get(K.state, null);
    if (s && typeof s === 'object') {
      state.memos = Array.isArray(s.memos) ? s.memos : [];
      state.todos = Array.isArray(s.todos) ? s.todos : [];
      state.diary = Array.isArray(s.diary) ? s.diary : [];
    }
    state.pass = loadPass();
  }
  function saveState() {
    set(K.state, { memos: state.memos, todos: state.todos, diary: state.diary, savedAt: nowISO() });
  }

  /* ─────────── 이용권 ─────────── */
  function loadPass() {
    var p = get(K.pass, null);
    if (!p || !p.plan || !PLANS[p.plan]) return null;
    if (p.expiresAt && new Date(p.expiresAt).getTime() < Date.now()) { localStorage.removeItem(K.pass); return null; }
    return p;
  }
  function isPremium() { return PLAY_FREE || !!state.pass || (PLAY && PLAY_LEGACY_FREE && !playBillingReady()); }
  /* ── 키 없는 AI (v1.1.15) ────────────────────────────────
     · 내 Gemini 키가 있으면   → 본인 키로 AI 무제한 (무료 회원도)
     · 키가 없고 이용권이 있으면 → 서버 프록시로 AI (키 입력 없이)
     · 둘 다 없으면            → 기본(규칙) 정리 + 선택 안내 시트 */
  function proxyReady() {
    try { return !!(window.HDProxy && window.HDProxy.ready && window.HDProxy.ready()); } catch (e) { return false; }
  }
  function proxyAllowed() { return !!(state.pass && proxyReady()); }
  function vHash(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
  }
  function vCheck(prefix, payload) {
    var h = vHash('HD|' + prefix + '|' + payload + '|' + VOUCHER.salt);
    return VOUCHER.alpha[h % 32] + VOUCHER.alpha[(h >>> 5) % 32];
  }
  function parseVoucher(raw) {
    var code = String(raw || '').toUpperCase().replace(/\s+/g, '');
    var m = code.match(/^HD-([MYLF])-([A-Z0-9]{3})([A-Z0-9]{2})$/);
    if (!m) return { ok: false, msg: '이용권 코드 형식이 아니에요. (예: HD-M-XXXXX)' };
    if (vCheck(m[1], m[2]) !== m[3]) return { ok: false, msg: '코드를 다시 확인해 주세요. 한 글자만 달라도 열리지 않아요.' };
    var meta = VOUCHER.prefix[m[1]];
    return { ok: true, code: code, plan: meta.plan, label: meta.label };
  }
  function activatePass(planId, code, note) {
    var plan = PLANS[planId] || PLANS.monthly;
    var now = new Date();
    var pass = {
      plan: plan.id, code: code || '',
      activatedAt: now.toISOString(),
      expiresAt: plan.months ? addMonths(now, plan.months).toISOString() : null,
      note: note || ''
    };
    state.pass = pass;
    set(K.pass, pass);
    if (code) {
      var used = get(K.used, []) || [];
      if (used.indexOf(code) === -1) used.push(code);
      set(K.used, used.slice(-120));
    }
    syncPassUI();
    return pass;
  }

  /* ─────────── 무료 AI 정리 횟수 ─────────── */
  function quota() {
    var q = get(K.quota, null);
    if (!q || q.date !== todayStr()) q = { date: todayStr(), count: 0 };
    return q;
  }
  function quotaLeft() { return Math.max(0, FREE_LIMIT - quota().count); }
  function useQuota() {
    /* 내 키로 쓰는 AI, 이용권(프록시)으로 쓰는 AI는 무제한 — 횟수를 세지 않는다 (v1.1.15) */
    if (state.apiKey || isPremium()) return;
    var q = quota(); q.count += 1; set(K.quota, q); syncPassUI();
  }
  function syncPassUI() {
    var pill = $('#passPill');
    if (!pill) return;
    if (isPremium() && state.pass) {
      var p = PLANS[state.pass.plan] || PLANS.monthly;
      var d = daysLeft(state.pass.expiresAt);
      pill.classList.add('on');
      pill.textContent = p.name.replace(' 이용권', '') + (d == null ? '' : ' · D-' + d);
      $('#passDesc').textContent = d == null ? '평생 이용' : p.name + ' · ' + d + '일 남음';
    } else if (isPremium()) {
      pill.classList.add('on');
      pill.textContent = '전체 무료';
      $('#passDesc').textContent = '플레이 버전 · 모든 기능 무료';
    } else if (state.apiKey) {
      pill.classList.remove('on');
      pill.textContent = '내 키 · AI 무제한';
      $('#passDesc').textContent = '무료 회원 · 내 Gemini 키로 AI 정리 무제한';
    } else if (PLAY) {
      pill.classList.remove('on');
      pill.textContent = '무료 · 기본 정리';
      $('#passDesc').textContent = '무료 회원 · AI 정리는 무료 체험·이용권이나 내 Gemini 키로 열 수 있어요 · Google Play에서 열 수 있어요';
    } else {
      pill.classList.remove('on');
      pill.textContent = '무료 · 기본 정리';
      $('#passDesc').textContent = '무료 회원 · 기본 정리는 무료, AI 정리는 내 Gemini 키나 이용권으로 열 수 있어요';
    }
    var q = quota();
    var used = Math.min(FREE_LIMIT, q.count);
    $('#quotaFill').style.width = (isPremium() || state.apiKey ? 100 : (used / FREE_LIMIT * 100)) + '%';
    $('#quotaText').textContent = isPremium()
      ? 'AI 정리 무제한 · 다이어리 무제한'
      : (state.apiKey ? 'AI 정리 무제한 (내 키) · 다이어리 무제한'
        : '기본 정리는 무료 · AI 정리와 녹음 받아쓰기는 내 키 또는 이용권으로');
    renderPlans();
    renderDataSummary();
  }
  function renderPlans() {
    var box = $('#planList'); if (!box) return;
    if (PLAY && !PLAY_FREE) { renderPlayPlans(box); return; }
    box.innerHTML = Object.keys(PLANS).map(function (id) {
      var p = PLANS[id];
      return '<button type="button" class="plan ' + (id === 'annual' ? 'pop' : '') + '" data-plan="' + id + '">' +
        '<div><b>' + p.name + '</b>' + (p.badge ? ' <span class="p-badge">' + p.badge + '</span>' : '') +
        '<span class="p-cycle">' + p.cycle + '</span></div>' +
        '<span class="p-price">' + won(p.price) + '원<small> / ' + p.unit + '</small></span></button>';
    }).join('');
  }

  /* 플레이 모드 요금제 — Play Console 상품 3종. 가격은 Play가 주는 현지 가격을 우선 표시합니다 */
  function renderPlayPlans(box) {
    if (!window.HDBilling) { box.innerHTML = ''; return; }
    var B = window.HDBilling;
    box.innerHTML = B.ORDER.map(function (sku) {
      var meta = B.SKUS[sku], info = B.info(sku);
      var cur = !!(state.pass && state.pass.sku === sku);
      var trial = info.trialDays > 0 ? '<span class="p-cycle p-trial">' + info.trialDays + '일 무료 체험 후 ' + info.priceText + ' / ' + meta.unit + '</span>' : '';
      return '<button type="button" class="plan' + (sku === 'harudam_pass_yearly' ? ' pop' : '') + '" data-sku="' + sku + '">' +
        '<div><b>' + esc(meta.name) + '</b>' + (cur ? ' <span class="p-badge">이용 중</span>' : '') +
        (trial ? trial : '<span class="p-cycle">' + esc(meta.cycle) + '</span>') +
        '</div>' +
        '<span class="p-price">' + info.priceText + '<small> / ' + meta.unit + '</small></span></button>';
    }).join('');
  }

  /* ─────────── 라우팅 ─────────── */
  function go(view, opts) {
    if (!view) view = 'record';
    if (['record', 'todo', 'diary', 'archive', 'settings'].indexOf(view) === -1) view = 'record';
    state.view = view;
    $$('.view').forEach(function (v) { v.classList.toggle('on', v.id === 'view-' + view); });
    $$('.tab').forEach(function (t) { t.classList.toggle('on', t.getAttribute('data-go') === view); });
    /* 주소의 쿼리(?channel=play 등)를 지우지 않고 해시만 바꿉니다 — 지우면 플레이 모드가 풀립니다 */
    try {
      if (location.hash !== '#' + view) history.replaceState(null, '', location.pathname + location.search + '#' + view);
    } catch (e) {}
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (view === 'todo') renderTodos();
    if (view === 'diary') renderDiary();
    if (view === 'archive') renderArchive();
    if (view === 'settings') renderSettings();
    if (opts && opts.memo) openMemo(opts.memo);
  }

  /* ─────────── 녹음 ─────────── */
  var rec = {
    active: false, kind: 'memo', mr: null, chunks: [], stream: null,
    startedAt: 0, timer: null, sr: null, listening: false,
    baseText: '', finalText: '', audio: null, duration: 0, stopping: false
  };

  function pickMime() {
    var list = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/mpeg'];
    if (!window.MediaRecorder) return '';
    for (var i = 0; i < list.length; i++) {
      try { if (MediaRecorder.isTypeSupported(list[i])) return list[i]; } catch (e) {}
    }
    return '';
  }

  function startRecognition() {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      $('#recHint').textContent = '이 브라우저는 실시간 받아쓰기가 안 돼요. 녹음 후 ✨ AI 정리를 누르면 녹음 파일을 받아 적어요.';
      return;
    }
    try {
      var sr = new SR();
      sr.lang = 'ko-KR';
      sr.continuous = true;
      sr.interimResults = true;
      sr.maxAlternatives = 1;
      rec.baseText = ($('#memoText').value || '').trim();
      rec.finalText = '';
      sr.onstart = function () { rec.listening = true; };
      sr.onresult = function (ev) {
        var interim = '';
        for (var i = ev.resultIndex; i < ev.results.length; i++) {
          var r = ev.results[i];
          if (r.isFinal) rec.finalText += r[0].transcript + ' ';
          else interim += r[0].transcript;
        }
        var txt = (rec.baseText ? rec.baseText + ' ' : '') + rec.finalText;
        $('#memoText').value = txt.replace(/\s+/g, ' ').trim();
        updateMemoCount();
        var ln = $('#liveNote');
        if (interim) { ln.classList.remove('hidden'); ln.innerHTML = '<i></i> ' + esc(interim); }
        else ln.classList.add('hidden');
      };
      sr.onerror = function (ev) {
        rec.listening = false;
        var err = (ev && ev.error) || '';
        if (err === 'not-allowed' || err === 'service-not-allowed') {
          $('#recHint').textContent = '마이크·음성 인식 권한이 필요해요. 녹음 후 ✨ AI 정리로도 받아 적을 수 있어요.';
        } else if (err === 'network') {
          $('#recHint').textContent = '받아쓰기는 인터넷이 필요해요. 녹음은 계속되고 있고, ✨ AI 정리로도 받아 적을 수 있어요.';
        } else if (err === 'audio-capture' || err === 'aborted' || err === 'no-speech') {
          /* 안드로이드에서 녹음(MediaRecorder)과 실시간 받아쓰기가 마이크를 같이 쓰면 자주 나는 오류.
             녹음은 계속되고, 녹음 파일을 AI가 받아적는다. */
          $('#recHint').textContent = '녹음하고 있어요. 받아쓰기는 ✨ AI 정리로 녹음 파일에서 해 드려요.';
        }
      };
      sr.onend = function () {
        rec.listening = false;
        if (rec.active && rec.kind === 'memo') {
          try { sr.start(); } catch (e) {}
        }
      };
      rec.sr = sr;
      sr.start();
    } catch (e) { rec.sr = null; }
  }
  function stopRecognition() {
    if (rec.sr) {
      try { rec.sr.onend = null; rec.sr.stop(); } catch (e) {}
      rec.sr = null;
    }
    rec.listening = false;
    var ln = $('#liveNote'); if (ln) ln.classList.add('hidden');
  }

  async function startRecording(kind) {
    if (rec.active) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      toast('이 브라우저에서는 녹음을 쓸 수 없어요. 텍스트로 입력해 주세요.', true);
      return;
    }
    var stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      toast('마이크 권한을 허용해 주세요.', true);
      return;
    }
    var mime = pickMime();
    var mr;
    try {
      mr = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    } catch (e) {
      try { mr = new MediaRecorder(stream); } catch (e2) { toast('녹음을 시작하지 못했어요.', true); return; }
    }
    rec.active = true;
    rec.kind = kind;
    rec.chunks = [];
    rec.stream = stream;
    rec.mr = mr;
    rec.startedAt = Date.now();
    rec.duration = 0;
    rec.stopping = false;
    mr.ondataavailable = function (ev) { if (ev.data && ev.data.size) rec.chunks.push(ev.data); };
    mr.onstop = async function () {
      var type = mr.mimeType || mime || 'audio/webm';
      var blob = new Blob(rec.chunks, { type: type });
      /* 안드로이드에서 가끔 마지막 조각이 비어 0바이트가 되는 경우가 있다 — 그대로 두면
         'AI 정리'가 이유 없이 실패하므로 바로 알린다 (v1.1.11) */
      if (!blob.size) {
        try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
        rec.active = false; rec.mr = null; rec.stream = null;
        if (kind === 'memo') {
          $('#recState').innerHTML = '<i class="dot"></i> 대기 중';
          $('#recTimer').textContent = '00:00';
          $('#recHint').textContent = '녹음이 저장되지 않았어요 · 다시 녹음해 주세요.';
        }
        toast('녹음이 저장되지 않았어요. 다시 한 번 녹음해 주세요.', true, 6000);
        return;
      }
      rec.audio = { data: await blobToDataURL(blob), mime: type, duration: Math.round((Date.now() - rec.startedAt) / 1000), size: blob.size };
      // stream 정리
      try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
      onRecordingReady(rec.kind, rec.audio);
      rec.active = false; rec.mr = null; rec.stream = null;
    };

    if (kind === 'memo') {
      $('#recState').innerHTML = '<i class="dot"></i> 녹음 중';
      $('#recHint').textContent = '말하는 대로 받아쓰고 있어요';
      $('.rec-card').classList.add('recording');
      $('#recBtn').setAttribute('aria-label', '녹음 정지');
      $('#liveNote').classList.remove('hidden');
      startRecognition();
    } else {
      $('#btnDiaryRec').classList.add('recording');
      $('#btnDiaryRec').textContent = '■ 정지';
      $('#dAudioState').textContent = '녹음 중…';
    }

    rec.timer = setInterval(function () {
      var sec = Math.floor((Date.now() - rec.startedAt) / 1000);
      rec.duration = sec;
      if (kind === 'memo') $('#recTimer').textContent = fmtDuration(sec);
      else $('#dAudioState').textContent = '녹음 중 ' + fmtDuration(sec);
      var limit = kind === 'memo' ? 600 : 180;
      if (sec >= limit) { toast('최대 ' + (limit / 60) + '분까지 녹음돼요.', true); stopRecording(); }
    }, 250);

    mr.start(250);
  }

  function stopRecording() {
    if (!rec.active) return;
    rec.stopping = true;
    try { if (rec.mr && rec.mr.state !== 'inactive') rec.mr.stop(); } catch (e) {}
    clearInterval(rec.timer);
    if (rec.kind === 'memo') {
      stopRecognition();
      $('#recState').innerHTML = '<i class="dot"></i> 대기 중';
      $('#recTimer').textContent = '00:00';
      $('#recHint').textContent = '녹음을 마쳤어요. AI로 정리해 보세요.';
      $('.rec-card').classList.remove('recording');
      $('#recBtn').setAttribute('aria-label', '녹음 시작');
    } else {
      $('#btnDiaryRec').classList.remove('recording');
      $('#btnDiaryRec').textContent = '● 녹음';
      $('#dAudioState').textContent = '음성 일기 첨부됨';
    }
  }

  function onRecordingReady(kind, audio) {
    if (kind === 'memo') {
      var a = $('#recAudio');
      a.src = audio.data;
      a.hidden = false;
      var more = ($('#memoText').value || '').trim() ? '' :
        (state.apiKey ? ' · ✨ AI 정리를 누르면 받아 적어요' : (proxyAllowed() ? ' · ✨ AI 정리를 누르면 받아 적어요(이용권)' : ' · 설정에서 Gemini 키를 넣거나 이용권을 열면 받아 적어요'));
      $('#recHint').textContent = '녹음 완료 · ' + fmtDuration(audio.duration) + more;
    } else {
      var ed = state.editing;
      if (!ed) return;
      ed.audio = { id: null, data: audio.data, mime: audio.mime, duration: audio.duration };
      renderEditorAudio();
    }
  }

  function blobToDataURL(blob) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(fr.result); };
      fr.onerror = function () { reject(fr.error); };
      fr.readAsDataURL(blob);
    });
  }

  function updateMemoCount() {
    var n = ($('#memoText').value || '').length;
    $('#memoCount').textContent = n + '자';
  }

  /* ─────────── AI 정리 ─────────── */
  /* AI 정리가 끝나기를 기다리는 최대 시간 — 이 시간이 지나면 무조건 버튼을 풀고 안내한다.
     (ai.js 안에서도 모델별·전체 한도가 걸려 있지만, 화면이 절대 멈추지 않도록 한 겹 더) */
  var AI_WAIT_TEXT = 30000;
  /* 녹음 받아쓰기: 1차 JSON 정리 22초 + 2차 받아적기 14초 = 최대 36초.
     그보다 짧으면 2차가 돌고 있는데 화면이 먼저 끊어 버린다 (v1.1.12) */
  var AI_WAIT_AUDIO = 42000;
  var ORGANIZING = false;      /* 버튼을 두 번 눌러도 한 번만 돌게 */
  var lastAudioDiag = null;    /* 최근 음성 받아쓰기 진단 — 설정 화면에 보여 준다 */

  function withTimeout(p, ms, msg) {
    return new Promise(function (resolve, reject) {
      var t = setTimeout(function () { reject(new Error(msg || 'timeout')); }, ms);
      Promise.resolve(p).then(function (v) { clearTimeout(t); resolve(v); }, function (e) { clearTimeout(t); reject(e); });
    });
  }

  var diagLoaded = false;
  function diagSave(d) {
    lastAudioDiag = d;
    try { localStorage.setItem('harudam.lastAudioDiag', JSON.stringify(d)); } catch (e) {}
  }
  function diagLoad() {
    if (diagLoaded) return lastAudioDiag;
    diagLoaded = true;
    try { var v = localStorage.getItem('harudam.lastAudioDiag'); if (v) lastAudioDiag = JSON.parse(v); } catch (e) {}
    return lastAudioDiag;
  }
  /* 진단 시각은 기기 시간(로컬)으로 보여 준다 — 저장은 ISO(UTC)지만 그대로 잘라 쓰면
     한국 시간과 9시간 어긋난다 (v1.1.12, 예: 12-11 21:23 → 12-12 06:23) */
  function diagWhen(at) {
    if (!at) return '';
    var d = (at instanceof Date) ? at : new Date(at);
    function p2(n) { return (n < 10 ? '0' : '') + n; }
    if (isNaN(d.getTime())) {
      /* 예전 기록이 이미 'MM-DD HH:MM' 문자열이면 그대로 */
      return String(at).replace('T', ' ').slice(5, 16);
    }
    return p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes());
  }
  function diagText(d) {
    if (!d) return '';
    var t = diagWhen(d.at);
    var sec = '녹음 ' + (d.sec || 0) + '초';
    var conv = '변환 ' + (d.conv === 'ok' ? '정상' : (d.conv || '실패')) + (d.convMs ? '(' + d.convMs + 'ms)' : '');
    var res = d.err ? '실패: ' + d.err : ((d.mode === 'transcribe' ? 'AI 받아쓰기(기본 정리)' : 'AI 정리') +
      ' · ' + (d.model || '') + ' · ' + Math.round((d.totalMs || 0) / 1000) + '초');
    return '최근 음성 받아쓰기(' + t + ') — ' + sec + ' · ' + conv + ' · ' + res;
  }

  async function organizeMemo() {
    if (ORGANIZING) return;
    var ta = $('#memoText');
    var text = (ta.value || '').trim();
    var audio = rec.audio && rec.audio.data ? rec.audio : null;
    if (text.length < 5 && !audio) { toast('정리할 내용을 먼저 말하거나 적어 주세요.', true); return; }

    var btn = $('#btnOrganize');
    ORGANIZING = true;
    btn.disabled = true;
    var baseLabel = (!text && audio) ? '✨ 음성을 받아 적는 중…' : '✨ 정리하는 중…';
    btn.textContent = baseLabel;
    var t0 = Date.now();

    /* 진행 표시 — 몇 초 지났는지 계속 보여 주어 '멈춘 것처럼' 보이지 않게 한다 (v1.1.11) */
    var stage = '';
    var tick = setInterval(function () {
      var sec = Math.round((Date.now() - t0) / 1000);
      var s = (stage === 'transcribe' ? '✨ 받아 적는 중… ' : baseLabel + ' ') + sec + '초';
      if (btn.textContent !== s) btn.textContent = s;
    }, 500);
    var onEv = function (ev) {
      if (!ev) return;
      if (ev.stage === 'transcribe') stage = 'transcribe';
      else if (ev.stage === 'convert' || ev.stage === 'organize') stage = 'slow';
    };
    if (window.HDGemini && window.HDGemini.onEvent) window.HDGemini.onEvent(onEv);

    var result = null, note = '', heard = '', guide = '';
    try {
      /* 내 키가 있으면 본인 키(무제한), 없고 이용권이 있으면 프록시(키 없이) — v1.1.15 */
      var hasKey = !!state.apiKey;
      var viaProxy = !hasKey && proxyAllowed();
      var canAi = hasKey || viaProxy;
      if (canAi) {
        try {
          var r = await withTimeout(
            window.HDGemini.organize(hasKey ? state.apiKey : '', text, todayStr(), audio),
            audio ? AI_WAIT_AUDIO : AI_WAIT_TEXT
          );
          var data = (r && r.data) || {};
          heard = String(data.transcript || '').replace(/\s+/g, ' ').trim();
          /* "…" 처럼 들린 말이 없는 받아쓰기는 빈 것으로 본다 */
          if (heard.replace(/[^0-9A-Za-z가-힣]/g, '').length < 2) heard = '';
          if (heard && !text) { ta.value = heard; updateMemoCount(); }
          var source = text || heard;
          if (!source) {
            /* 오디오는 보냈는데 받아쓴 말이 없음 — '(음성 메모)'로 규칙 정리를 돌리지 않고 안내만 */
            guide = '녹음에서 말을 알아듣지 못했어요. 내용을 직접 적어 주세요.';
          } else if (r && r.transcriptOnly) {
            /* 받아적기만 성공 → 정리는 기기에서 규칙으로 마무리 */
            result = ENG.analyze(source);
            result.mode = 'rule';
            result.model = r.model || '';
            note = 'AI가 녹음을 받아 적었어요. 정리는 기본 정리로 담았어요.';
            useQuota();
          } else {
            result = ENG.normalizeGemini(data, source);
            result.model = r.model;
            useQuota();
          }
          if (audio) {
            var cv = window.HDGemini.lastConvert ? window.HDGemini.lastConvert() : null;
            diagSave({
              at: new Date().toISOString(),
              sec: audio.duration || 0,
              mime: audio.mime || '',
              conv: cv ? (cv.ok ? 'ok' : cv.note) : '',
              convMs: cv ? cv.ms : 0,
              totalMs: Date.now() - t0,
              model: (r && r.model) || '',
              mode: r && r.transcriptOnly ? 'transcribe' : 'organize',
              err: ''
            });
          }
        } catch (e) {
          var msg = String((e && e.message) || '');
          if (audio) {
            var cv2 = window.HDGemini.lastConvert ? window.HDGemini.lastConvert() : null;
            diagSave({
              at: new Date().toISOString(),
              sec: audio.duration || 0,
              mime: audio.mime || '',
              conv: cv2 ? (cv2.ok ? 'ok' : cv2.note) : '',
              convMs: cv2 ? cv2.ms : 0,
              totalMs: Date.now() - t0,
              model: '',
              mode: 'fail',
              err: msg
            });
          }
          if (!text) {
            /* 오디오만 실패 — 원인에 따라 안내를 나눈다 (v1.1.14)
               · 429(무료 호출 한도) → 오늘 한도를 넘었다는 것을 명확히, 새 키 안내
               · 5xx(503 등 서버 혼잡) → 잠시 후 다시 누르면 된다는 안내
               · 둘이 섞여 실패 → 두 원인을 함께 안내 */
            var mFail = String(msg || '');
            var isQuota = /429|RESOURCE_EXHAUSTED|무료 (?:API )?호출 한도|한도를 넘/.test(mFail);
            var isBusy5xx = /\b5\d\d\b|혼잡|overloaded|temporarily unavailable|service unavailable|internal error/i.test(mFail);
            if (/무료 AI 사용 횟수/.test(mFail)) {
              /* 이용권 AI 하루 상한 — 원인을 그대로 알리고 녹음이 남아 있음을 알린다 */
              guide = mFail + ' 녹음은 그대로 저장돼 있어요. 내일 다시 누르거나, 설정에서 내 Gemini API 키를 넣어 주세요.';
            } else if (isQuota && isBusy5xx) {
              guide = '오늘 무료 API 호출 한도를 넘었거나 AI 서버가 잠시 혼잡해요. 잠시 후 다시 눌러 보시고, 계속되면 설정에서 새 키를 넣어 주세요. 녹음은 그대로 저장돼 있고, 메모 칸에서 키보드 마이크로 적으셔도 됩니다.';
            } else if (isQuota) {
              guide = '오늘 무료 API 호출 한도를 넘었어요. 잠시 후 다시 시도하시거나 새 키를 넣어 주세요. 녹음은 그대로 저장돼 있고, 메모 칸에서 키보드 마이크로 적으셔도 됩니다.';
            } else if (isBusy5xx) {
              guide = 'AI 서버가 잠시 혼잡해요. 녹음은 그대로 저장돼 있으니 잠시 후 다시 누르시거나, 메모 칸에서 키보드 마이크로 말씀해 적어 주세요.';
            } else {
              guide = /timeout|지연/.test(msg)
                ? '음성을 받아 적는 데 시간이 너무 걸려 멈췄어요. 다시 시도하거나 내용을 직접 적어 주세요.'
                : '음성을 받아적지 못했어요. ' + (msg || '') + ' 내용을 직접 적거나 잠시 후 다시 시도해 주세요.';
            }
          } else {
            result = ENG.analyze(text);
            result.mode = 'rule';
            note = /timeout/.test(msg)
              ? msg + ' 기본 정리로 대신했어요.'
              : 'AI 연결이 원활하지 않아 기본 정리로 대신했어요. (' + msg + ')';
          }
        }
      } else if (text) {
        result = ENG.analyze(text);
        result.mode = 'rule';
        note = '기본 정리로 담았어요. 키 없이 AI로 정리하려면 아래 선택지에서 골라 주세요.';
        openAiChoice();
      } else {
        /* 키도 이용권도 없음 → 선택 안내 시트를 띄우고 녹음은 그대로 둔다 */
        openAiChoice();
        guide = '녹음은 그대로 있어요. 무료 체험·이용권으로 키 없이 AI 받아쓰기를 열거나, 설정에서 내 Gemini 키를 넣어 보세요.';
      }

      if (!result) {
        toast(guide || '정리할 내용이 없어요. 내용을 먼저 적어 주세요.', true, 7000);
        if (!text) $('#recHint').textContent = '녹음은 그대로 있어요. 다시 ✨ AI 정리를 누르거나 내용을 직접 적어 저장해도 돼요.';
        return;
      }

      var finalText = text || heard;
      result.text = finalText;
      result.note = note;
      result.createdAt = nowISO();
      result.todos.forEach(function (t) { t.added = false; });
      var added = addTodosFromResult(result);
      state.organize = result;
      renderResult(result, added);
      var didHear = !!heard && !text;
      toast(result.mode === 'gemini'
        ? (didHear ? '녹음을 받아 적고 정리했어요 ✨' : 'AI가 정리했어요 ✨') + ' 할 일 ' + added + '개를 담았어요'
        : (note && /받아 적었|받아적었/.test(note) ? '녹음을 받아 적었어요 ✨' : '기본 정리 완료 · 할 일 ' + added + '개를 담았어요'));
    } finally {
      clearInterval(tick);
      ORGANIZING = false;
      btn.disabled = false;
      btn.textContent = '✨ AI 정리하기';
    }
  }

  function addTodosFromResult(result) {
    var added = 0;
    (result.todos || []).forEach(function (t) {
      var key = String(t.text || '').replace(/\s/g, '');
      if (!key) return;
      var dup = state.todos.some(function (x) { return !x.done && String(x.text).replace(/\s/g, '') === key; });
      if (dup) { t.added = true; return; }
      state.todos.unshift({
        id: uid(), text: t.text, due: t.due || null, priority: t.priority || 'normal',
        done: false, createdAt: nowISO(), source: 'ai'
      });
      t.added = true;
      added++;
    });
    if (added) { saveState(); renderTodos(); renderBadge(); }
    return added;
  }

  function renderResult(result, added) {
    var box = $('#organizeResult');
    var cat = ENG.catMeta(result.category);
    var label = result.mode === 'gemini'
      ? 'AI 정리 · ' + esc((result.model || 'Gemini').replace('gemini-', ''))
      : '기본 정리' + (navigator.onLine === false ? ' · 오프라인' : '');
    var tabs = [
      ['summary', '요약'],
      ['minutes', '회의록'],
      ['blog', '블로그 초안']
    ];
    box.classList.remove('hidden');
    box.innerHTML = '<div class="res-card">' +
      '<div class="res-top"><span class="res-badge ' + (result.mode === 'gemini' ? '' : 'rule') + '">' + label + '</span>' +
      '<span class="fine" style="margin:0">' + result.wordCount + '단어 · ' + result.sentenceCount + '문장</span></div>' +
      '<h3 class="res-title">' + esc(result.title) + '</h3>' +
      '<div class="res-tags"><span class="res-tag">' + cat.emoji + ' ' + esc(cat.name) + '</span>' +
      (result.tags || []).map(function (t) { return '<span class="res-tag">#' + esc(t) + '</span>'; }).join('') + '</div>' +
      (result.note ? '<p class="fine">' + esc(result.note) + '</p>' : '') +
      '<div class="res-tabs" id="resTabs">' + tabs.map(function (t, i) {
        return '<button type="button" data-rtab="' + t[0] + '" class="' + (i === 0 ? 'on' : '') + '">' + t[1] + '</button>';
      }).join('') + '</div>' +
      '<div class="res-body" id="resBody"></div>' +
      (result.todos && result.todos.length
        ? '<div class="res-todos"><h4>✅ 할 일로 담았어요 <span class="fine">(눌러서 빼기)</span></h4>' +
          result.todos.map(function (t, i) {
            return '<div class="res-todo ' + (t.added ? 'added' : '') + '" data-rtodo="' + i + '">' +
              '<span class="check">' + (t.added ? '✓' : '') + '</span>' +
              '<span>' + esc(t.text) + '</span>' +
              '<small>' + (t.due ? dueLabel(t.due) : '') + (t.priority === 'urgent' ? ' · 긴급' : (t.priority === 'relaxed' ? ' · 여유' : '')) + '</small></div>';
          }).join('') + '</div>'
        : '') +
      '<div class="res-actions">' +
      '<button type="button" class="btn soft" id="resCopy">📋 복사</button>' +
      '<button type="button" class="btn primary" id="resSave">메모로 저장</button>' +
      '</div>' +
      '<div class="res-meta"><span>' + fmtDateTime(result.createdAt) + '</span></div>' +
      '</div>';

    var showTab = function (id) {
      $$('#resTabs button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-rtab') === id); });
      var body = $('#resBody');
      if (id === 'summary') {
        body.innerHTML = esc(result.summary) +
          (result.points && result.points.length
            ? '<ul class="res-points">' + result.points.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ul>'
            : '');
      } else if (id === 'minutes') body.textContent = result.minutes || '';
      else body.textContent = result.blog || '';
      state.editTab = id;
    };
    showTab('summary');

    $$('#resTabs button').forEach(function (b) {
      b.onclick = function () { showTab(b.getAttribute('data-rtab')); };
    });
    $$('[data-rtodo]').forEach(function (el) {
      el.onclick = function () {
        var t = result.todos[Number(el.getAttribute('data-rtodo'))];
        if (!t) return;
        if (t.added) {
          var idx = state.todos.findIndex(function (x) { return !x.done && x.text === t.text; });
          if (idx >= 0) { state.todos.splice(idx, 1); saveState(); renderTodos(); }
          t.added = false;
        } else {
          var one = addTodosFromResult({ todos: [t] });
          if (!one) { toast('이미 같은 할 일이 있어요.'); return; }
        }
        el.classList.toggle('added', !!t.added);
        el.querySelector('.check').textContent = t.added ? '✓' : '';
      };
    });
    $('#resCopy').onclick = function () {
      var body = state.editTab === 'minutes' ? result.minutes : (state.editTab === 'blog' ? result.blog : result.summary);
      copyText(result.title + '\n\n' + body);
    };
    $('#resSave').onclick = function () { saveMemoFromResult(result); };
  }

  function dueLabel(due) {
    if (!due) return '';
    var d = ENG.dday(due);
    if (d === 0) return '오늘';
    if (d === 1) return '내일';
    if (d === -1) return '어제';
    if (d < 0) return Math.abs(d) + '일 지남';
    if (d <= 7) return d + '일 후';
    return due.slice(5).replace('-', '/');
  }

  function copyText(txt) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(function () { toast('복사했어요'); }, function () { toast('복사하지 못했어요', true); });
    } else {
      var ta = document.createElement('textarea');
      ta.value = txt; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); toast('복사했어요'); } catch (e) { toast('복사하지 못했어요', true); }
      document.body.removeChild(ta);
    }
  }

  /* ─────────── 메모 저장/목록 ─────────── */
  function saveMemoFromResult(result) {
    var memo = {
      id: uid(),
      createdAt: result.createdAt || nowISO(),
      text: result.text,
      title: result.title,
      summary: result.summary,
      category: result.category,
      tags: result.tags || [],
      points: result.points || [],
      todos: (result.todos || []).map(function (t) { return { text: t.text, due: t.due, priority: t.priority }; }),
      minutes: result.minutes,
      blog: result.blog,
      mode: result.mode,
      model: result.model || '',
      audioId: null,
      audioDuration: 0
    };
    if (rec.audio) {
      var mid = uid();
      mediaPut({ id: mid, type: 'audio', mime: rec.audio.mime, data: rec.audio.data, createdAt: nowISO(), size: rec.audio.size || 0 })
        .then(function () { memo.audioId = mid; saveState(); renderMemos(); })
        .catch(function () {});
      memo.audioDuration = rec.audio.duration;
    }
    state.memos.unshift(memo);
    saveState();
    renderMemos();
    toast('메모를 저장했어요');
    return memo;
  }

  function savePlainMemo() {
    var text = ($('#memoText').value || '').trim();
    if (!text && !rec.audio) { toast('저장할 내용이 없어요.', true); return; }
    var quick = text ? ENG.analyze(text) : null;
    var memo = {
      id: uid(), createdAt: nowISO(), text: text,
      title: quick ? quick.title : (rec.audio ? '음성 메모' : '메모'),
      summary: quick ? quick.summary : '',
      category: quick ? quick.category : 'daily',
      tags: quick ? quick.tags : [],
      points: [], todos: [],
      minutes: quick ? quick.minutes : '',
      blog: quick ? quick.blog : '',
      mode: 'plain', model: '',
      audioId: null, audioDuration: rec.audio ? rec.audio.duration : 0
    };
    if (rec.audio) {
      var mid = uid();
      mediaPut({ id: mid, type: 'audio', mime: rec.audio.mime, data: rec.audio.data, createdAt: nowISO(), size: rec.audio.size || 0 })
        .then(function () { memo.audioId = mid; saveState(); renderMemos(); })
        .catch(function () {});
    }
    state.memos.unshift(memo);
    saveState();
    clearMemoDraft();
    renderMemos();
    toast('메모를 저장했어요');
  }

  function clearMemoDraft() {
    $('#memoText').value = '';
    $('#organizeResult').classList.add('hidden');
    $('#organizeResult').innerHTML = '';
    $('#recAudio').hidden = true;
    $('#recAudio').removeAttribute('src');
    rec.audio = null;
    rec.duration = 0;
    state.organize = null;
    updateMemoCount();
    $('#recHint').textContent = '버튼을 누르고 편하게 말해 보세요';
    $('#recTimer').textContent = '00:00';
    $('#recState').innerHTML = '<i class="dot"></i> 대기 중';
  }

  function renderMemos() {
    var box = $('#memoList');
    $('#memoTotal').textContent = state.memos.length ? state.memos.length + '개' : '';
    if (!state.memos.length) {
      box.innerHTML = '<div class="empty"><span class="big">🎙️</span>아직 메모가 없어요.<br>첫 목소리를 남겨 보세요.</div>';
      return;
    }
    box.innerHTML = state.memos.slice(0, 12).map(function (m) {
      var cat = ENG.catMeta(m.category);
      return '<button type="button" class="memo-item" data-memo="' + m.id + '">' +
        '<span class="memo-ico">' + cat.emoji + '</span>' +
        '<span class="memo-body"><b>' + esc(m.title || '메모') + '</b>' +
        '<p>' + esc(m.summary || m.text || '') + '</p>' +
        '<span class="memo-meta"><span class="mini">' + cat.name + '</span>' +
        '<span>' + fmtDate(m.createdAt) + '</span>' +
        (m.mode === 'gemini' ? '<span class="au">✨ AI</span>' : '') +
        (m.audioId ? '<span>🎧</span>' : '') +
        '</span></span></button>';
    }).join('');
    $$('[data-memo]').forEach(function (el) {
      el.onclick = function () { openMemo(el.getAttribute('data-memo')); };
    });
  }

  async function openMemo(id) {
    var m = state.memos.filter(function (x) { return x.id === id; })[0];
    if (!m) return;
    var cat = ENG.catMeta(m.category);
    var body = $('#memoSheetBody');
    var audio = m.audioId ? await mediaGet(m.audioId) : null;
    var tabs = [
      ['summary', '요약'], ['minutes', '회의록'], ['blog', '블로그 초안']
    ];
    body.innerHTML = '<div class="res-card" style="box-shadow:none;padding:0;border:0;background:transparent">' +
      '<div class="res-tags"><span class="res-tag">' + cat.emoji + ' ' + cat.name + '</span>' +
      (m.tags || []).map(function (t) { return '<span class="res-tag">#' + esc(t) + '</span>'; }).join('') + '</div>' +
      '<h3 class="res-title">' + esc(m.title) + '</h3>' +
      '<div class="res-meta"><span>' + fmtDateTime(m.createdAt) + '</span>' +
      (m.mode === 'gemini' ? '<span class="au">✨ AI 정리</span>' : '') + '</div>' +
      (audio ? '<audio class="entry-audio" controls preload="metadata" src="' + audio.data + '"></audio>' : '') +
      '<div class="res-tabs" id="mTabs">' + tabs.map(function (t, i) {
        return '<button type="button" data-mtab="' + t[0] + '" class="' + (i === 0 ? 'on' : '') + '">' + t[1] + '</button>';
      }).join('') + '</div><div class="res-body" id="mBody"></div>' +
      '<details style="margin-top:16px"><summary class="fine" style="cursor:pointer">원문 보기</summary>' +
      '<p class="res-body" style="margin-top:8px">' + esc(m.text || '') + '</p></details>' +
      '<div class="res-actions"><button type="button" class="btn soft" id="mCopy">📋 복사</button>' +
      '<button type="button" class="btn primary" id="mTodos">✅ 할 일 다시 담기</button></div>' +
      '</div>';
    var show = function (t) {
      $$('#mTabs button').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-mtab') === t); });
      var bb = $('#mBody');
      if (t === 'summary') {
        bb.innerHTML = esc(m.summary || m.text || '') +
          ((m.points && m.points.length) ? '<ul class="res-points">' + m.points.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ul>' : '');
      } else if (t === 'minutes') bb.textContent = m.minutes || '회의록 초안이 없어요.';
      else bb.textContent = m.blog || '블로그 초안이 없어요.';
    };
    show('summary');
    $$('#mTabs button').forEach(function (b) { b.onclick = function () { show(b.getAttribute('data-mtab')); }; });
    $('#mCopy').onclick = function () { copyText(m.title + '\n\n' + (m.summary || '')); };
    $('#mTodos').onclick = function () {
      if (!(m.todos || []).length) { toast('이 메모에서 뽑은 할 일이 없어요.'); return; }
      var n = 0;
      m.todos.forEach(function (t) {
        var dup = state.todos.some(function (x) { return !x.done && x.text.replace(/\s/g, '') === t.text.replace(/\s/g, ''); });
        if (dup) return;
        state.todos.unshift({ id: uid(), text: t.text, due: t.due, priority: t.priority || 'normal', done: false, createdAt: nowISO(), source: 'ai' });
        n++;
      });
      saveState(); renderTodos(); renderBadge();
      toast(n ? '할 일 ' + n + '개를 담았어요' : '이미 담겨 있어요');
    };
    $('#memoDelete').onclick = function () {
      state.memos = state.memos.filter(function (x) { return x.id !== m.id; });
      saveState(); renderMemos();
      if (m.audioId) mediaDel(m.audioId);
      closeMemo();
      toast('메모를 삭제했어요');
    };
    openSheet('#memoBackdrop', '#memoSheet');
  }
  function closeMemo() { closeSheet('#memoBackdrop', '#memoSheet'); }

  /* ─────────── 할 일 ─────────── */
  function sortTodos(list) {
    var pr = { urgent: 0, normal: 1, relaxed: 2 };
    return list.slice().sort(function (a, b) {
      if (a.done !== b.done) return a.done ? 1 : -1;
      var ad = a.due || '9999-12-31', bd = b.due || '9999-12-31';
      if (ad !== bd) return ad < bd ? -1 : 1;
      if (pr[a.priority] !== pr[b.priority]) return pr[a.priority] - pr[b.priority];
      return (b.createdAt || '') < (a.createdAt || '') ? -1 : 1;
    });
  }
  function todoFiltered() {
    var t = todayStr();
    var list = state.todos.filter(function (x) {
      if (state.todoFilter === 'done') return x.done;
      if (x.done) return false;
      if (state.todoFilter === 'today') return !x.due || x.due <= t;
      if (state.todoFilter === 'upcoming') return !!x.due && x.due > t;
      return true;
    });
    return sortTodos(list);
  }
  function renderTodos() {
    var list = todoFiltered();
    var box = $('#todoList');
    var todayAll = state.todos.filter(function (x) { return !x.done && (!x.due || x.due <= todayStr()); });
    var todayDone = state.todos.filter(function (x) { return x.done && (!x.due || x.due <= todayStr()); });
    var total = todayAll.length + todayDone.length;
    var pct = total ? Math.round(todayDone.length / total * 100) : 0;
    $('#todoProgress').innerHTML = total
      ? '<span>오늘 ' + todayDone.length + '/' + total + ' 완료</span><span class="bar"><i style="width:' + pct + '%"></i></span><span>' + pct + '%</span>'
      : '<span class="fine" style="margin:0">오늘 할 일을 다 비웠어요. 편안한 하루 보내세요 ☕</span>';
    $('#todoSub').textContent = state.todos.filter(function (x) { return !x.done; }).length
      ? '남은 할 일 ' + state.todos.filter(function (x) { return !x.done; }).length + '개'
      : '오늘 할 일을 가볍게 정리해 봐요.';

    if (!list.length) {
      var msg = state.todoFilter === 'done' ? '아직 완료한 할 일이 없어요.'
        : state.todoFilter === 'upcoming' ? '예정된 할 일이 없어요.'
        : '지금 할 일이 없어요. 음성메모에서 자동으로 담아 보세요.';
      box.innerHTML = '<div class="empty"><span class="big">🌿</span>' + msg + '</div>';
      renderBadge();
      return;
    }
    box.innerHTML = list.map(function (t) {
      var d = t.due ? ENG.dday(t.due) : null;
      var dueCls = d == null ? '' : (d < 0 ? 'due-past' : (d === 0 ? 'due-today' : (d <= 2 ? 'due-soon' : '')));
      var prName = t.priority === 'urgent' ? '긴급' : (t.priority === 'relaxed' ? '여유' : '보통');
      return '<div class="todo-item p-' + (t.priority || 'normal') + (t.done ? ' done' : '') + '" data-todo="' + t.id + '">' +
        '<button type="button" class="todo-check" data-check="' + t.id + '" aria-label="완료 토글">' + (t.done ? '✓' : '') + '</button>' +
        '<div class="todo-main"><div class="todo-text">' + esc(t.text) + '</div>' +
        '<div class="todo-tags">' +
        '<span class="tag-mini pr ' + (t.priority || 'normal') + '">' + prName + '</span>' +
        (t.due ? '<span class="tag-mini ' + dueCls + '">' + dueLabel(t.due) + ' · ' + t.due.slice(5).replace('-', '/') + '</span>' : '') +
        (t.source === 'ai' ? '<span class="tag-mini">🎙️ 음성</span>' : '') +
        '</div></div>' +
        '<button type="button" class="todo-del" data-del="' + t.id + '" aria-label="삭제">✕</button>' +
        '</div>';
    }).join('');
    $$('[data-check]').forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-check');
        var t = state.todos.filter(function (x) { return x.id === id; })[0];
        if (!t) return;
        t.done = !t.done; t.doneAt = t.done ? nowISO() : null;
        saveState(); renderTodos(); renderBadge();
        if (t.done) toast('완료! 잘했어요 👏');
      };
    });
    $$('[data-del]').forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-del');
        state.todos = state.todos.filter(function (x) { return x.id !== id; });
        saveState(); renderTodos(); renderBadge();
      };
    });
    renderBadge();
  }
  function renderBadge() {
    var n = state.todos.filter(function (x) { return !x.done && (!x.due || x.due <= todayStr()); }).length;
    var b = $('#tabTodoBadge');
    b.textContent = n > 9 ? '9+' : String(n);
    b.classList.toggle('hidden', n === 0);
  }

  function addTodoFromInput() {
    var input = $('#todoInput');
    var text = (input.value || '').trim();
    if (!text) { input.focus(); return; }
    var due = $('#todoDue').value || null;
    var priority = $('#todoPriority').value || 'normal';
    if (!due) {
      var p = ENG.parseDue(text);
      if (p) { due = p.due; }
    }
    var clean = ENG.toTask(text, due ? { matched: '' } : null);
    state.todos.unshift({
      id: uid(), text: clean || text, due: due, priority: priority,
      done: false, createdAt: nowISO(), source: 'manual'
    });
    input.value = '';
    $('#todoDue').value = '';
    $('#todoPriority').value = 'normal';
    saveState(); renderTodos(); renderBadge();
    toast('할 일을 추가했어요');
  }

  /* ─────────── 다이어리 ─────────── */
  function entriesByDate(date) {
    return state.diary.filter(function (e) { return e.date === date; })
      .sort(function (a, b) { return (b.updatedAt || '').localeCompare(a.updatedAt || ''); });
  }
  function renderDiary() {
    if (state.diarySeg === 'calendar') {
      $('#calendarCard').classList.remove('hidden');
      $('#dayPanel').classList.remove('hidden');
      $('#timeline').classList.add('hidden');
      renderCalendar();
      renderDayPanel();
    } else {
      $('#calendarCard').classList.add('hidden');
      $('#dayPanel').classList.add('hidden');
      $('#timeline').classList.remove('hidden');
      renderTimeline();
    }
    $$('#diarySeg button').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-seg') === state.diarySeg);
    });
  }

  function renderCalendar() {
    var m = state.calMonth;
    var y = m.getFullYear(), mo = m.getMonth();
    $('#calTitle').textContent = y + '년 ' + (mo + 1) + '월';
    var first = new Date(y, mo, 1);
    var offset = (first.getDay() + 6) % 7;
    var start = ENG.addDays(first, -offset);
    var cells = [];
    var today = todayStr();
    for (var i = 0; i < 42; i++) {
      var d = ENG.addDays(start, i);
      var ds = ENG.ymd(d);
      var entries = entriesByDate(ds);
      var out = d.getMonth() !== mo;
      var dow = d.getDay();
      var firstSticker = entries.length && entries[0].stickers && entries[0].stickers.length
        ? ST.MAP[entries[0].stickers[0]] : null;
      var photos = entries.some(function (e) { return e.photoIds && e.photoIds.length; });
      cells.push('<button type="button" class="cal-cell' + (out ? ' out' : '') +
        (ds === today ? ' today' : '') + (ds === state.selectedDate ? ' sel' : '') +
        (dow === 0 ? ' sun' : (dow === 6 ? ' sat' : '')) + '" data-date="' + ds + '">' +
        '<span class="d">' + d.getDate() + '</span>' +
        (firstSticker ? '<span class="stk-mini">' + ST.mini(firstSticker, 22) + '</span>' : '') +
        (entries.length > 1 || (entries.length && !firstSticker) ? '<span class="dots">' +
          entries.slice(0, 3).map(function () { return '<i></i>'; }).join('') +
          (photos ? '<i class="photo"></i>' : '') + '</span>' : '') +
        '</button>');
    }
    $('#calGrid').innerHTML = cells.join('');
    $$('#calGrid [data-date]').forEach(function (b) {
      b.onclick = function () {
        state.selectedDate = b.getAttribute('data-date');
        renderCalendar(); renderDayPanel();
      };
    });
  }

  async function renderDayPanel() {
    var date = state.selectedDate;
    var entries = entriesByDate(date);
    var d = ENG.parseYmd(date);
    var wd = d ? ENG.WD_NAME[d.getDay()] : '';
    var box = $('#dayPanel');
    box.innerHTML = '<div class="day-head"><b>' + (d ? (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + wd + ')' : date) + '</b>' +
      '<span>' + (entries.length ? entries.length + '편' : '기록 없음') + '</span></div>' +
      (entries.length ? '<div class="timeline" id="dayEntries"></div>' : '<div class="empty"><span class="big">📔</span>' +
        (date === todayStr() ? '오늘의 첫 일기를 남겨 보세요.' : '이 날의 기록이 없어요.') +
        '</div>') +
      '<button type="button" class="btn soft wide" id="dayAdd">＋ 이 날 일기 쓰기</button>';
    $('#dayAdd').onclick = function () { openEditor(null, date); };
    if (!entries.length) return;
    var host = $('#dayEntries');
    for (var i = 0; i < entries.length; i++) {
      host.insertAdjacentHTML('beforeend', await entryCardHTML(entries[i]));
    }
    bindEntryCards(host, entries, { kind: 'day', date: date });
  }

  function timelineEntries() {
    return state.diary.slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    });
  }

  async function renderTimeline() {
    var box = $('#timeline');
    var list = timelineEntries();
    if (!list.length) {
      box.innerHTML = '<div class="empty"><span class="big">✨</span>아직 일기가 없어요.<br>스티커와 사진으로 오늘을 꾸며 보세요.</div>';
      return;
    }
    box.innerHTML = '';
    for (var i = 0; i < list.length; i++) {
      box.insertAdjacentHTML('beforeend', await entryCardHTML(list[i]));
    }
    bindEntryCards(box, list, { kind: 'timeline' });
  }

  async function entryCardHTML(e) {
    var d = ENG.parseYmd(e.date) || new Date(e.date);
    var wd = ENG.WD_NAME[d.getDay()];
    var photos = [];
    if (e.photoIds && e.photoIds.length) {
      photos = (await Promise.all(e.photoIds.map(function (id) {
        if (mediaCache[id]) return mediaCache[id];
        return mediaGet(id).then(function (r) { if (r) mediaCache[id] = r; return r; });
      }))).filter(Boolean);
    }
    var audio = null;
    if (e.audioId) {
      audio = mediaCache[e.audioId] || await mediaGet(e.audioId);
      if (audio) mediaCache[e.audioId] = audio;
    }
    var stickers = (e.stickers || []).map(function (id) { return ST.MAP[id]; }).filter(Boolean);
    var theme = TH.theme(e.theme);
    var fnt = TH.font(e.font);
    var deco = TH.decoFrom(e.stickers, e.deco).filter(function (d) { return !!ST.MAP[d.id]; });
    return '<article class="entry-card themed" data-entry="' + e.id + '">' +
      '<div class="entry-paper hd-paper hd-theme-' + theme.id + '" style="font-family:' + esc(fnt.family) + '">' +
      '<div class="entry-top"><span class="entry-date">' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 · ' + wd + '</span>' +
      (e.mood ? '<span class="entry-mood">' + esc(e.mood) + '</span>' : '') + '</div>' +
      (e.title ? '<h3 class="entry-title">' + esc(e.title) + '</h3>' : '') +
      (e.body ? '<p class="entry-body">' + esc(e.body) + '</p>' : '') +
      '<div class="deco-layer">' + TH.decoHTML(deco, 46, ST) + '</div>' +
      '<div class="paper-foot"><span>' + theme.icon + ' ' + esc(theme.name) + '</span><span>' + esc(fnt.name) + '</span></div>' +
      '</div>' +
      (photos.length ? '<div class="entry-photos">' + photos.slice(0, 6).map(function (p, i) {
        return '<img src="' + p.data + '" alt="일기 사진 ' + (i + 1) + '" loading="lazy" data-photo="' + e.id + '" data-pi="' + i + '" tabindex="0" role="button">';
      }).join('') + (photos.length > 6 ? '<div class="photo-more" data-photo="' + e.id + '" data-pi="6" role="button" tabindex="0">+' + (photos.length - 6) + '</div>' : '') + '</div>' : '') +
      (audio ? '<audio class="entry-audio" controls preload="none" src="' + audio.data + '"></audio>' : '') +
      '<div class="entry-foot"><span class="entry-foot-l"><span class="fine" style="margin:0">' + [stickers.length ? '스티커 ' + stickers.length : '', photos.length ? '사진 ' + photos.length : '', audio ? '음성' : ''].filter(Boolean).join(' · ') + '</span>' +
      '<button type="button" class="entry-zoom" data-zoom="' + e.id + '" aria-label="일기 전체화면으로 보기">⤢ 전체화면</button></span>' +
      '<span class="entry-tools"><button type="button" data-edit="' + e.id + '">수정</button><button type="button" data-delentry="' + e.id + '">삭제</button></span></div>' +
      '</article>';
  }

  function bindEntryCards(root, list, context) {
    /* 카드를 누르면 전체화면 보기 (수정·삭제·사진 썸네일은 각자 동작) */
    var ctxList = (Array.isArray(list) && list.length ? list : null);
    $$('.entry-card', root).forEach(function (card) {
      var id = card.getAttribute('data-entry');
      card.onclick = function (ev) {
        if (ev.target && ev.target.closest && ev.target.closest('[data-edit],[data-delentry],[data-photo],[data-zoom]')) return;
        openReader(id, ctxList, context);
      };
    });
    /* ⤢ 전체화면 버튼 (키보드·스크린리더용 실제 버튼) */
    $$('[data-zoom]', root).forEach(function (b) {
      b.onclick = function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        openReader(b.getAttribute('data-zoom'), ctxList, context);
      };
    });
    /* 사진 썸네일 → 크게 보기 */
    $$('[data-photo]', root).forEach(function (el) {
      var open = function () {
        var en = state.diary.filter(function (x) { return x.id === el.getAttribute('data-photo'); })[0];
        if (!en || !en.photoIds || !en.photoIds.length) return;
        var list = en.photoIds.map(function (id, k) {
          var m = mediaCache[id];
          return m ? { data: m.data, alt: '일기 사진 ' + (k + 1) } : null;
        }).filter(Boolean);
        openLightbox(list, Number(el.getAttribute('data-pi')) || 0);
      };
      el.onclick = open;
      el.onkeydown = function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar') { ev.preventDefault(); open(); }
      };
    });
    $$('[data-edit]', root).forEach(function (b) {
      b.onclick = function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        openEditor(b.getAttribute('data-edit'));
      };
    });
    $$('[data-delentry]', root).forEach(function (b) {
      b.onclick = function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        var id = b.getAttribute('data-delentry');
        var e = state.diary.filter(function (x) { return x.id === id; })[0];
        if (!e) return;
        if (!confirm('이 일기를 삭제할까요? 사진과 음성도 함께 지워져요.')) return;
        state.diary = state.diary.filter(function (x) { return x.id !== id; });
        (e.photoIds || []).concat(e.audioId ? [e.audioId] : []).forEach(function (mid) { mediaDel(mid); delete mediaCache[mid]; });
        saveState(); renderDiary();
        toast('일기를 삭제했어요');
      };
    });
  }

  /* ── 일기 편집 시트 ── */
  async function openEditor(entryId, date) {
    var e = entryId ? state.diary.filter(function (x) { return x.id === entryId; })[0] : null;
    var ed = {
      id: e ? e.id : null,
      date: e ? e.date : (date || state.selectedDate || todayStr()),
      mood: e ? (e.mood || '') : '',
      title: e ? (e.title || '') : '',
      body: e ? (e.body || '') : '',
      theme: e ? (TH.MAP[e.theme] ? e.theme : TH.DEFAULT_THEME) : TH.DEFAULT_THEME,
      font: e ? (TH.FMAP[e.font] ? e.font : TH.DEFAULT_FONT) : TH.DEFAULT_FONT,
      stickers: e ? (e.stickers || []).slice() : [],
      deco: TH.decoFrom(e ? e.stickers : [], e ? e.deco : null).filter(function (d) { return !!ST.MAP[d.id]; }),
      photos: [],
      audio: null,
      createdAt: e ? e.createdAt : nowISO()
    };
    if (e && e.photoIds && e.photoIds.length) {
      for (var i = 0; i < e.photoIds.length; i++) {
        var r = mediaCache[e.photoIds[i]] || await mediaGet(e.photoIds[i]);
        if (r) { mediaCache[r.id] = r; ed.photos.push({ id: r.id, data: r.data }); }
      }
    }
    if (e && e.audioId) {
      var a = mediaCache[e.audioId] || await mediaGet(e.audioId);
      if (a) { mediaCache[a.id] = a; ed.audio = { id: a.id, data: a.data, mime: a.mime, duration: a.duration || 0 }; }
    }
    state.editing = ed;
    state.decoSel = null;
    $('#sheetTitle').textContent = e ? '일기 수정' : '오늘의 일기';
    $('#dDate').value = ed.date;
    $('#dTitle').value = ed.title;
    $('#dBody').value = ed.body;
    $$('#moodRow .mood').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-mood') === ed.mood); });
    renderEditorPhotos();
    renderEditorAudio();
    buildThemePicker();
    buildFontPicker();
    applyPaper();
    renderDeco();
    buildStickerPicker();
    openSheet('#sheetBackdrop', '#diarySheet');
  }

  function renderEditorPhotos() {
    var ed = state.editing; if (!ed) return;
    $('#photoStrip').innerHTML = ed.photos.map(function (p, i) {
      return '<div class="photo-thumb"><img src="' + p.data + '" alt="첨부 사진 ' + (i + 1) + '" data-epi="' + i + '" tabindex="0" role="button">' +
        '<button type="button" data-rmphoto="' + i + '" aria-label="사진 삭제">✕</button></div>';
    }).join('');
    $$('#photoStrip [data-rmphoto]').forEach(function (b) {
      b.onclick = function () {
        var i = Number(b.getAttribute('data-rmphoto'));
        ed.photos.splice(i, 1);
        renderEditorPhotos();
      };
    });
    /* 미리보기 사진 클릭 → 크게 보기 (× 버튼은 삭제만) */
    $$('#photoStrip img[data-epi]').forEach(function (img) {
      var open = function () {
        var list = ed.photos.map(function (p, k) { return { data: p.data, alt: '첨부 사진 ' + (k + 1) }; });
        openLightbox(list, Number(img.getAttribute('data-epi')) || 0);
      };
      img.onclick = open;
      img.onkeydown = function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar') { ev.preventDefault(); open(); }
      };
    });
  }

  function renderEditorAudio() {
    var ed = state.editing; if (!ed) return;
    var a = $('#dAudio');
    if (ed.audio) {
      a.src = ed.audio.data; a.hidden = false;
      $('#btnAudioDel').classList.remove('hidden');
      $('#dAudioState').textContent = '첨부됨 · ' + fmtDuration(ed.audio.duration || 0);
    } else {
      a.hidden = true; a.removeAttribute('src');
      $('#btnAudioDel').classList.add('hidden');
      $('#dAudioState').textContent = '최대 3분';
    }
  }

  /* ── 일기장 테마 20종 ── */
  function buildThemePicker() {
    var box = $('#themeStrip'); if (!box) return;
    var ed = state.editing; if (!ed) return;
    box.innerHTML = TH.THEMES.map(function (t) {
      return '<button type="button" class="theme-chip' + (t.id === ed.theme ? ' on' : '') + '" data-theme="' + t.id + '" role="option" aria-selected="' + (t.id === ed.theme) + '" title="' + esc(t.desc) + '">' +
        '<span class="th hd-theme-' + t.id + '"><span class="em">' + t.icon + '</span></span>' +
        '<b>' + esc(t.name) + '</b></button>';
    }).join('');
    $$('#themeStrip [data-theme]').forEach(function (b) {
      b.onclick = function () {
        if (!state.editing) return;
        state.editing.theme = b.getAttribute('data-theme');
        $$('#themeStrip [data-theme]').forEach(function (x) {
          var on = x === b;
          x.classList.toggle('on', on);
          x.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        applyPaper(true);
        if (navigator.vibrate) { try { navigator.vibrate(8); } catch (e) {} }
      };
    });
    var onChip = $('#themeStrip .theme-chip.on');
    if (onChip && onChip.scrollIntoView) { try { onChip.scrollIntoView({ inline: 'center', block: 'nearest' }); } catch (e) {} }
  }

  /* ── 글씨체 20종 ── */
  function buildFontPicker() {
    var box = $('#fontStrip'); if (!box) return;
    var ed = state.editing; if (!ed) return;
    box.innerHTML = TH.FONTS.map(function (f) {
      return '<button type="button" class="font-chip' + (f.id === ed.font ? ' on' : '') + '" data-font="' + f.id + '" role="option" aria-selected="' + (f.id === ed.font) + '">' +
        '<b style="font-family:' + esc(f.family) + '">' + esc(f.name) + '</b><span>' + esc(f.mood) + '</span></button>';
    }).join('');
    $$('#fontStrip [data-font]').forEach(function (b) {
      b.onclick = function () {
        if (!state.editing) return;
        state.editing.font = b.getAttribute('data-font');
        $$('#fontStrip [data-font]').forEach(function (x) {
          var on = x === b;
          x.classList.toggle('on', on);
          x.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        applyPaper(true);
        if (navigator.vibrate) { try { navigator.vibrate(8); } catch (e) {} }
      };
    });
    var onFont = $('#fontStrip .font-chip.on');
    if (onFont && onFont.scrollIntoView) { try { onFont.scrollIntoView({ inline: 'center', block: 'nearest' }); } catch (e) {} }
  }

  /* 테마·글씨체를 일기장 종이에 바로 적용 */
  function applyPaper(flash) {
    var ed = state.editing; if (!ed) return;
    var paper = $('#diaryPaper'); if (!paper) return;
    var t = TH.theme(ed.theme), f = TH.font(ed.font);
    TH.THEMES.forEach(function (x) { paper.classList.remove('hd-theme-' + x.id); });
    paper.classList.add('hd-theme-' + t.id);
    paper.style.fontFamily = f.family;
    $('#themeName').textContent = t.name;
    $('#fontName').textContent = f.name;
    $('#paperThemeTag').textContent = t.icon + ' ' + t.name;
    updatePaperHead();
    if (flash) {
      paper.classList.remove('apply');
      void paper.offsetWidth;
      paper.classList.add('apply');
    }
  }

  function updatePaperHead() {
    var ed = state.editing; if (!ed) return;
    var d = ENG.parseYmd($('#dDate').value || ed.date) || new Date();
    var wd = ENG.WD_NAME[d.getDay()] || '';
    var pd = $('#paperDate');
    if (pd) pd.textContent = d.getFullYear() + '. ' + pad2(d.getMonth() + 1) + '. ' + pad2(d.getDate()) + '. (' + wd + ')';
    var pm = $('#paperMood');
    if (pm) pm.textContent = ed.mood || '';
  }

  /* ── 다꾸 스티커: 일기장 위에 붙이고 끌어 옮기기 ── */
  var drag = null;

  function ensureDeco(ed) {
    if (!ed) return [];
    if (!Array.isArray(ed.deco)) ed.deco = TH.decoFrom(ed.stickers, null);
    ed.deco = ed.deco.filter(function (d) { return d && !!ST.MAP[d.id]; });
    return ed.deco;
  }

  function renderDeco() {
    var ed = state.editing; if (!ed) return;
    var deco = ensureDeco(ed);
    var layer = $('#decoLayer'); if (!layer) return;
    if (state.decoSel != null && !deco[state.decoSel]) state.decoSel = null;
    layer.innerHTML = deco.map(function (d, i) {
      var s = ST.MAP[d.id]; if (!s) return '';
      var size = Math.round(46 * d.s);
      return '<div class="deco-item' + (state.decoSel === i ? ' on' : '') + '" data-deco="' + i + '"' +
        ' style="left:' + d.x + '%;top:' + d.y + '%;transform:translate(-50%,-50%) rotate(' + d.r + 'deg);width:' + size + 'px;height:' + size + 'px"' +
        ' role="button" tabindex="0" aria-label="' + esc(s.label) + ' 스티커">' + ST.svg(s, size) + '</div>';
    }).join('');
    $$('#decoLayer [data-deco]').forEach(function (el) {
      el.addEventListener('pointerdown', onDecoDown);
      el.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); selectDeco(Number(el.getAttribute('data-deco'))); }
      });
    });
    renderPicked();
    updateDecoToolbar();
  }

  function selectDeco(i) {
    state.decoSel = i;
    $$('#decoLayer .deco-item').forEach(function (el) {
      el.classList.toggle('on', Number(el.getAttribute('data-deco')) === i);
    });
    $$('#pickedStickers .picked').forEach(function (el) {
      el.classList.toggle('on', Number(el.getAttribute('data-pick')) === i);
    });
    updateDecoToolbar();
  }

  function onDecoDown(ev) {
    var ed = state.editing; if (!ed) return;
    var el = ev.currentTarget;
    var i = Number(el.getAttribute('data-deco'));
    var d = ed.deco[i]; if (!d) return;
    selectDeco(i);
    var rect = $('#diaryPaper').getBoundingClientRect();
    drag = {
      i: i, el: el, rect: rect,
      sx: ev.clientX, sy: ev.clientY,
      ox: d.x, oy: d.y, pid: ev.pointerId
    };
    el.classList.add('dragging');
    try { el.setPointerCapture(ev.pointerId); } catch (e) {}
    el.addEventListener('pointermove', onDecoMove);
    el.addEventListener('pointerup', onDecoUp);
    el.addEventListener('pointercancel', onDecoUp);
    ev.preventDefault();
  }

  function onDecoMove(ev) {
    if (!drag) return;
    var ed = state.editing; if (!ed) return;
    var d = ed.deco[drag.i]; if (!d) return;
    var nx = drag.ox + (ev.clientX - drag.sx) / Math.max(1, drag.rect.width) * 100;
    var ny = drag.oy + (ev.clientY - drag.sy) / Math.max(1, drag.rect.height) * 100;
    d.x = Math.round(TH.clamp(nx, 3, 97) * 10) / 10;
    d.y = Math.round(TH.clamp(ny, 4, 96) * 10) / 10;
    drag.el.style.left = d.x + '%';
    drag.el.style.top = d.y + '%';
  }

  function onDecoUp(ev) {
    if (!drag) return;
    var el = drag.el;
    el.classList.remove('dragging');
    el.removeEventListener('pointermove', onDecoMove);
    el.removeEventListener('pointerup', onDecoUp);
    el.removeEventListener('pointercancel', onDecoUp);
    try { el.releasePointerCapture(drag.pid); } catch (e) {}
    drag = null;
  }

  function updateDecoToolbar() {
    var ed = state.editing; var tb = $('#decoToolbar');
    if (!tb) return;
    var d = ed && state.decoSel != null ? ed.deco[state.decoSel] : null;
    if (!d) { tb.hidden = true; tb.innerHTML = ''; return; }
    var s = ST.MAP[d.id];
    tb.hidden = false;
    tb.innerHTML = '<b>✨ ' + esc(s ? s.label : '스티커') + '</b>' +
      '<button type="button" data-dact="minus" aria-label="작게">－</button>' +
      '<button type="button" data-dact="plus" aria-label="크게">＋</button>' +
      '<button type="button" data-dact="rotl" aria-label="왼쪽으로 회전">⟲</button>' +
      '<button type="button" data-dact="rotr" aria-label="오른쪽으로 회전">⟳</button>' +
      '<button type="button" class="del" data-dact="del" aria-label="스티커 삭제">🗑</button>' +
      '<button type="button" class="ok" data-dact="done" aria-label="선택 해제">✔</button>';
    $$('#decoToolbar [data-dact]').forEach(function (b) {
      b.onclick = function () { decoAction(b.getAttribute('data-dact')); };
    });
  }

  function decoAction(act) {
    var ed = state.editing; if (!ed || state.decoSel == null) return;
    var d = ed.deco[state.decoSel]; if (!d) return;
    if (act === 'plus') d.s = Math.round(Math.min(2.6, d.s + 0.15) * 100) / 100;
    else if (act === 'minus') d.s = Math.round(Math.max(0.55, d.s - 0.15) * 100) / 100;
    else if (act === 'rotl') d.r = Math.round((d.r - 15) * 10) / 10;
    else if (act === 'rotr') d.r = Math.round((d.r + 15) * 10) / 10;
    else if (act === 'del') ed.deco.splice(state.decoSel, 1), state.decoSel = null;
    else if (act === 'done') state.decoSel = null;
    renderDeco();
  }

  function addStickerToPaper(id) {
    var ed = state.editing; if (!ed) return;
    var deco = ensureDeco(ed);
    if (deco.length >= 14) { toast('스티커는 14개까지 붙일 수 있어요.'); return; }
    var p = TH.SPOTS[deco.length % TH.SPOTS.length];
    var round = Math.floor(deco.length / TH.SPOTS.length);
    deco.push({
      id: id,
      x: TH.clamp(p[0] + round * 6, 4, 96),
      y: TH.clamp(p[1] + round * 4, 4, 96),
      s: 1,
      r: p[2]
    });
    state.decoSel = deco.length - 1;
    renderDeco();
    renderStickerGrid(($('#stickerTabs .on') || {}).getAttribute ? $('#stickerTabs .on').getAttribute('data-stab') : 'mood');
    var paper = $('#diaryPaper');
    var pr = paper ? paper.getBoundingClientRect() : null;
    var seen = pr && pr.bottom > 90 && pr.top < (window.innerHeight - 90);
    if (paper && !seen && paper.scrollIntoView) {
      try { paper.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { paper.scrollIntoView(); }
    }
    if (navigator.vibrate) { try { navigator.vibrate(10); } catch (e) {} }
    toast('일기장에 붙였어요! 끌어서 옮겨 보세요 ✨');
  }

  function renderPicked() {
    var ed = state.editing; if (!ed) return;
    var deco = ensureDeco(ed);
    $('#stickerCount').textContent = deco.length + '개';
    if (!deco.length) {
      $('#pickedStickers').innerHTML = '<span class="fine" style="margin:0">아래에서 스티커를 눌러 꾸며 보세요 ✨</span>';
      return;
    }
    $('#pickedStickers').innerHTML = deco.map(function (d, i) {
      var s = ST.MAP[d.id]; if (!s) return '';
      return '<div class="picked' + (state.decoSel === i ? ' on' : '') + '" data-pick="' + i + '">' + ST.svg(s, 34) +
        '<span class="stk-label">' + esc(s.label) + '</span>' +
        '<span class="picked-x" data-rmstk="' + i + '" role="button" aria-label="스티커 삭제">✕</span></div>';
    }).join('');
    $$('#pickedStickers [data-pick]').forEach(function (el) {
      el.onclick = function () {
        var i = Number(el.getAttribute('data-pick'));
        selectDeco(i);
        var paper = $('#diaryPaper');
        if (paper && paper.scrollIntoView) { try { paper.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) {} }
      };
    });
    $$('#pickedStickers [data-rmstk]').forEach(function (b) {
      b.onclick = function (ev) {
        ev.stopPropagation();
        var i = Number(b.getAttribute('data-rmstk'));
        ed.deco.splice(i, 1);
        if (state.decoSel === i) state.decoSel = null;
        else if (state.decoSel != null && state.decoSel > i) state.decoSel -= 1;
        renderDeco();
      };
    });
  }

  function buildStickerPicker() {
    var tabs = $('#stickerTabs');
    if (!tabs.dataset.ready) {
      tabs.innerHTML = ST.CATS.map(function (c, i) {
        return '<button type="button" data-stab="' + c.id + '" class="' + (i === 0 ? 'on' : '') + '">' + c.emoji + ' ' + c.name + '</button>';
      }).join('');
      tabs.dataset.ready = '1';
      $$('#stickerTabs [data-stab]').forEach(function (b) {
        b.onclick = function () {
          $$('#stickerTabs [data-stab]').forEach(function (x) { x.classList.toggle('on', x === b); });
          renderStickerGrid(b.getAttribute('data-stab'));
        };
      });
    }
    var cur = ($('#stickerTabs .on') || {}).getAttribute ? $('#stickerTabs .on').getAttribute('data-stab') : 'mood';
    renderStickerGrid(cur || 'mood');
  }

  function renderStickerGrid(cat) {
    var ed = state.editing; if (!ed) return;
    var list = ST.byCat(cat);
    var deco = ensureDeco(ed);
    var used = deco.map(function (d) { return d.id; });
    $('#stickerGrid').innerHTML = list.map(function (s) {
      return '<button type="button" class="sticker-cell' + (used.indexOf(s.id) >= 0 ? ' on' : '') + '" data-stk="' + s.id + '">' +
        ST.svg(s, 42) + '<span class="stk-label">' + s.label + '</span></button>';
    }).join('');
    $$('#stickerGrid [data-stk]').forEach(function (b) {
      b.onclick = function () {
        addStickerToPaper(b.getAttribute('data-stk'));
      };
    });
  }

  async function saveEntry() {
    var ed = state.editing; if (!ed) return;
    var body = $('#dBody').value.trim();
    var title = $('#dTitle').value.trim();
    var deco = ensureDeco(ed).map(function (d) {
      return { id: d.id, x: Math.round(d.x * 10) / 10, y: Math.round(d.y * 10) / 10, s: Math.round(d.s * 100) / 100, r: Math.round(d.r * 10) / 10 };
    });
    if (!body && !title && !ed.photos.length && !ed.audio && !deco.length) {
      toast('일기 내용이나 사진·스티커를 하나만 넣어 주세요.', true); return;
    }
    ed.date = $('#dDate').value || ed.date;
    ed.title = title;
    ed.body = body;
    var btn = $('#sheetSave'); btn.disabled = true; btn.textContent = '저장 중…';
    try {
      var photoIds = [];
      for (var i = 0; i < ed.photos.length; i++) {
        var p = ed.photos[i];
        if (p.id) { photoIds.push(p.id); continue; }
        var pid = uid();
        await mediaPut({ id: pid, type: 'photo', data: p.data, createdAt: nowISO(), size: p.data.length });
        mediaCache[pid] = { id: pid, type: 'photo', data: p.data };
        photoIds.push(pid);
      }
      var audioId = null;
      if (ed.audio) {
        if (ed.audio.id) audioId = ed.audio.id;
        else {
          var aid = uid();
          await mediaPut({ id: aid, type: 'audio', mime: ed.audio.mime, data: ed.audio.data, duration: ed.audio.duration, createdAt: nowISO(), size: ed.audio.data.length });
          mediaCache[aid] = { id: aid, type: 'audio', data: ed.audio.data, mime: ed.audio.mime };
          audioId = aid;
        }
      }
      var entry = {
        id: ed.id || uid(),
        date: ed.date,
        mood: ed.mood || '',
        title: ed.title,
        body: ed.body,
        theme: TH.MAP[ed.theme] ? ed.theme : TH.DEFAULT_THEME,
        font: TH.FMAP[ed.font] ? ed.font : TH.DEFAULT_FONT,
        stickers: deco.map(function (d) { return d.id; }),
        deco: deco,
        photoIds: photoIds,
        audioId: audioId,
        createdAt: ed.createdAt || nowISO(),
        updatedAt: nowISO()
      };
      if (ed.id) {
        var old = state.diary.filter(function (x) { return x.id === ed.id; })[0] || null;
        var idx = state.diary.findIndex(function (x) { return x.id === ed.id; });
        if (idx >= 0) state.diary[idx] = entry; else state.diary.unshift(entry);
        /* 수정하면서 뺀 사진·음성은 저장소에서도 정리 */
        if (old) {
          (old.photoIds || []).forEach(function (mid) {
            if (photoIds.indexOf(mid) === -1) { mediaDel(mid); delete mediaCache[mid]; }
          });
          if (old.audioId && old.audioId !== audioId) { mediaDel(old.audioId); delete mediaCache[old.audioId]; }
        }
      } else state.diary.unshift(entry);
      saveState();
      state.selectedDate = entry.date;
      state.calMonth = new Date(Number(entry.date.slice(0, 4)), Number(entry.date.slice(5, 7)) - 1, 1);
      closeEditor();
      renderDiary();
      if (RD.open) await rdAfterSave(entry);
      toast('일기를 저장했어요 ✨');
    } catch (e) {
      toast('저장에 실패했어요: ' + e.message, true);
    } finally {
      btn.disabled = false; btn.textContent = '저장';
    }
  }

  function closeEditor() {
    stopDiaryRecordingIfAny();
    closeSheet('#sheetBackdrop', '#diarySheet');
    state.editing = null;
    state.decoSel = null;
  }
  function stopDiaryRecordingIfAny() {
    if (rec.active && rec.kind === 'diary') stopRecording();
  }

  /* ─────────── 일기 전체화면 보기 (v1.1.2) ───────────
     카드를 누르면 테마 배경이 화면 전체를 채우는 뷰어가 열립니다.
     좌우 스와이프·‹ ›·키보드 ←/→ 로 넘기고, 그 자리에서 일기를 씁니다.
     v1.1.3 — 글자를 누르면 그 자리에서 바로 이어 쓰기(인라인 편집).
     v1.1.4 — 스티커를 눌러 그 자리에서 고치기(옮기기·크기·회전·삭제·바꾸기). */
  var RD = { open: false, list: [], idx: 0, context: null, histPushed: false, expectPop: false, prevOverflow: '', edit: null,
             sel: null, decoDirty: null, decoTimer: null, decoPtrs: {} };

  function rdEntriesFor(ctx) {
    if (ctx && ctx.kind === 'day') return entriesByDate(ctx.date);
    if (ctx && ctx.kind === 'timeline') return timelineEntries();
    return state.diary.slice();
  }

  async function openReader(entryId, list, context) {
    var box = $('#diaryReader');
    if (!box) return;
    var src = (Array.isArray(list) && list.length ? list : state.diary).slice();
    var idx = -1;
    for (var i = 0; i < src.length; i++) { if (src[i] && src[i].id === entryId) { idx = i; break; } }
    if (idx < 0) {
      var only = state.diary.filter(function (x) { return x.id === entryId; })[0];
      if (!only) return;
      src = [only]; idx = 0;
    }
    RD.list = src;
    RD.idx = idx;
    RD.context = context || null;
    if (!RD.open) {
      RD.prevOverflow = document.body.style.overflow;
      RD.open = true;
      document.body.classList.add('reader-open');
      document.body.style.overflow = 'hidden';
    }
    box.hidden = false;
    await rdBuild();
    rdGoTo(idx, true);
    if (!RD.histPushed) {
      try { history.pushState({ harudamReader: 1 }, ''); RD.histPushed = true; } catch (e) {}
    }
  }

  async function rdBuild() {
    var track = $('#readerTrack');
    if (!track) return;
    if (RD.edit) { RD.edit = null; rdEditChrome(false); }
    RD.decoDirty = null;
    if (RD.decoTimer) { clearTimeout(RD.decoTimer); RD.decoTimer = null; }
    RD.decoPtrs = {};
    rdDecoClearSel();
    track.innerHTML = RD.list.map(function (e, i) { return rdSlideHTML(e, i); }).join('');
    track.style.transition = 'none';
    track.style.transform = 'translate3d(0,0,0)';
    rdUpdateChrome();
    for (var k = -1; k <= 1; k++) {
      var j = RD.idx + k;
      if (j >= 0 && j < RD.list.length) rdHydrate(j);
    }
  }

  function rdSlideHTML(e, i) {
    var d = ENG.parseYmd(e.date) || new Date(e.date);
    var wd = ENG.WD_NAME[d.getDay()] || '';
    var theme = TH.theme(e.theme);
    var fnt = TH.font(e.font);
    var hasTitle = !!(e.title && String(e.title).trim());
    var hasBody = !!(e.body && String(e.body).trim());
    return '<section class="reader-slide hd-paper hd-theme-' + theme.id + '" data-ridx="' + i + '" style="font-family:' + esc(fnt.family) + '">' +
      rdDecoHTML(e, i) +
      '<div class="reader-scroll" data-rscroll="' + i + '"><div class="reader-inner">' +
      '<div class="reader-meta"><span class="reader-date">' + d.getFullYear() + '. ' + pad2(d.getMonth() + 1) + '. ' + pad2(d.getDate()) + '. (' + wd + ')</span>' +
      (e.mood ? '<span class="reader-mood">' + esc(e.mood) + '</span>' : '') + '</div>' +
      '<h2 class="reader-title" data-rfield="title" data-ri="' + i + '" data-ph="제목을 눌러 쓰기">' + (hasTitle ? esc(e.title) : '') + '</h2>' +
      '<div class="reader-body" data-rfield="body" data-ri="' + i + '" data-ph="여기를 눌러 이어서 쓰기">' + (hasBody ? esc(e.body) : '') + '</div>' +
      '<div class="reader-media" data-rmedia="' + i + '"></div>' +
      '<div class="reader-foot"><span>' + theme.icon + ' ' + esc(theme.name) + '</span><span>' + esc(fnt.name) + '</span></div>' +
      '</div></div></section>';
  }

  async function rdHydrate(i) {
    var e = RD.list[i];
    if (!e) return;
    var slot = $('.reader-slide[data-ridx="' + i + '"] [data-rmedia="' + i + '"]');
    if (!slot || slot.getAttribute('data-done') === '1' || slot.getAttribute('data-busy') === '1') return;
    slot.setAttribute('data-busy', '1');
    var photos = [];
    if (e.photoIds && e.photoIds.length) {
      photos = (await Promise.all(e.photoIds.map(function (id) {
        if (mediaCache[id]) return mediaCache[id];
        return mediaGet(id).then(function (r) { if (r) mediaCache[id] = r; return r; });
      }))).filter(Boolean);
    }
    var audio = null;
    if (e.audioId) {
      audio = mediaCache[e.audioId] || await mediaGet(e.audioId);
      if (audio) mediaCache[e.audioId] = audio;
    }
    if (!RD.open || RD.list[i] !== e) { slot.removeAttribute('data-busy'); return; }
    var html = '';
    if (photos.length) {
      html += '<div class="reader-photos">' + photos.map(function (p, k) {
        return '<img src="' + p.data + '" alt="일기 사진 ' + (k + 1) + '" data-rphoto="' + i + '" data-rpi="' + k + '" role="button" tabindex="0">';
      }).join('') + '</div>';
    }
    if (audio) html += '<audio class="reader-audio" controls preload="none" src="' + audio.data + '"></audio>';
    slot.innerHTML = html;
    slot.setAttribute('data-done', '1');
    slot.removeAttribute('data-busy');
    $$('.reader-photos img', slot).forEach(function (img) {
      var open = function () {
        var list = photos.map(function (p, k) { return { data: p.data, alt: '일기 사진 ' + (k + 1) }; });
        openLightbox(list, Number(img.getAttribute('data-rpi')) || 0);
      };
      img.onclick = function (ev) { ev.stopPropagation(); open(); };
      img.onkeydown = function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar') { ev.preventDefault(); ev.stopPropagation(); open(); }
      };
    });
  }

  function rdUpdateChrome() {
    var n = RD.list.length;
    var c = $('#readerCount');
    if (c) c.textContent = (RD.idx + 1) + ' / ' + n;
    var p = $('#readerPrev'), nx = $('#readerNext');
    if (p) { p.hidden = n < 2; p.disabled = RD.idx <= 0; }
    if (nx) { nx.hidden = n < 2; nx.disabled = RD.idx >= n - 1; }
  }

  function rdGoTo(i, instant) {
    if (!RD.open) return;
    var n = RD.list.length;
    var t = Math.max(0, Math.min(n - 1, i));
    if (RD.sel && RD.sel.i !== t) rdDecoDeselect(true);
    RD.idx = t;
    var track = $('#readerTrack');
    if (!track) return;
    track.style.transition = instant ? 'none' : '';
    track.style.transform = 'translate3d(' + (-100 * t) + '%,0,0)';
    if (instant) { void track.offsetWidth; track.style.transition = ''; }
    rdUpdateChrome();
    for (var k = -1; k <= 1; k++) {
      var j = t + k;
      if (j >= 0 && j < n) rdHydrate(j);
    }
  }

  function closeReader(fromPop) {
    if (RD.decoDirty) rdDecoFlush();
    rdDecoClearSel();
    RD.decoPtrs = {};
    if (RD.edit) rdCommitEdit();
    if (!RD.open) return;
    RD.open = false;
    var box = $('#diaryReader');
    if (box) box.hidden = true;
    var track = $('#readerTrack');
    if (track) {
      track.style.transition = 'none';
      track.innerHTML = '';
      track.style.transform = 'translate3d(0,0,0)';
    }
    RD.list = []; RD.idx = 0; RD.context = null;
    document.body.classList.remove('reader-open');
    var sheetOpen = !$('#diarySheet').hidden;
    document.body.style.overflow = sheetOpen ? 'hidden' : (RD.prevOverflow || '');
    RD.prevOverflow = '';
    if (!fromPop && RD.histPushed) {
      RD.histPushed = false;
      RD.expectPop = true;
      try { history.back(); } catch (e) { RD.expectPop = false; }
    } else {
      RD.histPushed = false;
    }
  }

  /* 작성 완료 → 전체화면을 방금 저장한 일기로 갱신 */
  async function rdAfterSave(entry) {
    if (!RD.open || !entry) return;
    if (RD.context && RD.context.kind === 'day' && entry.date !== RD.context.date) {
      RD.context = { kind: 'day', date: entry.date };
    }
    var list = rdEntriesFor(RD.context);
    if (!list.length) { closeReader(false); return; }
    var idx = -1;
    for (var i = 0; i < list.length; i++) { if (list[i].id === entry.id) { idx = i; break; } }
    if (idx < 0) idx = 0;
    RD.list = list; RD.idx = idx;
    await rdBuild();
    rdGoTo(idx, true);
  }

  /* 손가락 좌우 스와이프 (세로 스크롤은 그대로) */
  function rdBindSwipe() {
    var stage = $('#readerStage'), track = $('#readerTrack');
    if (!stage || !track) return;
    var s = null;
    stage.addEventListener('touchstart', function (ev) {
      if (RD.edit) { s = null; return; }          /* 편집 중엔 글자 선택·커서가 우선이라 넘김 금지 */
      if (RD.sel) { s = null; return; }           /* 스티커를 고치는 중엔 좌우 넘김 금지 */
      if (ev.target && ev.target.closest && ev.target.closest('.reader-deco .deco-item')) { s = null; return; }
      if (ev.touches.length !== 1) { s = null; return; }
      s = { x: ev.touches[0].clientX, y: ev.touches[0].clientY, dx: 0, dy: 0, lock: false };
    }, { passive: true });
    stage.addEventListener('touchmove', function (ev) {
      if (RD.edit || RD.sel) { s = null; return; }
      if (!s || ev.touches.length !== 1) return;
      var t = ev.touches[0];
      s.dx = t.clientX - s.x;
      s.dy = t.clientY - s.y;
      if (!s.lock && Math.abs(s.dx) > 12 && Math.abs(s.dx) > Math.abs(s.dy) * 1.1) s.lock = true;
      if (s.lock) {
        track.style.transition = 'none';
        track.style.transform = 'translate3d(calc(' + (-100 * RD.idx) + '% + ' + Math.round(s.dx) + 'px),0,0)';
      }
    }, { passive: true });
    var end = function () {
      if (!s) return;
      var dx = s.dx, dy = s.dy, lock = s.lock;
      s = null;
      track.style.transition = '';
      if (lock && Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        rdGoTo(RD.idx + (dx < 0 ? 1 : -1));
      } else {
        rdGoTo(RD.idx);
      }
    };
    stage.addEventListener('touchend', end, { passive: true });
    stage.addEventListener('touchcancel', end, { passive: true });
  }

  /* ─────────── 글자를 눌러 그 자리에서 이어 쓰기 (v1.1.3) ───────────
     제목/본문을 contenteditable(plaintext-only)로 바꾸고 테마 서체·색·줄간격은 그대로 둡니다.
     포커스가 빠지면 자동 저장하고, 스와이프·키보드 넘김은 편집이 끝날 때까지 막습니다. */
  function rdFieldEl(i, field) {
    var sl = $('.reader-slide[data-ridx="' + i + '"]');
    return sl ? $('[data-rfield="' + field + '"]', sl) : null;
  }

  function rdEditChrome(on) {
    document.body.classList.toggle('rd-typing', !!on);
    var w = $('#readerWrite'), done = $('#readerDone');
    if (w) w.hidden = !!on;
    if (done) done.hidden = !on;
    var p = $('#readerPrev'), nx = $('#readerNext');
    if (on) {
      if (p) p.hidden = true;
      if (nx) nx.hidden = true;
    } else {
      rdUpdateChrome();
    }
  }

  function rdPlaceCaret(el, x, y) {
    try {
      var sel = window.getSelection();
      var r = null;
      if (typeof x === 'number' && typeof y === 'number') {
        if (document.caretRangeFromPoint) r = document.caretRangeFromPoint(x, y);
        else if (document.caretPositionFromPoint) {
          var cp = document.caretPositionFromPoint(x, y);
          if (cp) { r = document.createRange(); r.setStart(cp.offsetNode, cp.offset); r.collapse(true); }
        }
      }
      if (r && el.contains(r.startContainer)) { sel.removeAllRanges(); sel.addRange(r); return; }
      r = document.createRange(); r.selectNodeContents(el); r.collapse(false);
      sel.removeAllRanges(); sel.addRange(r);
    } catch (e) {}
  }

  function rdStartEdit(i, field, pt) {
    var entry = RD.list[i];
    if (!entry || !RD.open) return;
    var el = rdFieldEl(i, field);
    if (!el) return;
    if (RD.edit && RD.edit.el === el) return;      /* 이미 그 칸을 쓰는 중 */
    if (RD.edit) rdCommitEdit();                    /* 다른 칸에서 옮겨올 때 먼저 저장 */
    var raw = field === 'title' ? (entry.title || '') : (entry.body || '');
    el.textContent = raw;                           /* 안내 문구를 걷어내고 순수 글자만 */
    if (el.getAttribute('contenteditable') !== 'plaintext-only') el.setAttribute('contenteditable', 'plaintext-only');
    if (!('contentEditable' in el) || el.contentEditable === 'inherit' || el.contentEditable === 'false') el.setAttribute('contenteditable', 'true');
    el.classList.add('rd-editing');
    el.setAttribute('role', 'textbox');
    el.setAttribute('aria-label', field === 'title' ? '일기 제목 이어 쓰기' : '일기 본문 이어 쓰기');
    el.onpaste = function (ev) {
      try {
        ev.preventDefault();
        var t = ((ev.clipboardData || window.clipboardData).getData('text/plain') || '').replace(/\r\n?/g, '\n');
        document.execCommand('insertText', false, t);
      } catch (e) {}
    };
    el.onkeydown = function (ev) {
      if (field === 'title' && (ev.key === 'Enter' || ev.keyCode === 13)) { ev.preventDefault(); return; }
    };
    RD.edit = { i: i, field: field, el: el, id: entry.id };
    el._rdBlur = function () {
      setTimeout(function () { if (RD.edit && RD.edit.el === el) rdCommitEdit(); }, 0);
    };
    el.addEventListener('blur', el._rdBlur);
    rdEditChrome(true);
    try { el.focus({ preventScroll: true }); } catch (e2) { try { el.focus(); } catch (e3) {} }
    rdPlaceCaret(el, pt && pt.x, pt && pt.y);
    setTimeout(function () {
      if (RD.edit && RD.edit.el === el) {
        try { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e4) {}
      }
    }, 90);
  }

  /* 편집을 끝내고 바뀐 글자만 저장 — 빈 값·변경 없음이면 원래대로 */
  function rdCommitEdit() {
    var ed = RD.edit;
    if (!ed) return false;
    RD.edit = null;
    var el = ed.el, i = ed.i, field = ed.field;
    var entry = RD.list[i];
    if (el) {
      try { el.removeEventListener('blur', el._rdBlur); } catch (e) {}
      el.removeAttribute('contenteditable');
      el.classList.remove('rd-editing');
      el.removeAttribute('role');
      el.removeAttribute('aria-label');
      el.onpaste = null;
      el.onkeydown = null;
    }
    rdEditChrome(false);
    if (!entry || !el) return false;
    var before = field === 'title' ? (entry.title || '') : (entry.body || '');
    var val = (el.innerText != null ? el.innerText : el.textContent) || '';
    val = val.replace(/\u00a0/g, ' ').replace(/\r\n?/g, '\n');
    if (field === 'title') val = val.replace(/\n+/g, ' ').trim();
    else val = val.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (!val) {                                     /* 빈 제목·본문은 저장하지 않고 원래 값 유지 */
      el.textContent = before;
      toast('내용이 비어 있어 원래대로 두었어요', true, 1800);
      return false;
    }
    if (val === before.trim()) { el.textContent = before; return false; }   /* 바뀐 게 없으면 토스트도 없음 */
    entry[field] = val;
    entry.updatedAt = nowISO();
    saveState();
    el.textContent = val;
    try { renderDiary(); } catch (e5) {}
    toast('저장했어요 ✨');
    return true;
  }

  /* 뷰어에서 글자 칸을 누르면 그 자리에서 편집 */
  function rdBindInlineEdit() {
    var track = $('#readerTrack');
    if (!track || track.getAttribute('data-rdedit') === '1') return;
    track.setAttribute('data-rdedit', '1');
    track.addEventListener('click', function (ev) {
      if (!RD.open || lbIsOpen()) return;
      var f = ev.target && ev.target.closest ? ev.target.closest('[data-rfield]') : null;
      if (!f) return;
      var i = Number(f.getAttribute('data-ri'));
      if (isNaN(i)) { var sl = f.closest('.reader-slide'); i = sl ? Number(sl.getAttribute('data-ridx')) : RD.idx; }
      rdStartEdit(i, f.getAttribute('data-rfield'), { x: ev.clientX, y: ev.clientY });
    });
  }

  /* ─────────── 전체화면에서 스티커를 눌러 그 자리에서 고치기 (v1.1.4) ───────────
     스티커를 누르면 점선으로 골라지고, 끌어서 옮기기 · 모서리 손잡이 · 두 손가락
     으로 크기와 회전을 바꾸고, 아래 조작 바에서 회전·삭제·바꾸기를 합니다.
     조작이 끝나면 0.5초 뒤(또는 선택을 풀 때) 자동으로 저장하고 목록 카드에도 바로 반영합니다. */
  var RD_DECO_BASE = 52;

  function rdDecoEntry(i) { return RD.list[i] || null; }

  /* 배치 정보를 확보 (옛 일기는 stickers 배열에서 자리를 만들어 냅니다) */
  function rdDecoEnsure(e) {
    if (!e) return [];
    if (!Array.isArray(e.deco)) e.deco = TH.decoFrom(e.stickers, null);
    e.deco = e.deco.filter(function (d) { return d && ST.MAP[d.id]; });
    return e.deco;
  }

  function rdDecoItemHTML(d, j) {
    var s = ST.MAP[d.id];
    if (!s) return '';
    var size = Math.round(RD_DECO_BASE * d.s);
    return '<span class="deco-item rd-stk" data-rstk="' + j + '" role="button" tabindex="0"' +
      ' aria-label="' + esc(s.label) + ' 스티커, 눌러서 고치기"' +
      ' style="left:' + d.x + '%;top:' + d.y + '%;transform:translate(-50%,-50%) rotate(' + d.r + 'deg);width:' + size + 'px;height:' + size + 'px">' +
      ST.svg(s, size) + '</span>';
  }

  function rdDecoHTML(e, i) {
    var deco = rdDecoEnsure(e);
    return '<div class="reader-deco" data-rdeco="' + i + '">' + deco.map(function (d, j) {
      return rdDecoItemHTML(d, j);
    }).join('') + '</div>';
  }

  function rdDecoStyle(item, d) {
    if (!item || !d) return;
    var size = Math.round(RD_DECO_BASE * d.s);
    item.style.left = d.x + '%';
    item.style.top = d.y + '%';
    item.style.width = size + 'px';
    item.style.height = size + 'px';
    item.style.transform = 'translate(-50%,-50%) rotate(' + d.r + 'deg)';
  }

  function rdNormDeg(v) { return Math.round((((v + 180) % 360 + 360) % 360 - 180) * 10) / 10; }

  function rdDecoItemEl(i, j) {
    return $('.reader-slide[data-ridx="' + i + '"] .reader-deco [data-rstk="' + j + '"]');
  }

  /* 한 장의 스티커 판을 다시 그림 (삭제·교체 뒤) — 선택은 그대로 이어 줌 */
  function rdDecoRender(i, keepSel) {
    var e = rdDecoEntry(i);
    var sl = $('.reader-slide[data-ridx="' + i + '"]');
    if (!e || !sl) return;
    var layer = $('.reader-deco[data-rdeco="' + i + '"]', sl);
    if (!layer) return;
    var deco = rdDecoEnsure(e);
    layer.innerHTML = deco.map(function (d, j) { return rdDecoItemHTML(d, j); }).join('');
    if (keepSel && RD.sel && RD.sel.i === i) {
      var item = rdDecoItemEl(i, RD.sel.j);
      if (item) rdDecoPaintSel(item);
      else { RD.sel = null; rdDecoBar(false); }
    }
  }

  function rdDecoPaintSel(item) {
    if (!item) return;
    item.classList.add('on');
    item.setAttribute('aria-pressed', 'true');
    var sz = document.createElement('span');
    sz.className = 'rd-handle rd-h-size';
    sz.setAttribute('data-rrh', 'size');
    sz.setAttribute('aria-hidden', 'true');
    var rt = document.createElement('span');
    rt.className = 'rd-handle rd-h-rot';
    rt.setAttribute('data-rrh', 'rot');
    rt.setAttribute('aria-hidden', 'true');
    rt.textContent = '⟳';
    item.appendChild(sz);
    item.appendChild(rt);
  }

  function rdDecoClearSel() {
    $$('.reader-deco .deco-item.on').forEach(function (el) {
      el.classList.remove('on');
      el.removeAttribute('aria-pressed');
      $$('.rd-handle', el).forEach(function (h) { h.remove(); });
    });
    RD.sel = null;
    document.body.classList.remove('rd-deco-on');
    rdDecoBar(false);
    rdPickClose(true);
  }

  function rdDecoSelect(i, j) {
    var e = rdDecoEntry(i);
    var deco = e ? rdDecoEnsure(e) : [];
    if (!deco[j]) return;
    if (RD.sel && (RD.sel.i !== i || RD.sel.j !== j)) rdDecoFlush();
    rdDecoClearSel();
    RD.sel = { i: i, j: j };
    rdDecoPaintSel(rdDecoItemEl(i, j));
    document.body.classList.add('rd-deco-on');
    rdDecoBar(true);
    try { if (navigator.vibrate) navigator.vibrate(8); } catch (err) {}
  }

  function rdDecoDeselect(save) {
    var saved = save ? rdDecoFlush() : false;
    rdDecoClearSel();
    return saved;
  }

  /* 하단 조작 바 */
  function rdDecoBar(on) {
    var bar = $('#readerDecoBar');
    if (!bar) return;
    if (!on || !RD.sel) { bar.hidden = true; bar.innerHTML = ''; return; }
    var e = rdDecoEntry(RD.sel.i);
    var d = e && e.deco ? e.deco[RD.sel.j] : null;
    var s = d ? ST.MAP[d.id] : null;
    bar.hidden = false;
    bar.innerHTML = '<b>✨ ' + esc(s ? s.label : '스티커') + '</b>' +
      '<button type="button" class="wide" data-rdact="replace" aria-label="다른 스티커로 바꾸기">🎨 바꾸기</button>' +
      '<button type="button" data-rdact="minus" aria-label="작게">－</button>' +
      '<button type="button" data-rdact="plus" aria-label="크게">＋</button>' +
      '<button type="button" data-rdact="rotl" aria-label="왼쪽으로 회전">⟲</button>' +
      '<button type="button" data-rdact="rotr" aria-label="오른쪽으로 회전">⟳</button>' +
      '<button type="button" class="del" data-rdact="del" aria-label="스티커 삭제">🗑</button>' +
      '<button type="button" class="ok" data-rdact="done" aria-label="선택 해제">✔</button>';
    $$('#readerDecoBar [data-rdact]').forEach(function (b) {
      b.onclick = function (ev) { ev.stopPropagation(); rdDecoAction(b.getAttribute('data-rdact')); };
    });
  }

  function rdDecoAction(act) {
    if (!RD.sel) return;
    var i = RD.sel.i, j = RD.sel.j;
    var e = rdDecoEntry(i);
    var deco = e ? rdDecoEnsure(e) : [];
    var d = deco[j];
    if (!d || !e) return;
    if (act === 'replace') { rdPickOpen(); return; }
    if (act === 'done') { rdDecoDeselect(true); return; }
    if (act === 'del') {
      deco.splice(j, 1);
      RD.decoDirty = e;
      rdDecoFlush();
      RD.sel = null;
      rdDecoClearSel();
      rdDecoRender(i, false);
      return;
    }
    if (act === 'plus') d.s = Math.round(Math.min(2.6, d.s + 0.1) * 100) / 100;
    else if (act === 'minus') d.s = Math.round(Math.max(0.55, d.s - 0.1) * 100) / 100;
    else if (act === 'rotl') d.r = rdNormDeg(d.r - 15);
    else if (act === 'rotr') d.r = rdNormDeg(d.r + 15);
    else return;
    rdDecoStyle(rdDecoItemEl(i, j), d);
    rdDecoTouch(e);
  }

  /* 자동 저장 — 조작 후 0.5초, 또는 선택을 풀 때 바로 */
  function rdDecoTouch(e) {
    RD.decoDirty = e;
    if (RD.decoTimer) clearTimeout(RD.decoTimer);
    RD.decoTimer = setTimeout(function () { rdDecoFlush(); }, 500);
  }

  function rdDecoFlush() {
    if (RD.decoTimer) { clearTimeout(RD.decoTimer); RD.decoTimer = null; }
    var e = RD.decoDirty;
    if (!e) return false;
    RD.decoDirty = null;
    var deco = rdDecoEnsure(e).map(function (d) {
      return { id: d.id, x: Math.round(d.x * 10) / 10, y: Math.round(d.y * 10) / 10, s: Math.round(d.s * 100) / 100, r: Math.round(d.r * 10) / 10 };
    });
    e.deco = deco;
    e.stickers = deco.map(function (d) { return d.id; });
    e.updatedAt = nowISO();
    var rec = null;
    for (var k = 0; k < state.diary.length; k++) {
      if (state.diary[k] && state.diary[k].id === e.id) { rec = state.diary[k]; break; }
    }
    if (rec && rec !== e) { rec.deco = deco; rec.stickers = e.stickers.slice(); rec.updatedAt = e.updatedAt; }
    try { saveState(); } catch (err) {}
    try { renderDiary(); } catch (err2) {}
    toast('저장했어요 ✨');
    return true;
  }

  /* 스티커 바꾸기 — 46종 픽커 (자리·크기·회전은 그대로) */
  function rdPickOpen() {
    if (!RD.sel) return;
    var p = $('#readerStickerPicker');
    if (!p) return;
    var t = $('#toast');
    if (t) t.classList.remove('show');
    rdPickBuild();
    p.hidden = false;
    var bar = $('#readerDecoBar');
    if (bar) bar.hidden = true;
  }

  function rdPickClose(keepBar) {
    var p = $('#readerStickerPicker');
    if (p && !p.hidden) p.hidden = true;
    if (!keepBar) { if (RD.sel) rdDecoBar(true); }
  }

  function rdPickBuild() {
    var tabs = $('#rspTabs');
    if (tabs && tabs.getAttribute('data-ready') !== '1' && ST.CATS) {
      tabs.innerHTML = ST.CATS.map(function (c, i) {
        return '<button type="button" data-rsptab="' + c.id + '" class="' + (i === 0 ? 'on' : '') + '">' + c.emoji + ' ' + c.name + '</button>';
      }).join('');
      $$('#rspTabs [data-rsptab]').forEach(function (b) {
        b.onclick = function () {
          $$('#rspTabs [data-rsptab]').forEach(function (x) { x.classList.toggle('on', x === b); });
          rdPickGrid(b.getAttribute('data-rsptab'));
        };
      });
      tabs.setAttribute('data-ready', '1');
    }
    var cur = $('#rspTabs .on');
    rdPickGrid(cur ? cur.getAttribute('data-rsptab') : (ST.CATS && ST.CATS[0] ? ST.CATS[0].id : 'mood'));
  }

  function rdPickGrid(cat) {
    var grid = $('#rspGrid');
    if (!grid) return;
    var e = RD.sel ? rdDecoEntry(RD.sel.i) : null;
    var d = e && e.deco && RD.sel ? e.deco[RD.sel.j] : null;
    grid.innerHTML = ST.byCat(cat).map(function (s) {
      return '<button type="button" class="sticker-cell' + (d && d.id === s.id ? ' on' : '') + '" data-rsstk="' + s.id + '">' +
        ST.svg(s, 42) + '<span class="stk-label">' + esc(s.label) + '</span></button>';
    }).join('');
    $$('#rspGrid [data-rsstk]').forEach(function (b) {
      b.onclick = function () { rdPickChoose(b.getAttribute('data-rsstk')); };
    });
  }

  function rdPickChoose(id) {
    if (!RD.sel) { rdPickClose(); return; }
    var i = RD.sel.i, j = RD.sel.j;
    var e = rdDecoEntry(i);
    var deco = e ? rdDecoEnsure(e) : [];
    var d = deco[j];
    rdPickClose(true);
    if (!d || !e) { rdDecoClearSel(); return; }
    if (d.id === id) { rdPickClose(); return; }
    d.id = id;
    rdDecoRender(i, true);
    rdDecoBar(true);
    RD.decoDirty = e;
    rdDecoFlush();
  }

  /* ── 손가락 조작: 끌어 옮기기 · 모서리로 크기 · 두 손가락으로 크기+회전 ── */
  var rdg = { mode: null, i: -1, j: -1, item: null, rect: null, cx: 0, cy: 0, sx: 0, sy: 0,
              ox: 0, oy: 0, os: 1, or: 0, startAng: 0, startDist: 0, moved: false, pid: null };

  function rdDecoCenter(d, rect) {
    return { x: rect.left + (d.x / 100) * rect.width, y: rect.top + (d.y / 100) * rect.height };
  }

  function rdPtrCount() { var n = 0; for (var k in RD.decoPtrs) n++; return n; }

  function rdBindReaderDeco() {
    var stage = $('#readerStage');
    if (!stage || stage.getAttribute('data-rddeco') === '1') return;
    stage.setAttribute('data-rddeco', '1');
    stage.addEventListener('pointerdown', rdDecoDown, true);
    document.addEventListener('pointermove', rdDecoMove, { passive: false });
    document.addEventListener('pointerup', rdDecoUp, true);
    document.addEventListener('pointercancel', rdDecoUp, true);
    /* 선택한 스티커 바깥을 누르면 선택 해제(그 탭으로 글자 편집은 열지 않음) */
    stage.addEventListener('click', function (ev) {
      if (!RD.open || !RD.sel) return;
      if (ev.target && ev.target.closest && ev.target.closest('.reader-deco .deco-item, .rd-handle')) return;
      ev.preventDefault();
      ev.stopPropagation();
      rdDecoDeselect(true);
    }, true);
    /* 키보드: 스티커에 초점을 두고 Enter/Space 로 선택 */
    stage.addEventListener('keydown', function (ev) {
      var item = ev.target && ev.target.closest ? ev.target.closest('.reader-deco .deco-item') : null;
      if (!item) return;
      if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar') {
        ev.preventDefault();
        var sl = item.closest('.reader-slide');
        if (!sl) return;
        rdDecoSelect(Number(sl.getAttribute('data-ridx')), Number(item.getAttribute('data-rstk')));
      }
    }, true);
  }

  function rdDecoDown(ev) {
    if (!RD.open) return;
    if (!$('#diaryReader') || $('#diaryReader').hidden) return;
    if (lbIsOpen() || !$('#diarySheet').hidden || !$('#payBackdrop').hidden) return;
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    if (RD.edit) return;                        /* 글자 편집 중엔 스티커 선택 없음 */
    var item = ev.target && ev.target.closest ? ev.target.closest('.reader-deco .deco-item') : null;
    if (!item && !RD.sel) return;
    RD.decoPtrs[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
    if (rdPtrCount() >= 2) {
      if (RD.sel) { rdPinchStart(); ev.preventDefault(); }
      return;
    }
    if (!item) return;
    ev.preventDefault();
    var sl = item.closest('.reader-slide');
    var i = sl ? Number(sl.getAttribute('data-ridx')) : RD.idx;
    var j = Number(item.getAttribute('data-rstk'));
    var e = rdDecoEntry(i);
    var deco = e ? rdDecoEnsure(e) : [];
    var d = deco[j];
    if (!d) return;
    if (!(RD.sel && RD.sel.i === i && RD.sel.j === j)) rdDecoSelect(i, j);
    item = rdDecoItemEl(i, j) || item;
    var layer = item.closest('.reader-deco');
    if (!layer) return;
    var rect = layer.getBoundingClientRect();
    var c = rdDecoCenter(d, rect);
    var handle = ev.target.closest('.rd-handle');
    rdg.mode = handle ? (handle.getAttribute('data-rrh') === 'rot' ? 'rot' : 'size') : 'move';
    rdg.i = i; rdg.j = j; rdg.item = item; rdg.rect = rect; rdg.cx = c.x; rdg.cy = c.y;
    rdg.ox = d.x; rdg.oy = d.y; rdg.os = d.s; rdg.or = d.r;
    rdg.sx = ev.clientX; rdg.sy = ev.clientY; rdg.pid = ev.pointerId; rdg.moved = false;
    rdg.startAng = Math.atan2(ev.clientY - c.y, ev.clientX - c.x);
    rdg.startDist = Math.hypot(ev.clientX - c.x, ev.clientY - c.y) || 1;
    try { item.setPointerCapture(ev.pointerId); } catch (err) {}
  }

  function rdDecoMove(ev) {
    if (RD.decoPtrs[ev.pointerId]) RD.decoPtrs[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
    if (rdg.mode === 'pinch') { rdPinchMove(ev); return; }
    if (!rdg.mode || !RD.sel) return;
    var e = rdDecoEntry(rdg.i);
    var deco = e ? rdDecoEnsure(e) : [];
    var d = deco[rdg.j];
    if (!d) return;
    if (rdg.mode === 'move') {
      var nx = rdg.ox + ((ev.clientX - rdg.sx) / Math.max(1, rdg.rect.width)) * 100;
      var ny = rdg.oy + ((ev.clientY - rdg.sy) / Math.max(1, rdg.rect.height)) * 100;
      d.x = Math.round(TH.clamp(nx, 2, 98) * 10) / 10;
      d.y = Math.round(TH.clamp(ny, 3, 97) * 10) / 10;
    } else if (rdg.mode === 'size') {
      var dist = Math.hypot(ev.clientX - rdg.cx, ev.clientY - rdg.cy);
      d.s = Math.round(TH.clamp(rdg.os * (dist / Math.max(1, rdg.startDist)), 0.55, 2.6) * 100) / 100;
    } else if (rdg.mode === 'rot') {
      var ang = Math.atan2(ev.clientY - rdg.cy, ev.clientX - rdg.cx);
      d.r = rdNormDeg(rdg.or + (ang - rdg.startAng) * 180 / Math.PI);
    }
    rdg.moved = true;
    rdDecoStyle(rdg.item, d);
    if (ev.cancelable) ev.preventDefault();
  }

  function rdDecoUp(ev) {
    if (RD.decoPtrs[ev.pointerId]) delete RD.decoPtrs[ev.pointerId];
    if (rdg.mode === 'pinch') {
      if (rdPtrCount() < 2) {
        var pe = rdDecoEntry(rdg.i);
        var moved = rdg.moved;
        rdg.mode = null; rdg.moved = false; rdg.item = null;
        if (moved && pe) rdDecoTouch(pe);
      }
      return;
    }
    if (!rdg.mode) return;
    var e = rdDecoEntry(rdg.i);
    var moved2 = rdg.moved;
    var item = rdg.item, pid = rdg.pid;
    rdg.mode = null; rdg.item = null; rdg.moved = false; rdg.pid = null;
    try { if (item && pid != null) item.releasePointerCapture(pid); } catch (err) {}
    if (moved2 && e) rdDecoTouch(e);
  }

  function rdPinchStart() {
    if (!RD.sel) return;
    var e = rdDecoEntry(RD.sel.i);
    var deco = e ? rdDecoEnsure(e) : [];
    var d = deco[RD.sel.j];
    var item = rdDecoItemEl(RD.sel.i, RD.sel.j);
    if (!d || !item) return;
    var layer = item.closest('.reader-deco');
    if (!layer) return;
    var keys = Object.keys(RD.decoPtrs);
    var p1 = RD.decoPtrs[keys[0]], p2 = RD.decoPtrs[keys[1]];
    var rect = layer.getBoundingClientRect();
    var c = rdDecoCenter(d, rect);
    rdg.mode = 'pinch'; rdg.i = RD.sel.i; rdg.j = RD.sel.j; rdg.item = item;
    rdg.cx = c.x; rdg.cy = c.y; rdg.os = d.s; rdg.or = d.r; rdg.moved = false;
    if (p1 && p2) {
      rdg.pinchReady = true;
      rdg.startDist = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
      rdg.startAng = Math.atan2(p2.y - p1.y, p2.x - p1.x);
    } else {
      rdg.pinchReady = false;
      rdg.startDist = 1; rdg.startAng = 0;
    }
  }

  function rdPinchMove(ev) {
    var keys = Object.keys(RD.decoPtrs);
    if (keys.length < 2) return;
    var p1 = RD.decoPtrs[keys[0]], p2 = RD.decoPtrs[keys[1]];
    if (!p1 || !p2) return;
    if (!rdg.pinchReady) {
      /* 첫 두 손가락 위치가 잡힌 뒤 기준을 잡음 */
      rdg.pinchReady = true;
      rdg.startDist = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
      rdg.startAng = Math.atan2(p2.y - p1.y, p2.x - p1.x);
      return;
    }
    var e = rdDecoEntry(rdg.i);
    var deco = e ? rdDecoEnsure(e) : [];
    var d = deco[rdg.j];
    if (!d) return;
    var dist = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
    var ang = Math.atan2(p2.y - p1.y, p2.x - p1.x);
    d.s = Math.round(TH.clamp(rdg.os * (dist / rdg.startDist), 0.55, 2.6) * 100) / 100;
    d.r = rdNormDeg(rdg.or + (ang - rdg.startAng) * 180 / Math.PI);
    rdg.moved = true;
    rdDecoStyle(rdg.item, d);
    if (ev.cancelable) ev.preventDefault();
  }

  /* ─────────── 보관함 ─────────── */
  function renderArchive() {
    var q = state.query.trim().toLowerCase();
    var cat = state.archiveCat;
    $('#searchClear').classList.toggle('hidden', !q);
    $('#archiveStats').innerHTML =
      '<div class="stat"><b>' + state.memos.length + '</b><span>음성메모</span></div>' +
      '<div class="stat"><b>' + state.todos.filter(function (t) { return !t.done; }).length + '</b><span>남은 할 일</span></div>' +
      '<div class="stat"><b>' + state.diary.length + '</b><span>다이어리</span></div>';

    var items = [];
    if (cat === 'all' || cat === 'todo') {
      state.todos.forEach(function (t) {
        var hay = (t.text || '').toLowerCase();
        if (q && hay.indexOf(q) === -1) return;
        if (cat === 'todo' || cat === 'all') {
          items.push({
            type: 'todo', id: t.id, date: t.createdAt,
            title: t.text, body: (t.done ? '완료 · ' : '') + (t.due ? '기한 ' + t.due : '기한 없음'),
            icon: t.done ? '✅' : '⬜', badge: '할 일'
          });
        }
      });
    }
    if (cat !== 'todo') {
      state.memos.forEach(function (m) {
        if (cat !== 'all' && m.category !== cat) return;
        var hay = ((m.title || '') + ' ' + (m.text || '') + ' ' + (m.summary || '') + ' ' + (m.tags || []).join(' ')).toLowerCase();
        if (q && hay.indexOf(q) === -1) return;
        items.push({
          type: 'memo', id: m.id, date: m.createdAt,
          title: m.title || '메모', body: m.summary || m.text || '',
          icon: ENG.catMeta(m.category).emoji, badge: ENG.catMeta(m.category).name
        });
      });
      if (cat === 'all' || cat === 'diary') {
        state.diary.forEach(function (e) {
          var hay = ((e.title || '') + ' ' + (e.body || '')).toLowerCase();
          if (q && hay.indexOf(q) === -1) return;
          var stk = (e.stickers || []).map(function (id) { return ST.MAP[id] ? ST.MAP[id].label : ''; }).join(' ');
          if (q && stk.toLowerCase().indexOf(q) === 0) { /* noop */ }
          items.push({
            type: 'diary', id: e.id, date: e.updatedAt || e.createdAt || e.date,
            title: e.title || (e.body || '').slice(0, 40) || '다이어리',
            body: (e.body || '') + (e.stickers && e.stickers.length ? ' · ' + stk : ''),
            icon: '📔', badge: '다이어리'
          });
        });
      }
    }
    items.sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); });
    var box = $('#archiveList');
    if (!items.length) {
      box.innerHTML = '<div class="empty"><span class="big">🔎</span>' + (q ? '"' + esc(state.query) + '"에 맞는 기록이 없어요.' : '아직 기록이 없어요.') + '</div>';
      return;
    }
    box.innerHTML = items.map(function (it) {
      return '<button type="button" class="arch-item" data-arch="' + it.type + ':' + it.id + '">' +
        '<span class="arch-ico">' + it.icon + '</span><span class="arch-body">' +
        '<b>' + hl(it.title, q) + '</b><p>' + hl(it.body || '', q) + '</p>' +
        '<span class="arch-meta"><span>' + it.badge + '</span><span>' + fmtDate(it.date) + '</span></span></span></button>';
    }).join('');
    $$('#archiveList [data-arch]').forEach(function (b) {
      b.onclick = function () {
        var v = b.getAttribute('data-arch').split(':');
        if (v[0] === 'memo') { go('record', { memo: v[1] }); }
        else if (v[0] === 'diary') { openEditor(v[1]); }
        else { go('todo'); }
      };
    });
  }
  function hl(text, q) {
    var e = esc(text || '');
    if (!q) return e;
    try {
      var re = new RegExp('(' + q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi');
      return e.replace(re, '<mark>$1</mark>');
    } catch (err) { return e; }
  }

  /* ─────────── 내보내기 ─────────── */
  function download(filename, text, mime) {
    var blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 400);
  }
  function stampNow() {
    var d = new Date();
    return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-' + pad2(d.getHours()) + pad2(d.getMinutes());
  }

  function exportTxt() {
    var L = [];
    L.push('하루담 (HaruDam) 기록 백업');
    L.push('내보낸 때: ' + fmtDateTime(nowISO()));
    L.push('='.repeat(40), '');
    L.push('■ 음성메모 (' + state.memos.length + '개)', '');
    state.memos.slice().reverse().forEach(function (m) {
      L.push('[' + fmtDateTime(m.createdAt) + '] ' + (m.title || '메모'));
      if (m.tags && m.tags.length) L.push('  #' + m.tags.join(' #'));
      L.push('  ' + (m.summary || '').replace(/\n/g, '\n  '));
      L.push('  · 원문: ' + (m.text || '').replace(/\n/g, ' '));
      if (m.todos && m.todos.length) {
        L.push('  · 할 일:');
        m.todos.forEach(function (t) { L.push('    - ' + t.text + (t.due ? ' (' + t.due + ')' : '')); });
      }
      L.push('');
    });
    L.push('■ 할 일 (' + state.todos.length + '개)', '');
    state.todos.forEach(function (t) {
      L.push('- [' + (t.done ? 'v' : ' ') + '] ' + t.text + (t.due ? ' · 기한 ' + t.due : '') + (t.priority === 'urgent' ? ' · 긴급' : ''));
    });
    L.push('', '■ 다이어리 (' + state.diary.length + '개)', '');
    state.diary.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).forEach(function (e) {
      L.push('[' + e.date + '] ' + (e.mood || '') + ' ' + (e.title || ''));
      if (e.body) L.push('  ' + e.body.replace(/\n/g, '\n  '));
      if (e.stickers && e.stickers.length) L.push('  스티커: ' + e.stickers.map(function (id) { return ST.MAP[id] ? ST.MAP[id].label : id; }).join(', '));
      if (e.photoIds && e.photoIds.length) L.push('  사진 ' + e.photoIds.length + '장');
      if (e.audioId) L.push('  음성 일기 첨부');
      L.push('');
    });
    L.push('='.repeat(40));
    L.push('ⓒ 2026 원철프로그램연구소 · 하루담');
    download('하루담_기록_' + stampNow() + '.txt', L.join('\n'));
    toast('텍스트 백업을 내보냈어요');
  }

  async function collectMedia() {
    var ids = {};
    state.diary.forEach(function (e) {
      (e.photoIds || []).forEach(function (id) { ids[id] = 1; });
      if (e.audioId) ids[e.audioId] = 1;
    });
    state.memos.forEach(function (m) { if (m.audioId) ids[m.audioId] = 1; });
    var out = [];
    var keys = Object.keys(ids);
    for (var i = 0; i < keys.length; i++) {
      var r = mediaCache[keys[i]] || await mediaGet(keys[i]);
      if (r) out.push({ id: r.id, type: r.type, mime: r.mime, data: r.data, duration: r.duration || 0, createdAt: r.createdAt });
    }
    return out;
  }

  async function exportJson() {
    toast('백업 파일을 만드는 중…');
    var media = await collectMedia();
    var payload = {
      app: 'harudam', appVersion: APP.version,
      exportedAt: nowISO(),
      nickname: state.nickname,
      memos: state.memos,
      todos: state.todos,
      diary: state.diary,
      media: media
    };
    download('하루담_백업_' + stampNow() + '.json', JSON.stringify(payload), 'application/json');
    toast('백업을 내보냈어요 (사진·음성 포함)');
  }

  async function importJson(file) {
    var text = await file.text();
    var data;
    try { data = JSON.parse(text); } catch (e) { toast('백업 파일을 읽지 못했어요.', true); return; }
    if (!data || data.app !== 'harudam') { toast('하루담 백업 파일이 아니에요.', true); return; }
    if (!confirm('백업의 메모 ' + (data.memos || []).length + '개, 다이어리 ' + (data.diary || []).length + '개를 지금 기록에 더할까요?')) return;
    var mediaList = data.media || [];
    for (var i = 0; i < mediaList.length; i++) {
      await mediaPut(mediaList[i]);
      mediaCache[mediaList[i].id] = mediaList[i];
    }
    state.memos = (data.memos || []).concat(state.memos);
    state.todos = (data.todos || []).concat(state.todos);
    state.diary = (data.diary || []).concat(state.diary);
    saveState(); renderAll();
    toast('백업을 가져왔어요');
  }

  function wipeAll() {
    if (!confirm('메모·할 일·다이어리·사진·음성을 모두 지울까요? 되돌릴 수 없어요.')) return;
    if (!confirm('정말로 전부 삭제할까요? 백업하지 않았다면 사라져요.')) return;
    (async function () {
      var ids = new Set();
      state.diary.forEach(function (e) { (e.photoIds || []).forEach(function (id) { ids.add(id); }); if (e.audioId) ids.add(e.audioId); });
      state.memos.forEach(function (m) { if (m.audioId) ids.add(m.audioId); });
      for (var id of ids) await mediaDel(id);
      mediaCache = {};
      state.memos = []; state.todos = []; state.diary = [];
      saveState(); renderAll();
      toast('모든 기록을 지웠어요');
    })();
  }

  /* ─────────── 설정 ─────────── */
  function renderSettings() {
    $('#nickname').value = state.nickname || '';
    var k = state.apiKey;
    $('#apiKey').value = k;
    setKeyStatus(k ? '저장된 키로 연결돼 있어요. (끝 6자리 …' + k.slice(-6) + ')' : '아직 연결하지 않았어요.', k ? 'ok' : '');
    var note = $('#aiModeNote');
    if (note) {
      note.textContent = k
        ? '내 키로 AI 정리를 무제한으로 써요. (이 기기에만 저장)'
        : (proxyAllowed() ? '이용권이 있어서 내 키 없이 AI를 써요. 하루 30회까지이고, 내 키를 넣으면 무제한이에요.'
          : (proxyReady() ? '내 키를 넣으면 AI 정리를 무제한으로 써요. 이용권(프리미엄)이 있으면 키 없이도 바로 써요.'
            : '내 키를 넣으면 AI 정리를 무제한으로 써요.'));
    }
    var dg = $('#audioDiag');
    if (dg) {
      var d = diagLoad();
      dg.textContent = d ? diagText(d) : '아직 녹음 받아쓰기 기록이 없어요.';
      dg.className = 'key-status' + (d && d.err ? ' err' : (d ? ' ok' : ''));
    }
    syncPassUI();
  }
  function setKeyStatus(msg, cls) {
    var el = $('#keyStatus');
    el.textContent = msg;
    el.className = 'key-status' + (cls ? ' ' + cls : '');
  }
  function renderDataSummary() {
    var el = $('#dataSummary');
    if (!el) return;
    el.textContent = '메모 ' + state.memos.length + ' · 할 일 ' + state.todos.length + ' · 일기 ' + state.diary.length;
  }

  async function testKey() {
    var key = $('#apiKey').value.trim();
    if (!key) {
      if (!proxyReady()) { setKeyStatus('키를 입력해 주세요.', 'err'); return; }
      /* 키가 없어도 이용권이 있으면 프록시 연결을 확인한다 */
      setKeyStatus('이용권 AI 연결 확인 중…');
      $('#btnTestKey').disabled = true;
      try {
        var rp = await window.HDGemini.test('');
        setKeyStatus('이용권 AI 연결됨 · 사용 모델 ' + rp.model, 'ok');
        toast('이용권 AI 연결 성공 ✨');
      } catch (e) {
        setKeyStatus('연결 실패: ' + e.message, 'err');
      } finally { $('#btnTestKey').disabled = false; }
      return;
    }
    setKeyStatus('연결 확인 중…');
    $('#btnTestKey').disabled = true;
    try {
      var r = await window.HDGemini.test(key);
      setKeyStatus('연결됨 · 사용 모델 ' + r.model + ' (후보 ' + r.candidates + '개)', 'ok');
      toast('Gemini 연결 성공 ✨');
    } catch (e) {
      setKeyStatus('연결 실패: ' + e.message, 'err');
    } finally { $('#btnTestKey').disabled = false; }
  }

  function openPay(planId) {
    if (PLAY && !PLAY_FREE) return openPlayPay(planId);   /* 플레이 빌드: 계좌 대신 Google Play 결제 안내 */
    var p = PLANS[planId] || PLANS.monthly;
    state.payPlan = p.id;
    $('#payPlan').textContent = p.name + ' · ' + p.cycle;
    $('#payAmount').textContent = won(p.price);
    $('#payAmount2').textContent = won(p.price) + '원';
    $('#bankAccount').textContent = BANK.account;
    $('#payBackdrop').hidden = false;
  }
  function closePay() { $('#payBackdrop').hidden = true; }

  /* ─────────── AI 사용 방법 선택 시트 (v1.1.15) ───────────
     키도 이용권도 없는 무료 사용자가 AI 버튼을 눌렀을 때:
     ① 무료 체험/이용권으로 키 없이 바로 ② 내 Gemini 키 입력 ③ 기본 정리 */
  function openAiChoice() {
    var bd = $('#aiChoiceBackdrop');
    if (!bd) {
      toast('설정에서 이용권을 열거나 내 Gemini 키를 넣으면 AI를 쓸 수 있어요.', false, 5000);
      go('settings');
      return;
    }
    bd.hidden = false;
  }
  function closeAiChoice() {
    var bd = $('#aiChoiceBackdrop');
    if (bd) bd.hidden = true;
  }
  function aiChoiceTrial() {
    closeAiChoice();
    var B = window.HDBilling;
    if (B && B.supported()) { openPlayPay(B.TRIAL_SKU); return; }
    go('settings');
    toast('무료 체험은 플레이스토어에서 설치한 앱에서 열 수 있어요. 같을 때는 이용권을 열거나 내 Gemini 키를 넣어 주세요.', false, 5200);
  }
  function aiChoiceKey() {
    closeAiChoice();
    go('settings');
    setTimeout(function () {
      var el = $('#apiKey');
      if (el) { try { el.focus(); } catch (e) {} }
    }, 380);
  }

  /* ─────────── 플레이 모드 결제 ─────────── */
  function applyPlayPass(pass) {
    if (!pass) return;
    state.pass = pass;
    set(K.pass, pass);
    syncPassUI();
  }
  function scorePass(p) {
    if (!p) return 0;
    if (!p.expiresAt) return 9e15;   /* 평생 */
    return new Date(p.expiresAt).getTime();
  }
  /* 상품 하나의 결제 안내 모달 — 계좌 안내 자리에 Google Play 결제 버튼을 보여 줍니다 */
  function openPlayPay(sku) {
    var B = window.HDBilling;
    if (!B || !B.SKUS[sku]) { toast('상품 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요', true); return; }
    var meta = B.SKUS[sku], info = B.info(sku);
    state.payPlan = meta.plan;
    state.paySku = sku;
    $('#payPlan').textContent = meta.name + ' · ' + meta.cycle;
    $('#payPlayAmount').textContent = info.priceText;
    $('#payPlayNote').textContent = info.trialDays > 0
      ? info.trialDays + '일 무료 체험 후 ' + info.priceText + '이 매월 결제돼요. 체험 기간에도 프리미엄 기능을 모두 쓸 수 있고, 체험 전에 해지하면 결제되지 않아요.'
      : (meta.type === 'subs' ? info.priceText + '이 매월 자동 결제돼요. Play 스토어 구독에서 언제든 해지할 수 있어요.'
        : info.priceText + '을 한 번만 결제해요. 추가 결제는 없어요.');
    var btn = $('#btnPlayBuy');
    if (btn) { btn.disabled = !B.supported(); btn.textContent = B.supported() ? 'Google Play로 결제' : '플레이스토어 앱에서 결제할 수 있어요'; }
    $('#payBackdrop').hidden = false;
  }
  function playBuy() {
    var B = window.HDBilling, sku = state.paySku;
    if (!B || !sku) return;
    if (!B.supported()) { toast('지금 환경에서는 스토어 결제를 열 수 없어요. 플레이스토어에서 설치한 앱에서 이용해 주세요', true); return; }
    var btn = $('#btnPlayBuy');
    if (btn) btn.disabled = true;
    toast('Google Play 결제창을 여는 중…');
    B.purchase(sku).then(function (res) {
      var r = B.passOf(res, state.pass, false);
      if (!r.ok) { toast(r.msg || '결제를 반영하지 못했어요', true); return; }
      applyPlayPass(r.pass);
      closePay();
      var plan = PLANS[r.pass.plan] || PLANS.monthly;
      toast(r.already ? '이미 적용된 이용권이에요'
        : '하루담 프리미엄을 열었어요 · ' + plan.name.replace(' 이용권', '') +
          (r.pass.expiresAt ? ' · ' + B.fmtDate(r.pass.expiresAt) + '까지' : ' · 평생 이용'));
    }).catch(function (err) {
      var name = err && err.name;
      if (name === 'AbortError' || name === 'NotAllowedError') { toast('결제를 취소했어요'); return; }
      if (err && err.message === 'unsupported') { toast('지금 환경에서는 스토어 결제를 열 수 없어요', true); return; }
      if (window.console && console.warn) { console.warn('[play] purchase failed:', name, err && err.message, B._svcErr); }
      toast('결제를 마치지 못했어요. 잠시 후 다시 시도해 주세요', true);
    }).then(function () { if (btn) btn.disabled = false; });
  }
  /* 구매 복원 — 이 Google 계정에 남은 이용권을 다시 적용합니다 */
  function restorePlay() {
    var B = window.HDBilling;
    if (!B) return;
    if (!B.supported()) { toast('지금 환경에서는 구매 복원을 할 수 없어요. 플레이스토어에서 설치한 앱에서 이용해 주세요', true); return; }
    var btn = $('#btnRestorePurchases');
    if (btn) btn.disabled = true;
    toast('Google Play 구매 내역을 확인하는 중…');
    B.restore().then(function (list) {
      if (!list.length) { restoreNoPlayEntitlement('이 Google 계정으로 구매한 이용권이 없어요'); return; }
      /* 여러 건이면 남는 기간이 긴 상품을 마지막에 적용해 최종 이용권이 되게 합니다 */
      var rank = { monthly: 1, annual: 2, lifetime: 3 };
      list.sort(function (a, b) {
        var pa = B.SKUS[a.sku].plan, pb = B.SKUS[b.sku].plan;
        return (rank[pa] || 0) - (rank[pb] || 0);
      });
      var best = null;
      list.forEach(function (p) {
        var r = B.passOf(p, state.pass, true);
        if (!r.ok || !r.pass) return;
        applyPlayPass(r.pass);
        if (!best || scorePass(r.pass) > scorePass(best.pass)) best = r;
      });
      if (!best) { restoreNoPlayEntitlement('복원할 이용권을 찾지 못했어요'); return; }
      var plan = PLANS[best.pass.plan] || PLANS.monthly;
      toast(best.already && best.pass === state.pass && !best.pass.expiresAt ? '구매한 이용권이 이미 적용돼 있어요'
        : plan.name.replace(' 이용권', '') + ' 이용권을 복원했어요' +
          (best.pass.expiresAt ? ' · ' + B.fmtDate(best.pass.expiresAt) + '까지' : ' · 평생 이용'));
    }).catch(function () {
      /* 네트워크·Digital Goods API 실패 — 확인하지 못했으므로 기존 이용권은 그대로 둡니다 */
      toast('구매 복원을 마치지 못했어요. 잠시 후 다시 시도해 주세요', true);
    }).then(function () { if (btn) btn.disabled = false; });
  }
  /* Play에 되살릴 이용권이 없을 때(환불·해지·만료) — 이 기기의 '플레이' 이용권만 무료로 돌립니다 */
  function restoreNoPlayEntitlement(fallback) {
    if (state.pass && state.pass.mode === 'play') {
      state.pass = null;
      try { localStorage.removeItem(K.pass); } catch (e) {}
      syncPassUI();
      toast('Google Play에 활성 이용권이 없어 무료 회원으로 돌아왔어요');
      return;
    }
    toast(fallback);
  }

  /* ─────────── 사진 크게 보기(라이트박스) ─────────── */
  var LB = { list: [], idx: 0, open: false, prevOverflow: '' };

  function lbIsOpen() { return LB.open; }

  function openLightbox(list, start) {
    list = (list || []).filter(function (x) { return x && x.data; });
    if (!list.length) return;
    LB.list = list;
    LB.idx = Math.max(0, Math.min(list.length - 1, Number(start) || 0));
    LB.prevOverflow = document.body.style.overflow;
    LB.open = true;
    var box = $('#photoLightbox');
    box.classList.toggle('multi', list.length > 1);
    $('#lbPrev').hidden = list.length < 2;
    $('#lbNext').hidden = list.length < 2;
    lbRender();
    box.hidden = false;
    document.body.classList.add('lb-open');
    document.body.style.overflow = 'hidden';
    try { $('#lbClose').focus({ preventScroll: true }); } catch (e) {}
  }

  function lbRender() {
    var p = LB.list[LB.idx];
    if (!p) return;
    var img = $('#lbImg');
    img.src = p.data;
    img.alt = (p.alt || '일기 사진') + ' 크게 보기';
    var count = $('#lbCount');
    count.textContent = (LB.idx + 1) + ' / ' + LB.list.length;
    count.hidden = LB.list.length < 2;
  }

  function lbGo(step) {
    if (!LB.open || LB.list.length < 2) return;
    LB.idx = (LB.idx + step + LB.list.length) % LB.list.length;
    lbRender();
  }

  function closeLightbox() {
    if (!LB.open) return;
    LB.open = false;
    $('#photoLightbox').hidden = true;
    $('#lbImg').removeAttribute('src');
    LB.list = [];
    document.body.classList.remove('lb-open');
    document.body.style.overflow = LB.prevOverflow || '';
  }

  function bindLightbox() {
    var box = $('#photoLightbox');
    if (!box || box.getAttribute('data-bound')) return;
    box.setAttribute('data-bound', '1');
    $('#lbClose').onclick = function (ev) { ev.stopPropagation(); closeLightbox(); };
    $('#lbPrev').onclick = function (ev) { ev.stopPropagation(); lbGo(-1); };
    $('#lbNext').onclick = function (ev) { ev.stopPropagation(); lbGo(1); };
    /* 배경(오버레이·빈 영역) 클릭 시 닫기 — 사진·버튼 클릭은 유지 */
    box.addEventListener('click', function (ev) {
      var t = ev.target;
      if (t === box || t.id === 'lbStage') closeLightbox();
    });
    /* 터치 좌우 스와이프 */
    var sw = { x: 0, y: 0, on: false };
    box.addEventListener('touchstart', function (ev) {
      if (ev.touches.length !== 1) { sw.on = false; return; }
      sw.on = true; sw.x = ev.touches[0].clientX; sw.y = ev.touches[0].clientY;
    }, { passive: true });
    box.addEventListener('touchend', function (ev) {
      if (!sw.on) return;
      sw.on = false;
      var t = ev.changedTouches && ev.changedTouches[0];
      if (!t) return;
      var dx = t.clientX - sw.x, dy = t.clientY - sw.y;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2) lbGo(dx < 0 ? 1 : -1);
    }, { passive: true });
    /* 키보드 ←/→ (ESC는 시트 공통 핸들러가 라이트박스를 먼저 닫음) */
    document.addEventListener('keydown', function (ev) {
      if (!lbIsOpen()) return;
      if (ev.key === 'ArrowLeft') { ev.preventDefault(); lbGo(-1); }
      else if (ev.key === 'ArrowRight') { ev.preventDefault(); lbGo(1); }
    });
  }

  /* ─────────── 시트 공통 ─────────── */
  function openSheet(backdropSel, sheetSel) {
    $(backdropSel).hidden = false;
    $(sheetSel).hidden = false;
    document.body.style.overflow = 'hidden';
  }
  function closeSheet(backdropSel, sheetSel) {
    $(backdropSel).hidden = true;
    $(sheetSel).hidden = true;
    /* 전체화면 보기 위에서 작성창을 닫았으면 배경 스크롤은 계속 잠금 */
    document.body.style.overflow = RD && RD.open ? 'hidden' : '';
  }

  /* ─────────── 인트로 포스터 ─────────── */
  function startSplash() {
    var splash = $('#splash');
    if (!splash) return;
    var done = false;
    var hideSplash = function () {
      if (done) return;
      done = true;
      splash.classList.add('out');
      setTimeout(function () { splash.hidden = true; }, 520);
    };
    var params = null;
    try { params = new URLSearchParams(location.search); } catch (e) { params = null; }
    if (params && params.get('nosplash') === '1') { splash.hidden = true; return; }
    var timer = setTimeout(hideSplash, 3000);
    var skip = function (e) {
      if (e) {
        if (e.cancelable) e.preventDefault();
        e.stopPropagation();
      }
      clearTimeout(timer);
      hideSplash();
    };
    splash.addEventListener('click', skip);
    splash.addEventListener('touchstart', skip, { passive: true });
    var skipBtn = $('#splashSkip');
    if (skipBtn) skipBtn.addEventListener('click', skip);
    document.addEventListener('keydown', function onKey(ev) {
      if (ev.key === 'Escape' || ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar') {
        clearTimeout(timer);
        hideSplash();
        document.removeEventListener('keydown', onKey);
      }
    });
  }

  /* ─────────── 이벤트 연결 ─────────── */
  function bind() {
    /* 탭·이동 */
    $$('[data-go]').forEach(function (b) {
      b.addEventListener('click', function () { go(b.getAttribute('data-go')); });
    });
    window.addEventListener('hashchange', function () {
      var v = (location.hash || '').replace('#', '');
      if (v && v !== state.view) go(v);
    });

    /* 녹음 */
    $('#recBtn').onclick = function () {
      if (rec.active && rec.kind === 'memo') stopRecording();
      else startRecording('memo');
    };
    $('#memoText').addEventListener('input', updateMemoCount);
    $('#btnOrganize').onclick = organizeMemo;
    $('#btnSaveMemo').onclick = savePlainMemo;
    $('#btnClearMemo').onclick = function () {
      if (!$('#memoText').value && !rec.audio) { clearMemoDraft(); return; }
      if (confirm('작성 중인 메모를 지울까요?')) clearMemoDraft();
    };
    $('#resCopy') && ($('#resCopy').onclick = null);

    /* 할 일 */
    $('#todoAdd').onclick = addTodoFromInput;
    $('#todoInput').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); addTodoFromInput(); } });
    $$('#todoFilters .chip').forEach(function (b) {
      b.onclick = function () {
        state.todoFilter = b.getAttribute('data-filter');
        $$('#todoFilters .chip').forEach(function (x) { x.classList.toggle('on', x === b); });
        renderTodos();
      };
    });

    /* 다이어리 */
    $$('#diarySeg button').forEach(function (b) {
      b.onclick = function () {
        state.diarySeg = b.getAttribute('data-seg');
        renderDiary();
      };
    });
    $('#calPrev').onclick = function () {
      state.calMonth = new Date(state.calMonth.getFullYear(), state.calMonth.getMonth() - 1, 1);
      renderCalendar();
    };
    $('#calNext').onclick = function () {
      state.calMonth = new Date(state.calMonth.getFullYear(), state.calMonth.getMonth() + 1, 1);
      renderCalendar();
    };
    $('#btnNewDiary').onclick = function () { openEditor(null, state.selectedDate || todayStr()); };
    $('#sheetClose').onclick = closeEditor;
    $('#sheetBackdrop').onclick = closeEditor;
    $('#sheetSave').onclick = saveEntry;
    $('#dDate').addEventListener('change', function () {
      if (state.editing) state.editing.date = $('#dDate').value;
      updatePaperHead();
    });
    $$('#moodRow .mood').forEach(function (b) {
      b.onclick = function () {
        var m = b.getAttribute('data-mood');
        if (!state.editing) return;
        state.editing.mood = state.editing.mood === m ? '' : m;
        $$('#moodRow .mood').forEach(function (x) { x.classList.toggle('on', x.getAttribute('data-mood') === state.editing.mood); });
        updatePaperHead();
      };
    });
    $('#btnAddPhoto').onclick = function () { $('#photoInput').click(); };
    $('#photoInput').addEventListener('change', async function (ev) {
      var files = Array.prototype.slice.call(ev.target.files || []);
      if (!files.length) return;
      toast('사진을 압축하는 중…');
      for (var i = 0; i < files.length; i++) {
        try {
          var c = await compressImage(files[i]);
          state.editing.photos.push({ id: null, data: c.data });
        } catch (e) { toast('사진을 읽지 못했어요: ' + files[i].name, true); }
      }
      renderEditorPhotos();
      ev.target.value = '';
    });
    $('#btnDiaryRec').onclick = function () {
      if (rec.active && rec.kind === 'diary') stopRecording();
      else startRecording('diary');
    };
    $('#btnAudioDel').onclick = function () {
      if (state.editing) { state.editing.audio = null; renderEditorAudio(); }
    };

    /* 메모 시트 */
    $('#memoSheetClose').onclick = closeMemo;
    $('#memoBackdrop').onclick = closeMemo;

    /* 보관함 */
    var searchTimer = null;
    $('#searchInput').addEventListener('input', function (e) {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () {
        state.query = e.target.value;
        renderArchive();
      }, 140);
    });
    $('#searchClear').onclick = function () {
      $('#searchInput').value = ''; state.query = ''; renderArchive();
    };
    $$('#archiveCats .chip').forEach(function (b) {
      b.onclick = function () {
        state.archiveCat = b.getAttribute('data-cat');
        $$('#archiveCats .chip').forEach(function (x) { x.classList.toggle('on', x === b); });
        renderArchive();
      };
    });
    $('#exportTxt').onclick = exportTxt;
    $('#exportJson').onclick = exportJson;

    /* 설정 */
    $('#nickname').addEventListener('input', function (e) {
      state.nickname = e.target.value.trim();
      set(K.nick, state.nickname);
    });
    $('#keyToggle').onclick = function () {
      var k = $('#apiKey');
      k.type = k.type === 'password' ? 'text' : 'password';
      $('#keyToggle').textContent = k.type === 'password' ? '👁' : '🙈';
    };
    $('#btnSaveKey').onclick = function () {
      var key = $('#apiKey').value.trim();
      state.apiKey = key;
      set(K.key, key);
      setKeyStatus(key ? '키를 저장했어요. 연결 테스트로 확인해 보세요.' : (proxyAllowed() ? '내 키를 지웠어요. 이용권 AI(키 없이)로 동작해요.' : '키를 지웠어요. 기본 정리로 동작해요.'), key ? 'ok' : '');
      toast(key ? 'API 키를 저장했어요' : 'API 키를 지웠어요');
      syncPassUI();
    };
    $('#btnTestKey').onclick = testKey;
    $('#btnClearKey').onclick = function () {
      state.apiKey = '';
      set(K.key, '');
      $('#apiKey').value = '';
      setKeyStatus(proxyAllowed() ? '키를 지웠어요. 이용권 AI(키 없이)로 동작해요.' : '키를 지웠어요. 기본 정리로 동작해요.');
      toast('API 키를 지웠어요');
      syncPassUI();
    };
    /* AI 사용 방법 선택 시트 */
    if ($('#aiChoiceTrial')) $('#aiChoiceTrial').onclick = aiChoiceTrial;
    if ($('#aiChoiceKey')) $('#aiChoiceKey').onclick = aiChoiceKey;
    if ($('#aiChoiceClose')) $('#aiChoiceClose').onclick = closeAiChoice;
    if ($('#aiChoiceRule')) $('#aiChoiceRule').onclick = function () { closeAiChoice(); toast('기본 정리로 담았어요'); };
    if ($('#aiChoiceBackdrop')) $('#aiChoiceBackdrop').onclick = function (e) { if (e.target === $('#aiChoiceBackdrop')) closeAiChoice(); };
    $('#btnVoucher').onclick = function () {
      if (PLAY) return;
      var v = parseVoucher($('#voucherInput').value);
      var msg = $('#voucherMsg');
      if (!v.ok) { msg.textContent = v.msg; msg.className = 'voucher-msg err'; return; }
      var used = get(K.used, []) || [];
      if (used.indexOf(v.code) >= 0) { msg.textContent = '이미 등록한 코드예요.'; msg.className = 'voucher-msg err'; return; }
      activatePass(v.plan, v.code);
      msg.textContent = v.label + '이 등록됐어요. 이제 AI 정리가 무제한이에요.';
      msg.className = 'voucher-msg ok';
      $('#voucherInput').value = '';
      toast('이용권이 등록됐어요 🎉');
    };
    $('#planList').addEventListener('click', function (e) {
      var sku = e.target.closest('[data-sku]');
      if (sku) { openPlayPay(sku.getAttribute('data-sku')); return; }
      var b = e.target.closest('[data-plan]');
      if (b) openPay(b.getAttribute('data-plan'));
    });
    if ($('#btnPlayBuy')) $('#btnPlayBuy').onclick = playBuy;
    if ($('#btnRestorePurchases')) $('#btnRestorePurchases').onclick = restorePlay;
    $('#payClose').onclick = closePay;
    $('#payBackdrop').onclick = function (e) { if (e.target === $('#payBackdrop')) closePay(); };
    $('#copyAccount').onclick = function () {
      copyText(BANK.account);
      $('#bankAccount').textContent = BANK.account;
    };
    $('#btnBackup').onclick = exportJson;
    $('#btnRestore').onclick = function () { $('#restoreFile').click(); };
    $('#restoreFile').addEventListener('change', function (e) {
      var f = e.target.files[0];
      if (f) importJson(f);
      e.target.value = '';
    });
    $('#btnWipe').onclick = wipeAll;

    /* 사진 크게 보기 */
    bindLightbox();

    /* 일기 전체화면 보기 — 글자를 누르면 그 자리에서 이어 쓰기, 스티커를 누르면 그 자리에서 고치기 */
    rdBindInlineEdit();
    rdBindReaderDeco();
    $('#readerDone').onclick = function () { rdCommitEdit(); };
    $('#readerBack').onclick = function () {
      if (RD.edit) { rdCommitEdit(); return; }
      if (RD.decoDirty) rdDecoFlush();
      rdDecoClearSel();
      closeReader(false);
    };
    $('#readerPrev').onclick = function () {
      if (RD.edit) rdCommitEdit();
      if (RD.sel) rdDecoDeselect(true);
      rdGoTo(RD.idx - 1);
    };
    $('#readerNext').onclick = function () {
      if (RD.edit) rdCommitEdit();
      if (RD.sel) rdDecoDeselect(true);
      rdGoTo(RD.idx + 1);
    };
    $('#readerWrite').onclick = function () {
      if (RD.edit) rdCommitEdit();
      if (RD.sel) rdDecoDeselect(true);
      var e = RD.list[RD.idx];
      openEditor(null, e ? e.date : (state.selectedDate || todayStr()));
    };
    if ($('#rspClose')) $('#rspClose').onclick = function () { rdPickClose(); };
    if ($('#readerStickerPicker')) $('#readerStickerPicker').onclick = function (ev) {
      if (ev.target === this) rdPickClose();
    };
    rdBindSwipe();
    /* 키보드 ←/→ — 스티커를 골랐으면 스티커를 옮기고, 아니면 일기 넘김 (라이트박스·작성창·글자 편집 중엔 양보) */
    document.addEventListener('keydown', function (e) {
      if (!RD.open || lbIsOpen() || !$('#diarySheet').hidden || RD.edit) return;
      if (RD.sel) {
        var se = rdDecoEntry(RD.sel.i);
        var sd = se && se.deco ? se.deco[RD.sel.j] : null;
        if (!sd) return;
        if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); rdDecoAction('del'); return; }
        var stp = e.shiftKey ? 5 : 1;
        if (e.key === 'ArrowLeft') sd.x = Math.round(TH.clamp(sd.x - stp, 2, 98) * 10) / 10;
        else if (e.key === 'ArrowRight') sd.x = Math.round(TH.clamp(sd.x + stp, 2, 98) * 10) / 10;
        else if (e.key === 'ArrowUp') sd.y = Math.round(TH.clamp(sd.y - stp, 3, 97) * 10) / 10;
        else if (e.key === 'ArrowDown') sd.y = Math.round(TH.clamp(sd.y + stp, 3, 97) * 10) / 10;
        else return;
        e.preventDefault();
        rdDecoStyle(rdDecoItemEl(RD.sel.i, RD.sel.j), sd);
        rdDecoTouch(se);
        return;
      }
      if (e.key === 'ArrowLeft') { e.preventDefault(); rdGoTo(RD.idx - 1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); rdGoTo(RD.idx + 1); }
    });
    /* 안드로이드 뒤로가기(제스처·버튼) → 스티커·글자 편집 중이면 저장만, 아니면 전체화면 닫기 */
    window.addEventListener('popstate', function () {
      if (RD.expectPop) { RD.expectPop = false; return; }
      if (!RD.open) return;
      if (!$('#readerStickerPicker').hidden) {
        rdPickClose();
        try { history.pushState({ harudamReader: 1 }, ''); RD.histPushed = true; } catch (e) {}
        return;
      }
      if (RD.sel) {
        rdDecoDeselect(true);
        try { history.pushState({ harudamReader: 1 }, ''); RD.histPushed = true; } catch (e) {}
        return;
      }
      if (RD.edit) {
        rdCommitEdit();
        try { history.pushState({ harudamReader: 1 }, ''); RD.histPushed = true; } catch (e) {}
        return;
      }
      if (!$('#diarySheet').hidden) {
        closeEditor();
        try { history.pushState({ harudamReader: 1 }, ''); RD.histPushed = true; } catch (e) {}
        return;
      }
      if (lbIsOpen()) {
        closeLightbox();
        try { history.pushState({ harudamReader: 1 }, ''); RD.histPushed = true; } catch (e) {}
        return;
      }
      RD.histPushed = false;
      closeReader(true);
    });

    /* ESC로 시트 닫기 (라이트박스가 열려 있을 때는 라이트박스만 닫음) */
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (lbIsOpen()) return closeLightbox();
      if (!$('#readerStickerPicker').hidden) return rdPickClose();
      if (RD.sel) return rdDecoDeselect(true);
      if (RD.edit) return rdCommitEdit();
      if (!$('#payBackdrop').hidden) return closePay();
      if (!$('#diarySheet').hidden) return closeEditor();
      if (!$('#memoSheet').hidden) return closeMemo();
      if (RD.open) return closeReader(false);
    });

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) return;
      if (RD.edit) rdCommitEdit();
      if (RD.decoDirty) rdDecoFlush();
      if (rec.active) stopRecording();
    });
  }

  function compressImage(file) {
    return new Promise(function (resolve, reject) {
      if (!/^image\//.test(file.type)) { reject(new Error('이미지 파일이 아니에요')); return; }
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var max = 1280;
        var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
        if (w > h && w > max) { h = Math.round(h * max / w); w = max; }
        else if (h >= w && h > max) { w = Math.round(w * max / h); h = max; }
        var c = document.createElement('canvas');
        c.width = w; c.height = h;
        var ctx = c.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        try { resolve({ data: c.toDataURL('image/jpeg', 0.72), w: w, h: h }); }
        catch (e) { reject(e); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('사진을 읽지 못했어요')); };
      img.src = url;
    });
  }

  function renderAll() {
    renderMemos();
    renderTodos();
    renderBadge();
    renderDiary();
    renderArchive();
    renderSettings();
    updateMemoCount();
  }

  /* ─────────── 플레이 빌드 마무리 정리 ───────────
     결제 모달을 지우지 않고, 계좌·입금 안내 자리에 Google Play 결제 안내를 보여 줍니다. */
  function applyPlayMode() {
    if (!PLAY) return;
    var web = $('#payWeb'), play = $('#payPlay'), title = $('#payTitle');
    if (web) web.hidden = true;
    if (play) play.hidden = false;
    if (title) title.textContent = 'Google Play 결제';
    /* 계좌이체·이용권 코드는 플레이 앱에서 받지 않습니다 */
    var vmsg = $('#voucherMsg');
    if (vmsg) vmsg.textContent = '';
    var restore = $('#btnRestorePurchases');
    if (restore) restore.hidden = false;
    var pnote = $('#playPurchaseNote');
    if (pnote) pnote.hidden = false;
    var card = $('#passCard');
    if (card) {
      var h = card.querySelector('.card-h h3');
      if (h) h.textContent = '하루담 프리미엄';
    }
    var sub = document.querySelector('#view-settings .view-sub');
    if (sub) sub.textContent = 'AI 연결과 이용 현황을 관리해요.';
    /* 결제 모듈이 없는 예전 앱(v1.0.x)이면 잠그지 않고 업데이트 안내만 보여 줍니다 */
    if (PLAY && PLAY_LEGACY_FREE && !playBillingReady()) {
      var legacy = $('#playPurchaseNote');
      if (legacy) legacy.textContent = '앱을 최신 버전(v1.1.10)으로 업데이트하면 Google Play에서 프리미엄을 결제할 수 있어요. 지금은 모든 기능을 무료로 쓸 수 있어요.';
    }
    /* Play가 주는 현지 가격·무료 체험 여부를 받아 요금제 카드를 다시 그립니다 */
    if (window.HDBilling && window.HDBilling.supported()) {
      window.HDBilling.details().then(function () { renderPlans(); });
    }
  }

  /* ─────────── 시작 ─────────── */
  function init() {
    var defs = $('#stkDefs');
    if (defs) defs.innerHTML = ST.defs();
    loadState();
    bind();
    renderAll();
    applyPlayMode();
    startSplash();
    $('#appVersion').textContent = APP.version;
    var v = (location.hash || '').replace('#', '');
    go(v || 'record');
    if (state.apiKey) setKeyStatus('저장된 키로 연결돼 있어요. (끝 6자리 …' + state.apiKey.slice(-6) + ')', 'ok');

    if ('serviceWorker' in navigator && /^https?:/.test(location.protocol)) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () {});
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  /* 테스트·디버그용 (읽기 전용 참조) */
  window.HDApp = {
    state: state, parseVoucher: parseVoucher, vCheck: vCheck, quotaLeft: quotaLeft,
    APP: APP, PLANS: PLANS, go: go, openEditor: openEditor,
    organize: organizeMemo, rec: rec,
    openReader: openReader, reader: RD, closeReader: closeReader,
    isPremium: isPremium, openPay: openPay, openPlayPay: openPlayPay,
    playBuy: playBuy, restorePlay: restorePlay, syncPassUI: syncPassUI,
    play: PLAY, playFree: PLAY_FREE, billing: function () { return window.HDBilling || null; }
  };
})();
