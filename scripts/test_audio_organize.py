#!/usr/bin/env python3
"""하루담 v1.1.10 — 녹음 후 AI 정리(음성 직접 받아쓰기) · 멈춤 회귀 검사

재현하던 문제
  1) 안드로이드에서 실시간 받아쓰기가 비어(0자) 녹음만 남았을 때 → '(음성 메모)'로
     규칙 정리만 돌거나, Gemini 응답 본문이 멈추면 '정리하는 중…'이 영영 안 풀림.
  2) 응답 본문(res.text()) 읽기가 타임아웃 밖이라 요청이 매달리면 Promise가 끝나지 않음.

검사
  A. 오디오만 있고 메모 0자 → Gemini 요청에 inlineData(audio/wav)가 실제로 들어가고,
     돌려받은 transcript 가 #memoText 에 채워지고, 결과 카드가 뜨고 버튼이 풀린다.
  B. 녹음 파일(webm/opus)이 WAV 로 변환돼 전송된다(안드로이드 MediaRecorder 형식).
  C. Gemini 키가 없고 메모도 0자 → 의미 없는 규칙 정리 대신 안내 문구, 버튼 복구.
  D. 메모 글이 있고 AI가 실패 → 기본 정리로 대체, 버튼 복구.
  E. 응답 본문이 멈춘 요청은 모델당 한도에서 timeout 으로 끊긴다(body 포함 타임아웃).
  F. organize 가 영영 안 끝나도 화면 한도(AI_WAIT)에서 버튼이 풀린다.

실행:
  LD_LIBRARY_PATH=/workspace/work/pw-libs/usr/lib/x86_64-linux-gnu \
    python3 scripts/test_audio_organize.py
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
PORT = 8896
CHROME = "/workspace/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome"
results = []
TMP = tempfile.mkdtemp(prefix="hd-audio-")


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
    """안드로이드 MediaRecorder 와 같은 audio/webm;codecs=opus 파일"""
    out = os.path.join(TMP, "clip.webm")
    subprocess.run(
        ["ffmpeg", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=%s" % seconds,
         "-c:a", "libopus", "-b:a", "24k", out],
        check=True, capture_output=True)
    return out


def make_wav(seconds=0.6):
    out = os.path.join(TMP, "clip.wav")
    subprocess.run(
        ["ffmpeg", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=%s" % seconds,
         "-ac", "1", "-ar", "16000", out],
        check=True, capture_output=True)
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


def gemini_envelope(obj):
    return {
        "candidates": [{
            "content": {"parts": [{"text": json.dumps(obj, ensure_ascii=False)}]},
            "finishReason": "STOP",
        }]
    }


MODELS = {
    "models": [
        {"name": "models/gemini-2.5-flash-lite", "supportedGenerationMethods": ["generateContent"]},
        {"name": "models/gemini-2.0-flash", "supportedGenerationMethods": ["generateContent"]},
    ]
}


def new_page(browser, url, key=None, variant="ok"):
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True,
                              has_touch=True, locale="ko-KR")
    page = ctx.new_page()
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    calls = []

    def handle(route):
        req = route.request
        u = req.url
        if "/v1beta/models?" in u or u.endswith("/v1beta/models"):
            route.fulfill(status=200, content_type="application/json", body=json.dumps(MODELS))
            return
        if ":generateContent" in u:
            body = {}
            try:
                body = json.loads(req.post_data or "{}")
            except Exception:
                pass
            calls.append({"url": u, "body": body})
            if variant == "stall":
                # 헤더만 주고 본문을 끝내지 않는 응답 — 예전 코드는 여기서 영영 매달렸다
                route.fulfill(status=200, content_type="application/json",
                              body=json.dumps(gemini_envelope(AI_JSON)))
                return
            if variant == "fail":
                route.fulfill(status=500, content_type="application/json",
                              body=json.dumps({"error": {"message": "internal error"}}))
                return
            if variant == "empty-transcript":
                obj = dict(AI_JSON)
                obj["transcript"] = "…"
                obj["summary"] = ""
                route.fulfill(status=200, content_type="application/json",
                              body=json.dumps(gemini_envelope(obj), ensure_ascii=False))
                return
            route.fulfill(status=200, content_type="application/json",
                          body=json.dumps(gemini_envelope(AI_JSON)))
            return
        route.continue_()

    page.route("**generativelanguage.googleapis.com/**", handle)
    page.goto(url, wait_until="load")
    page.wait_for_timeout(700)
    page.evaluate("document.querySelector('#splash') && document.querySelector('#splash').click()")
    page.wait_for_timeout(500)
    if key:
        page.evaluate("k => { localStorage.setItem('harudam.apiKey', JSON.stringify(k)); }", key)
        page.reload(wait_until="load")
        page.wait_for_timeout(700)
    return ctx, page, errors, calls


def button_state(page):
    return page.evaluate("""() => {
        const b = document.querySelector('#btnOrganize');
        return {disabled: b.disabled, text: b.textContent.trim()};
    }""")


def main():
    httpd = serve()
    base = "http://127.0.0.1:%d/index.html?nosplash=1" % PORT
    webm_url = data_url(make_webm(), "audio/webm;codecs=opus")
    wav_url = data_url(make_wav(), "audio/wav")
    ok = True

    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])

        # ── A/B. 오디오만(0자) → 녹음 파일을 직접 받아쓰기 ──
        ctx, page, errors, calls = new_page(browser, base, key="AIzaTEST-key-0123456789abcdef")
        check("A1 콘솔 오류 없음", not errors, errors[:3])
        check("A2 웹 모드 무료 회원", page.evaluate("HDApp.isPremium()") is False)
        page.evaluate("""u => {
            HDApp.rec.audio = {data: u, mime: 'audio/webm;codecs=opus', duration: 1, size: 1000};
            document.querySelector('#memoText').value = '';
            document.querySelector('#recHint').textContent = '녹음 완료 · 00:01';
        }""", webm_url)
        t0 = time.time()
        page.click("#btnOrganize")
        page.wait_for_function(
            "() => !document.querySelector('#btnOrganize').disabled", timeout=60000)
        took = time.time() - t0
        st = button_state(page)
        memo = page.evaluate("document.querySelector('#memoText').value")
        check("A3 버튼이 풀리고 문구 복구", (not st["disabled"]) and st["text"] == "✨ AI 정리하기", st)
        check("A4 받아쓴 글이 메모 칸에 채워짐", memo.startswith("내일 아침까지 거래처에 견적서"), memo)
        check("A5 결과 카드 표시", page.locator("#organizeResult .res-card").count() == 1)
        check("A6 AI 정리 배지", "AI 정리" in page.locator("#organizeResult .res-badge").inner_text(),
              page.locator("#organizeResult .res-badge").inner_text())
        check("A7 할 일 2개 담김", page.evaluate("HDApp.state.todos.length") == 2,
              page.evaluate("JSON.stringify(HDApp.state.todos)"))
        # v1.1.15 — 내 키로 쓰는 AI는 무제한(횟수 차감 없음)
        check("A8 내 키는 무제한(횟수 차감 없음)", page.evaluate("HDApp.quotaLeft()") == 5,
              page.evaluate("HDApp.quotaLeft()"))
        sent = calls[-1]["body"] if calls else {}
        parts = ((sent.get("contents") or [{}])[0] or {}).get("parts") or []
        inline = [p for p in parts if "inlineData" in p]
        check("A9 요청에 inlineData 포함", len(inline) == 1, [list(p) for p in parts])
        if inline:
            check("A10 오디오가 WAV 로 변환됨", inline[0]["inlineData"]["mimeType"] == "audio/wav",
                  inline[0]["inlineData"]["mimeType"])
            raw = base64.b64decode(inline[0]["inlineData"]["data"][:400])
            check("A11 WAV 헤더 정상(RIFF/WAVE)", raw[:4] == b"RIFF" and raw[8:12] == b"WAVE", raw[:12])
        check("A12 프롬프트가 받아쓰기용", "transcript" in json.dumps(sent, ensure_ascii=False)[:4000],
              json.dumps(sent, ensure_ascii=False)[:120])
        check("A13 15초 안에 끝남", took < 15, "%.1fs" % took)
        page.screenshot(path=ROOT + "/scripts/shot-audio-organize.png", full_page=False)
        ctx.close()

        # ── G. 글로만 정리할 때는 오디오를 싣지 않는다(기존 동작 유지) ──
        ctx, page, errors, calls = new_page(browser, base, key="AIzaTEST-key-0123456789abcdef")
        page.fill("#memoText", "내일 아침까지 거래처에 견적서 보내고 저녁에 정산 확인")
        page.click("#btnOrganize")
        page.wait_for_function("() => !document.querySelector('#btnOrganize').disabled", timeout=30000)
        sent = calls[-1]["body"] if calls else {}
        parts = ((sent.get("contents") or [{}])[0] or {}).get("parts") or []
        check("G1 글 정리 요청에 inlineData 없음", len(parts) == 1 and "text" in parts[0], parts)
        txt = json.dumps(parts, ensure_ascii=False)
        check("G2 글 정리 프롬프트 유지(transcript 규칙 없음)", "transcript" not in txt and "[메모]" in txt, txt[:120])
        check("G3 메모 글 그대로 유지", page.evaluate("document.querySelector('#memoText').value")
              == "내일 아침까지 거래처에 견적서 보내고 저녁에 정산 확인")
        check("G4 가짜 '(음성 메모)' 안 씀", "(음성 메모)" not in page.evaluate(
            "document.querySelector('#organizeResult').innerText"))
        ctx.close()

        # ── C. Gemini 키 없음 + 메모 0자 → 안내, 규칙 정리 안 함 ──
        ctx, page, errors, calls = new_page(browser, base)
        page.evaluate("""u => {
            HDApp.rec.audio = {data: u, mime: 'audio/wav', duration: 1, size: 100};
        }""", wav_url)
        page.click("#btnOrganize")
        page.wait_for_timeout(1200)
        st = button_state(page)
        toast = page.locator("#toast").inner_text()
        check("C1 키 없이 오디오만 → 버튼 복구", (not st["disabled"]) and st["text"] == "✨ AI 정리하기", st)
        check("C2 안내 문구 표시", ("무료 체험" in toast) or ("내용을 직접" in toast) or ("Gemini 키" in toast), toast)
        check("C3 규칙 정리 결과 안 뜸", page.locator("#organizeResult .res-card").count() == 0)
        check("C4 할 일 안 생김", page.evaluate("HDApp.state.todos.length") == 0)
        check("C5 Gemini 호출 없음", len(calls) == 0, len(calls))
        ctx.close()

        # ── D. 메모 글 + AI 실패 → 기본 정리 ──
        ctx, page, errors, calls = new_page(browser, base, key="AIzaTEST-key-0123456789abcdef",
                                           variant="fail")
        page.fill("#memoText", "내일까지 거래처에 견적서 보내야 해")
        page.click("#btnOrganize")
        page.wait_for_function("() => !document.querySelector('#btnOrganize').disabled", timeout=30000)
        st = button_state(page)
        badge = page.locator("#organizeResult .res-badge").inner_text() if page.locator(
            "#organizeResult .res-badge").count() else ""
        check("D1 실패해도 버튼 복구", (not st["disabled"]) and st["text"] == "✨ AI 정리하기", st)
        check("D2 기본 정리로 대체", "기본 정리" in badge, badge)
        check("D3 결과 카드 있음", page.locator("#organizeResult .res-card").count() == 1)
        ctx.close()

        # ── E. 응답 본문이 멈춘 요청 → body 포함 타임아웃 ──
        ctx, page, errors, calls = new_page(browser, base, key="AIzaTEST-key-0123456789abcdef")
        res = page.evaluate("""async () => {
            const realFetch = window.fetch;
            window.fetch = (u, o) => Promise.resolve({
                ok: true, status: 200,
                text: () => new Promise(() => {})   // 본문이 영영 오지 않는 응답
            });
            const t0 = Date.now();
            try {
                await window.HDGemini.tryModels('k', {}, ['gemini-2.5-flash-lite'], {ms: 600});
                return {ok: true, ms: Date.now() - t0};
            } catch (e) {
                return {ok: false, msg: String(e && e.message), ms: Date.now() - t0};
            } finally { window.fetch = realFetch; }
        }""")
        check("E1 본문 멈춤도 timeout 으로 끝남", (not res["ok"]) and "timeout" in res.get("msg", ""), res)
        check("E2 2초 안에 끝남", res["ms"] < 2500, res["ms"])
        ctx.close()

        # ── F. AI가 영영 안 끝나도 화면 한도에서 버튼 복구 ──
        ctx, page, errors, calls = new_page(browser, base, key="AIzaTEST-key-0123456789abcdef")
        page.evaluate("() => { window.HDGemini.organize = function () { return new Promise(function () {}); }; }")
        page.fill("#memoText", "장보기 목록 정리하고 쿠팡 광고도 확인해야 해")
        t0 = time.time()
        page.click("#btnOrganize")
        page.wait_for_function("() => !document.querySelector('#btnOrganize').disabled", timeout=60000)
        took = time.time() - t0
        st = button_state(page)
        check("F1 멈춰도 버튼이 풀린다", (not st["disabled"]) and st["text"] == "✨ AI 정리하기", st)
        check("F2 30초대에 끝남(무한 대기 없음)", 25 < took < 40, "%.1fs" % took)
        check("F3 기본 정리로 대체", page.locator("#organizeResult .res-card").count() == 1)
        ctx.close()

        # ── H. 받아쓰기가 "…"(못 알아들음) → 가짜 메모로 정리하지 않고 안내 ──
        ctx, page, errors, calls = new_page(browser, base, key="AIzaTEST-key-0123456789abcdef",
                                           variant="empty-transcript")
        page.evaluate("""u => {
            HDApp.rec.audio = {data: u, mime: 'audio/wav', duration: 1};
            document.querySelector('#memoText').value = '';
        }""", wav_url)
        page.click("#btnOrganize")
        page.wait_for_function("() => !document.querySelector('#btnOrganize').disabled", timeout=30000)
        st = button_state(page)
        toast = page.locator("#toast").inner_text()
        check("H1 못 알아들으면 버튼 복구", (not st["disabled"]) and st["text"] == "✨ AI 정리하기", st)
        check("H2 안내 문구", "알아듣지 못했" in toast, toast)
        check("H3 메모 칸에 '…' 안 남음", page.evaluate("document.querySelector('#memoText').value") == "")
        check("H4 결과 카드 안 뜸", page.locator("#organizeResult .res-card").count() == 0)
        ctx.close()

        browser.close()

    httpd.shutdown()
    ok = all(o for _, o, _ in results)
    print("\n%d/%d PASS" % (sum(1 for _, o, _ in results if o), len(results)))
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
