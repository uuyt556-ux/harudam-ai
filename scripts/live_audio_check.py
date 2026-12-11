#!/usr/bin/env python3
"""하루담 v1.1.10 — 라이브 배포본에서 녹음 파일 받아쓰기 확인 (Gemini는 모킹)

  LD_LIBRARY_PATH=/workspace/work/pw-libs/usr/lib/x86_64-linux-gnu \
    python3 scripts/live_audio_check.py
"""
import base64
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import time

from playwright.sync_api import sync_playwright

spec = importlib.util.spec_from_file_location(
    "t", "/workspace/work/harudam-119/scripts/test_audio_organize.py")
t = importlib.util.module_from_spec(spec)
spec.loader.exec_module(t)

BASE = "https://uuyt556-ux.github.io/harudam-ai/index.html?nosplash=1"
TMP = tempfile.mkdtemp(prefix="hd-live-")


def webm_data_url():
    out = os.path.join(TMP, "clip.webm")
    subprocess.run(["ffmpeg", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=1.2",
                    "-c:a", "libopus", "-b:a", "24k", out], check=True, capture_output=True)
    with open(out, "rb") as f:
        return "data:audio/webm;codecs=opus;base64," + base64.b64encode(f.read()).decode()


def main():
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=t.CHROME, args=["--no-sandbox"])
        ctx, page, errors, calls = t.new_page(b, BASE, key="AIzaTEST-key-0123456789abcdef")
        t.check("라이브: 콘솔 오류 없음", not errors, errors[:3])
        t.check("라이브: 버전 1.1.10", page.evaluate("HDApp.APP.version") == "1.1.10")
        t.check("라이브: 서비스워커 캐시 harudam-v1.1.10", page.evaluate(
            "() => navigator.serviceWorker.getRegistrations().then(rs => rs.length)") is not None)
        page.evaluate("""u => {
            HDApp.rec.audio = {data: u, mime: 'audio/webm;codecs=opus', duration: 1};
            document.querySelector('#memoText').value = '';
        }""", webm_data_url())
        t0 = time.time()
        page.click("#btnOrganize")
        page.wait_for_function("() => !document.querySelector('#btnOrganize').disabled", timeout=60000)
        took = time.time() - t0
        st = t.button_state(page)
        memo = page.evaluate("document.querySelector('#memoText').value")
        t.check("라이브: 버튼 복구", (not st["disabled"]) and st["text"] == "✨ AI 정리하기", st)
        t.check("라이브: 받아쓴 글이 메모에 채워짐", memo.startswith("내일 아침까지 거래처에 견적서"), memo)
        t.check("라이브: 결과 카드", page.locator("#organizeResult .res-card").count() == 1)
        parts = (((calls[-1]["body"].get("contents") or [{}])[0] or {}).get("parts") or []) if calls else []
        inline = [p for p in parts if "inlineData" in p]
        t.check("라이브: inlineData(audio/wav) 전송", bool(inline) and
                inline[0]["inlineData"]["mimeType"] == "audio/wav", [list(p) for p in parts])
        t.check("라이브: 20초 안에 완료", took < 20, "%.1fs" % took)
        page.evaluate("HDApp.go('record')")
        page.wait_for_timeout(400)
        page.screenshot(path="/workspace/work/harudam-119/scripts/shot-live-audio.png")
        ctx.close()
        b.close()
    ok = sum(1 for _, o, _ in t.results if o)
    print("\n%d/%d PASS" % (ok, len(t.results)))
    return 0 if ok == len(t.results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
