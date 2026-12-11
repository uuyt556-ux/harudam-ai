#!/usr/bin/env python3
"""실제 MediaRecorder 로 녹음한 오디오로 하루담 변환 경로를 계측한다 (Gemini 응답은 모킹).

  LD_LIBRARY_PATH=/workspace/work/pw-libs/usr/lib/x86_64-linux-gnu \
    python3 scripts/probe_real_audio.py
"""
import http.server
import json
import os
import socketserver
import threading
import time

from playwright.sync_api import sync_playwright

ROOT = "/workspace/work/harudam-ai"
PORT = 8901
CHROME = "/workspace/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome"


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


def main():
    httpd = serve()
    url = "http://127.0.0.1:%d/index.html?nosplash=1" % PORT
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=CHROME, args=[
            "--no-sandbox",
            "--use-fake-ui-for-media-stream",
            "--use-fake-device-for-media-stream",
            "--autoplay-policy=no-user-gesture-required",
        ])
        ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True,
                            has_touch=True, locale="ko-KR",
                            permissions=["microphone"])
        page = ctx.new_page()
        logs = []
        page.on("console", lambda m: logs.append(m.type + ": " + m.text))
        page.on("pageerror", lambda e: logs.append("pageerror: " + str(e)))
        page.goto(url, wait_until="load")
        page.wait_for_timeout(800)
        page.evaluate("HDApp.go('record')")
        page.wait_for_timeout(400)

        # 1) 실제 녹음 (getUserMedia + MediaRecorder)
        page.evaluate("document.querySelector('#recBtn').click()")
        page.wait_for_timeout(3000)
        page.evaluate("document.querySelector('#recBtn').click()")
        page.wait_for_timeout(1500)
        rec = page.evaluate("""() => {
            const r = HDApp.rec;
            return {
                active: r.active,
                hasAudio: !!(r.audio && r.audio.data),
                mime: r.audio && r.audio.mime,
                dur: r.audio && r.audio.duration,
                size: r.audio && r.audio.size,
                b64len: r.audio ? (r.audio.data || '').length : 0,
                head: r.audio ? String(r.audio.data).slice(0, 60) : '',
                audioTagDur: document.querySelector('#recAudio').duration,
                audioTagErr: (document.querySelector('#recAudio').error || {}).code || null,
                hint: document.querySelector('#recHint').textContent,
            };
        }""")
        print("REC:", json.dumps(rec, ensure_ascii=False, indent=1))

        # 2) toInlineAudio 변환 시간/결과
        conv = page.evaluate("""async () => {
            const t0 = performance.now();
            let out = null, err = '';
            try { out = await HDGemini.toInlineAudio(HDApp.rec.audio); }
            catch (e) { err = String(e && e.message); }
            const ms = Math.round(performance.now() - t0);
            if (!out) return {out: null, ms, err};
            const d = out.inlineData;
            const bin = atob(d.data.slice(0, 64));
            return {out: true, ms, err, mime: d.mimeType, b64: d.data.length,
                    head: bin.slice(0, 4) + '/' + bin.slice(8, 12)};
        }""")
        print("CONVERT:", json.dumps(conv, ensure_ascii=False, indent=1))

        # 3) AudioContext / OfflineAudioContext 상태
        env = page.evaluate("""async () => {
            const r = {ua: navigator.userAgent};
            try {
                const c = new AudioContext();
                r.ctxState = c.state;
                r.ctxRate = c.sampleRate;
                await c.close();
            } catch (e) { r.ctxErr = String(e); }
            try { r.oac = !!(window.OfflineAudioContext || window.webkitOfflineAudioContext); } catch (e) {}
            try {
                const o = new OfflineAudioContext(1, 16000, 16000);
                r.oac16k = !!o;
            } catch (e) { r.oac16kErr = String(e); }
            return r;
        }""")
        print("ENV:", json.dumps(env, ensure_ascii=False, indent=1))
        print("LOGS:", json.dumps(logs[-12:], ensure_ascii=False, indent=1))
        page.screenshot(path=ROOT + "/scripts/probe-record.png")
        ctx.close()
        b.close()
    httpd.shutdown()


if __name__ == "__main__":
    main()
