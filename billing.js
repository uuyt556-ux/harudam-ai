/* ============================================================
   하루담 HaruDam — Google Play 인앱결제 (billing.js)
   Digital Goods API(window.getDigitalGoodsService) + Payment Request API
   · 상품 ID는 Play Console > 수익 창출 > 상품에 등록한 ID와 같아야 합니다.
     - harudam_pass_monthly  : 정기 결제 (기본 플랜 monthly-base, 오퍼 free-trial-7d = 7일 무료 체험)
     - harudam_pass_yearly   : 일회성 (12개월)
     - harudam_pass_lifetime : 일회성 (평생)
   · 결제창은 Play 스토어 앱이 그리고, 구매 확인·복원은 Digital Goods API로 처리합니다.
   · purchaseToken은 지금은 이 기기에만 보관합니다(서버 검증은 다음 단계).
   · 복채로또(k-lotto-fortune/account.js)에서 검증한 결제 흐름을 하루담 구조에 맞게 옮긴 것.
   ============================================================ */
(function (global) {
  'use strict';

  var PLAY_BILLING = 'https://play.google.com/billing';

  /* 판매 상품 — Play Console 등록 ID 와 1:1 */
  var SKUS = {
    harudam_pass_monthly: {
      plan: 'monthly', type: 'subs', name: '하루담 프리미엄 (월간)',
      price: 4900, unit: '월', cycle: '매월 자동 갱신', trial: true
    },
    harudam_pass_yearly: {
      plan: 'annual', type: 'inapp', name: '하루담 프리미엄 (1년)',
      price: 39000, unit: '년', cycle: '1회 결제 · 12개월', trial: false
    },
    harudam_pass_lifetime: {
      plan: 'lifetime', type: 'inapp', name: '하루담 프리미엄 (평생)',
      price: 69000, unit: '1회', cycle: '1회 결제 · 평생', trial: false
    }
  };
  var ORDER = ['harudam_pass_monthly', 'harudam_pass_yearly', 'harudam_pass_lifetime'];

  /* 7일 무료 체험 — Play Console: harudam_pass_monthly > 기본 플랜 monthly-base > 오퍼 free-trial-7d */
  var TRIAL_SKU = 'harudam_pass_monthly';
  var TRIAL_OFFER_ID = 'free-trial-7d';

  function won(n) { return Number(n || 0).toLocaleString('ko-KR'); }
  function addMonths(date, n) {
    var d = new Date(date.getTime()); var day = d.getDate();
    d.setDate(1); d.setMonth(d.getMonth() + n);
    var last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, last)); return d;
  }
  function fmtDate(iso) {
    var d = new Date(iso);
    return d.getFullYear() + '. ' + (d.getMonth() + 1) + '. ' + d.getDate() + '.';
  }

  /* Play가 주는 가격(현지 통화)을 화면 문구로 */
  function moneyText(price) {
    if (!price) return '';
    var n = Number(price.value);
    if (price.value == null || !isFinite(n)) return '';
    if (price.currency === 'KRW' || !price.currency) return won(n) + '원';
    try {
      return n.toLocaleString('ko-KR', { style: 'currency', currency: price.currency });
    } catch (e) { return price.currency + ' ' + price.value; }
  }

  /* ISO 8601 기간(P7D·P1W·P1M·P1Y) → 일수 */
  function isoDays(iso) {
    var m = /^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?$/.exec(String(iso || '').toUpperCase());
    if (!m) return 0;
    return (Number(m[1] || 0) * 365) + (Number(m[2] || 0) * 30) + (Number(m[3] || 0) * 7) + Number(m[4] || 0);
  }

  /* 상품 상세에 들어 있는 오퍼 목록(구독) */
  function playOfferList(d) {
    if (!d) return [];
    var list = d.subscriptionOfferDetails || d.offerDetails || [];
    return (list && list.length) ? list : [];
  }
  function playPhases(offer) {
    var p = offer && offer.pricingPhases;
    var list = p && (p.pricingPhaseList || p);
    return (list && list.length) ? list : [];
  }
  function phasePrice(phase) {
    if (!phase) return NaN;
    if (phase.priceAmountMicros != null) return Number(phase.priceAmountMicros) / 1000000;
    var pr = phase.price || null;
    return (pr && pr.value != null) ? Number(pr.value) : NaN;
  }
  /* 이 상품에 붙은 무료 체험 → { days, token, offerId } (없으면 days 0) */
  function playTrial(d) {
    var offers = playOfferList(d), pick = null, i;
    for (i = 0; i < offers.length && !pick; i++) {
      if (String(offers[i].offerId || offers[i].offer_id || '') === TRIAL_OFFER_ID) pick = offers[i];
    }
    for (i = 0; i < offers.length && !pick; i++) {
      var ph = playPhases(offers[i]);
      if (ph.length && phasePrice(ph[0]) === 0 &&
          (ph[0].billingCycleCount == null || Number(ph[0].billingCycleCount) >= 1)) pick = offers[i];
    }
    if (pick) {
      var phases = playPhases(pick);
      return {
        days: phases.length ? isoDays(phases[0].billingPeriod) : 0,
        token: String(pick.offerToken || ''),
        offerId: String(pick.offerId || '')
      };
    }
    /* TWA 브리지가 오퍼 배열 대신 freeTrialPeriod 로 평탄화해 주는 경우(오퍼 토큰 없음) */
    return { days: isoDays(d && d.freeTrialPeriod), token: '', offerId: '' };
  }

  var HDBilling = {
    SKUS: SKUS,
    ORDER: ORDER,
    TRIAL_SKU: TRIAL_SKU,
    TRIAL_OFFER_ID: TRIAL_OFFER_ID,
    _details: null,

    /* 이 앱(브라우저)이 Play 결제를 쓸 수 있는 환경인지 */
    supported: function () {
      return !!(global.getDigitalGoodsService && global.PaymentRequest);
    },

    _svc: null, _svcP: null, _svcErr: '',
    service: function () {
      if (HDBilling._svc) return Promise.resolve(HDBilling._svc);
      if (HDBilling._svcP) return HDBilling._svcP;
      HDBilling._svcP = global.getDigitalGoodsService(PLAY_BILLING).then(function (svc) {
        HDBilling._svc = svc;
        HDBilling._svcErr = '';
        return svc;
      }, function (e) {
        HDBilling._svcErr = ((e && e.name) ? e.name + ': ' : '') + ((e && e.message) || String(e || 'err'));
        HDBilling._svcP = null;
        throw e;
      });
      return HDBilling._svcP;
    },

    /* 상품 정보(제목·현지 가격·오퍼). 실패해도 화면 기본 가격으로 계속 진행합니다 */
    details: function () {
      if (!HDBilling.supported()) return Promise.resolve({});
      return HDBilling.service().then(function (svc) {
        var idsOf = function (type) {
          return ORDER.filter(function (id) { return SKUS[id].type === type; });
        };
        var one = function (type) {
          var ids = idsOf(type);
          if (!ids.length) return Promise.resolve([]);
          return svc.getDetails(ids, { type: type }).catch(function () {
            return svc.getDetails(ids).catch(function () { return []; });
          });
        };
        return Promise.all([one('subs'), one('inapp')]).then(function (r) {
          var map = {};
          r[0].concat(r[1]).forEach(function (d) {
            if (!d || !d.itemId) return;
            try { d.offers = playOfferList(d); } catch (e) { /* 읽기 전용이면 원본만 */ }
            map[d.itemId] = d;
          });
          HDBilling._details = map;
          return map;
        });
      }).catch(function () { return {}; });
    },

    /* 상품 상세에서 꺼낸 표시용 정보 */
    info: function (sku) {
      var meta = SKUS[sku] || {};
      var d = (HDBilling._details && HDBilling._details[sku]) || null;
      var priceText = moneyText(d && d.price) || (won(meta.price) + '원');
      var trial = meta.trial ? playTrial(d) : { days: 0, token: '' };
      return {
        sku: sku, meta: meta, detail: d,
        title: (d && d.title) || meta.name || sku,
        priceText: priceText,
        trialDays: trial.days,
        trialToken: trial.token
      };
    },

    /* 결제 — 성공하면 { sku, purchaseToken, at } */
    purchase: function (sku) {
      var meta = SKUS[sku];
      if (!meta) return Promise.reject(new Error('unknown-sku'));
      if (!HDBilling.supported()) return Promise.reject(new Error('unsupported'));
      return HDBilling.details().then(function (map) {
        var d = map[sku] || {};
        var price = d.price || null;
        var amount = (price && price.currency && price.value != null)
          ? { currency: price.currency, value: String(price.value) }
          : { currency: 'KRW', value: String(meta.price || 0) };
        /* 무료 체험 상품은 오퍼 토큰을 함께 넘겨야 체험 가격으로 결제됩니다.
           토큰이 없으면(브리지가 오퍼를 안 알려 주거나 이 계정이 체험 대상이 아니면) sku만 넘깁니다 */
        var data = { sku: sku };
        if (sku === TRIAL_SKU) {
          var trial = playTrial(d);
          if (trial.token) data = { sku: sku, offerToken: trial.token };
        }
        return HDBilling._show(sku, d, meta, amount, data, true);
      });
    },

    /* 결제창을 열고 구매를 승인합니다. data.offerToken 이 있으면 그 오퍼(무료 체험)로 결제합니다 */
    _show: function (sku, d, meta, amount, data, retry) {
      var request = new global.PaymentRequest(
        [{ supportedMethods: PLAY_BILLING, data: data }],
        { total: { label: (d && d.title) || meta.name, amount: amount } }
      );
      return request.show().then(function (response) {
        var det = response.details || {};
        var token = det.purchaseToken || det.token || '';
        /* 3일 안에 승인하지 않으면 Play가 자동 환불하므로 바로 acknowledge 합니다 */
        var ack = token
          ? HDBilling.service().then(function (svc) {
            return svc.acknowledge(token, meta.type).catch(function () { /* 이미 승인됨 */ });
          }).catch(function () {})
          : Promise.resolve();
        return ack.then(function () {
          return (response.complete ? response.complete('success').catch(function () {}) : Promise.resolve());
        }).then(function () {
          return { sku: sku, purchaseToken: token, at: new Date().toISOString() };
        });
      }, function (err) {
        /* 오퍼 토큰 때문에 결제창이 열리지 않았다면 토큰 없이 한 번만 다시 시도합니다.
           사용자가 결제창을 닫은 경우(AbortError)는 다시 열지 않습니다 */
        var aborted = err && (err.name === 'AbortError' || /abort|cancel/i.test(String(err.message || err)));
        if (retry && data && data.offerToken && !aborted) {
          if (global.console && console.warn) {
            console.warn('[play] offerToken 결제 실패 → 기본 결제로 재시도:', err && err.name, err && err.message);
          }
          return HDBilling._show(sku, d, meta, amount, { sku: sku }, false);
        }
        throw err;
      });
    },

    /* 구매 복원 — 이 Google 계정의 구매 내역에서 이용권을 찾아 다시 적용합니다 */
    restore: function () {
      if (!HDBilling.supported()) return Promise.reject(new Error('unsupported'));
      return HDBilling.service().then(function (svc) {
        var failed = false;
        var list = function (type) {
          return svc.listPurchases({ type: type }).catch(function () { failed = true; return []; });
        };
        return Promise.all([list('subs'), list('inapp')]).then(function (r) {
          var found = [];
          r[0].concat(r[1]).forEach(function (p) {
            if (!p || !SKUS[p.itemId]) return;
            found.push({ sku: p.itemId, purchaseToken: p.purchaseToken || '', at: p.purchaseTime || null });
          });
          /* 구매 내역을 못 읽은 경우는 '구매 없음'과 다릅니다 — 이때는 기존 이용권을 지우지 않습니다 */
          if (failed) throw new Error('list-failed');
          return found;
        });
      });
    },

    /* 결제·복원 결과를 하루담 이용권(pass) 모양으로 바꿉니다.
       prev = 지금 이 기기의 이용권. restore=true 는 남은 기간을 늘리지 않고 구매 시점 기준으로만 계산합니다 */
    passOf: function (p, prev, restore) {
      var meta = p && SKUS[p.sku];
      if (!meta) return { ok: false, msg: '알 수 없는 상품입니다.' };
      var plan = { monthly: { id: 'monthly', months: 1 }, annual: { id: 'annual', months: 12 }, lifetime: { id: 'lifetime', months: 0 } }[meta.plan];
      if (!plan) return { ok: false, msg: '요금제 정보를 확인할 수 없습니다.' };
      var purchasedAt = p.at ? new Date(p.at) : new Date();

      var samePurchase = !!(prev && prev.mode === 'play' && prev.sku === p.sku &&
        p.purchaseToken && prev.purchaseToken === p.purchaseToken);
      if (samePurchase) return { ok: true, already: true, pass: prev, plan: plan };

      var prevActive = !!(prev && (!prev.expiresAt || new Date(prev.expiresAt).getTime() > Date.now()));
      var anchor;
      if (restore) anchor = purchasedAt;
      else if (prevActive && prev.plan === plan.id && prev.expiresAt) anchor = new Date(prev.expiresAt);
      else anchor = new Date();
      var expiresAt = plan.months ? addMonths(anchor, plan.months).toISOString() : null;
      /* 복원인데 이미 더 긴 기간이 적용돼 있으면 그대로 */
      if (restore && prevActive && prev.expiresAt && expiresAt && new Date(expiresAt) <= new Date(prev.expiresAt)) {
        return { ok: true, already: true, pass: prev, plan: plan };
      }

      var pass = {
        plan: plan.id,
        code: '',
        mode: 'play',
        sku: p.sku,
        purchaseToken: p.purchaseToken || '',
        orderId: 'GP-' + (p.purchaseToken ? String(p.purchaseToken).slice(-10).toUpperCase() : String(Date.now())),
        activatedAt: purchasedAt.toISOString(),
        startedAt: (prev && prev.plan === plan.id && prev.startedAt) ? prev.startedAt : purchasedAt.toISOString(),
        expiresAt: expiresAt,
        autoRenew: meta.type === 'subs',
        note: 'Google Play'
      };
      return { ok: true, pass: pass, plan: plan };
    },

    fmtDate: fmtDate
  };

  global.HDBilling = HDBilling;
})(window);
