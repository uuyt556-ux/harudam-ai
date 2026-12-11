import importlib.util, sys
from playwright.sync_api import sync_playwright
spec=importlib.util.spec_from_file_location("t","/workspace/work/harudam-119/scripts/test_play_billing.py")
t=importlib.util.module_from_spec(spec); spec.loader.exec_module(t)
BASE="https://uuyt556-ux.github.io/harudam-ai/index.html"
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=t.CHROME,args=["--no-sandbox"])
    ctx,page,errors=t.new_page(b, BASE+"?channel=play&nosplash=1", mock=True)
    t.check("라이브 플레이: 콘솔 오류 없음", not errors, errors[:3])
    t.check("라이브 플레이: 버전 1.1.10", page.evaluate("HDApp.APP.version")== "1.1.10")
    page.evaluate("HDApp.go('settings')"); page.wait_for_timeout(700)
    t.check("라이브 플레이: 상품 카드 3종", page.locator("#planList [data-sku]").count()==3)
    t.check("라이브 플레이: 7일 무료 체험 문구", "7일 무료 체험" in page.locator('#planList [data-sku="harudam_pass_monthly"]').inner_text())
    page.click('#planList [data-sku="harudam_pass_monthly"]'); page.wait_for_timeout(400)
    page.click("#btnPlayBuy"); page.wait_for_timeout(1200)
    t.check("라이브 플레이: 결제 오퍼 토큰", page.evaluate("((window.__mock.purchases[0]||{}).data||{}).offerToken")=="trial-7d-token")
    t.check("라이브 플레이: 결제 후 프리미엄", page.evaluate("HDApp.isPremium()") is True)
    ctx.close()
    # 웹 모드 라이브
    ctx,page,errors=t.new_page(b, BASE+"?nosplash=1")
    t.check("라이브 웹: 콘솔 오류 없음", not errors, errors[:3])
    page.evaluate("HDApp.go('settings')"); page.wait_for_timeout(600)
    t.check("라이브 웹: 계좌 요금제 3종", page.locator("#planList [data-plan]").count()==3)
    t.check("라이브 웹: 무료 회원", page.evaluate("HDApp.isPremium()") is False)
    page.click('[data-plan="monthly"]'); page.wait_for_timeout(400)
    t.check("라이브 웹: 계좌 안내 모달", "3333-06-3329778" in page.locator("#payBackdrop").inner_text())
    ctx.close(); b.close()
ok=sum(1 for _,o,_ in t.results if o); print(f"\n{ok}/{len(t.results)} PASS")
sys.exit(0 if ok==len(t.results) else 1)
