/* ============================================================
   하루담 — Gemini 연결 (사용자 본인 API 키)
   · /v1beta/models 동적 탐색 + 최신 Flash 우선 + 4개 이상 자동 폴백
   · 모든 요청 15초 타임아웃 → 실패 시 규칙 기반 정리로 즉시 대체
   ============================================================ */
(function (global) {
  'use strict';

  var BASE = 'https://generativelanguage.googleapis.com/v1beta';
  var TIMEOUT = 15000;
  var MAX_TRY = 4;
  var CACHE_KEY = 'harudam.models';
  var GOOD_KEY = 'harudam.modelGood';
  var TTL = 6 * 60 * 60 * 1000;

  /* 목록 조회가 실패해도 시도할 정적 후보 (2026-12 기준) */
  var FALLBACK = [
    'gemini-3.8-flash',
    'gemini-3.5-flash-lite',
    'gemini-3.6-flash',
    'gemini-3.5-flash',
    'gemini-3-flash',
    'gemini-2.5-flash-lite',
    'gemini-2.0-flash',
    'gemini-flash-latest'
  ];
  var SKIP = /(tts|image|imagen|embedding|embed|vision|learnlm|aqa|veo|native-audio|audio)/i;

  function sget(k) { try { return JSON.parse(sessionStorage.getItem(k)); } catch (e) { return null; } }
  function sset(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function fp(key) { return String(key || '').slice(-6); }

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

  function pick(list) {
    var seen = {}, out = [];
    (list || []).forEach(function (m) {
      var id = String((m && m.name) || '').replace(/^models\//, '');
      if (!id || seen[id] || SKIP.test(id)) return;
      var methods = (m && m.supportedGenerationMethods) || [];
      if (methods.indexOf('generateContent') === -1) return;
      seen[id] = true;
      out.push({ id: id, s: rank(id) });
    });
    out.sort(function (a, b) { return b.s - a.s; });
    return out.map(function (x) { return x.id; });
  }

  function fetchWithTimeout(url, opts, ms) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer;
    var o = Object.assign({}, opts || {});
    if (ctrl) o.signal = ctrl.signal;
    var p = fetch(url, o).then(function (res) { clearTimeout(timer); return res; }, function (err) {
      clearTimeout(timer);
      throw err;
    });
    var t = new Promise(function (_, reject) {
      timer = setTimeout(function () {
        if (ctrl) ctrl.abort();
        reject(new Error('timeout'));
      }, ms || TIMEOUT);
    });
    return Promise.race([p, t]);
  }

  async function discover(key, force) {
    var f = fp(key);
    var c = sget(CACHE_KEY);
    if (!force && c && c.fp === f && c.list && c.list.length && (Date.now() - (c.t || 0)) < TTL) return c.list;
    var found = [];
    try {
      var token = '';
      for (var page = 0; page < 3; page++) {
        var url = BASE + '/models?pageSize=1000&key=' + encodeURIComponent(key) +
          (token ? '&pageToken=' + encodeURIComponent(token) : '');
        var res = await fetchWithTimeout(url, { method: 'GET' }, TIMEOUT);
        if (!res.ok) break;
        var json = await res.json();
        found = found.concat(pick(json.models));
        token = json.nextPageToken || '';
        if (!token) break;
      }
    } catch (e) { /* 목록 실패 → 정적 후보 */ }
    if (found.length) sset(CACHE_KEY, { t: Date.now(), fp: f, list: found });
    return found;
  }

  async function candidates(key) {
    var f = fp(key);
    var found = await discover(key, false);
    var good = sget(GOOD_KEY);
    var goodId = good && good.fp === f ? good.id : '';
    var out = [], seen = {};
    [goodId].concat(found, FALLBACK).forEach(function (id) {
      id = String(id || '').replace(/^models\//, '');
      if (!id || seen[id]) return;
      seen[id] = true;
      out.push(id);
    });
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
  function apiError(status, txt) {
    var msg = errText(txt);
    if (status === 400 && /API key not valid|API_KEY_INVALID|invalid api key/i.test(msg)) return 'API 키가 올바르지 않아요. AI Studio에서 키를 다시 확인해 주세요.';
    if (status === 403) return '이 API 키로는 호출 권한이 없어요. (403) ' + msg;
    if (status === 429) return '오늘 무료 호출 한도를 넘었어요. 잠시 후 다시 시도해 주세요. (429)';
    if (status >= 500) return 'Gemini 서버가 잠시 응답하지 않아요. 규칙 기반 정리로 대신했어요.';
    return msg || ('Gemini 오류 (' + status + ')');
  }

  async function tryModels(key, body, models) {
    var last = '';
    for (var i = 0; i < models.length; i++) {
      var model = models[i];
      var res, txt;
      try {
        res = await fetchWithTimeout(BASE + '/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key), {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
        }, TIMEOUT);
      } catch (e) {
        throw new Error(e && e.message === 'timeout' ? 'timeout' : '인터넷 연결을 확인해 주세요.');
      }
      txt = await res.text();
      if (res.ok) {
        sset(GOOD_KEY, { fp: fp(key), id: model, t: Date.now() });
        return { model: model, text: txt };
      }
      var msg = errText(txt);
      if (modelGone(res.status, msg) && i < models.length - 1) { last = msg; continue; }
      if (modelGone(res.status, msg)) return { gone: true, msg: msg, tried: models.slice(0, i + 1) };
      throw new Error(apiError(res.status, txt));
    }
    return { gone: true, msg: last, tried: models };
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

  /* 메모 정리 요청 → {ok, data, model} 또는 throw */
  async function organize(key, text, today) {
    var prompt = (global.HDEngine ? global.HDEngine.PROMPT : '').replace('{{TODAY}}', today || '');
    var body = {
      contents: [{ role: 'user', parts: [{ text: prompt + '\n\n[메모]\n' + text }] }],
      generationConfig: {
        temperature: 0.35,
        maxOutputTokens: 2048,
        responseMimeType: 'application/json',
        responseSchema: global.HDEngine ? global.HDEngine.SCHEMA : undefined
      }
    };
    var c = await candidates(key);
    var r = await tryModels(key, body, c.list);
    if (!r.model) {
      await discover(key, true);
      var c2 = await candidates(key);
      var fresh = c2.all.filter(function (id) { return c.list.indexOf(id) === -1; }).slice(0, MAX_TRY);
      if (fresh.length) r = await tryModels(key, body, fresh);
    }
    if (!r.model) throw new Error('이 키로 쓸 수 있는 Gemini 모델을 찾지 못했어요. AI Studio에서 새 키를 만들어 주세요.');
    var json = readAnswer(r.text);
    return { data: json, model: r.model };
  }

  /* 연결 테스트: 모델 목록 + 짧은 생성 1회 */
  async function test(key) {
    if (!key || key.length < 20) throw new Error('API 키를 먼저 입력해 주세요.');
    var c = await candidates(key);
    if (!c.list.length) throw new Error('모델 목록을 받지 못했어요. 키와 인터넷 연결을 확인해 주세요.');
    var body = {
      contents: [{ role: 'user', parts: [{ text: '연결 확인. "하루담 연결됨"이라고만 답해.' }] }],
      generationConfig: { temperature: 0, maxOutputTokens: 32 }
    };
    var r = await tryModels(key, body, c.list.slice(0, 2));
    if (!r.model) throw new Error('모델은 보이지만 호출이 막혔어요. 새 API 키를 만들어 주세요.');
    return { model: r.model, candidates: c.all.length };
  }

  global.HDGemini = {
    TIMEOUT: TIMEOUT, organize: organize, test: test,
    discover: discover, candidates: candidates, extractJson: extractJson, readAnswer: readAnswer, FALLBACK: FALLBACK
  };
})(typeof window !== 'undefined' ? window : globalThis);
