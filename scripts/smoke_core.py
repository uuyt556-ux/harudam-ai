#!/usr/bin/env python3
"""하루담 v1.1.10 — 핵심 기능 스모크(메모·할 일·다이어리·설정) 웹 모드

billing.js 를 붙인 뒤 기존 기능이 그대로 동작하는지 최소 확인.
  LD_LIBRARY_PATH=/workspace/work/pw-libs/usr/lib/x86_64-linux-gnu python3 scripts/smoke_core.py
"""
import http.server
import socketserver
import threading

from playwright.sync_api import sync_playwright

ROOT = "/workspace/work/harudam-119"
PORT = 8897
CHROME = "/workspace/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome"
results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(("PASS  " if ok else "FAIL  ") + name + (("  — " + str(detail)) if detail else ""), flush=True)


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def log_message(self, *a):
        pass


def main():
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.TCPServer(("127.0.0.1", PORT), Handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True,
                                  has_touch=True, locale="ko-KR")
        page = ctx.new_page()
        errors = []
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
        page.goto("http://127.0.0.1:%d/index.html" % PORT, wait_until="load")
        page.wait_for_timeout(800)
        page.evaluate("document.querySelector('#splash') && document.querySelector('#splash').click()")
        page.wait_for_timeout(700)
        check("스플래시 닫힘", page.evaluate(
            "document.querySelector('#splash') ? document.querySelector('#splash').hidden : true"))
        check("콘솔 오류 없음", not errors, errors[:3])

        # 메모 저장
        page.fill("#memoText", "테스트 메모입니다")
        page.click("#btnSaveMemo")
        page.wait_for_timeout(500)
        check("메모 저장", page.evaluate("HDApp.state.memos.length") == 1,
              page.evaluate("JSON.stringify(HDApp.state.memos)"))
        # 할 일 추가
        page.evaluate("HDApp.go('todo')")
        page.wait_for_timeout(300)
        page.fill("#todoInput", "테스트 할 일")
        page.click("#todoAdd")
        page.wait_for_timeout(400)
        check("할 일 추가", page.evaluate("HDApp.state.todos.length") == 1,
              page.evaluate("JSON.stringify(HDApp.state.todos)"))
        # 다이어리 화면
        page.evaluate("HDApp.go('diary')")
        page.wait_for_timeout(500)
        check("다이어리 화면 열림", page.evaluate("document.querySelector('#view-diary').classList.contains('on')"))
        check("다이어리 칸반/달력 렌더", page.locator("#view-diary .card, #view-diary .diary-cal, #view-diary .cal-grid").count() >= 1)
        # 보관함
        page.evaluate("HDApp.go('archive')")
        page.wait_for_timeout(400)
        check("보관함에 메모·할 일 표시", page.locator("#archiveList [data-arch]").count() >= 2,
              page.locator("#archiveList").inner_text()[:80])
        # 설정
        page.evaluate("HDApp.go('settings')")
        page.wait_for_timeout(400)
        check("설정에 버전 1.1.10", page.locator("#appVersion").inner_text() == "1.1.10")
        check("설정에 이용권 카드", page.locator("#planList .plan").count() == 3)
        # 새로고침 후 데이터 유지
        page.reload(wait_until="load")
        page.wait_for_timeout(900)
        check("새로고침 후 메모 유지", page.evaluate("HDApp.state.memos.length") == 1)
        check("새로고침 후 콘솔 오류 없음", not errors, errors[:3])
        page.screenshot(path="/workspace/work/harudam-119/scripts/shot-web-settings.png")
        ctx.close()
        browser.close()
    httpd.shutdown()
    print("\n%d/%d PASS" % (sum(1 for _, ok, _ in results if ok), len(results)))
    return 0 if all(ok for _, ok, _ in results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
