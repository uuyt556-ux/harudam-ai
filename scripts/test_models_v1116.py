#!/usr/bin/env python3
"""하루담 v1.1.16 — 본인 키 경로 모델 우선순위·400 방어 회귀 검사 (Gemini 응답은 모킹)

배경 (2026-12 실측)
  · gemini-2.5-flash-lite·2.0-flash·2.5-flash 는 새 키에 404
    ("no longer available to new users").
  · gemini-3.5-flash-lite·gemini-flash-lite-latest 가 0.7~0.9초로 가장 빠르고
    JSON 스키마(responseSchema)도 그대로 받는다.
  · 3.x flash 중 3.8-flash 는 503(혼잡), 3.7-flash 는 40초 넘게 지연.
  · 3.x lite 는 thinkingConfig{thinkingBudget:0} 를 400
    "Request contains an invalid argument." 로 거절한다.

검사
  A. 후보 첫 자리가 3.x lite — 2.5-flash-lite·2.0-flash 는 맨 뒤, 후보는 7개
  B. 모델 목록 조회 실패 → 정적 후보(FALLBACK) 첫 자리도 3.x lite
  C. 첫 후보 404 → 다음 후보로 넘어가 organize 성공 (예전: 404 뒤 늦게 성공)
  D. 어떤 모델이 400 "invalid argument" → 치명 오류가 아니라 다음 모델로 넘어감
  E. 3.x lite 에는 thinkingConfig 를 붙이지 않는다 (400 낭비 요청 없음)
  F. thinkingConfig 를 거절하는 모델 → 필드 빼고 같은 모델 재시도로 성공,
     그 모델은 다음 호출부터 thinking 을 다시 붙이지 않는다(기억)
  G. 후보 전부 429 → 한도 안내(429) 유지 (v1.1.14 회귀)
  H. 후보 전부 503 → 0.5초 대기 후 첫 후보 재시도로 성공 (v1.1.13 회귀)
  I. 본인 키 없이 이용권(프록시)만 있으면 프록시로만 부른다 (v1.1.15 회귀)

실행:
  LD_LIBRARY_PATH=/workspace/work/pw-libs/usr/lib/x86_64-linux-gnu \\
    python3 scripts/test_models_v1116.py
"""
import http.server
import json
import os
import socketserver
import threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8904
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


AI_JSON = {
    "transcript": "내일 오후 세 시에 병원 예약, 우유 사기",
    "title": "병원 예약과 장보기",
    "summary": "내일 오후 3시 병원 예약이 있고 우유를 사야 합니다.",
    "category": "life",
    "tags": ["병원", "장보기"],
    "todos": [{"text": "병원 예약", "due": "2026-12-16", "priority": "urgent"},
              {"text": "우유 사기", "due": None, "priority": "normal"}],
    "points": ["내일 15시 병원"],
    "minutes": "## 병원 예약\n\n- 15시",
    "blog": "제목: 병원과 장보기",
}

MODELS = {"models": [
    {"name": "models/gemini-4-argon", "supportedGenerationMethods": ["generateContent"]},
    {"name": "models/gemini-3.8-flash", "supportedGenerationMethods": ["generateContent"]},
    {"name": "models/gemini-3.6-flash", "supportedGenerationMethods": ["generateContent"]},
    {"name": "models/gemini-3.5-flash-lite", "supportedGenerationMethods": ["generateContent"]},
    {"name": "models/gemini-3.5-transcribe", "supportedGenerationMethods": ["generateContent"]},
    {"name": "models/gemini-2.5-flash-lite", "supportedGenerationMethods": ["generateContent"]},
    {"name": "models/gemini-2.0-flash", "supportedGenerationMethods": ["generateContent"]},
    {"name": "models/gemini-flash-lite-latest", "supportedGenerationMethods": ["generateContent"]},
]}

MSG_400 = "Request contains an invalid argument."


def envelope(obj):
    return {"candidates": [{"content": {"parts": [{"text": json.dumps(obj, ensure_ascii=False)}]},
                            "finishReason": "STOP"}]}


def ok_body():
    return json.dumps(envelope(AI_JSON), ensure_ascii=False)


def err_body(status, msg):
    return json.dumps({"error": {"code": status, "message": msg}})


def new_page(browser, handler, models=MODELS, proxy=None):
    """handler(route, url, body, calls) 로 모델 호출을 가로챈다."""
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, locale="ko-KR",
                              timezone_id="Asia/Seoul")
    page = ctx.new_page()
    errors, calls = [], []
    page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))

    def route_handler(route):
        u = route.request.url
        if "/v1beta/models" in u and ":generateContent" not in u:
            if models is None:
                route.fulfill(status=500, content_type="application/json", body='{"error":{"code":500}}')
            else:
                route.fulfill(status=200, content_type="application/json", body=json.dumps(models))
            return
        if ":generateContent" in u:
            body = {}
            try:
                body = json.loads(route.request.post_data or "{}")
            except Exception:
                pass
            model = u.split("/models/")[1].split(":generateContent")[0]
            calls.append({"model": model, "body": body})
            handler(route, u, body, calls)
            return
        route.continue_()

    page.route("**generativelanguage.googleapis.com/**", route_handler)
    page.goto("http://127.0.0.1:%d/scripts/harness_ai.html" % PORT)
    page.wait_for_function("typeof window.HDGemini === 'object'", timeout=10000)
    return page, calls, errors


KEY = "AIzaTESTKEY000000000000000000000000000"


def main():
    httpd = serve()
    with sync_playwright() as p:
        b = p.chromium.launch()

        # ── A. 후보 순서 ────────────────────────────────────────
        def all_ok(route, u, body, calls):
            route.fulfill(status=200, content_type="application/json", body=ok_body())

        page, calls, errors = new_page(b, all_ok)
        c = page.evaluate("async ({key}) => { localStorage.clear(); sessionStorage.clear();"
                          "const r = await HDGemini.candidates(key); return r.list; }", {"key": KEY})
        check("A1 후보 첫 자리가 3.x lite", c and c[0] == "gemini-3.5-flash-lite", c[:1])
        check("A2 후보는 7개", len(c) == 7, len(c))
        check("A3 2.5-flash-lite 는 맨 뒤쪽", "gemini-2.5-flash-lite" in c and c.index("gemini-2.5-flash-lite") >= 5, c)
        check("A4 2.0-flash 는 더 뒤", "gemini-2.0-flash" in c and c.index("gemini-2.0-flash") > c.index("gemini-2.5-flash-lite"), c)
        check("A5 gemini-4 계열은 후보에 없음", not any(x.startswith("gemini-4") for x in c), c)
        check("A6 페이지 오류 없음", not errors, errors)
        page.close()

        # ── B. 목록 조회 실패 → 정적 후보 ────────────────────────
        page, calls, errors = new_page(b, all_ok, models=None)
        fb = page.evaluate("async ({key}) => { localStorage.clear(); sessionStorage.clear();"
                           "const r = await HDGemini.candidates(key); return r.list; }", {"key": KEY})
        check("B1 목록 실패해도 3.x lite 가 첫 후보", fb and fb[0] == "gemini-3.5-flash-lite", fb[:2])
        check("B2 정적 후보에도 후보가 채워짐", len(fb) >= 4, len(fb))
        page.close()

        # ── C. 첫 후보 404 → 다음 모델로 성공 ────────────────────
        def first_404(route, u, body, calls):
            if len(calls) == 1:
                route.fulfill(status=404, content_type="application/json",
                              body=err_body(404, "This model models/gemini-3.5-flash-lite is no longer available."))
            else:
                route.fulfill(status=200, content_type="application/json", body=ok_body())

        page, calls, errors = new_page(b, first_404)
        r = page.evaluate("""async ({key}) => {
            localStorage.clear(); sessionStorage.clear();
            const t = performance.now();
            const r = await HDGemini.organize(key, '내일 오후 3시 병원 예약. 우유 사기.', '2026-12-15');
            return {model: r.model, ms: Math.round(performance.now()-t), title: r.data && r.data.title};
        }""", {"key": KEY})
        check("C1 404 뒤 다음 후보로 성공", r["model"] and r["model"] != "gemini-3.5-flash-lite", r)
        check("C2 정리 결과가 채워짐", r["title"] == AI_JSON["title"], r.get("title"))
        check("C3 404 는 한 번만 소비", len(calls) == 2, [x["model"] for x in calls])
        page.close()

        # ── D. 400 invalid argument → 치명 오류 아님 ─────────────
        def first_400(route, u, body, calls):
            if len(calls) == 1:
                route.fulfill(status=400, content_type="application/json", body=err_body(400, MSG_400))
            else:
                route.fulfill(status=200, content_type="application/json", body=ok_body())

        page, calls, errors = new_page(b, first_400)
        d = page.evaluate("""async ({key}) => {
            localStorage.clear(); sessionStorage.clear();
            const r = await HDGemini.organize(key, '내일 오후 3시 병원 예약. 우유 사기.', '2026-12-15');
            return {model: r.model, title: r.data && r.data.title};
        }""", {"key": KEY})
        check("D1 400 invalid argument 뒤 다음 모델로 성공", d["title"] == AI_JSON["title"], d)
        check("D2 400 은 다음 후보로 넘어감", len(calls) >= 2, [x["model"] for x in calls])
        page.close()

        # ── E. 3.x lite 에는 thinkingConfig 를 붙이지 않는다 ─────
        page, calls, errors = new_page(b, all_ok)
        page.evaluate("async ({key}) => { localStorage.clear(); sessionStorage.clear();"
                      "await HDGemini.organize(key, '테스트 메모', '2026-12-15'); }", {"key": KEY})
        lite_calls = [x for x in calls if "flash-lite" in x["model"]]
        think_in_lite = [x for x in lite_calls
                         if (x["body"].get("generationConfig") or {}).get("thinkingConfig")]
        check("E1 lite 모델 호출에 thinkingConfig 없음", lite_calls and not think_in_lite,
              [(x["model"], (x["body"].get("generationConfig") or {}).get("thinkingConfig")) for x in lite_calls])
        check("E2 첫 후보(3.5-flash-lite)가 1회로 성공", calls[0]["model"] == "gemini-3.5-flash-lite" and len(calls) == 1,
              [x["model"] for x in calls])
        check("E3 JSON 스키마가 실려 나감",
              bool((calls[0]["body"].get("generationConfig") or {}).get("responseSchema")), "")
        page.close()

        # ── F. thinking 을 거절하는 모델 → 필드 빼고 재시도 + 기억 ─
        def flash_rejects_thinking(route, u, body, calls):
            gc = body.get("generationConfig") or {}
            if gc.get("thinkingConfig"):
                route.fulfill(status=400, content_type="application/json", body=err_body(400, MSG_400))
            else:
                route.fulfill(status=200, content_type="application/json", body=ok_body())

        page, calls, errors = new_page(b, flash_rejects_thinking)
        # 3.6-flash 를 첫 후보로 만들기 위해 성공 모델 기억을 미리 심는다
        f1 = page.evaluate("""async ({key}) => {
            localStorage.clear(); sessionStorage.clear();
            localStorage.setItem('harudam.modelGood', JSON.stringify({fp: key.slice(-6), id: 'gemini-3.6-flash', t: Date.now()}));
            const r = await HDGemini.organize(key, '테스트 메모', '2026-12-15');
            return {model: r.model, title: r.data && r.data.title, calls: null};
        }""", {"key": KEY})
        check("F1 thinking 거절 → 필드 빼고 같은 모델로 성공", f1["model"] == "gemini-3.6-flash" and f1["title"] == AI_JSON["title"], f1)
        check("F2 첫 요청엔 thinking 이 붙고, 재시도엔 없다",
              len(calls) == 2 and bool((calls[0]["body"]["generationConfig"] or {}).get("thinkingConfig"))
              and not (calls[1]["body"]["generationConfig"] or {}).get("thinkingConfig"),
              [(x["model"], bool((x["body"]["generationConfig"] or {}).get("thinkingConfig"))) for x in calls])
        calls.clear()
        f2 = page.evaluate("""async ({key}) => {
            const r = await HDGemini.organize(key, '두 번째 메모', '2026-12-15');
            return {model: r.model};
        }""", {"key": KEY})
        check("F3 다음 호출부터는 thinking 을 붙이지 않는다",
              f2["model"] == "gemini-3.6-flash" and len(calls) == 1
              and not (calls[0]["body"]["generationConfig"] or {}).get("thinkingConfig"),
              [(x["model"], bool((x["body"]["generationConfig"] or {}).get("thinkingConfig"))) for x in calls])
        page.close()

        # ── G. 전부 429 → 한도 안내 ─────────────────────────────
        def all_429(route, u, body, calls):
            route.fulfill(status=429, content_type="application/json",
                          body=err_body(429, "You exceeded your current quota"))

        page, calls, errors = new_page(b, all_429)
        g = page.evaluate("""async ({key}) => {
            localStorage.clear(); sessionStorage.clear();
            try { await HDGemini.test(key); return {err: ''}; }
            catch (e) { return {err: e.message}; }
        }""", {"key": KEY})
        check("G1 전부 429 → 한도 안내 유지", "429" in (g["err"] or "") and "한도" in (g["err"] or ""), g["err"])
        check("G2 429 는 후보를 끝까지 돌지 않고 멈춘다(7개 이하)", len(calls) <= 7, len(calls))
        page.close()

        # ── H. 전부 503 → 첫 후보 재시도로 성공 ──────────────────
        state = {"first": 0}

        def all_503_then_ok(route, u, body, calls):
            if state["first"] < 3:
                state["first"] += 1
                route.fulfill(status=503, content_type="application/json",
                              body=err_body(503, "This model is currently experiencing high demand."))
            else:
                route.fulfill(status=200, content_type="application/json", body=ok_body())

        page, calls, errors = new_page(b, all_503_then_ok)
        h = page.evaluate("""async ({key}) => {
            localStorage.clear(); sessionStorage.clear();
            try { const r = await HDGemini.organize(key, '테스트 메모', '2026-12-15'); return {model: r.model, title: r.data && r.data.title}; }
            catch (e) { return {err: e.message}; }
        }""", {"key": KEY})
        check("H1 503 혼잡 → 재시도로 성공", h.get("title") == AI_JSON["title"], h)
        page.close()

        # ── I. 본인 키 없이 프록시 ──────────────────────────────
        ctx = b.new_context(viewport={"width": 390, "height": 844}, locale="ko-KR")
        page = ctx.new_page()
        hit = []
        page.route("**generativelanguage.googleapis.com/**",
                   lambda route: hit.append(route.request.url) or route.fulfill(status=500, body="{}"))
        page.goto("http://127.0.0.1:%d/scripts/harness_ai.html" % PORT)
        page.wait_for_function("typeof window.HDGemini === 'object'", timeout=10000)
        env_text = json.dumps(envelope(AI_JSON), ensure_ascii=False)
        i = page.evaluate("""async ({env}) => {
            window.HDProxy = { ready: () => true, post: async () =>
                ({ ok: true, status: 200, json: { text: env, model: 'proxy' } }) };
            const r = await HDGemini.organize('', '테스트 메모', '2026-12-15');
            return {model: r.model, title: r.data && r.data.title};
        }""", {"env": env_text})
        check("I1 프록시 경로로 성공", i["model"] == "proxy" and i["title"] == AI_JSON["title"], i)
        check("I2 프록시일 때 Gemini 직접 호출 없음", len(hit) == 0, hit)
        page.close()

        b.close()
    httpd.shutdown()

    ok = sum(1 for _, o, _ in results if o)
    print("\n%d/%d 통과" % (ok, len(results)))
    if ok != len(results):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
