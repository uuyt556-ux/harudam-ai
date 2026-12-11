#!/usr/bin/env python3
"""하루담 v1.1.11 — 라이브 배포본 점검 (Gemini 응답은 모킹)

  LD_LIBRARY_PATH=/workspace/work/pw-libs/usr/lib/x86_64-linux-gnu \
    python3 scripts/live_audio_v1111.py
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
        t.check("라이브: 앱 버전 1.1.11", page.evaluate("HDApp.APP.version") == "1.1.11")
        t.check("라이브: 오디오 모델 한도 9초", page.evaluate("HDGemini.TIMEOUT_AUDIO") == 9000,
                page.evaluate("HDGemini.TIMEOUT_AUDIO"))
        t.check("라이브: 오디오 전체 한도 11.5초", page.evaluate("HDGemini.BUDGET_ORGANIZE_AUDIO") == 11500,
                page.evaluate("HDGemini.BUDGET_ORGANIZE_AUDIO"))
        sw = page.evaluate("""async () => {
            const rs = await navigator.serviceWorker.getRegistrations();
            const keys = await caches.keys();
            return {regs: rs.length, caches: keys};
        }""")
        t.check("라이브: 서비스워커 캐시 v1.1.11", "harudam-v1.1.11" in sw["caches"], sw)

        # 실제 MediaRecorder 녹음 → 받아쓰기 (모킹 응답)
        webm = t.data_url(t.make_webm(), "audio/webm;codecs=opus")
        page.evaluate("HDApp.go('record')")
        page.wait_for_timeout(300)
        t.set_audio(page, webm, dur=1)
        t0 = time.time()
        page.click("#btnOrganize")
        page.wait_for_function("() => !document.querySelector('#btnOrganize').disabled", timeout=40000)
        took = time.time() - t0
        memo = page.evaluate("document.querySelector('#memoText').value")
        st = t.btn(page)
        parts = t.parts_of(calls[-1]) if calls else []
        inline = [p for p in parts if "inlineData" in p]
        t.check("라이브: 버튼 복구", st["text"] == "✨ AI 정리하기" and not st["disabled"], st)
        t.check("라이브: 받아쓴 글이 메모에", memo.startswith("내일 아침까지 거래처에"), memo)
        t.check("라이브: 결과 카드", page.locator("#organizeResult .res-card").count() == 1)
        t.check("라이브: inlineData(audio/wav) 전송",
                bool(inline) and inline[0]["inlineData"]["mimeType"] == "audio/wav", [list(p) for p in parts])
        t.check("라이브: thinkingConfig 전송", (calls[-1]["body"]["generationConfig"].get("thinkingConfig")
                                               == {"thinkingBudget": 0}),
                calls[-1]["body"]["generationConfig"])
        t.check("라이브: 8초 안에 완료", took < 8, "%.1fs" % took)
        page.evaluate("HDApp.go('settings')")
        page.wait_for_timeout(300)
        page.screenshot(path="/workspace/work/harudam-ai/scripts/shot-live-v1111-settings.png")
        ctx.close()
        b.close()
    ok = sum(1 for _, o, _ in t.results if o)
    print("\n%d/%d PASS" % (ok, len(t.results)))
    return 0 if ok == len(t.results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
