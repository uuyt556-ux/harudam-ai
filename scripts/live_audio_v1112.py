#!/usr/bin/env python3
"""하루담 v1.1.12 — 라이브 배포본 점검 (Gemini 응답은 모킹)

확인 항목
  · 라이브 앱 버전이 1.1.12 이고, 새 시간 한도(12s/22s/10s/14s)가 실려 있다
  · 서비스워커 캐시가 harudam-v1.1.12 로 바뀌었다
  · 실제 MediaRecorder 녹음 → 받아쓰기 성공(기존 경로)
  · 1차 JSON 정리가 timeout 이어도 2차 받아적기로 성공한다 (v1.1.12 수정 핵심)

  LD_LIBRARY_PATH=/workspace/work/pw-libs/usr/lib/x86_64-linux-gnu \
    python3 scripts/live_audio_v1112.py
"""
import importlib.util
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
        t.check("라이브: 앱 버전 1.1.12", page.evaluate("HDApp.APP.version") == "1.1.12",
                page.evaluate("HDApp.APP.version"))
        budgets = page.evaluate("""() => ({ta: HDGemini.TIMEOUT_AUDIO, bo: HDGemini.BUDGET_ORGANIZE_AUDIO,
            tt: HDGemini.TIMEOUT_TRANSCRIBE, bt: HDGemini.BUDGET_TRANSCRIBE})""")
        t.check("라이브: 녹음 모델당 12초 · 1차 22초",
                budgets.get("ta") == 12000 and budgets.get("bo") == 22000, budgets)
        t.check("라이브: 받아적기 모델당 10초 · 2차 14초",
                budgets.get("tt") == 10000 and budgets.get("bt") == 14000, budgets)
        sw = page.evaluate("""async () => {
            const rs = await navigator.serviceWorker.getRegistrations();
            const keys = await caches.keys();
            return {regs: rs.length, caches: keys};
        }""")
        t.check("라이브: 서비스워커 캐시 harudam-v1.1.12", "harudam-v1.1.12" in sw["caches"], sw)

        # 1) 기존 경로 — 실제 MediaRecorder 녹음 → 받아쓰기
        webm = t.data_url(t.make_webm(), "audio/webm;codecs=opus")
        page.evaluate("HDApp.go('record')")
        page.wait_for_timeout(300)
        t.set_audio(page, webm, dur=1)
        t0 = time.time()
        page.click("#btnOrganize")
        page.wait_for_function("() => !document.querySelector('#btnOrganize').disabled", timeout=45000)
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
        t.check("라이브: thinkingConfig 전송",
                calls[-1]["body"]["generationConfig"].get("thinkingConfig") == {"thinkingBudget": 0},
                calls[-1]["body"]["generationConfig"] if calls else None)
        t.check("라이브: 8초 안에 완료", took < 8, "%.1fs" % took)
        ctx.close()

        # 2) v1.1.12 핵심 — 1차가 timeout 이어도 2차 받아적기로 성공
        ctx, page, errors, calls = t.new_page(b, BASE, key=KEY)
        t.page_fetch_first_stage(page, "hang")
        t.set_audio(page, webm, dur=1)
        t0 = time.time()
        page.click("#btnOrganize")
        page.wait_for_function("() => !document.querySelector('#btnOrganize').disabled", timeout=60000)
        took = time.time() - t0
        memo = page.evaluate("document.querySelector('#memoText').value")
        diag = page.evaluate("JSON.parse(localStorage.getItem('harudam.lastAudioDiag') || '{}')")
        fs = t.first_stage_calls(t.page_calls(page))
        ss = t.second_stage_calls(t.page_calls(page))
        t.check("라이브: 1차 timeout 후에도 받아쓴 글이 메모에", memo.startswith("내일 아침까지 거래처에"), memo)
        t.check("라이브: 진단에 AI 받아쓰기(transcribe)", diag.get("mode") == "transcribe", diag)
        t.check("라이브: 1차(JSON) → 2차(스키마 없이·오디오) 순서",
                len(fs) >= 1 and len(ss) >= 1 and any("inlineData" in p for p in ss[-1]["parts"]),
                (len(fs), len(ss)))
        t.check("라이브: 45초 안에 완료", took < 45, "%.1fs" % took)
        page.evaluate("HDApp.go('settings')")
        page.wait_for_timeout(300)
        page.screenshot(path="/workspace/work/harudam-ai/scripts/shot-live-v1112-settings.png")
        ctx.close()
        b.close()
    ok = sum(1 for _, o, _ in t.results if o)
    print("\n%d/%d PASS" % (ok, len(t.results)))
    return 0 if ok == len(t.results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
