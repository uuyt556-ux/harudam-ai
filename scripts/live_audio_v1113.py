#!/usr/bin/env python3
"""하루담 v1.1.13 — 라이브 배포본 점검 (Gemini 응답은 모킹)

확인 항목
  · 라이브 앱 버전이 1.1.13 이고, MAX_TRY 7 이 실려 있다
  · 서비스워커 캐시가 harudam-v1.1.13 으로 바뀌었다
  · 실제 MediaRecorder 녹음 → 받아쓰기 성공(기존 경로)
  · 앞 4개 모델이 503 → 5번째 모델로 정리 성공 (v1.1.13 핵심)
  · 전부 503 → 녹음은 그대로·혼잡 안내, '규칙 기반 정리로 대신했어요' 없음

  LD_LIBRARY_PATH=/workspace/work/pw-libs/usr/lib/x86_64-linux-gnu \
    python3 scripts/live_audio_v1113.py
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


def main():
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=t.CHROME, args=["--no-sandbox"])
        ctx, page, errors, calls = t.new_page(b, BASE, key=KEY)
        t.check("라이브: 콘솔 오류 없음", not errors, errors[:3])
        t.check("라이브: 앱 버전 1.1.13", page.evaluate("HDApp.APP.version") == "1.1.13",
                page.evaluate("HDApp.APP.version"))
        t.check("라이브: MAX_TRY 7", page.evaluate("HDGemini.MAX_TRY") == 7,
                page.evaluate("HDGemini.MAX_TRY"))
        sw = page.evaluate("""async () => {
            const rs = await navigator.serviceWorker.getRegistrations();
            const keys = await caches.keys();
            return {regs: rs.length, caches: keys};
        }""")
        t.check("라이브: 서비스워커 캐시 harudam-v1.1.13", "harudam-v1.1.13" in sw["caches"], sw)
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

        # 2) 앞 4개 모델 503 → 5번째로 성공
        n5 = {"n": 0}

        def h_503_then_ok(route, u, body, calls):
            n5["n"] += 1
            if n5["n"] <= 4:
                route.fulfill(status=503, content_type="application/json", body=json.dumps(
                    {"error": {"message": "The model is currently experiencing high demand. Please try again later."}}))
                return
            route.fulfill(status=200, content_type="application/json", body=json.dumps(t.envelope(t.AI_JSON)))

        ctx, page, errors, calls = t.new_page(b, BASE, key=KEY, handler=h_503_then_ok)
        t.set_audio(page, webm, dur=1)
        t0 = time.time()
        page.click("#btnOrganize")
        page.wait_for_function("() => !document.querySelector('#btnOrganize').disabled", timeout=40000)
        took = time.time() - t0
        t.check("라이브: 503 4번 뒤에도 결과 카드", page.locator("#organizeResult .res-card").count() == 1, n5)
        t.check("라이브: 5번째 후보로 성공", n5["n"] == 5, n5)
        t.check("라이브: 15초 안에 완료(503 대기 포함)", took < 15, "%.1fs" % took)
        ctx.close()

        # 3) 전부 503 → 혼잡·녹음 보관 안내
        def h_all503(route, u, body, calls):
            route.fulfill(status=503, content_type="application/json", body=json.dumps(
                {"error": {"message": "The model is overloaded. Please try again later."}}))

        ctx, page, errors, calls = t.new_page(b, BASE, key=KEY, handler=h_all503)
        t.set_audio(page, webm, dur=1)
        page.click("#btnOrganize")
        page.wait_for_function("() => !document.querySelector('#btnOrganize').disabled", timeout=60000)
        toast = page.locator("#toast").inner_text()
        t.check("라이브: 503 안내에 '규칙 기반' 없음", "규칙 기반" not in toast, toast)
        t.check("라이브: 혼잡·녹음 보관 안내", "혼잡" in toast and "녹음은 그대로" in toast, toast)
        ctx.close()
        b.close()
    ok = sum(1 for _, o, _ in t.results if o)
    print("\n%d/%d PASS" % (ok, len(t.results)))
    return 0 if ok == len(t.results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
