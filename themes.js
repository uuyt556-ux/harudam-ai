/* ============================================================
   하루담 — 일기장 테마 20종 · 글씨체 20종
   ① 테마: 배경·패턴·테두리·글자색을 CSS 변수(--pp-*)로 정의
   ② 글씨체: Google Fonts 한국어 웹폰트 20종
   ③ 꾸미기 스티커 배치 도우미(옛 일기 → 자동 배치)
   ============================================================ */
(function (global) {
  'use strict';

  /* ── ① 일기장 테마 20종 ─────────────────────────────── */
  var THEMES = [
    { id: 'classic',   name: '순백 클래식', icon: '📄', desc: '깔끔한 기본 일기장' },
    { id: 'lined',     name: '줄노트',      icon: '📝', desc: '학교 노트 줄' },
    { id: 'grid',      name: '모눈',        icon: '📐', desc: '모눈종이' },
    { id: 'dot',       name: '도트',        icon: '🔵', desc: '도트 방안지' },
    { id: 'kraft',     name: '크라프트지',  icon: '📦', desc: '빈티지 크라프트' },
    { id: 'sakura',    name: '벚꽃 핑크',   icon: '🌸', desc: '분홍 꽃잎' },
    { id: 'mint',      name: '민트 소다',   icon: '🥤', desc: '시원한 민트' },
    { id: 'lavender',  name: '라벤더 구름', icon: '☁️', desc: '보랏빛 구름' },
    { id: 'lemon',     name: '레몬 버터',   icon: '🍋', desc: '노란 butter' },
    { id: 'peach',     name: '피치 선셋',   icon: '🍑', desc: '복숭아 노을' },
    { id: 'sky',       name: '하늘 구름',   icon: '🌤️', desc: '맑은 하늘' },
    { id: 'night',     name: '밤하늘 별빛', icon: '🌌', desc: '별이 쏟아지는 밤' },
    { id: 'forest',    name: '숲속 그린',   icon: '🌿', desc: '싱그러운 숲' },
    { id: 'ocean',     name: '바다 물결',   icon: '🌊', desc: '출렁이는 파도' },
    { id: 'parchment', name: '빈티지 양피지', icon: '📜', desc: '오래된 종이' },
    { id: 'gingham',   name: '체크 (Gingham)', icon: '🎀', desc: '소풍 체크' },
    { id: 'latte',     name: '커피 라떼',   icon: '☕', desc: '따뜻한 카페' },
    { id: 'neon',      name: '네온 사이버', icon: '🛸', desc: '네온 글로우' },
    { id: 'aurora',    name: '오로라',      icon: '🌠', desc: '오로라 그라데이션' },
    { id: 'gold',      name: '골드 럭셔리', icon: '👑', desc: '검정·금빛' }
  ];

  /* ── ② 글씨체 20종 (Google Fonts 한국어) ─────────────── */
  var FONTS = [
    { id: 'noto-sans',      name: '노토 산스',        family: '"Noto Sans KR", sans-serif',      mood: '기본' },
    { id: 'noto-serif',     name: '노토 세리프',      family: '"Noto Serif KR", serif',          mood: '정갈' },
    { id: 'nanum-gothic',   name: '나눔고딕',         family: '"Nanum Gothic", sans-serif',      mood: '산뜻' },
    { id: 'nanum-myeongjo', name: '나눔명조',         family: '"Nanum Myeongjo", serif',         mood: '차분' },
    { id: 'nanum-pen',      name: '나눔손글씨 펜',    family: '"Nanum Pen Script", cursive',     mood: '손글씨' },
    { id: 'nanum-brush',    name: '나눔손글씨 붓',    family: '"Nanum Brush Script", cursive',   mood: '붓글씨' },
    { id: 'gowun-batang',   name: '고운바탕',         family: '"Gowun Batang", serif',           mood: '고급' },
    { id: 'jua',            name: '주아',             family: 'Jua, sans-serif',                 mood: '동글' },
    { id: 'do-hyeon',       name: '도현',             family: '"Do Hyeon", sans-serif',          mood: '굵은 제목' },
    { id: 'black-han',      name: '검은고딕',         family: '"Black Han Sans", sans-serif',    mood: '강한 제목' },
    { id: 'single-day',     name: '싱글데이',         family: '"Single Day", cursive',           mood: '깜찍' },
    { id: 'gamja',          name: '감자꽃',           family: '"Gamja Flower", cursive',         mood: '엉뚱' },
    { id: 'cute-font',      name: '큐트폰트',         family: '"Cute Font", cursive',            mood: '귀여움' },
    { id: 'poor-story',     name: '푸어스토리',       family: '"Poor Story", cursive',           mood: '동화' },
    { id: 'song-myung',     name: '송명',             family: '"Song Myung", serif',             mood: '묵직' },
    { id: 'stylish',        name: '스타일리시',       family: 'Stylish, sans-serif',             mood: '세련' },
    { id: 'sunflower',      name: '해바라기',         family: 'Sunflower, sans-serif',           mood: '부드러움' },
    { id: 'yeon-sung',      name: '연성',             family: '"Yeon Sung", cursive',            mood: '정겨움' },
    { id: 'east-sea-dokdo', name: '동해독도',         family: '"East Sea Dokdo", cursive',       mood: '개성' },
    { id: 'hi-melody',      name: '하이멜로디',       family: '"Hi Melody", cursive',            mood: '말랑' }
  ];

  /* 구글 폰트 CSS 한 번에 받는 주소 (index.html <link>와 동일) */
  var FONT_CSS = 'https://fonts.googleapis.com/css2' +
    '?family=Noto+Sans+KR:wght@400;700&family=Noto+Serif+KR:wght@400;700' +
    '&family=Nanum+Pen+Script&family=Nanum+Brush+Script' +
    '&family=Nanum+Myeongjo:wght@400;700&family=Nanum+Gothic:wght@400;700' +
    '&family=Jua&family=Do+Hyeon&family=Black+Han+Sans&family=Single+Day' +
    '&family=Gamja+Flower&family=Cute+Font&family=Poor+Story&family=Song+Myung' +
    '&family=Stylish&family=Sunflower:wght@300;500&family=Yeon+Sung' +
    '&family=East+Sea+Dokdo&family=Hi+Melody&family=Gowun+Batang:wght@400;700' +
    '&display=swap';

  var TMAP = {}, FMAP = {};
  THEMES.forEach(function (t) { TMAP[t.id] = t; });
  FONTS.forEach(function (f) { FMAP[f.id] = f; });

  var DEFAULT_THEME = 'classic';
  var DEFAULT_FONT = 'noto-sans';

  function theme(id) { return TMAP[id] || TMAP[DEFAULT_THEME]; }
  function font(id) { return FMAP[id] || FMAP[DEFAULT_FONT]; }

  /* 스티커 기본 배치 자리 (x%, y%, 회전) — 옛 일기 자동 배치에도 사용 */
  var SPOTS = [
    [84, 16, 8], [14, 26, -9], [88, 46, -6], [12, 58, 5], [82, 78, 7],
    [30, 90, -4], [50, 12, 3], [8, 88, -8], [94, 64, -5], [24, 12, -3],
    [58, 86, 6], [72, 30, -7], [40, 44, 4], [90, 90, 9]
  ];

  /* 옛 일기(stickers 배열만 있음) → 배치 정보 자동 생성 */
  function decoFrom(stickers, deco) {
    var list = Array.isArray(stickers) ? stickers : [];
    var out = [];
    if (Array.isArray(deco) && deco.length) {
      deco.forEach(function (d) {
        if (!d || !d.id) return;
        out.push({
          id: String(d.id),
          x: clamp(num(d.x, 50), 2, 98),
          y: clamp(num(d.y, 50), 3, 97),
          s: clamp(num(d.s, 1), 0.55, 2.6),
          r: clamp(num(d.r, 0), -180, 180)
        });
      });
      return out;
    }
    list.forEach(function (id, i) {
      if (!id) return;
      var p = SPOTS[i % SPOTS.length];
      var round = Math.floor(i / SPOTS.length);
      out.push({
        id: String(id),
        x: clamp(p[0] + round * 6, 4, 96),
        y: clamp(p[1] + round * 4, 4, 96),
        s: 1,
        r: p[2]
      });
    });
    return out;
  }

  function num(v, d) { var n = Number(v); return isFinite(n) ? n : d; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  /* 배치 정보 → 일기 카드용 HTML (읽기 전용, 누르기 통과) */
  function decoHTML(deco, base, stickersAPI) {
    if (!deco || !deco.length || !stickersAPI) return '';
    return deco.map(function (d) {
      var s = stickersAPI.MAP[d.id];
      if (!s) return '';
      var size = Math.round((base || 46) * d.s);
      return '<span class="deco-item ro" style="left:' + d.x + '%;top:' + d.y + '%;' +
        'transform:translate(-50%,-50%) rotate(' + d.r + 'deg);width:' + size + 'px;height:' + size + 'px">' +
        stickersAPI.svg(s, size) + '</span>';
    }).join('');
  }

  global.HDTheme = {
    THEMES: THEMES, FONTS: FONTS, MAP: TMAP, FMAP: FMAP,
    DEFAULT_THEME: DEFAULT_THEME, DEFAULT_FONT: DEFAULT_FONT,
    FONT_CSS: FONT_CSS, SPOTS: SPOTS,
    theme: theme, font: font, decoFrom: decoFrom, decoHTML: decoHTML,
    clamp: clamp
  };
})(typeof window !== 'undefined' ? window : globalThis);
