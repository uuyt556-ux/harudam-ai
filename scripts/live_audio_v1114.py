#!/usr/bin/env python3
"""하루담 v1.1.14 — 라이브 배포본 점검 (Gemini 응답은 모킹)

확인 항목
  · 라이브 앱 버전이 1.1.14 이고, 서비스워커 캐시가 harudam-v1.1.14 로 바뀌었다
  · 실제 MediaRecorder 녹음 → 받아쓰기 성공(기존 경로)
  · 전부 429 → '무료 API 호출 한도를 넘었어요' 안내, '혼잡' 없음 (v1.1.14 핵심)
  · 전부 503 → 혼잡·녹음 보관 안내 (v1.1.13 문구 유지)
  · 429·503 섞임 → 두 원인을 함께 안내, ai.js 도 '(429·503)'

  LD_LIBRARY_PATH=/workspace/work/pw-libs/usr/lib/x86_64-linux-gnu \
    python3 scripts/live_audio_v1114.py
"""
import importlib.util
import json
import time

from playwright.sync_api import sync_playwright

spec = importlib.util.spec_from_file_location("t", "/workspace/work/harudam-ai/scripts/test_audio_v1111.py")
t = importlib.util.module_from_spec(spec)
spec.loader.exec_module(t)

BASE = "https://uuyt556-ux.github.io/harudam-ai/index.html?nosplash=1"
KEY = "AIzaTEST-key-0123456789abcdef"


def h_all429(route, u, body, calls):
    route.fulfill(status=429, content_type="application/json", body=json.dumps(
        {"error": {"message": "Resource has been exhausted (e.g. check quota)."}}))


def h_all503(route, u, body, calls):
    route.fulfill(status=503, content_type="application/json", body=json.dumps(
        {"error": {"message": "The model is overloaded. Please try again later."}}))


def h_mixed(first_n=3):
    def h(route, u, body, calls):
        if len(calls) <= first_n:
            route.fulfill(status=429, content_type="application/json", body=json.dumps(
                {"error": {"message": "Resource has been exhausted (e.g. check quota)."}}))
            return
        route.fulfill(status=503, content_type="application/json", body=json.dumps(
            {"error": {"message": "The model is currently experiencing high demand. Please try again later."}}))
    return h


def main():
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=t.CHROME, args=["--no-sandbox"])
        ctx, page, errors, calls = t.new_page(b, BASE, key=KEY)
        t.check("라이브: 콘솔 오류 없음", not errors, errors[:3])
        t.check("라이브: 앱 버전 1.1.14", page.evaluate("HDApp.APP.version") == "1.1.14",
                page.evaluate("HDApp.APP.version"))
        sw = page.evaluate("""async () => {
            const rs = await navigator.serviceWorker.getRegistrations();
            const keys = await caches.keys();
            return {regs: rs.length, caches: keys};
        }""")
        t.check("라이브: 서비스워커 캐시 harudam-v1.1.14", "harudam-v1.1.14" in sw["caches"], sw)
        webm = t.data_url(t.make_webm(), "audio/webm;codecs=opus")

        # 1) 기존 경로 — 녹음 → 받아쓰기
        page.evaluate("HDApp.go('record')")
        page.wait_for_timeout(300)
        t.set_audio(page, webm, dur=1)
        t0 = time.time()
        page.click("#btnOrganize")
        page.wait_for_function("() => !document.querySelector('#btnOrganize').disabled", timeout=45000)
        took = time.time() - t0
        memo = page.evaluate("document.querySelector('#memoText').value")
        t.check("라이브: 받아쓴 글이 메모에", memo.startswith("내일 아침까지 거래처에"), memo)
        t.check("라이브: 결과 카드", page.locator("#organizeResult .res-card").count() == 1)
        t.check("라이브: 8초 안에 완료", took < 8, "%.1fs" % took)
        ctx.close()

        # 2) 전부 429 → 한도 안내 (v1.1.14 핵심)
        ctx, page, errors, calls = t.new_page(b, BASE, key=KEY, handler=h_all429)
        t.set_audio(page, webm, dur=1)
        page.click("#btnOrganize")
        page.wait_for_function("() => !document.querySelector('#btnOrganize').disabled", timeout=60000)
        toast = page.locator("#toast").inner_text()
        t.check("라이브: 429 → 무료 API 호출 한도 안내", "무료 API 호출 한도" in toast, toast)
        t.check("라이브: 429 안내에 '혼잡' 없음", "혼잡" not in toast, toast)
        t.check("라이브: 429 안내에 새 키·녹음 보관", "새 키" in toast and "녹음은 그대로" in toast, toast)
        msg429 = page.evaluate("""async k => {
            try { await HDGemini.test(k); return 'NO-ERROR'; } catch (e) { return String(e.message || e); }
        }""", KEY)
        t.check("라이브: test() 전부 429 → '(429)' 한도 안내",
                "(429)" in msg429 and "혼잡" not in msg429, msg429)
        ctx.close()

        # 3) 전부 503 → 혼잡 안내 유지
        ctx, page, errors, calls = t.new_page(b, BASE, key=KEY, handler=h_all503)
        t.set_audio(page, webm, dur=1)
        page.click("#btnOrganize")
        page.wait_for_function("() => !document.querySelector('#btnOrganize').disabled", timeout=60000)
        toast = page.locator("#toast").inner_text()
        t.check("라이브: 503 → 혼잡·녹음 보관 안내", "혼잡" in toast and "녹음은 그대로" in toast, toast)
        t.check("라이브: 503 안내에 '한도' 없음", "한도" not in toast, toast)
        ctx.close()

        # 4) 429·503 섞임 → 두 원인 함께
        ctx, page, errors, calls = t.new_page(b, BASE, key=KEY, handler=h_mixed(2))
        msg = page.evaluate("""async k => {
            try {
                await HDGemini.tryModels(k, {contents: [{role: 'user', parts: [{text: '연결 확인'}]}]},
                    ['gemini-2.5-flash-lite', 'gemini-2.0-flash', 'gemini-3.5-flash'],
                    {ms: 4000, deadline: Date.now() + 15000});
                return 'NO-ERROR';
            } catch (e) { return String(e.message || e); }
        }""", KEY)
        t.check("라이브: 섞임 → '(429·503)' 두 원인", "(429·503)" in msg, msg)
        ctx.close()
        b.close()
    ok = sum(1 for _, o, _ in t.results if o)
    print("\n%d/%d PASS" % (ok, len(t.results)))
    return 0 if ok == len(t.results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
