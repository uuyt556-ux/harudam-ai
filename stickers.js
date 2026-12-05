/* ============================================================
   하루담 — 스티커 라이브러리
   파스텔 다꾸 감성의 커스텀 SVG 스티커 46종
   프레임(동그라미·하트·구름·우표·물방울·태그·데이지·별) + 이모지 + 손글씨 라벨
   ============================================================ */
(function (global) {
  'use strict';

  var TONES = {
    lavender: { a: '#E6D9FF', b: '#B79CFF', ink: '#5B3FC4', line: '#FFFFFF' },
    peach: { a: '#FFE1D2', b: '#FFB092', ink: '#B84A28', line: '#FFFFFF' },
    cream: { a: '#FFF4C9', b: '#FFD46B', ink: '#8A5E06', line: '#FFFFFF' },
    mint: { a: '#D5F8E8', b: '#8FE5C3', ink: '#14765A', line: '#FFFFFF' },
    sky: { a: '#DCEEFF', b: '#A2D0FF', ink: '#1F5F9E', line: '#FFFFFF' },
    rose: { a: '#FFDDEC', b: '#FFA3CA', ink: '#B03068', line: '#FFFFFF' }
  };

  var CATS = [
    { id: 'mood', name: '기분', emoji: '💗' },
    { id: 'weather', name: '날씨', emoji: '☀️' },
    { id: 'food', name: '카페·음식', emoji: '☕' },
    { id: 'life', name: '일상·취미', emoji: '🎧' },
    { id: 'deco', name: '다꾸', emoji: '✨' }
  ];

  /* frame: circle | heart | cloud | stamp | blob | tag | daisy | star */
  var STICKERS = [
    /* ── 기분 · 감정 10 ───────────────────────────── */
    { id: 'mood-happy', cat: 'mood', emoji: '😆', label: '신나요', frame: 'star', tone: 'lavender' },
    { id: 'mood-love', cat: 'mood', emoji: '🥰', label: '행복해요', frame: 'heart', tone: 'rose' },
    { id: 'mood-proud', cat: 'mood', emoji: '😌', label: '뿌듯해요', frame: 'circle', tone: 'peach' },
    { id: 'mood-flutter', cat: 'mood', emoji: '💗', label: '설레요', frame: 'heart', tone: 'rose' },
    { id: 'mood-calm', cat: 'mood', emoji: '🍃', label: '평온해요', frame: 'cloud', tone: 'mint' },
    { id: 'mood-tired', cat: 'mood', emoji: '😪', label: '피곤해요', frame: 'cloud', tone: 'sky' },
    { id: 'mood-sad', cat: 'mood', emoji: '😢', label: '슬퍼요', frame: 'blob', tone: 'sky' },
    { id: 'mood-angry', cat: 'mood', emoji: '😤', label: '화나요', frame: 'star', tone: 'peach' },
    { id: 'mood-worry', cat: 'mood', emoji: '😟', label: '걱정돼요', frame: 'cloud', tone: 'lavender' },
    { id: 'mood-think', cat: 'mood', emoji: '🤔', label: '생각중', frame: 'blob', tone: 'cream' },

    /* ── 날씨 · 계절 8 ───────────────────────────── */
    { id: 'w-sun', cat: 'weather', emoji: '☀️', label: '맑음', frame: 'star', tone: 'cream' },
    { id: 'w-cloud', cat: 'weather', emoji: '☁️', label: '흐림', frame: 'cloud', tone: 'sky' },
    { id: 'w-rain', cat: 'weather', emoji: '🌧️', label: '비', frame: 'cloud', tone: 'sky' },
    { id: 'w-snow', cat: 'weather', emoji: '❄️', label: '눈', frame: 'stamp', tone: 'sky' },
    { id: 'w-spring', cat: 'weather', emoji: '🌸', label: '봄날', frame: 'daisy', tone: 'rose' },
    { id: 'w-summer', cat: 'weather', emoji: '🌊', label: '여름바다', frame: 'circle', tone: 'sky' },
    { id: 'w-autumn', cat: 'weather', emoji: '🍂', label: '가을', frame: 'blob', tone: 'peach' },
    { id: 'w-night', cat: 'weather', emoji: '🌙', label: '겨울밤', frame: 'stamp', tone: 'lavender' },

    /* ── 카페 · 음식 9 ───────────────────────────── */
    { id: 'f-coffee', cat: 'food', emoji: '☕', label: '커피', frame: 'stamp', tone: 'cream' },
    { id: 'f-cake', cat: 'food', emoji: '🍰', label: '디저트', frame: 'heart', tone: 'rose' },
    { id: 'f-bread', cat: 'food', emoji: '🥐', label: '빵', frame: 'circle', tone: 'peach' },
    { id: 'f-fruit', cat: 'food', emoji: '🍓', label: '과일', frame: 'daisy', tone: 'rose' },
    { id: 'f-rice', cat: 'food', emoji: '🍚', label: '든든밥', frame: 'blob', tone: 'cream' },
    { id: 'f-chicken', cat: 'food', emoji: '🍗', label: '치킨', frame: 'tag', tone: 'peach' },
    { id: 'f-icecream', cat: 'food', emoji: '🍦', label: '아이스크림', frame: 'cloud', tone: 'sky' },
    { id: 'f-latenight', cat: 'food', emoji: '🍜', label: '야식', frame: 'tag', tone: 'lavender' },
    { id: 'f-tea', cat: 'food', emoji: '🍵', label: '차 한잔', frame: 'circle', tone: 'mint' },

    /* ── 일상 · 취미 9 ───────────────────────────── */
    { id: 'l-workout', cat: 'life', emoji: '💪', label: '운동', frame: 'star', tone: 'mint' },
    { id: 'l-walk', cat: 'life', emoji: '🚶', label: '산책', frame: 'circle', tone: 'mint' },
    { id: 'l-shopping', cat: 'life', emoji: '🛍️', label: '쇼핑', frame: 'tag', tone: 'rose' },
    { id: 'l-music', cat: 'life', emoji: '🎧', label: '음악', frame: 'blob', tone: 'lavender' },
    { id: 'l-book', cat: 'life', emoji: '📖', label: '독서', frame: 'stamp', tone: 'cream' },
    { id: 'l-travel', cat: 'life', emoji: '✈️', label: '여행', frame: 'cloud', tone: 'sky' },
    { id: 'l-pet', cat: 'life', emoji: '🐾', label: '반려동물', frame: 'heart', tone: 'peach' },
    { id: 'l-game', cat: 'life', emoji: '🎮', label: '게임', frame: 'tag', tone: 'lavender' },
    { id: 'l-family', cat: 'life', emoji: '👨‍👩‍👧‍👦', label: '가족', frame: 'heart', tone: 'rose' },

    /* ── 다꾸 · 꾸미기 10 ─────────────────────────── */
    { id: 'd-sparkle', cat: 'deco', emoji: '✨', label: '반짝', frame: 'star', tone: 'cream' },
    { id: 'd-heart', cat: 'deco', emoji: '💖', label: '하트', frame: 'heart', tone: 'rose' },
    { id: 'd-ribbon', cat: 'deco', emoji: '🎀', label: '리본', frame: 'tag', tone: 'rose' },
    { id: 'd-tulip', cat: 'deco', emoji: '🌷', label: '튤립', frame: 'daisy', tone: 'rose' },
    { id: 'd-star', cat: 'deco', emoji: '⭐', label: '별', frame: 'star', tone: 'cream' },
    { id: 'd-rainbow', cat: 'deco', emoji: '🌈', label: '무지개', frame: 'cloud', tone: 'sky' },
    { id: 'd-crown', cat: 'deco', emoji: '👑', label: '왕관', frame: 'stamp', tone: 'cream' },
    { id: 'd-gift', cat: 'deco', emoji: '🎁', label: '선물', frame: 'tag', tone: 'peach' },
    { id: 'd-bubble', cat: 'deco', emoji: '💧', label: '물방울', frame: 'blob', tone: 'sky' },
    { id: 'd-cherry', cat: 'deco', emoji: '🍒', label: '체리', frame: 'heart', tone: 'rose' }
  ];

  var MAP = {};
  STICKERS.forEach(function (s) { MAP[s.id] = s; });

  function defs() {
    var g = Object.keys(TONES).map(function (k) {
      var t = TONES[k];
      return '<linearGradient id="hdg-' + k + '" x1="0" y1="0" x2="1" y2="1">' +
        '<stop offset="0" stop-color="' + t.a + '"/><stop offset="1" stop-color="' + t.b + '"/></linearGradient>';
    }).join('');
    return '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>' + g + '</defs></svg>';
  }

  /* 프레임 모양 path */
  function frameShape(frame, fill, line, ink) {
    var stroke = ' stroke="' + line + '" stroke-width="2.2"';
    var inner = ' stroke="' + ink + '" stroke-opacity=".32" stroke-width="1.2" stroke-dasharray="2.6 3"';
    switch (frame) {
      case 'heart':
        return '<path d="M32 57C9 42 6 25 17 17c7-5 13 0 15 5 2-5 8-10 15-5 11 8 8 25-15 40z" fill="' + fill + '"' + stroke + '/>' +
          '<path d="M32 47C18 38 16 28 22 23c4-3 7 0 10 4 3-4 6-7 10-4 6 5 4 15-10 24z" fill="none"' + inner + '/>';
      case 'cloud':
        return '<path d="M17 45c-7 0-11-5-11-11 0-7 6-11 12-11 1-8 8-13 16-13 9 0 15 5 17 13 7 0 11 5 11 11 0 6-5 11-12 11H17z" fill="' + fill + '"' + stroke + '/>' +
          '<path d="M19 43h27" fill="none"' + inner + ' stroke-linecap="round"/>';
      case 'stamp':
        return '<rect x="6" y="6" width="52" height="52" rx="10" fill="' + fill + '"' + stroke + '/>' +
          '<rect x="10.5" y="10.5" width="43" height="43" rx="6" fill="none"' + inner + '/>';
      case 'blob':
        return '<path d="M33 5c13 0 24 8 26 20 2 12-7 24-19 30-12 6-26 1-31-9C4 36 6 22 14 14 19 8 26 5 33 5z" fill="' + fill + '"' + stroke + '/>' +
          '<path d="M40 13c8 2 12 7 13 13" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="2.4" stroke-linecap="round"/>';
      case 'tag':
        return '<path d="M14 11h34a4 4 0 0 1 4 4v34a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V15a4 4 0 0 1 4-4z" fill="' + fill + '"' + stroke + '/>' +
          '<circle cx="30" cy="15.5" r="2.8" fill="#fff" stroke="' + ink + '" stroke-opacity=".35" stroke-width="1.4"/>' +
          '<path d="M16 25h22" fill="none"' + inner + ' stroke-linecap="round"/>';
      case 'daisy':
        var petals = '';
        for (var i = 0; i < 8; i++) {
          petals += '<ellipse cx="32" cy="14" rx="7.6" ry="11.2" fill="' + fill + '"' + stroke + ' transform="rotate(' + (i * 45) + ' 32 32)"/>';
        }
        return petals + '<circle cx="32" cy="32" r="17" fill="#FFFDF7" stroke="' + ink + '" stroke-opacity=".3" stroke-width="1.4"/>';
      case 'star':
        return '<path d="M32 5l8.2 16.6 18.3 2.7-13.2 12.9 3.1 18.3L32 47l-16.4 8.5 3.1-18.3L5.5 24.3l18.3-2.7z" fill="' + fill + '"' + stroke + '"/>' +
          '<path d="M32 12l5.6 11.3 12.5 1.8-9 8.8 2.1 12.5L32 40.6l-11.2 5.8 2.1-12.5-9-8.8 12.5-1.8z" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="1.2"/>';
      default: /* circle */
        return '<circle cx="32" cy="32" r="27" fill="' + fill + '"' + stroke + '/>' +
          '<circle cx="32" cy="32" r="21.5" fill="none"' + inner + '/>';
    }
  }

  function highlight(frame) {
    if (frame === 'stamp' || frame === 'tag') return '<ellipse cx="20" cy="17" rx="8" ry="5" fill="#fff" opacity=".55" transform="rotate(-18 20 17)"/>';
    return '<ellipse cx="22" cy="17" rx="8.5" ry="5.5" fill="#fff" opacity=".5" transform="rotate(-20 22 17)"/>';
  }

  /* 스티커 SVG 문자열 */
  function stickerSVG(sticker, size, opts) {
    var s = typeof sticker === 'string' ? MAP[sticker] : sticker;
    if (!s) s = STICKERS[0];
    var t = TONES[s.tone] || TONES.lavender;
    var px = size || 44;
    var fill = 'url(#hdg-' + s.tone + ')';
    var fs = s.emoji.length > 4 ? 21 : (s.emoji.length > 2 ? 23 : 26);
    return '<svg viewBox="0 0 64 64" width="' + px + '" height="' + px + '" class="stk-svg" aria-hidden="true" focusable="false">' +
      frameShape(s.frame, fill, t.line, t.ink) +
      highlight(s.frame) +
      '<text x="32" y="41" text-anchor="middle" font-size="' + fs + '" dominant-baseline="middle"' +
      (opts && opts.shadow === false ? '' : ' style="filter:drop-shadow(0 1px 1.5px rgba(70,45,110,.28))"') + '>' + s.emoji + '</text>' +
      '</svg>';
  }

  /* 달력·작은 영역용: 색 배지 + 이모지 (프레임 생략) */
  function miniSVG(sticker, size) {
    var s = typeof sticker === 'string' ? MAP[sticker] : sticker;
    if (!s) s = STICKERS[0];
    var px = size || 22;
    var fs = s.emoji.length > 4 ? 12 : (s.emoji.length > 2 ? 13 : 15);
    return '<svg viewBox="0 0 32 32" width="' + px + '" height="' + px + '" class="stk-svg" aria-hidden="true">' +
      '<circle cx="16" cy="16" r="14" fill="url(#hdg-' + s.tone + ')" stroke="#fff" stroke-width="1.6"/>' +
      '<ellipse cx="11.5" cy="9.5" rx="4.6" ry="3" fill="#fff" opacity=".5"/>' +
      '<text x="16" y="21" text-anchor="middle" font-size="' + fs + '" dominant-baseline="middle" style="filter:drop-shadow(0 1px 1px rgba(70,45,110,.25))">' + s.emoji + '</text>' +
      '</svg>';
  }

  /* 스티커 칩 (라벨 포함 · 일기 카드/선택 목록용) */
  function stickerChip(sticker, size, cls) {
    var s = typeof sticker === 'string' ? MAP[sticker] : sticker;
    if (!s) return '';
    return '<span class="stk-chip ' + (cls || '') + '" data-sticker="' + s.id + '">' +
      stickerSVG(s, size || 40) +
      '<span class="stk-label">' + s.label + '</span></span>';
  }

  global.HDStickers = {
    TONES: TONES, CATS: CATS, LIST: STICKERS, MAP: MAP,
    defs: defs, svg: stickerSVG, mini: miniSVG, chip: stickerChip,
    byCat: function (cat) { return STICKERS.filter(function (s) { return s.cat === cat; }); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
