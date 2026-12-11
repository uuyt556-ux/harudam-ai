/* ============================================================
   하루담 — 분석 엔진
   ① 한국어 규칙 기반 요약·카테고리·할 일 추출 (키 없이·오프라인 즉시)
   ② Gemini 응답 정규화
   ③ Gemini 프롬프트·응답 스키마
   ============================================================ */
(function (global) {
  'use strict';

  var CATS = [
    { id: 'work', name: '업무', emoji: '🏢', tone: 'indigo' },
    { id: 'idea', name: '아이디어', emoji: '💡', tone: 'amber' },
    { id: 'shopping', name: '쇼핑', emoji: '🛍️', tone: 'rose' },
    { id: 'daily', name: '일상', emoji: '☕', tone: 'sage' }
  ];

  var CAT_WORDS = {
    work: ['회의', '보고', '보고서', '결재', '계약', '거래처', '업체', '발주', '주문', '배송', '출고', '재고', '정산', '매출', '광고', '상품', '등록', '마감', '납품', '고객', '문의', '클레임', '반품', '교환', '세금계산서', '인보이스', '프로젝트', '일정', '출근', '야근', '회사', '팀장', '사장', '대표', '직원', '알바', '업무', '메일', '이메일', '발송', '계좌', '입금', '출금', '견적', '단가', '원가', '마진', '스토어', '쿠팡', '네이버', '스마트스토어', '토스', '쇼핑몰'],
    idea: ['아이디어', '기획', '앱', '서비스', '콘텐츠', '영상', '쇼츠', '릴스', '블로그', '유튜브', '디자인', '브랜드', '마케팅', '신제품', '런칭', '출시', '생각', '개발', '기능', '프로토타입', '피드백', '트렌드', '레퍼런스', '문구', '카피', '로고', '이름', '수익', '사업'],
    shopping: ['사야', '사기', '구매', '장보기', '장봐', '마트', '쿠팡', '주문', '배송', '가격', '할인', '세일', '쿠폰', '생필품', '휴지', '세제', '샴푸', '옷', '신발', '선물', '간식', '우유', '계란', '과일', '야채', '채소', '고기', '생선', '약', '물', '장바구니', '결제'],
    daily: ['가족', '아이', '애들', '예솔', '예찬', '와이프', '아내', '엄마', '아빠', '밥', '식사', '운동', '헬스', '산책', '병원', '약속', '모임', '친구', '청소', '빨래', '설거지', '쓰레기', '분리수거', '잠', '휴식', '주말', '여행', '영화', '드라마', '게임', '독서', '커피', '기분', '날씨', '하루', '오늘', '내일', '아침', '점심', '저녁']
  };

  var STOP = ('그리고 그럼 그래서 그러면 그런데 근데 또한 하지만 그러나 저기 있잖아 일단 약간 진짜 정말 너무 많이 조금 좀 이거 그거 저거 이런 그런 저런 것 거 수 등 및 에서 으로 로써 부터 까지 하고 이고 이랑 랑 와 과 에게 한테 께서 우리 저는 제가 나는 내가 너는 당신 그냥 아직 벌써 다시 또 막 잘 안 못 더 가장 매우 너무나 완전 완전히 정도 이제 오늘 내일 어제 지금 여기 거기 저기 이것 저것 그것 하나 둘 셋 여러 어떤 무슨 어느 누가 뭐 왜 어떻게 언제 어디 월요일 화요일 수요일 목요일 금요일 토요일 일요일 주말').split(/\s+/);

  /* 카테고리를 강하게 결정하는 단어 */
  var STRONG = {
    work: ['발주', '거래처', '광고', '정산', '매출', '계약', '납품', '재고', '출고', '세금계산서', '보고서', '출근', '업체', '클레임', '반품', '스마트스토어', '쇼핑몰', '결재', '견적'],
    idea: ['아이디어', '기획', '출시', '브랜드', '콘텐츠', '프로토타입', '런칭', '쇼츠'],
    shopping: ['사야', '장보기', '구매', '쿠폰', '할인', '생필품'],
    daily: []
  };

  var FILLER_HEAD = /^(아+|어+|음+|음…|일단|그리고|그럼|그래서|그러면|그런데|근데|또|또한|저기|있잖아|나는|내가|저는|제가|우리|좀|약간|진짜|정말|너무|막|이제|오늘은|내일은)\s+/;

  var PAST = /(했어|했다|했음|했지|였어|였습니다|갔어|갔습니다|먹었|샀어|샀다|끝났|완료했|다녀왔|봤어|들었|만났|받았|보냈|했는데|됐어|됐다|왔어|왔다|있었|없었|좋았|싫었|바빴|피곤했|졸렸|맛있|재밌|심심했|행복했)/;
  var FUTURE = /(해야|해야지|해야죠|해\s*줘|해줘|해주세요|하자|할게|할게요|할래|할래요|할\s*거야|할\s*거예요|할\s*예정|하기로|사야|사야지|살\s*거야|구매해야|주문해야|보내야|전화해야|예약해야|신청해야|제출해야|확인해야|정리해야|준비해야|챙겨야|까지|미리|나중에|다음에|내일|모레|이따|오늘\s*안에)/;

  var CUE = /(해야|해\s*줘|해줘|해주세요|하자|할게|할래|할\s*거야|할\s*예정|하기로|하기|준비|확인|보내|전화|연락|예약|신청|제출|결제|등록|정리|체크|챙기|챙겨|사야|사기|구매|주문|올려|올리|만들|보고|읽어|읽기|써야|쓰기|고쳐|수정|검토|점검|마감|출발|방문|전달|공유|업로드|다운|설치|취소|문의|요청|장보|청소|빨래|설거지|운동|병원|먹어|씻어|예약|송장|발주|출고|정산|광고|올려놔|놓아|두기|하기|회의가\s*있|미팅이\s*있|약속이\s*있|방문할|들를)/;

  var VERB_END = {
    '해': '하기', '하': '하기', '사': '사기', '사야': '사기', '가': '가기', '와': '오기', '봐': '보기', '보': '보기',
    '써': '쓰기', '읽어': '읽기', '읽': '읽기', '먹어': '먹기', '자': '자기', '줘': '주기', '보내': '보내기',
    '올려': '올리기', '올리': '올리기', '만들어': '만들기', '만들': '만들기', '정리해': '정리하기', '확인해': '확인하기',
    '전화해': '전화하기', '예약해': '예약하기', '신청해': '신청하기', '제출해': '제출하기', '결제해': '결제하기',
    '등록해': '등록하기', '준비해': '준비하기', '연락해': '연락하기', '체크해': '체크하기', '챙겨': '챙기기',
    '켜': '켜기', '끄': '끄기', '열어': '열기', '닫아': '닫기', '넣어': '넣기', '찾아': '찾기', '물어봐': '물어보기',
    '알아봐': '알아보기', '고쳐': '고치기', '수정해': '수정하기', '검토해': '검토하기', '점검해': '점검하기',
    '공유해': '공유하기', '전달해': '전달하기', '설치해': '설치하기', '취소해': '취소하기', '문의해': '문의하기',
    '요청해': '요청하기', '씻어': '씻기', '입어': '입기', '타': '타기', '끊어': '끊기', '걸어': '걸기'
  };

  /* ── 날짜 유틸 ── */
  function pad(n) { return ('0' + n).slice(-2); }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseYmd(s) {
    var m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  }
  function addDays(d, n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }
  function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function dday(due, base) {
    var a = startOfDay(parseYmd(due) || new Date(due));
    var b = startOfDay(base || new Date());
    return Math.round((a - b) / 86400000);
  }

  var WD = { '월': 1, '화': 2, '수': 3, '목': 4, '금': 5, '토': 6, '일': 0 };
  var WD_NAME = ['일', '월', '화', '수', '목', '금', '토'];

  /* 문장에서 기한 표현을 찾아 {due, matched} 반환 */
  function parseDue(text, base) {
    var now = startOfDay(base || new Date());
    var t = String(text || '');
    var m;

    m = t.match(/(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
    if (m) return { due: ymd(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))), matched: m[0] };

    m = t.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
    if (m) {
      var d = new Date(now.getFullYear(), Number(m[1]) - 1, Number(m[2]));
      if (d < addDays(now, -1)) d = new Date(now.getFullYear() + 1, Number(m[1]) - 1, Number(m[2]));
      return { due: ymd(d), matched: m[0] };
    }

    m = t.match(/(다음\s*주|담주|다음주)\s*(월|화|수|목|금|토|일)\s*요일?/);
    if (m) {
      var target = WD[m[2]];
      var cur = now.getDay();
      var monday = addDays(now, -(cur === 0 ? 6 : cur - 1));
      var offset = (target === 0 ? 6 : target - 1);
      return { due: ymd(addDays(monday, 7 + offset)), matched: m[0] };
    }
    m = t.match(/(이번\s*주|이번주)\s*(월|화|수|목|금|토|일)\s*요일?/);
    if (m) {
      var tg = WD[m[2]];
      var c2 = now.getDay();
      var mon = addDays(now, -(c2 === 0 ? 6 : c2 - 1));
      var off = (tg === 0 ? 6 : tg - 1);
      return { due: ymd(addDays(mon, off)), matched: m[0] };
    }
    m = t.match(/(월|화|수|목|금|토|일)\s*요일/);
    if (m) {
      var tg2 = WD[m[1]];
      var delta = (tg2 - now.getDay() + 7) % 7;
      if (delta === 0 && /다음/.test(t)) delta = 7;
      return { due: ymd(addDays(now, delta)), matched: m[0] };
    }
    if (/모레/.test(t)) return { due: ymd(addDays(now, 2)), matched: '모레' };
    if (/글피/.test(t)) return { due: ymd(addDays(now, 3)), matched: '글피' };
    if (/내일/.test(t)) return { due: ymd(addDays(now, 1)), matched: '내일' };
    if (/오늘/.test(t)) return { due: ymd(now), matched: '오늘' };
    if (/이번\s*달|이번달/.test(t)) {
      m = t.match(/(\d{1,2})\s*일/);
      if (m) {
        var dd = new Date(now.getFullYear(), now.getMonth(), Number(m[1]));
        if (dd < now) dd = new Date(now.getFullYear(), now.getMonth() + 1, Number(m[1]));
        return { due: ymd(dd), matched: m[0] };
      }
      return { due: ymd(new Date(now.getFullYear(), now.getMonth() + 1, 0)), matched: '이번 달' };
    }
    if (/다음\s*달|다음달/.test(t)) return { due: ymd(new Date(now.getFullYear(), now.getMonth() + 1, 1)), matched: '다음 달' };
    m = t.match(/(\d{1,2})\s*일\s*(뒤|후)/);
    if (m) return { due: ymd(addDays(now, Number(m[1]))), matched: m[0] };
    m = t.match(/(\d{1,2})\s*일\s*까지/);
    if (m) {
      var d3 = new Date(now.getFullYear(), now.getMonth(), Number(m[1]));
      if (d3 < now) d3 = new Date(now.getFullYear(), now.getMonth() + 1, Number(m[1]));
      return { due: ymd(d3), matched: m[0] };
    }
    if (/주말/.test(t)) {
      var sat = (6 - now.getDay() + 7) % 7;
      if (sat === 0) sat = 0;
      return { due: ymd(addDays(now, sat)), matched: '주말' };
    }
    if (/다음\s*주|다음주|담주/.test(t)) return { due: ymd(addDays(now, 7)), matched: '다음 주' };
    return null;
  }

  function priorityOf(text, due, base) {
    if (/급(해|한|히|하게)|빨리|바로|지금|당장|ASAP|asap|꼭|중요|반드시|오늘\s*안에|아침까지/.test(text)) return 'urgent';
    if (due) {
      var diff = dday(due, base);
      if (diff <= 1) return 'urgent';
      if (diff >= 7) return 'relaxed';
    }
    if (/여유|나중에|언젠가|시간\s*될\s*때|천천히|다음\s*달|다음달/.test(text)) return 'relaxed';
    return 'normal';
  }

  var TRAILING = /(해야\s*(해|하지|돼|됨|합니다|한다|겠어|겠다|요)?|해야지|해야죠|해\s*줘|해줘|해주세요|해\s*주라|하자|합시다|할게|할게요|할래|할래요|할\s*거야|할\s*거예요|할\s*예정(이야|입니다|이에요)?|하기로\s*(했어|했음|함|했다|했어요)?|하면\s*(돼|됩니다|좋겠어|좋아|좋겠다)|하는\s*게\s*좋겠어|하면\s*좋겠어|할\s*것|할것|해\s*놔|놔|두기|할까|볼까|보자|하자|야지|어야지|아야지|겠지|을게요?|ㄹ게요?|가\s*있어|이\s*있어|있어|있음|예정이야|예정)\s*[.!?~ㅋㅎ\s]*$/;

  function toTask(sentence, dueInfo) {
    var t = String(sentence || '').trim();
    if (dueInfo && dueInfo.matched) {
      var esc = dueInfo.matched.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      t = t.replace(new RegExp('\\s*' + esc + '\\s*(까지|에는|에|쯤|안에)?', 'g'), ' ');
    }
    t = t.replace(/\s+/g, ' ').trim();
    for (var i = 0; i < 4; i++) t = t.replace(FILLER_HEAD, '');
    t = t.replace(/([가-힣]{2,})해야\s*하\s*[.!?~ㅋㅎ]*$/, '$1하기');
    t = t.replace(/(해야|해|하)\s*하고\s*[.!?~ㅋㅎ]*$/, '하기');
    t = t.replace(/([해하가오보내주두쓰읽먹사서지니리기])고\s*[.!?~ㅋㅎ]*$/, '$1');
    t = t.replace(TRAILING, '').trim();
    t = t.replace(/[.!?,~]+$/g, '').trim();
    t = t.replace(/\s*(하는\s*거야|할\s*거야|할거야|하려고|하려고\s*해)$/g, '').trim();
    /* 마지막 토큰을 명사형으로 */
    var parts = t.split(' ');
    var last = parts[parts.length - 1] || '';
    if (!VERB_END[last]) {
      var keys = Object.keys(VERB_END).sort(function (a, b) { return b.length - a.length; });
      for (var k = 0; k < keys.length; k++) {
        var key = keys[k];
        if (last.length > key.length && last.slice(-key.length) === key) {
          last = last.slice(0, -key.length) + VERB_END[key];
          parts[parts.length - 1] = last;
          t = parts.join(' ');
          break;
        }
      }
    }
    if (VERB_END[last]) {
      parts[parts.length - 1] = VERB_END[last];
      t = parts.join(' ');
    }
    t = t.replace(/(하기)+$/g, '하기');
    if (!t) t = String(sentence || '').replace(/[.!?]+$/, '').trim();
    if (t.length > 46) t = t.slice(0, 44).replace(/\s+\S*$/, '') + '…';
    return t;
  }

  /* ── 문장 분리 ── */
  function splitSentences(text) {
    var raw = String(text || '').replace(/\r/g, '').replace(/\n+/g, '. ');
    var parts = raw.split(/(?<=[.!?。？！])\s+/);
    var out = [];
    parts.forEach(function (p) {
      p = p.trim();
      if (!p) return;
      if (p.replace(/\s/g, '').length > 55) {
        var sub = p.split(/(?:그리고|그다음에|그다음|또한|근데|그런데|그래서|그러면|아\s+그리고)\s+/);
        sub.forEach(function (s2) {
          s2 = s2.trim();
          if (s2) out.push(s2);
        });
      } else out.push(p);
    });
    if (!out.length && String(text || '').trim()) out = [String(text).trim()];
    return out;
  }

  /* ── 카테고리 ── */
  function guessCategory(text) {
    var t = String(text || '');
    var score = { work: 0, idea: 0, shopping: 0, daily: 0 };
    Object.keys(CAT_WORDS).forEach(function (cat) {
      var distinct = {};
      CAT_WORDS[cat].forEach(function (w) {
        if (!w) return;
        var re = new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
        var n = (t.match(re) || []).length;
        if (n) { score[cat] += n * (w.length >= 3 ? 2 : 1); distinct[w] = 1; }
      });
      score[cat] += Object.keys(distinct).length * 1.5;
      (STRONG[cat] || []).forEach(function (w) {
        if (t.indexOf(w) >= 0) score[cat] += 6;
      });
    });
    var best = 'daily', bestScore = -1;
    CATS.forEach(function (c) {
      if (score[c.id] > bestScore) { bestScore = score[c.id]; best = c.id; }
    });
    return bestScore > 0 ? best : 'daily';
  }
  function catMeta(id) {
    for (var i = 0; i < CATS.length; i++) if (CATS[i].id === id) return CATS[i];
    return CATS[3];
  }

  /* ── 키워드 ── */
  function keywords(text, category, limit) {
    var t = String(text || '');
    var counts = {};
    var words = t.replace(/[^가-힣A-Za-z0-9\s]/g, ' ').split(/\s+/);
    words.forEach(function (w) {
      w = w.replace(/(은|는|이|가|을|를|에|에서|으로|로|와|과|도|만|의|한|하게|하고|랑|이랑)$/, '');
      if (w.length < 2 || w.length > 10) return;
      if (STOP.indexOf(w) >= 0) return;
      if (/(까지|부터|에는|에서|으로|하기|해야|해줘|했어|합니다|입니다|겠다|ㄴ다)$/.test(w)) return;
      if (/^(있|없)$/.test(w)) return;
      counts[w] = (counts[w] || 0) + 1;
    });
    var arr = Object.keys(counts).map(function (w) {
      var bonus = 0;
      (CAT_WORDS[category] || []).forEach(function (k) { if (w.indexOf(k) >= 0 || k.indexOf(w) >= 0) bonus += 2; });
      return { w: w, n: counts[w] + bonus };
    });
    arr.sort(function (a, b) { return b.n - a.n || b.w.length - a.w.length; });
    var out = [];
    arr.forEach(function (x) {
      if (out.length >= (limit || 5)) return;
      if (out.some(function (y) { return y.indexOf(x.w) >= 0 || x.w.indexOf(y) >= 0; })) return;
      out.push(x.w);
    });
    return out;
  }

  /* ── 대표 문장 점수 ── */
  function scoreSentences(sentences, category) {
    var keys = CAT_WORDS[category] || [];
    return sentences.map(function (s, i) {
      var score = 0;
      if (i === 0) score += 4;
      else if (i === 1) score += 2.5;
      else if (i === 2) score += 1.2;
      var len = s.replace(/\s/g, '').length;
      if (len >= 12 && len <= 90) score += 2;
      else if (len > 90) score -= 1;
      if (len < 8) score -= 2;
      keys.forEach(function (k) { if (s.indexOf(k) >= 0) score += 1.1; });
      if (CUE.test(s)) score += 0.8;
      if (/\d/.test(s)) score += 0.7;
      if (/^(그래서|그러면|그런데|근데|아무튼|어쨌든)/.test(s)) score -= 1;
      return { s: s, i: i, score: score };
    });
  }

  function trimSentence(s, max) {
    s = String(s || '').replace(/^(아+|어+|음+|그리고|그럼|그래서|그런데|근데|일단)\s+/, '').trim();
    s = s.replace(/\s+/g, ' ');
    s = s.replace(/[.?!。？！]+$/, '');
    if (max && s.length > max) s = s.slice(0, max - 1).replace(/\s+\S*$/, '') + '…';
    return s;
  }
  function ensureDot(s) {
    s = String(s || '').trim();
    if (!s) return s;
    return /[.!?。？！…]$/.test(s) ? s : s + '.';
  }

  function makeTitle(sentences, tags, category) {
    var first = String(sentences[0] || '');
    for (var i = 0; i < 4; i++) {
      var next = first.replace(/^(오늘|어제|내일|모레|아침|오전|오후|저녁|밤|점심|아까|좀|그리고|근데)\s*(에|에는|은|는)?\s*/, '');
      if (next === first) break;
      first = next;
    }
    first = trimSentence(first, 34);
    var dp = parseDue(first);
    if (dp && first.indexOf(dp.matched) === 0) {
      first = first.slice(dp.matched.length);
    }
    first = first.replace(/^\s*(까지|부터|에는|에|쯤|안에|정도)\s*/, '');
    /* 첫 절만 제목으로 (", 오늘 저녁에…" 같은 뒷절이 붙지 않게) */
    var comma = first.search(/[,:]/);
    if (comma > 6) first = first.slice(0, comma);
    first = toTask(first, null);
    first = trimSentence(first, 34);
    first = first.replace(/\s*(해야\s*해|해야지|해줘|하자|할게|할\s*거야|할\s*예정이야|하기로\s*했어|해야겠다)$/, '').trim();
    if (first.length >= 8) return first;
    if (tags.length) return tags.slice(0, 2).join(' · ') + ' 메모';
    return catMeta(category).name + ' 메모';
  }

  /* ── 규칙 기반 분석 ── */
  function analyze(text, opts) {
    var base = (opts && opts.base) ? new Date(opts.base) : new Date();
    var source = String(text || '').trim();
    var sentences = splitSentences(source).filter(function (s) { return s.replace(/\s/g, '').length > 1; });
    var category = guessCategory(source);
    var tags = keywords(source, category, 5);
    var scored = scoreSentences(sentences, category);
    var ranked = scored.slice().sort(function (a, b) { return b.score - a.score; });
    var top = ranked.slice(0, Math.min(3, ranked.length)).sort(function (a, b) { return a.i - b.i; });

    var summary = top.map(function (x) { return ensureDot(trimSentence(x.s, 120)); }).join(' ');
    if (!summary) summary = trimSentence(source, 120);

    var points = ranked.slice(0, 3).map(function (x) { return trimSentence(x.s, 64); });

    /* 할 일 추출 */
    var todos = [];
    var seen = {};
    var pushTask = function (clean) {
      if (clean.replace(/\s/g, '').length < 5) return;
      if (!CUE.test(clean)) return;
      if (PAST.test(clean) && !FUTURE.test(clean)) return;
      var dueInfo = parseDue(clean, base);
      var task = toTask(clean, dueInfo);
      if (!task || task.replace(/\s/g, '').length < 3) return;
      if (/^(오늘|내일|모레|그냥|아무튼)$/.test(task)) return;
      var key = task.replace(/\s/g, '');
      if (seen[key]) return;
      seen[key] = true;
      todos.push({
        text: task,
        due: dueInfo ? dueInfo.due : null,
        priority: priorityOf(clean, dueInfo ? dueInfo.due : null, base)
      });
    };
    sentences.forEach(function (s) {
      var clean = s.trim();
      /* "A하고, B하기"처럼 한 문장에 두 가지 일이 있으면 나눠 담기 */
      var halves = clean.split(/고,\s+/);
      if (halves.length === 2 && halves[0].length > 5 && halves[1].length > 5 &&
          CUE.test(halves[0]) && CUE.test(halves[1])) {
        pushTask(halves[0]);
        pushTask(halves[1]);
        return;
      }
      pushTask(clean);
    });
    todos = todos.slice(0, 8);

    /* 회의록 초안 */
    var minutes = ['## ' + makeTitle(sentences, tags, category) + ' — 정리 초안', '',
      '- 일시: ' + base.getFullYear() + '. ' + (base.getMonth() + 1) + '. ' + base.getDate() + '. ' + pad(base.getHours()) + ':' + pad(base.getMinutes()),
      '- 구분: ' + catMeta(category).name + (tags.length ? ' · 키워드 ' + tags.join(', ') : ''), '',
      '### 핵심 내용'].concat(points.map(function (p) { return '- ' + p; })).join('\n');
    if (todos.length) {
      minutes += '\n\n### 할 일\n' + todos.map(function (t, i) {
        return (i + 1) + '. ' + t.text + (t.due ? ' (기한 ' + t.due.slice(5).replace('-', '/') + ')' : '');
      }).join('\n');
    }

    /* 블로그 초안 */
    var blogSentences = ranked.slice(0, 6).sort(function (a, b) { return a.i - b.i; }).map(function (x) { return trimSentence(x.s, 110); });
    var p1 = blogSentences.slice(0, 2).join(' ');
    var p2 = blogSentences.slice(2, 4).join(' ');
    var p3 = blogSentences.slice(4, 6).join(' ');
    var blog = '제목: ' + makeTitle(sentences, tags, category) + '\n\n' +
      (p1 || summary) + '\n\n' + (p2 ? p2 + '\n\n' : '') + (p3 ? p3 + '\n\n' : '') +
      '오늘의 이야기를 이렇게 기록으로 남겨 둔다. 나중에 다시 읽어 보면 그날의 공기와 마음이 떠오를 것이다.';

    return {
      mode: 'rule',
      title: makeTitle(sentences, tags, category),
      summary: summary,
      category: category,
      categoryName: catMeta(category).name,
      tags: tags,
      todos: todos,
      points: points,
      minutes: minutes,
      blog: blog,
      sentenceCount: sentences.length,
      wordCount: source.split(/\s+/).filter(Boolean).length
    };
  }

  /* ── Gemini 정규화 ── */
  function normalizeGemini(data, source) {
    data = data || {};
    var text = String(source || '');
    var rule = analyze(text);
    var catId = 'daily';
    var cat = String(data.category || '').toLowerCase();
    if (/work|업무|회사/.test(cat)) catId = 'work';
    else if (/idea|아이디어|기획/.test(cat)) catId = 'idea';
    else if (/shop|쇼핑|구매/.test(cat)) catId = 'shopping';
    else if (data.category && CATS.some(function (c) { return c.id === data.category; })) catId = data.category;
    else if (data.category) catId = guessCategory(text);
    else catId = rule.category;

    var todos = (data.todos || []).map(function (t) {
      var text2 = typeof t === 'string' ? t : String(t.text || t.task || '').trim();
      if (!text2) return null;
      var due = null;
      var rawDue = typeof t === 'object' ? (t.due || t.deadline || '') : '';
      if (/^\d{4}-\d{2}-\d{2}$/.test(String(rawDue))) due = String(rawDue);
      else if (rawDue) {
        var p = parseDue(String(rawDue));
        if (p) due = p.due;
      }
      var pr = String((t && t.priority) || '').toLowerCase();
      var priority = /urgent|높|긴급/.test(pr) ? 'urgent' : (/relaxed|낮|여유/.test(pr) ? 'relaxed' : 'normal');
      if (!pr) priority = priorityOf(text2, due);
      return { text: text2.slice(0, 80), due: due, priority: priority };
    }).filter(Boolean).slice(0, 10);

    var points = (data.points || data.highlights || []).map(function (p) { return String(p).slice(0, 160); }).slice(0, 5);

    return {
      mode: 'gemini',
      title: String(data.title || rule.title).slice(0, 60),
      summary: String(data.summary || rule.summary),
      category: catId,
      categoryName: catMeta(catId).name,
      tags: (data.tags || rule.tags).map(String).slice(0, 6),
      todos: todos,
      points: points.length ? points : rule.points,
      minutes: String(data.minutes || rule.minutes),
      blog: String(data.blog || rule.blog),
      sentenceCount: rule.sentenceCount,
      wordCount: rule.wordCount
    };
  }

  /* ── Gemini 프롬프트 ── */
  var PROMPT = [
    '너는 한국어 음성 메모를 정리해 주는 개인 비서 "하루담"이다.',
    '사용자가 말하거나 적은 내용을 아래 JSON 형식으로만 답한다. 설명 문장은 붙이지 않는다.',
    '',
    '규칙:',
    '- title: 메모를 한눈에 알아볼 10~28자의 제목. 명사형으로.',
    '- summary: 핵심을 2~4문장으로 정리한 존댓말 요약. 없는 사실을 만들지 않는다.',
    '- category: "work"(업무) | "idea"(아이디어) | "shopping"(쇼핑) | "daily"(일상) 중 하나.',
    '- tags: 내용을 대표하는 한국어 키워드 3~5개.',
    '- todos: 실제로 해야 할 일만. 없으면 빈 배열. text는 "보고서 제출하기"처럼 짧은 명사형/동사형.',
    '  due는 오늘이 ' + '{{TODAY}}' + ' 일 때 계산한 YYYY-MM-DD 또는 null. "내일·금요일·다음 주·N월 N일"을 정확히 계산한다.',
    '  priority는 "urgent"(오늘·내일·급함) | "normal" | "relaxed"(다음 주 이후·여유).',
    '- points: 요약과 별개로 남길 핵심 포인트 2~4개.',
    '- minutes: 회의록 형식의 정리 초안(마크다운, 일시·핵심 내용·할 일).',
    '- blog: 블로그에 바로 붙일 수 있는 초안(제목 + 2~3문단, 존댓말).',
    '- 사용자가 하지 않은 말을 지어내지 않는다. 감정·평가도 내용에 있을 때만 쓴다.'
  ].join('\n');

  /* ── Gemini 프롬프트 (녹음 파일 받아쓰기용, v1.1.10) ──
     메모 칸이 비어 있어도 녹음 파일만으로 받아쓰고 정리한다. */
  var PROMPT_AUDIO = [
    '너는 한국어 음성 메모를 받아적고 정리해 주는 개인 비서 "하루담"이다.',
    '첨부한 오디오는 사용자가 방금 녹음한 음성 메모다. 먼저 들리는 말을 한국어로 받아 적고, 그 내용을 정리한다.',
    '아래 JSON 형식으로만 답한다. 설명 문장은 붙이지 않는다.',
    '',
    '규칙:',
    '- transcript: 오디오에서 실제로 들리는 말을 받아쓴 한국어 원문. 들리지 않는 부분은 \"…\"로 표시하고 지어내지 않는다. 거의 들리지 않으면 빈 문자열.',
    '- title: 받아쓴 내용을 한눈에 알아볼 10~28자의 제목. 명사형으로.',
    '- summary: 핵심을 2~4문장으로 정리한 존댓말 요약. 받아쓴 내용에 있는 것만 쓴다.',
    '- category: "work"(업무) | "idea"(아이디어) | "shopping"(쇼핑) | "daily"(일상) 중 하나.',
    '- tags: 내용을 대표하는 한국어 키워드 3~5개.',
    '- todos: 실제로 해야 할 일만. 없으면 빈 배열. text는 "보고서 제출하기"처럼 짧은 명사형/동사형.',
    '  due는 오늘이 ' + '{{TODAY}}' + ' 일 때 계산한 YYYY-MM-DD 또는 null. "내일·금요일·다음 주·N월 N일"을 정확히 계산한다.',
    '  priority는 "urgent"(오늘·내일·급함) | "normal" | "relaxed"(다음 주 이후·여유).',
    '- points: 요약과 별개로 남길 핵심 포인트 2~4개.',
    '- minutes: 회의록 형식의 정리 초안(마크다운, 일시·핵심 내용·할 일).',
    '- blog: 블로그에 바로 붙일 수 있는 초안(제목 + 2~3문단, 존댓말).',
    '- 메모 칸에 글이 함께 있으면 참고만 하고, 오디오에서 들은 말을 우선한다.',
    '- 사용자가 하지 않은 말을 지어내지 않는다.'
  ].join('\n');

  var SCHEMA = {
    type: 'OBJECT',
    properties: {
      transcript: { type: 'STRING', nullable: true },
      title: { type: 'STRING' },
      summary: { type: 'STRING' },
      category: { type: 'STRING', enum: ['work', 'idea', 'shopping', 'daily'] },
      tags: { type: 'ARRAY', items: { type: 'STRING' } },
      todos: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            text: { type: 'STRING' },
            due: { type: 'STRING', nullable: true },
            priority: { type: 'STRING', enum: ['urgent', 'normal', 'relaxed'] }
          },
          required: ['text']
        }
      },
      points: { type: 'ARRAY', items: { type: 'STRING' } },
      minutes: { type: 'STRING' },
      blog: { type: 'STRING' }
    },
    required: ['title', 'summary', 'category', 'tags', 'todos']
  };

  global.HDEngine = {
    CATS: CATS, catMeta: catMeta, analyze: analyze, normalizeGemini: normalizeGemini,
    parseDue: parseDue, priorityOf: priorityOf, splitSentences: splitSentences,
    guessCategory: guessCategory, keywords: keywords, toTask: toTask,
    ymd: ymd, parseYmd: parseYmd, addDays: addDays, startOfDay: startOfDay, dday: dday,
    WD_NAME: WD_NAME, PROMPT: PROMPT, PROMPT_AUDIO: PROMPT_AUDIO, SCHEMA: SCHEMA
  };
})(typeof window !== 'undefined' ? window : globalThis);
