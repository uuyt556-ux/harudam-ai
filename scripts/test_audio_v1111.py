#!/usr/bin/env python3
"""하루담 v1.1.12 — 녹음 후 AI 받아쓰기 '멈춤' 회귀 검사 (Gemini 응답은 모킹)

검사 항목
  A. 실제 MediaRecorder 녹음(webm/opus) → WAV 변환 → transcript 채움 → 버튼 복구
  B. 진행 표시: 기다리는 동안 버튼에 'N초'가 올라간다 (멈춘 것처럼 보이지 않음)
  C. decodeAudioData 가 영영 안 끝나는 기기 → 변환 4초 안에 포기, 6초 안에 안내
  D. 모델이 영영 안 답하는 상황 → 1차 22초 + 2차 14초 = 42초 안에 버튼 복구(v1.1.12)
  E. JSON+오디오를 거절(400)하는 모델 → '받아적기만' 2차 경로로 성공
  F. thinkingConfig: 3.x lite 에는 붙이지 않고(v1.1.16), 2.0-flash 에도 넣지 않는다
  G. thinkingConfig 를 모르는 모델(400 Unknown name) → 필드 빼고 같은 모델 재시도
  H. 3분 초과 녹음 → 변환 시도 없이 바로 안내
  I. 글로만 정리(기존 동작) — 오디오 안 실림, 프롬프트 유지
  J. 설정 화면에 최근 음성 진단 문구 표시(기기 시간으로 표시)
  K. 1차 JSON 정리가 timeout 으로 끝나도 organize() 가 끝나지 않고 2차 받아적기로 성공한다
     (v1.1.11 의 폴백 누락 회귀 검사)
  L. 1차가 429(무료 한도)로 막혀도 2차 받아적기로 성공한다
  M. MAX_TRY 7 · candidates() 후보가 7개까지 나온다 (v1.1.13)
  N. 앞 4개 모델이 503 → 5번째 모델로 organize() 성공 (503 우회, v1.1.13)
  O. test() 가 전부 503 이면 안내문에 '규칙 기반 정리로 대신했어요' 가 없다 (v1.1.13)
  P. 오디오만 503 실패 → 혼잡 안내 + 녹음 보관 안내, '규칙 기반' 문구 없음 (v1.1.13)
  Q. 글 정리 503 실패 → 기본 정리 note 가 반복 없이 '기본 정리로 대신했어요' 한 번 (v1.1.13)
  R. 오디오만 전부 429 실패 → '무료 API 호출 한도를 넘었어요' 안내, '혼잡' 없음 (v1.1.14)
  S. 오디오만 429·503 섞여 실패 → 두 원인을 함께 안내(한도 + 혼잡) (v1.1.14)
  T. test() 가 전부 429 → '오늘 무료 호출 한도를 넘었어요 (429)' 안내, '혼잡' 없음 (v1.1.14)
  U. tryModels 에 429·503 섞임 → 마지막 오류(503)로 덮지 않고 '(429·503)' 두 원인 안내 (v1.1.14)
  V. 글 정리 429 실패 → 기본 정리 note 에 한도 초과 원인이 실림 (v1.1.14)

실행:
  LD_LIBRARY_PATH=/workspace/work/pw-libs/usr/lib/x86_64-linux-gnu \
    python3 scripts/test_audio_v1111.py
"""
import base64
import http.server
import json
import os
import socketserver
import subprocess
import tempfile
import threading
import time

from playwright.sync_api import sync_playwright

ROOT = "/workspace/work/harudam-ai"
PORT = 8902
CHROME = "/workspace/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome"
TMP = tempfile.mkdtemp(prefix="hd-v1111-")
results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(("PASS  " if ok else "FAIL  ") + name + (("  — " + str(detail)) if detail else ""), flush=True)


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def log_message(self, *a):
        pass


def serve():
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.TCPServer(("127.0.0.1", PORT), Handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def make_webm(seconds=1.2):
    out = os.path.join(TMP, "clip.webm")
    subprocess.run(["ffmpeg", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=%s" % seconds,
                    "-c:a", "libopus", "-b:a", "24k", out], check=True, capture_output=True)
    return out


def data_url(path, mime):
    with open(path, "rb") as f:
        return "data:%s;base64,%s" % (mime, base64.b64encode(f.read()).decode())


AI_JSON = {
    "transcript": "내일 아침까지 거래처에 견적서 보내고, 저녁에 쿠팡 광고 정산 확인하기",
    "title": "거래처 견적서 발송과 광고 정산",
    "summary": "내일 아침까지 거래처에 견적서를 보내고, 저녁에는 쿠팡 광고 정산을 확인하려고 합니다.",
    "category": "work",
    "tags": ["견적서", "거래처", "쿠팡", "광고", "정산"],
    "todos": [
        {"text": "거래처 견적서 보내기", "due": "2026-12-12", "priority": "urgent"},
        {"text": "쿠팡 광고 정산 확인하기", "due": None, "priority": "normal"},
    ],
    "points": ["견적서는 내일 아침까지", "저녁에 광고 정산 확인"],
    "minutes": "## 거래처 견적서 발송 — 정리 초안\n\n- 견적서 발송\n- 광고 정산",
    "blog": "제목: 견적서와 정산\n\n오늘 정리한 내용입니다.",
}

MODELS = {
    "models": [
        {"name": "models/gemini-2.5-flash-lite", "supportedGenerationMethods": ["generateContent"]},
        {"name": "models/gemini-2.0-flash", "supportedGenerationMethods": ["generateContent"]},
        {"name": "models/gemini-3.5-flash", "supportedGenerationMethods": ["generateContent"]},
    ]
}


def envelope(obj, raw=None):
    if raw is not None:
        parts = [{"text": raw}]
    else:
        parts = [{"text": json.dumps(obj, ensure_ascii=False)}]
    return {"candidates": [{"content": {"parts": parts}, "finishReason": "STOP"}]}


def new_page(browser, url, key=None, handler=None):
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True,
                              has_touch=True, locale="ko-KR", timezone_id="Asia/Seoul")
    page = ctx.new_page()
    errors, calls = [], []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))

    def route_handler(route):
        req = route.request
        u = req.url
        if "/v1beta/models" in u and ":generateContent" not in u:
            route.fulfill(status=200, content_type="application/json", body=json.dumps(MODELS))
            return
        if ":generateContent" in u:
            body = {}
            try:
                body = json.loads(req.post_data or "{}")
            except Exception:
                pass
            calls.append({"url": u, "body": body})
            if handler:
                handler(route, u, body, calls)
                return
            route.fulfill(status=200, content_type="application/json",
                          body=json.dumps(envelope(AI_JSON)))
            return
        route.continue_()

    page.route("**generativelanguage.googleapis.com/**", route_handler)
    page.goto(url, wait_until="load")
    page.wait_for_timeout(700)
    page.evaluate("document.querySelector('#splash') && document.querySelector('#splash').click()")
    page.wait_for_timeout(400)
    if key:
        page.evaluate("k => { localStorage.setItem('harudam.apiKey', JSON.stringify(k)); }", key)
        page.reload(wait_until="load")
        page.wait_for_timeout(600)
    return ctx, page, errors, calls


def btn(page):
    return page.evaluate("""() => { const b = document.querySelector('#btnOrganize');
        return {disabled: b.disabled, text: b.textContent.trim()}; }""")


def set_audio(page, url, mime="audio/webm;codecs=opus", dur=1, size=30000):
    page.evaluate("""a => { HDApp.rec.audio = {data: a.url, mime: a.mime, duration: a.dur, size: a.size};
        document.querySelector('#memoText').value = ''; }""",
                  {"url": url, "mime": mime, "dur": dur, "size": size})


def parts_of(call):
    return ((call["body"].get("contents") or [{}])[0] or {}).get("parts") or []


def page_fetch_delay(page, ms, payload=None):
    """페이지 안에서 generateContent 응답을 늦추거나 영영 안 주게 만든다(드라이버를 막지 않음)."""
    body = json.dumps(envelope(AI_JSON))
    page.evaluate("""cfg => {
        const real = window.fetch;
        window.fetch = function (u, o) {
            if (String(u).indexOf(':generateContent') >= 0) {
                if (cfg.ms === null) return new Promise(function () {});
                return new Promise(function (resolve) {
                    setTimeout(function () {
                        resolve({ ok: true, status: 200, text: function () { return Promise.resolve(cfg.body); } });
                    }, cfg.ms);
                });
            }
            return real(u, o);
        };
    }""", {"ms": ms, "body": body})


def page_fetch_first_stage(page, mode="hang",
                           raw_text="내일 아침까지 거래처에 견적서 보내고 저녁에 광고 정산 확인"):
    """1차(JSON 정리: responseSchema/MIME 있음)만 실패시키고 2차(받아적기)는 정상 응답.
       mode='hang' → 1차 응답을 영영 주지 않는다(모델당 한도 timeout)
       mode='busy' → 1차는 429(Resource exhausted)로 바로 막힌다"""
    env = json.dumps({"candidates": [{"content": {"parts": [{"text": raw_text}]}, "finishReason": "STOP"}]},
                     ensure_ascii=False)
    page.evaluate("""cfg => {
        const real = window.fetch;
        window.__fsCalls = [];
        window.fetch = function (u, o) {
            const s = String(u);
            if (s.indexOf(':generateContent') < 0) return real(u, o);
            let body = {};
            try { body = JSON.parse((o && o.body) || '{}'); } catch (e) {}
            const gc = body.generationConfig || {};
            const firstStage = !!(gc.responseSchema || gc.responseMimeType);
            const parts = ((body.contents || [{}])[0] || {}).parts || [];
            window.__fsCalls.push({url: s, hasSchema: firstStage, parts: parts});
            if (firstStage) {
                if (cfg.mode === 'busy') {
                    return Promise.resolve({ ok: false, status: 429, text: function () {
                        return Promise.resolve(JSON.stringify({ error: { message:
                            'Resource has been exhausted (e.g. check quota).' } })); } });
                }
                return new Promise(function () {});   /* 영영 응답 없음 → timeout */
            }
            return Promise.resolve({ ok: true, status: 200, text: function () {
                return Promise.resolve(cfg.env); } });
        };
    }""", {"mode": mode, "env": env})


def first_stage_calls(calls):
    return [c for c in calls if c.get("hasSchema")]


def second_stage_calls(calls):
    return [c for c in calls if not c.get("hasSchema")]


def page_calls(page):
    """page_fetch_first_stage 가 페이지 안에서 기록한 요청 목록"""
    return page.evaluate("window.__fsCalls || []")


def main():
    httpd = serve()
    base = "http://127.0.0.1:%d/index.html?nosplash=1" % PORT
    webm = data_url(make_webm(), "audio/webm;codecs=opus")
    key = "AIzaTEST-key-0123456789abcdef"

    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=CHROME, args=[
            "--no-sandbox", "--use-fake-ui-for-media-stream",
            "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"])
        browser = b

        # ── A/B. 실제 MediaRecorder 녹음 → 받아쓰기 (모킹 응답) ──
        ctx, page, errors, calls = new_page(browser, base, key=key)
        check("A1 콘솔 오류 없음", not errors, errors[:3])
        check("A2 버전 1.1.16", page.evaluate("HDApp.APP.version") == "1.1.16")
        page.evaluate("HDApp.go('record')")
        page.wait_for_timeout(300)
        ctx.grant_permissions(["microphone"])
        page.evaluate("document.querySelector('#recBtn').click()")
        page.wait_for_timeout(2500)
        page.evaluate("document.querySelector('#recBtn').click()")
        page.wait_for_timeout(1200)
        rec = page.evaluate("""() => ({has: !!(HDApp.rec.audio && HDApp.rec.audio.data),
            mime: HDApp.rec.audio && HDApp.rec.audio.mime,
            size: HDApp.rec.audio && HDApp.rec.audio.size})""")
        check("A3 실제 녹음 파일 생성", rec["has"] and rec["size"] > 1000, rec)
        t0 = time.time()
        page.click("#btnOrganize")
        seen = []
        for _ in range(24):
            st = btn(page)
            if not st["disabled"]:
                break
            seen.append(st["text"])
            page.wait_for_timeout(250)
        page.wait_for_function("() => !document.querySelector('#btnOrganize').disabled", timeout=40000)
        took = time.time() - t0
        st = btn(page)
        memo = page.evaluate("document.querySelector('#memoText').value")
        check("A4 버튼 복구", (not st["disabled"]) and st["text"] == "✨ AI 정리하기", st)
        check("A5 받아쓴 글이 메모에", memo.startswith("내일 아침까지 거래처에"), memo)
        check("A6 결과 카드", page.locator("#organizeResult .res-card").count() == 1)
        check("A7 할 일 2개", page.evaluate("HDApp.state.todos.length") == 2,
              page.evaluate("HDApp.state.todos.length"))
        parts = parts_of(calls[-1])
        inline = [p for p in parts if "inlineData" in p]
        check("A8 inlineData(audio/wav) 전송", bool(inline) and inline[0]["inlineData"]["mimeType"] == "audio/wav",
              [list(p) for p in parts])
        check("A9 5초 안에 끝남(모킹)", took < 5, "%.1fs" % took)
        page.evaluate("HDApp.go('settings')")
        page.wait_for_timeout(300)
        dg = page.locator("#audioDiag").inner_text()
        check("J1 설정에 최근 음성 진단 표시", "최근 음성" in dg, dg)
        j2 = page.evaluate("""() => {
            const d = JSON.parse(localStorage.getItem('harudam.lastAudioDiag') || '{}');
            const dt = new Date(d.at);
            const p = n => (n < 10 ? '0' : '') + n;
            const local = p(dt.getMonth() + 1) + '-' + p(dt.getDate()) + ' ' + p(dt.getHours()) + ':' + p(dt.getMinutes());
            const utc = d.at.replace('T', ' ').slice(5, 16);
            return {shown: document.querySelector('#audioDiag').textContent, local: local, utc: utc, tz: Intl.DateTimeFormat().resolvedOptions().timeZone};
        }""")
        check("J2 진단 시각이 기기 시간(KST)으로 표시(UTC 아님)",
              j2["local"] in j2["shown"] and j2["utc"] not in j2["shown"], j2)
        ctx.close()

        # ── B. 진행 표시 (모델이 2.5초 늦게 답할 때) ──
        ctx, page, errors, calls = new_page(browser, base, key=key)
        page_fetch_delay(page, 2500)
        set_audio(page, webm)
        t0 = time.time()
        page.click("#btnOrganize")
        seen = []
        while time.time() - t0 < 12:
            st = btn(page)
            seen.append(st["text"])
            if not st["disabled"]:
                break
            page.wait_for_timeout(400)
        check("B1 진행 표시에 '초'가 올라가 멈춘 것처럼 보이지 않음", any("초" in s for s in seen), seen[:4])
        check("B2 끝나면 버튼 문구 복구", btn(page)["text"] == "✨ AI 정리하기", btn(page))
        ctx.close()

        # ── F. thinkingConfig 세대별 적용 ──
        def h_think(route, u, body, calls):
            route.fulfill(status=200, content_type="application/json", body=json.dumps(envelope(AI_JSON)))

        ctx, page, errors, calls = new_page(browser, base, key=key, handler=h_think)
        set_audio(page, webm)
        page.click("#btnOrganize")
        page.wait_for_function("() => !document.querySelector('#btnOrganize').disabled", timeout=30000)
        gcs = [(c["url"].split("/models/")[1].split(":")[0], c["body"]["generationConfig"].get("thinkingConfig"))
               for c in calls]
        first = gcs[0] if gcs else ("", None)
        check("F1 첫 후보 3.x lite — thinking 은 붙이지 않는다(400 회피, v1.1.16)",
              first[0] == "gemini-3.5-flash-lite" and first[1] is None, gcs[:2])
        check("F2 2.0-flash 요청에는 thinkingConfig 없음(필드 미지원)",
              all(tc is None for m, tc in gcs if m == "gemini-2.0-flash"), gcs[:3])
        ctx.close()

        # ── G. thinkingConfig 모르는 모델 → 필드 빼고 재시도 ──
        state = {"n": 0}

        def h_unknown(route, u, body, calls):
            model = u.split("/models/")[1].split(":")[0]
            if "thinkingConfig" in (body.get("generationConfig") or {}):
                state["n"] += 1
                route.fulfill(status=400, content_type="application/json", body=json.dumps(
                    {"error": {"message": "Invalid JSON payload received. Unknown name \"thinkingConfig\""}}))
                return
            if "flash-lite" in model:
                # v1.1.16: lite 에는 thinking 을 붙이지 않으므로, 혼잡으로 넘겨 non-lite 에서 400 을 재현한다
                route.fulfill(status=503, content_type="application/json", body=json.dumps(
                    {"error": {"message": "high demand"}}))
                return
            route.fulfill(status=200, content_type="application/json", body=json.dumps(envelope(AI_JSON)))

        ctx, page, errors, calls = new_page(browser, base, key=key, handler=h_unknown)
        set_audio(page, webm)
        page.click("#btnOrganize")
        page.wait_for_function("() => !document.querySelector('#btnOrganize').disabled", timeout=30000)
        check("G1 Unknown name → 필드 제거 후 성공", state["n"] >= 1 and
              page.locator("#organizeResult .res-card").count() == 1, state)
        check("G2 필드를 빼고 부른 요청엔 thinkingConfig 없음",
              len(calls) >= 2
              and "thinkingConfig" not in (calls[-1]["body"].get("generationConfig") or {})
              and any("thinkingConfig" in (c["body"].get("generationConfig") or {}) for c in calls), len(calls))
        ctx.close()

        # ── E. JSON+오디오 400 → 받아적기만 2차 경로 ──
        def h_reject(route, u, body, calls):
            gc = body.get("generationConfig") or {}
            if gc.get("responseSchema") or gc.get("responseMimeType"):
                route.fulfill(status=400, content_type="application/json", body=json.dumps(
                    {"error": {"message": "audio input is not supported with response schema"}}))
                return
            route.fulfill(status=200, content_type="application/json",
                          body=json.dumps(envelope(None, raw="내일 아침까지 거래처에 견적서 보내고 저녁에 광고 정산 확인")))

        t0 = time.time()
        ctx, page, errors, calls = new_page(browser, base, key=key, handler=h_reject)
        set_audio(page, webm)
        page.click("#btnOrganize")
        page.wait_for_function("() => !document.querySelector('#btnOrganize').disabled", timeout=30000)
        took = time.time() - t0
        memo = page.evaluate("document.querySelector('#memoText').value")
        toast = page.locator("#toast").inner_text()
        check("E1 받아적기 2차 경로로 메모 채움", memo.startswith("내일 아침까지 거래처에"), memo)
        check("E2 결과 카드(기본 정리)", page.locator("#organizeResult .res-card").count() == 1)
        check("E3 진단에 AI 받아쓰기로 기록", "AI 받아쓰기" in page.evaluate(
            "HDApp.go('settings'), document.querySelector('#audioDiag').textContent"))
        check("E4 20초 안에 끝남", took < 20, "%.1fs" % took)
        ctx.close()

        # ── C. decodeAudioData 가 멈추는 기기 ──
        def h_ok(route, u, body, calls):
            route.fulfill(status=200, content_type="application/json", body=json.dumps(envelope(AI_JSON)))

        ctx, page, errors, calls = new_page(browser, base, key=key, handler=h_ok)
        page.evaluate("""() => {
            const AC = window.AudioContext;
            const fake = function () { return { state: 'running', sampleRate: 44100,
                decodeAudioData: function () { return new Promise(function () {}); },
                close: function () { return Promise.resolve(); },
                resume: function () {} }; };
            window.AudioContext = fake; window.webkitAudioContext = fake;
        }""")
        set_audio(page, webm)
        t0 = time.time()
        page.click("#btnOrganize")
        page.wait_for_function("() => !document.querySelector('#btnOrganize').disabled", timeout=30000)
        took = time.time() - t0
        cv = page.evaluate("HDGemini.lastConvert()")
        st = btn(page)
        check("C1 변환은 5초 안에 포기", cv["ms"] < 5000 and not cv["ok"], cv)
        check("C2 화면은 8초 안에 안내하고 버튼 복구", took < 8 and st["text"] == "✨ AI 정리하기",
              "%.1fs %s" % (took, st))
        check("C3 녹음은 그대로 두고 안내", "녹음은 그대로" in page.locator("#recHint").inner_text(),
              page.locator("#recHint").inner_text())
        ctx.close()

        # ── D. 모델이 영영 안 답하는 상황 → 1차 22초 + 2차 14초, 42초 안에 복구 ──
        ctx, page, errors, calls = new_page(browser, base, key=key)
        page_fetch_delay(page, None)
        set_audio(page, webm)
        t0 = time.time()
        page.click("#btnOrganize")
        seen = []
        while time.time() - t0 < 47:
            st = btn(page)
            seen.append(st["text"])
            if not st["disabled"]:
                break
            page.wait_for_timeout(400)
        took = time.time() - t0
        check("D1 아무리 느려도 45초 안에 버튼 복구", took < 45, "%.1fs" % took)
        check("D2 그동안 진행 초가 계속 올라감", any("초" in s for s in seen[1:]), seen[:3])
        check("D3 안내 후 녹음은 그대로", "녹음은 그대로" in page.locator("#recHint").inner_text(),
              page.locator("#recHint").inner_text())
        ctx.close()

        # ── H. 3분 초과 녹음 ──
        ctx, page, errors, calls = new_page(browser, base, key=key, handler=h_ok)
        set_audio(page, webm, dur=700, size=9 * 1024 * 1024)
        t0 = time.time()
        page.click("#btnOrganize")
        page.wait_for_function("() => !document.querySelector('#btnOrganize').disabled", timeout=15000)
        took = time.time() - t0
        toast = page.locator("#toast").inner_text()
        check("H1 3분 초과는 바로 안내", took < 4 and "3분" in toast, "%.1fs %s" % (took, toast))
        ctx.close()

        # ── I. 글로만 정리(기존 동작 유지) ──
        ctx, page, errors, calls = new_page(browser, base, key=key, handler=h_ok)
        page.fill("#memoText", "내일 아침까지 거래처에 견적서 보내고 저녁에 정산 확인")
        page.click("#btnOrganize")
        page.wait_for_function("() => !document.querySelector('#btnOrganize').disabled", timeout=30000)
        parts = parts_of(calls[-1])
        check("I1 글 정리엔 오디오 없음", len(parts) == 1 and "text" in parts[0], parts)
        txt = json.dumps(parts, ensure_ascii=False)
        check("I2 글 프롬프트 유지([메모] 포함)", "[메모]" in txt, txt[:100])
        check("I3 메모 글 유지", page.evaluate("document.querySelector('#memoText').value").startswith("내일 아침까지"))
        ctx.close()

        # ── K. 1차 JSON 정리가 timeout 으로 끝나도 2차 받아적기로 성공 (v1.1.11 폴백 누락) ──
        ctx, page, errors, calls = new_page(browser, base, key=key)
        page_fetch_first_stage(page, "hang")
        set_audio(page, webm)
        t0 = time.time()
        page.click("#btnOrganize")
        page.wait_for_function("() => !document.querySelector('#btnOrganize').disabled", timeout=60000)
        took = time.time() - t0
        memo = page.evaluate("document.querySelector('#memoText').value")
        st = btn(page)
        toast = page.locator("#toast").inner_text()
        fs, ss = first_stage_calls(page_calls(page)), second_stage_calls(page_calls(page))
        diag = page.evaluate("JSON.parse(localStorage.getItem('harudam.lastAudioDiag') || '{}')")
        check("K1 1차가 timeout 인데도 받아쓴 글이 메모에 채워짐", memo.startswith("내일 아침까지 거래처에"), memo)
        check("K2 결과 카드(기본 정리) · 버튼 복구", page.locator("#organizeResult .res-card").count() == 1
              and st["text"] == "✨ AI 정리하기", st)
        check("K3 1차(JSON) 요청 있었고, 2차는 스키마 없이 오디오와 함께 갔음",
              len(fs) >= 1 and len(ss) >= 1
              and any("inlineData" in p for p in ss[-1]["parts"]), (len(fs), len(ss)))
        check("K4 진단에 AI 받아쓰기로 기록", diag.get("mode") == "transcribe", diag)
        check("K5 1차 한도(22초)를 기다린 뒤 45초 안에 끝남", 20 < took < 45, "%.1fs" % took)
        check("K6 실패 안내(toast)로 끝나지 않음", "직접 적어" not in toast, toast)
        ctx.close()

        # ── L. 1차가 429 로 막혀도 2차 받아적기로 성공 ──
        ctx, page, errors, calls = new_page(browser, base, key=key)
        page_fetch_first_stage(page, "busy")
        set_audio(page, webm)
        t0 = time.time()
        page.click("#btnOrganize")
        page.wait_for_function("() => !document.querySelector('#btnOrganize').disabled", timeout=30000)
        took = time.time() - t0
        memo = page.evaluate("document.querySelector('#memoText').value")
        check("L1 429 후에도 받아쓴 글이 메모에 채워짐", memo.startswith("내일 아침까지 거래처에"), memo)
        ss = second_stage_calls(page_calls(page))
        check("L2 2차 받아적기 요청이 오디오와 함께 나감",
              bool(ss) and any("inlineData" in p for p in ss[-1]["parts"]), len(ss))
        check("L3 10초 안에 끝남", took < 10, "%.1fs" % took)
        ctx.close()

        # ── M. MAX_TRY 7 · candidates() 후보 7개 (v1.1.13) ──
        ctx, page, errors, calls = new_page(browser, base, key=key, handler=h_ok)
        cand = page.evaluate("""async k => {
            const c = await HDGemini.candidates(k);
            return {max: HDGemini.MAX_TRY, len: (c.list || []).length, all: (c.all || []).length,
                    list: c.list || [], pro: (c.list || []).filter(x => /pro/.test(x)).length};
        }""", key)
        check("M1 MAX_TRY 가 7 이상", cand["max"] >= 7, cand.get("max"))
        check("M2 candidates() 후보가 7개까지 나온다", cand["len"] >= 7, cand.get("list"))
        check("M3 후보에 pro 모델 없음", cand["pro"] == 0, cand.get("pro"))
        ctx.close()

        # ── N. 앞 4개 모델 503 → 5번째 모델로 성공 (v1.1.13) ──
        n5 = {"n": 0}

        def h_503_then_ok(route, u, body, calls):
            n5["n"] += 1
            if n5["n"] <= 4:
                route.fulfill(status=503, content_type="application/json", body=json.dumps(
                    {"error": {"message": "The model is currently experiencing high demand. Please try again later."}}))
                return
            route.fulfill(status=200, content_type="application/json", body=json.dumps(envelope(AI_JSON)))

        ctx, page, errors, calls = new_page(browser, base, key=key, handler=h_503_then_ok)
        set_audio(page, webm)
        t0 = time.time()
        page.click("#btnOrganize")
        page.wait_for_function("() => !document.querySelector('#btnOrganize').disabled", timeout=40000)
        took = time.time() - t0
        diag = page.evaluate("JSON.parse(localStorage.getItem('harudam.lastAudioDiag') || '{}')")
        toast = page.locator("#toast").inner_text()
        check("N1 503 4번 뒤에도 결과 카드(성공)", page.locator("#organizeResult .res-card").count() == 1, n5)
        check("N2 5번째 후보로 성공(받아쓰기 2차로 가지 않음)", n5["n"] == 5 and diag.get("mode") == "organize",
              (n5["n"], diag.get("mode")))
        check("N3 오류 안내(toast)로 끝나지 않음", "직접 적어" not in toast, toast)
        check("N4 15초 안에 끝남(503 대기 포함)", took < 15, "%.1fs" % took)
        ctx.close()

        # ── O. test() 전부 503 → 안내문에 '규칙 기반' 없음 (v1.1.13) ──
        def h_all503(route, u, body, calls):
            route.fulfill(status=503, content_type="application/json", body=json.dumps(
                {"error": {"message": "The model is overloaded. Please try again later."}}))

        ctx, page, errors, calls = new_page(browser, base, key=key, handler=h_all503)
        msg = page.evaluate("""async k => {
            try { await HDGemini.test(k); return 'NO-ERROR'; } catch (e) { return String(e.message || e); }
        }""", key)
        check("O1 연결 테스트 503 안내에 '규칙 기반 정리로 대신했어요' 없음",
              "규칙 기반 정리로 대신했어요" not in msg, msg)
        check("O2 503 안내가 혼잡·다시 시도 문구", "혼잡" in msg and "다시 시도" in msg and "503" in msg, msg)
        ctx.close()

        # ── P. 오디오만 503 실패 → 혼잡 안내(녹음 보관) (v1.1.13) ──
        ctx, page, errors, calls = new_page(browser, base, key=key, handler=h_all503)
        set_audio(page, webm)
        t0 = time.time()
        page.click("#btnOrganize")
        page.wait_for_function("() => !document.querySelector('#btnOrganize').disabled", timeout=60000)
        took = time.time() - t0
        toast = page.locator("#toast").inner_text()
        hint = page.locator("#recHint").inner_text()
        check("P1 오디오만 503 실패 → 혼잡 안내", "혼잡" in toast, toast)
        check("P2 안내에 '규칙 기반 정리로 대신했어요' 없음",
              "규칙 기반" not in toast and "규칙 기반" not in hint, (toast, hint))
        check("P3 녹음 보관·키보드 마이크 안내", "녹음은 그대로" in toast and "키보드 마이크" in toast, toast)
        check("P4 40초 안에 안내하고 버튼 복구", took < 40 and btn(page)["text"] == "✨ AI 정리하기",
              "%.1fs %s" % (took, btn(page)))
        ctx.close()

        # ── Q. 글 정리 503 실패 → 기본 정리 note 문구 (v1.1.13) ──
        ctx, page, errors, calls = new_page(browser, base, key=key, handler=h_all503)
        page.fill("#memoText", "내일 아침까지 거래처에 견적서 보내고 저녁에 정산 확인")
        page.click("#btnOrganize")
        page.wait_for_function("() => !document.querySelector('#btnOrganize').disabled", timeout=40000)
        note = page.locator("#organizeResult .res-card p.fine").first.inner_text()
        check("Q1 결과 카드(기본 정리)", page.locator("#organizeResult .res-card").count() == 1)
        check("Q2 note 에 '기본 정리로 대신했어요' 한 번", note.count("기본 정리로 대신했어요") == 1, note)
        check("Q3 note 에 '규칙 기반' 없음", "규칙 기반" not in note, note)
        ctx.close()

        # ── R/S/U/V. 429(한도) 와 503(혼잡) 안내 분리 (v1.1.14) ──
        def h_all429(route, u, body, calls):
            route.fulfill(status=429, content_type="application/json", body=json.dumps(
                {"error": {"message": "Resource has been exhausted (e.g. check quota)."}}))

        def h_mixed(first_n=3):
            """앞 first_n 번은 429, 그 뒤는 503 — 실제로 섞여 실패하는 상황"""
            def h(route, u, body, calls):
                if len(calls) <= first_n:
                    route.fulfill(status=429, content_type="application/json", body=json.dumps(
                        {"error": {"message": "Resource has been exhausted (e.g. check quota)."}}))
                    return
                route.fulfill(status=503, content_type="application/json", body=json.dumps(
                    {"error": {"message": "The model is currently experiencing high demand. Please try again later."}}))
            return h

        # R. 오디오만 전부 429 → 한도 안내
        ctx, page, errors, calls = new_page(browser, base, key=key, handler=h_all429)
        set_audio(page, webm)
        t0 = time.time()
        page.click("#btnOrganize")
        page.wait_for_function("() => !document.querySelector('#btnOrganize').disabled", timeout=60000)
        took = time.time() - t0
        toast = page.locator("#toast").inner_text()
        check("R1 오디오만 429 → 무료 API 호출 한도 안내", "무료 API 호출 한도" in toast, toast)
        check("R2 429 안내에 '혼잡' 없음", "혼잡" not in toast, toast)
        check("R3 429 안내에 새 키·녹음 보관 안내", "새 키" in toast and "녹음은 그대로" in toast, toast)
        check("R4 30초 안에 안내하고 버튼 복구", took < 30 and btn(page)["text"] == "✨ AI 정리하기",
              "%.1fs %s" % (took, btn(page)))
        ctx.close()

        # S. 오디오만 429·503 섞임 → 두 원인 함께 안내
        ctx, page, errors, calls = new_page(browser, base, key=key, handler=h_mixed(3))
        set_audio(page, webm)
        t0 = time.time()
        page.click("#btnOrganize")
        page.wait_for_function("() => !document.querySelector('#btnOrganize').disabled", timeout=60000)
        took = time.time() - t0
        toast = page.locator("#toast").inner_text()
        check("S1 429·503 섞임 → 한도와 혼잡을 함께 안내", "한도" in toast and "혼잡" in toast, toast)
        check("S2 세 번째 원인 문구(직접 적기)로 도망가지 않음", "직접 적거나" not in toast, toast)
        check("S3 40초 안에 안내하고 버튼 복구", took < 40 and btn(page)["text"] == "✨ AI 정리하기",
              "%.1fs %s" % (took, btn(page)))
        ctx.close()

        # T. test() 전부 429 → 한도 안내
        ctx, page, errors, calls = new_page(browser, base, key=key, handler=h_all429)
        msg = page.evaluate("""async k => {
            try { await HDGemini.test(k); return 'NO-ERROR'; } catch (e) { return String(e.message || e); }
        }""", key)
        check("T1 전부 429 → '오늘 무료 호출 한도를 넘었어요 (429)'",
              msg.startswith("오늘 무료 호출 한도를 넘었어요") and "(429)" in msg, msg)
        check("T2 429 안내에 '혼잡' 없음", "혼잡" not in msg, msg)
        ctx.close()

        # U. tryModels 에 429·503 섞임 → 마지막 오류로 덮지 않는다
        ctx, page, errors, calls = new_page(browser, base, key=key, handler=h_mixed(2))
        msg = page.evaluate("""async k => {
            try {
                await HDGemini.tryModels(k, {contents: [{role: 'user', parts: [{text: '연결 확인'}]}]},
                    ['gemini-2.5-flash-lite', 'gemini-2.0-flash', 'gemini-3.5-flash'],
                    {ms: 4000, deadline: Date.now() + 15000});
                return 'NO-ERROR';
            } catch (e) { return String(e.message || e); }
        }""", key)
        check("U1 섞임 → '(429·503)' 두 원인 표기", "(429·503)" in msg, msg)
        check("U2 섞임 → 한도·혼잡을 함께 안내", "한도" in msg and "혼잡" in msg, msg)
        ctx.close()

        # V. 글 정리 429 실패 → 기본 정리 note 에 한도 원인
        ctx, page, errors, calls = new_page(browser, base, key=key, handler=h_all429)
        page.fill("#memoText", "내일 아침까지 거래처에 견적서 보내고 저녁에 정산 확인")
        page.click("#btnOrganize")
        page.wait_for_function("() => !document.querySelector('#btnOrganize').disabled", timeout=40000)
        note = page.locator("#organizeResult .res-card p.fine").first.inner_text()
        check("V1 글 정리 429 note 에 한도 초과 원인", "한도를 넘" in note and "혼잡" not in note, note)
        check("V2 note 에 '기본 정리로 대신했어요' 한 번", note.count("기본 정리로 대신했어요") == 1, note)
        ctx.close()

        browser.close()

    httpd.shutdown()
    ok = sum(1 for _, o, _ in results if o)
    print("\n%d/%d PASS" % (ok, len(results)))
    return 0 if ok == len(results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
