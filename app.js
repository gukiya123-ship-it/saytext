/* SayText — 텍스트·문서·사진 읽어주기 / 오디오 저장 / 받아쓰기
   단일 파일 앱 로직 (PWA) */
(function () {
  'use strict';

  /* ───────────── helpers ───────────── */
  const $ = (id) => document.getElementById(id);
  const qs = (s, r) => (r || document).querySelector(s);
  const qsa = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  let toastTimer = null;
  let rateBadgeTimer = null;
  function showRateBadge(label) {
    let b = document.getElementById('rateBadge');
    if (!b) {
      b = document.createElement('div');
      b.id = 'rateBadge';
      b.className = 'rate-badge';
      b.setAttribute('aria-live', 'polite');
      document.body.appendChild(b);
    }
    b.textContent = label;
    b.classList.remove('show');
    void b.offsetWidth;
    b.classList.add('show');
    clearTimeout(rateBadgeTimer);
    rateBadgeTimer = setTimeout(() => b.classList.remove('show'), 1300);
  }
  function toast(msg, ms) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, ms || 2400);
  }
  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(sec / 60), s = sec % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }
  function fmtDate(ts) {
    const d = new Date(ts);
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    if (sameDay) return '오늘 ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
  }
  function nf(n) { return (n || 0).toLocaleString('ko-KR'); }

  /* ───────────── settings ───────────── */
  const SET_KEY = 'saytext.settings.v1';
  const DEFAULT_TTS = {
    model: 'tts-1-hd',
    voice: 'nova',
    base: 'https://api.cheaperinference.com/v1/audio/speech',
    key: 'ci_live_5454f4587719a4fc786ed9b45c78b6e7ba2e8bb5c97f489b',
    relays: [
      'https://www.corsproxy.net/?u={url}',
      'https://api.cors.lol/?url={url}',
      'https://freeproxy.dev/p?url={url}'
    ]
  };
  /* 읽기용 사람 목소리 모델/목소리 (오디오 저장 설정과 별개) */
  const AI_MODELS = [
    { id: 'gemini-3.8-flash-tts', name: 'Gemini 3.8 Flash TTS · 가장 자연스러움' },
    { id: 'tts-1-hd', name: 'OpenAI tts-1-hd · 고음질' },
    { id: 'tts-1', name: 'OpenAI tts-1 · 빠름' }
  ];
  const AI_VOICES = {
    'gemini-3.8-flash-tts': [
      ['Kore', 'Kore · 여성, 한국어 추천'],
      ['Puck', 'Puck · 남성, 밝은 톤'],
      ['Charon', 'Charon · 남성, 차분한 톤'],
      ['Aoede', 'Aoede · 여성, 부드러운 톤'],
      ['Leda', 'Leda · 여성, 젊은 톤'],
      ['Zephyr', 'Zephyr · 여성, 또렷한 톤'],
      ['Fenrir', 'Fenrir · 남성, 낮은 톤'],
      ['Orus', 'Orus · 남성, 안정적인 톤']
    ],
    'tts-1-hd': [['nova', 'nova · 여성'], ['shimmer', 'shimmer · 여성'], ['alloy', 'alloy · 중성'], ['onyx', 'onyx · 남성'], ['echo', 'echo · 남성'], ['fable', 'fable · 중성']],
    'tts-1': [['nova', 'nova · 여성'], ['shimmer', 'shimmer · 여성'], ['alloy', 'alloy · 중성'], ['onyx', 'onyx · 남성'], ['echo', 'echo · 남성'], ['fable', 'fable · 중성']]
  };
  const DEFAULT_READ_MODEL = 'gemini-3.8-flash-tts';
  const DEFAULT_READ_VOICE = { 'gemini-3.8-flash-tts': 'Kore', 'tts-1-hd': 'nova', 'tts-1': 'nova' };

  /* ── 무료 온디바이스 AI (Supertonic 3) ── */
  const ST_REPO = 'https://huggingface.co/supertone-oss-archive/supertonic-3/resolve/main';
  const ST_CACHE = 'saytext-supertonic3-v1';
  const ST_ORT_VER = '1.31.1';
  const ST_FILES = [
    { key: 'duration_predictor', file: 'duration_predictor.onnx', bytes: 3700147 },
    { key: 'text_encoder', file: 'text_encoder.onnx', bytes: 36416150 },
    { key: 'vocoder', file: 'vocoder.onnx', bytes: 101424195 },
    { key: 'vector_estimator', file: 'vector_estimator.onnx', bytes: 256534781 }
  ];
  const ST_TOTAL = ST_FILES.reduce((a, f) => a + f.bytes, 0);
  const ST_STYLE_IDS = ['F1', 'F2', 'F3', 'F4', 'F5', 'M1', 'M2', 'M3', 'M4', 'M5'];
  const ST_STYLE_NAME = {
    F1: 'F1 · 여성 1', F2: 'F2 · 여성 2', F3: 'F3 · 여성 3', F4: 'F4 · 여성 4', F5: 'F5 · 여성 5',
    M1: 'M1 · 남성 1', M2: 'M2 · 남성 2', M3: 'M3 · 남성 3', M4: 'M4 · 남성 4', M5: 'M5 · 남성 5'
  };
  const DEFAULTS = {
    theme: 'auto',
    rate: 1,
    pitch: 1,
    voices: {},
    focus: false,
    autoScroll: true,
    wordHL: false,
    fontSize: 18,
    engine: 'ond',
    skipJunk: false,
    skipParens: true,
    skipUrls: true,
    skipNumLines: true,
    offlineCache: true,
    readModel: DEFAULT_READ_MODEL,
    readVoice: DEFAULT_READ_VOICE[DEFAULT_READ_MODEL],
    ondVoice: 'M1',
    ondSteps: 8,
    ondGpu: false,
    tts: DEFAULT_TTS,
    phrases: [
      '안녕하세요, 잘 부탁드립니다.',
      '조금 더 천천히 말씀해 주세요.',
      '다시 한 번 말씀해 주시겠어요?',
      '감사합니다.'
    ]
  };
  let S = loadSettings();
  /* 중계 서버는 실제로 응답하는 곳을 먼저 시도한다 (corsproxy.net 우선) */
  function normalizeRelays(list) {
    const arr = (Array.isArray(list) ? list : []).map((u) => String(u || '').trim()).filter(Boolean);
    const first = arr.find((u) => /corsproxy\.net/.test(u));
    if (!first) return DEFAULT_TTS.relays.slice();
    return [first].concat(arr.filter((u) => u !== first));
  }
  function defaultReadVoiceFor(model) { return DEFAULT_READ_VOICE[model] || 'nova'; }
  function loadSettings() {
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(SET_KEY) || 'null'); } catch (e) { raw = null; }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) raw = null;
    const s = Object.assign({}, DEFAULTS, raw || {});
    /* 저장값이 깨져 있어도 앱은 열려야 한다 — 타입이 어긋난 값은 기본값으로 되돌린다. */
    if (['auto', 'dark', 'light'].indexOf(s.theme) < 0) s.theme = 'auto';
    if (!Array.isArray(s.phrases)) s.phrases = DEFAULTS.phrases.slice();
    s.phrases = s.phrases.filter((p) => typeof p === 'string' && p.trim()).slice(0, 60);
    if (!s.voices || typeof s.voices !== 'object' || Array.isArray(s.voices)) s.voices = {};
    Object.keys(s.voices).forEach((k) => { if (typeof s.voices[k] !== 'string') delete s.voices[k]; });
    if (typeof s.pitch !== 'number' || !isFinite(s.pitch)) s.pitch = 1;
    if (typeof s.fontSize !== 'number' || !isFinite(s.fontSize)) s.fontSize = DEFAULTS.fontSize;
    if (typeof s.rate !== 'number' || !isFinite(s.rate)) s.rate = DEFAULTS.rate;
    const rawTts = raw && raw.tts && typeof raw.tts === 'object' && !Array.isArray(raw.tts) ? raw.tts : {};
    s.tts = Object.assign({}, DEFAULT_TTS, rawTts);
    s.tts.key = typeof s.tts.key === 'string' ? s.tts.key : DEFAULT_TTS.key;
    s.tts.base = typeof s.tts.base === 'string' && s.tts.base.trim() ? s.tts.base.trim() : DEFAULT_TTS.base;
    s.tts.model = typeof s.tts.model === 'string' && s.tts.model ? s.tts.model : DEFAULT_TTS.model;
    s.tts.voice = typeof s.tts.voice === 'string' && s.tts.voice ? s.tts.voice : DEFAULT_TTS.voice;
    s.tts.relays = normalizeRelays(s.tts.relays);
    /* 예전 저장값(ai/device)을 새 엔진 이름으로 옮긴다.
       'ai'는 예전 기본값이었으므로, 크레딧이 새지 않게 기기·Edge(무료)로 옮긴다. */
    if (s.engine === 'ai') s.engine = 'dev';
    s.engine = 'ond';
    if (ST_STYLE_IDS.indexOf(s.ondVoice) < 0) s.ondVoice = 'M1';
    /* 음질 단계 기본값을 8(고음질)로 복구 */
    if (!raw || raw.ondStepsVer !== 3) { s.ondSteps = 8; s.ondStepsVer = 3; }
    else if (Number(s.ondSteps) !== 4) s.ondSteps = 8;
    s.ondGpu = !!s.ondGpu;
    s.skipJunk = !!s.skipJunk;
    s.skipParens = s.skipParens !== false;
    s.skipUrls = s.skipUrls !== false;
    s.skipNumLines = s.skipNumLines !== false;
    s.offlineCache = s.offlineCache !== false;
    s.rate = clamp(Number(s.rate) || 1, 0.5, 3);
    s.fontSize = clamp(Number(s.fontSize) || 18, 15, 28);
    if (!AI_VOICES[s.readModel]) s.readModel = DEFAULT_READ_MODEL;
    const allowed = (AI_VOICES[s.readModel] || []).map((v) => v[0]);
    if (allowed.indexOf(s.readVoice) < 0) s.readVoice = defaultReadVoiceFor(s.readModel);
    return s;
  }
  function saveSettings() {
    try { localStorage.setItem(SET_KEY, JSON.stringify(S)); } catch (e) {}
  }
  function applyTheme() {
    const dark = S.theme === 'dark' || (S.theme === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    const color = dark ? '#0e1014' : '#ffffff';
    qsa('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', color));
    applyFont();
  }
  let schemeMq = null;
  function watchScheme() {
    try {
      if (schemeMq) schemeMq.removeEventListener('change', applyTheme);
      schemeMq = window.matchMedia('(prefers-color-scheme: dark)');
      if (schemeMq.addEventListener) schemeMq.addEventListener('change', applyTheme);
    } catch (e) {}
  }
  function applyFont() {
    document.documentElement.style.setProperty('--font-read', S.fontSize + 'px');
  }

  /* ───────────── IndexedDB ───────────── */
  let dbp = null;
  function openDB() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open('saytext', 1);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains('items')) db.createObjectStore('items', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'k' });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  async function idbPut(store, val) {
    const db = await openDB();
    return new Promise((res, rej) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).put(val);
      tx.oncomplete = () => res(true);
      tx.onerror = () => rej(tx.error);
    });
  }
  async function idbGet(store, key) {
    const db = await openDB();
    return new Promise((res, rej) => {
      const tx = db.transaction(store, 'readonly');
      const rq = tx.objectStore(store).get(key);
      rq.onsuccess = () => res(rq.result || null);
      rq.onerror = () => rej(rq.error);
    });
  }
  async function idbAll(store) {
    const db = await openDB();
    return new Promise((res, rej) => {
      const tx = db.transaction(store, 'readonly');
      const rq = tx.objectStore(store).getAll();
      rq.onsuccess = () => res(rq.result || []);
      rq.onerror = () => rej(rq.error);
    });
  }
  async function idbDel(store, key) {
    const db = await openDB();
    return new Promise((res, rej) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).delete(key);
      tx.oncomplete = () => res(true);
      tx.onerror = () => rej(tx.error);
    });
  }
  async function idbClear(store) {
    const db = await openDB();
    return new Promise((res, rej) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).clear();
      tx.oncomplete = () => res(true);
      tx.onerror = () => rej(tx.error);
    });
  }

  /* ───────────── 저장 데이터 방어 ───────────── */
  /* IndexedDB에 남은 예전·손상 레코드가 화면 그리기를 멈추지 않게 모양을 맞춰 준다. */
  function normParas(list) {
    if (!Array.isArray(list)) return [];
    return list.map((p) => (typeof p === 'string'
      ? { text: p }
      : { text: String((p && p.text) != null ? p.text : ''), isHeading: !!(p && p.isHeading) }));
  }
  function tagsOf(it) {
    return it && Array.isArray(it.tags) ? it.tags.filter((t) => typeof t === 'string' && t) : [];
  }
  function normItem(it) {
    if (!it || typeof it !== 'object' || !it.id) return null;
    return Object.assign({}, it, {
      title: String(it.title || '제목 없음'),
      type: it.type || 'text',
      paras: normParas(it.paras),
      chapters: Array.isArray(it.chapters) ? it.chapters : [],
      tags: tagsOf(it),
      pos: Number(it.pos) || 0,
      createdAt: Number(it.createdAt) || 0,
      updatedAt: Number(it.updatedAt) || Number(it.createdAt) || 0
    });
  }

  /* ───────────── language ───────────── */
  const LANGS = {
    ko: { tag: 'ko-KR', name: '한국어' },
    en: { tag: 'en-US', name: 'English' },
    ja: { tag: 'ja-JP', name: '日本語' },
    zh: { tag: 'zh-CN', name: '中文' }
  };
  function detectLang(text) {
    const t = String(text || '');
    const count = (re) => (t.match(re) || []).length;
    const hangul = count(/[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/g);
    const kana = count(/[\u3040-\u30FF]/g);
    const han = count(/[\u4E00-\u9FFF]/g);
    const latin = count(/[A-Za-z]/g);
    if (kana >= 2) return 'ja';
    if (hangul >= 2) return 'ko';
    if (han >= 2 && han >= latin) return 'zh';
    if (latin > 0) return 'en';
    if (han > 0) return 'zh';
    return 'ko';
  }
  function langProfile(text) {
    const out = {};
    const segs = splitAll(text);
    let total = 0;
    segs.forEach((s) => {
      const l = detectLang(s);
      out[l] = (out[l] || 0) + 1;
      total++;
    });
    return { counts: out, total };
  }
  function langLabel(text) {
    const p = langProfile(text);
    if (!p.total) return '언어 감지 대기';
    const sorted = Object.keys(p.counts).sort((a, b) => p.counts[b] - p.counts[a]);
    const top = sorted[0];
    const pct = Math.round((p.counts[top] / p.total) * 100);
    if (sorted.length > 1) return (LANGS[top] ? LANGS[top].name : top) + ' ' + pct + '% · 혼합';
    return (LANGS[top] ? LANGS[top].name : top) + ' 감지';
  }

  /* ───────────── voices ───────────── */
  let allVoices = [];
  function refreshVoices() {
    if (!('speechSynthesis' in window)) return;
    const v = window.speechSynthesis.getVoices();
    if (v && v.length) {
      allVoices = v.slice();
      renderVoiceRows();
      renderLandVoice();
      renderAbout();
    }
  }
  function readModel() { return S.readModel || DEFAULT_READ_MODEL; }
  function readVoice() { return S.readVoice || defaultReadVoiceFor(readModel()); }
  /* 목소리 품질 점수: Edge의 Online (Natural)·Neural·Google 음성을 가장 먼저 고른다 */
  function voiceScore(v, lang) {
    const n = (v.name || '').toLowerCase();
    const exact = (LANGS[lang] ? LANGS[lang].tag : '').toLowerCase();
    let s = 0;
    if ((v.lang || '').toLowerCase() === exact) s += 10;
    if (n.indexOf('natural') >= 0) s += 12;
    else if (n.indexOf('online') >= 0) s += 8;
    else if (n.indexOf('neural') >= 0) s += 7;
    else if (n.indexOf('premium') >= 0 || n.indexOf('enhanced') >= 0) s += 6;
    if (n.indexOf('google') >= 0) s += 6;
    if (n.indexOf('sunhi') >= 0 || n.indexOf('injoon') >= 0 || n.indexOf('hyunsu') >= 0) s += 4;
    if (n.indexOf('samsung') >= 0) s += 2;
    if (n.indexOf('espeak') >= 0 || n.indexOf('compact') >= 0 || n.indexOf('albert') >= 0) s -= 8;
    if (v.localService) s += 1;
    return s;
  }
  function voiceTier(v) {
    const n = (v.name || '').toLowerCase();
    if (n.indexOf('natural') >= 0) return '자연 음성';
    if (n.indexOf('online') >= 0 || n.indexOf('neural') >= 0) return '신경망';
    if (n.indexOf('google') >= 0) return 'Google';
    return '기본';
  }
  function voicesFor(lang) {
    const pre = (LANGS[lang] ? LANGS[lang].tag : lang).slice(0, 2).toLowerCase();
    return allVoices.filter((v) => (v.lang || '').toLowerCase().indexOf(pre) === 0)
      .sort((a, b) => voiceScore(b, lang) - voiceScore(a, lang));
  }
  function edgeBrowser() { return /Edg\//.test(navigator.userAgent || ''); }
  function hasNaturalVoice(pref) {
    return allVoices.some((v) => (v.lang || '').toLowerCase().indexOf(pref) === 0 && /natural|online|neural/i.test(v.name || ''));
  }
  function pickVoice(lang) {
    const want = S.voices[lang];
    if (want) {
      const found = allVoices.find((v) => v.voiceURI === want);
      if (found) return found;
    }
    const cands = voicesFor(lang);
    if (!cands.length) return null;
    return cands[0];
  }
  function renderVoiceRows() {
    const wrap = $('voiceRows');
    if (!wrap) return;
    wrap.innerHTML = '';
    Object.keys(LANGS).forEach((code) => {
      const row = document.createElement('div');
      row.className = 'voice-row';
      const avail = voicesFor(code);
      let opts = '<option value="">자동 선택 (가장 좋은 목소리)</option>';
      avail.forEach((v) => {
        opts += '<option value="' + esc(v.voiceURI) + '"' + (S.voices[code] === v.voiceURI ? ' selected' : '') + '>' + esc(v.name + ' · ' + voiceTier(v)) + '</option>';
      });
      row.innerHTML = '<span class="vr-lang">' + esc(LANGS[code].name) + '</span><select class="select" data-lang="' + code + '">' + opts + '</select>';
      wrap.appendChild(row);
    });
    qsa('select[data-lang]', wrap).forEach((sel) => {
      sel.addEventListener('change', () => {
        const code = sel.dataset.lang;
        if (sel.value) S.voices[code] = sel.value; else delete S.voices[code];
        saveSettings();
        clearVoiceLock();
        renderLandVoice();
      });
    });
    if (!allVoices.length) {
      wrap.insertAdjacentHTML('beforeend', '<p class="hint">이 브라우저에서 목소리를 찾지 못했어요. 기기 설정에서 TTS 음성을 설치해 보세요.</p>');
    }
    const hint = $('devHint');
    if (hint) {
      const nat = hasNaturalVoice('ko');
      if (!allVoices.length) {
        hint.textContent = '기기 목소리를 아직 못 찾았어요. 크롬은 잠시 뒤 다시 찾고, 안드로이드는 설정 > 일반 > 언어 및 입력 > 텍스트 음성 변환에서 음성을 받아 두면 더 좋아요.';
      } else if (nat) {
        hint.textContent = '이 브라우저에는 자연스러운 신경망 목소리가 있어요. 위에서 골라 쓰면 크레딧 0원으로 읽어요.';
      } else if (edgeBrowser()) {
        hint.textContent = 'Edge에서는 크레딧 0원으로 SunHi·InJoon 같은 자연 음성을 쓸 수 있어요. 목록에 Online/Neural이 없으면 Edge 최신 버전인지 확인해 주세요.';
      } else {
        hint.textContent = '무료로 읽으려면 Windows Edge에서 열거나 기기 TTS 음성을 설치해 보세요. (안드로이드: 설정 > 텍스트 음성 변환)';
      }
    }
  }

  /* ───────────── sentence split ───────────── */
  const ENDERS = '.!?…。！？';
  const CLOSERS = '"\'”’)]}」』】';
  function splitSentences(text, max) {
    max = max || 260;
    const out = [];
    const chars = Array.from(String(text || ''));
    let buf = '';
    const push = (s) => {
      const t = String(s).replace(/\s+/g, ' ').trim();
      if (!t) return;
      if (t.length <= max) { out.push(t); return; }
      let rest = t;
      while (rest.length > max) {
        let cut = rest.lastIndexOf(' ', max);
        if (cut < max * 0.4) cut = max;
        out.push(rest.slice(0, cut).trim());
        rest = rest.slice(cut).trim();
      }
      if (rest) out.push(rest);
    };
    for (let i = 0; i < chars.length; i++) {
      const c = chars[i];
      buf += c;
      if (c === '\n') { push(buf); buf = ''; continue; }
      if (ENDERS.indexOf(c) >= 0) {
        let j = i + 1;
        while (j < chars.length && CLOSERS.indexOf(chars[j]) >= 0) { buf += chars[j]; i = j; j++; }
        const nn = chars[i + 1];
        const cjkEnd = '。！？'.indexOf(c) >= 0;
        if (cjkEnd || nn === undefined || /\s/.test(nn)) { push(buf); buf = ''; }
      }
    }
    push(buf);
    return out;
  }
  /* 읽기 단위: 문단 안의 짧은 문장들을 최대 READ_UNIT자까지 하나로 묶어 한 번에 이어 읽는다.
     (너무 길게 묶으면 휴대폰에서 첫 소리까지 오래 걸리고 생성 제한 시간에 걸려서 200자로 맞춤) */
  const READ_UNIT = 200;
  function readUnits(text) {
    const sents = splitSentences(text);
    const out = [];
    let buf = '';
    sents.forEach((t) => {
      if (buf && (buf.length + 1 + t.length) > READ_UNIT) { out.push(buf); buf = t; }
      else buf = buf ? buf + ' ' + t : t;
    });
    if (buf) out.push(buf);
    return out;
  }
  function splitAll(text) {
    // 문단 단위로 나눠 문장 배열을 평평하게 반환
    return String(text || '').split(/\n+/).reduce((acc, line) => acc.concat(splitSentences(line)), []);
  }

  /* ───────────── 읽기 필터 (괄호·주소·각주 건너뛰기) ─────────────
     문단을 {text, skip} 조각으로 나눈다. skip 조각은 화면에 흐리게 보이고 읽지 않는다. */
  const FILTER_L = '\u0001';
  const FILTER_R = '\u0002';
  const NUM_LINE_RE = /^\s*(?:[\[\(]?\s*(?:\d{1,4}|[ivxlcdmIVXLCDM]{1,6}|[*†‡§])\s*[\]\)]?[.)]?)\s*$/;

  function mergeParts(list) {
    const out = [];
    list.forEach((p) => {
      if (!p || !p.text) return;
      const last = out[out.length - 1];
      if (last && last.skip === p.skip) last.text += p.text;
      else out.push({ text: p.text, skip: !!p.skip });
    });
    return out;
  }

  function filterParts(text) {
    const src = String(text == null ? '' : text);
    if (!src) return [];
    if (!S.skipJunk) return [{ text: src, skip: false }];
    let marked = src;
    if (S.skipParens !== false) {
      marked = marked.replace(/\([^()]*\)/g, (m) => FILTER_L + m + FILTER_R);
      marked = marked.replace(/\[[^\[\]]*\]/g, (m) => FILTER_L + m + FILTER_R);
      marked = marked.replace(/【[^】]*】/g, (m) => FILTER_L + m + FILTER_R);
      marked = marked.replace(/〔[^〕]*〕/g, (m) => FILTER_L + m + FILTER_R);
    }
    if (S.skipUrls !== false) {
      marked = marked.replace(/(?:https?:\/\/|www\.)[^\s\u0001\u0002]+/gi, (m) => FILTER_L + m + FILTER_R);
    }
    const parts = [];
    marked.split(/(\u0001[^\u0002]*\u0002)/).forEach((chunk) => {
      if (!chunk) return;
      if (chunk.charAt(0) === FILTER_L) parts.push({ text: chunk.slice(1, -1), skip: true });
      else parts.push({ text: chunk, skip: false });
    });
    if (S.skipNumLines === false) return mergeParts(parts);
    const out = [];
    parts.forEach((p) => {
      if (p.skip) { out.push(p); return; }
      const lines = p.text.split('\n');
      lines.forEach((line, i) => {
        const tail = i < lines.length - 1 ? '\n' : '';
        if (!line.trim()) { out.push({ text: line + tail, skip: false }); return; }
        out.push({ text: line + tail, skip: NUM_LINE_RE.test(line) });
      });
    });
    return mergeParts(out);
  }
  function textToParas(text) {
    return String(text || '')
      .replace(/\r\n?/g, '\n')
      .split(/\n+/)
      .map((s) => s.replace(/[ \t]+/g, ' ').trim())
      .filter(Boolean)
      .map((s) => ({ text: s }));
  }

  /* ───────────── reader core ───────────── */
  const R = {
    doc: null,
    segs: [],
    segEls: [],
    idx: 0,
    playing: false,
    paused: false,
    utt: null,
    renderedParas: 0,
    batch: 100,
    focus: S.focus,
    sleepMin: 0,
    sleepEnd: 0,
    sleepTimer: null,
    sleepTick: null
  };
  let speakId = 0;

  /* 필터를 거친 뒤 실제로 읽을 글 — 건너뛴 조각은 빈칸으로 바꿔 문장이 끊기지 않게 한다. */
  function partsToReadText(parts) {
    if (!parts || !parts.length) return '';
    let out = '';
    parts.forEach((p) => { out += p.skip ? ' ' : p.text; });
    if (!out.trim()) return '';
    return out
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\s+([,.;:!?…。！？])/g, '$1')
      .split('\n').map((l) => l.trim()).join('\n').trim();
  }
  function readText(text) {
    const src = String(text == null ? '' : text);
    if (!S.skipJunk) return src;
    return partsToReadText(filterParts(src));
  }

  function buildSegments(paras) {
    const segs = [];
    R.paraParts = new Array(paras.length);
    R.paraCum = new Array(paras.length + 1).fill(0);
    paras.forEach((p, pi) => {
      const parts = filterParts(p.text);
      R.paraParts[pi] = parts;
      const txt = partsToReadText(parts);
      if (!txt) { R.paraCum[pi + 1] = segs.length; return; }
      readUnits(txt).forEach((s) => segs.push({ pi: pi, text: s, lang: detectLang(s) }));
      R.paraCum[pi + 1] = segs.length;
    });
    return segs;
  }

  function openDoc(doc, opts) {
    opts = opts || {};
    try { window.speechSynthesis.cancel(); } catch (e) {}
    stopEveryAudio();
    if (R.doc) saveDocPos(true);
    speakId++;
    stopWordPacing();
    clearVoiceLock();
    R.playing = false;
    R.paused = false;
    AI.down = false;
    AI.error = '';
    OND.down = false;
    AI.status = '';
    switchView('read');
    const cleanParas = normParas(doc.paras);
    R.doc = {
      id: doc.id || 'doc-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      title: doc.title || '제목 없음',
      type: doc.type || 'text',
      source: doc.source || '',
      paras: cleanParas,
      chapters: Array.isArray(doc.chapters) ? doc.chapters : [],
      createdAt: doc.createdAt || Date.now(),
      updatedAt: Date.now(),
      fav: !!doc.fav,
      tags: tagsOf(doc)
    };
    R.segs = buildSegments(cleanParas);
    R.segEls = new Array(R.segs.length);
    R.renderedParas = 0;
    JUMP.hold = false;
    invalidateScrollBox();
    R.idx = R.segs.length ? clamp(opts.pos || doc.pos || 0, 0, R.segs.length - 1) : 0;
    renderReaderBody();
    $('docTitle').textContent = R.doc.title;
    const meta = $('docMeta');
    meta.textContent = docMetaLine();
    const allText = R.doc.paras.slice(0, 40).map((p) => p.text).join(' ').slice(0, 3000);
    $('btnLangBadge').textContent = langLabel(allText);
    $('btnSaveToLib').textContent = R.doc.fav ? '★' : '☆';
    setMode('read');
    updateChapterNav();
    updatePlayUI();
    updateReadProgress();
    showPlayer(true);
    syncQueueWithDoc();
    updateJumpBtn();
    if (!R.segs.length) {
      toast('읽을 문장이 없어요. 읽기 필터를 끄거나 다른 글을 열어 주세요.', 3600);
    } else if (opts.autoplay) speakAt(R.idx);
    else warmCurrentVoice();
    saveLastSession();
  }
  function docMetaLine() {
    const chars = R.doc.paras.reduce((a, p) => a + p.text.length, 0);
    const typeName = { text: '텍스트', doc: '문서', ocr: '사진', web: '웹', stt: '녹음' }[R.doc.type] || '글';
    return typeName + ' · ' + nf(chars) + '자 · ' + nf(R.segs.length) + '문장';
  }

  function renderReaderBody() {
    const body = $('readerBody');
    body.innerHTML = '';
    body.classList.toggle('focus-mode', !!R.focus);
    R.renderedParas = 0;
    renderMoreParas();
    body.scrollTop = 0;
    window.scrollTo({ top: 0 });
  }
  function renderMoreParas() {
    const body = $('readerBody');
    if (!R.doc) return;
    const start = R.renderedParas;
    const end = Math.min(R.doc.paras.length, start + R.batch);
    const frag = document.createDocumentFragment();
    let segPtr = (R.paraCum && R.paraCum[start]) || 0;
    for (let pi = start; pi < end; pi++) {
      const p = R.doc.paras[pi];
      /* buildSegments와 똑같은 문자열을 써야 화면 문장과 재생 문장의 번호가 어긋나지 않는다 */
      const parts = (R.paraParts && R.paraParts[pi]) || filterParts(p.text);
      const txt = partsToReadText(parts);
      if (!txt) continue;
      const el = document.createElement('p');
      if (p.isHeading) el.className = 'ch-title';
      readUnits(txt).forEach((s) => {
        const i = segPtr++;
        const span = document.createElement('span');
        span.className = 's';
        span.dataset.i = String(i);
        const words = s.match(/\S+\s*/g) || [s];
        words.forEach((w) => {
          const t = w.replace(/\s+$/, '');
          const sp = w.slice(t.length);
          const we = document.createElement('w');
          we.textContent = t;
          span.appendChild(we);
          if (sp) span.appendChild(document.createTextNode(sp));
        });
        span.addEventListener('click', () => { R.idx = i; speakAt(i); });
        el.appendChild(span);
        el.appendChild(document.createTextNode(' '));
        if (R.segEls[i] === undefined) R.segEls[i] = span;
      });
      frag.appendChild(el);
    }
    const sentinel = qs('#readSentinel');
    if (sentinel) sentinel.remove();
    body.appendChild(frag);
    R.renderedParas = end;
    if (end < R.doc.paras.length) {
      const s = document.createElement('div');
      s.id = 'readSentinel';
      s.style.height = '40px';
      body.appendChild(s);
      ensureObserver();
    }
    if (R.segEls[R.idx]) highlight(R.idx, -1, true);
  }
  let sentinelObs = null;
  function ensureObserver() {
    if (sentinelObs) sentinelObs.disconnect();
    sentinelObs = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) { sentinelObs.disconnect(); sentinelObs = null; renderMoreParas(); } });
    }, { rootMargin: '600px' });
    const s = qs('#readSentinel');
    if (s) sentinelObs.observe(s);
  }
  function ensureRendered(i) {
    while (R.renderedParas <= (R.segs[i] ? R.segs[i].pi : 0) && R.renderedParas < R.doc.paras.length) {
      if (sentinelObs) { sentinelObs.disconnect(); sentinelObs = null; }
      renderMoreParas();
    }
  }

  /* ── 지금 읽는 문장으로 돌아가기 ──
     사용자가 직접 스크롤해 다른 곳을 보는 동안에는 자동 스크롤로 끌고 가지 않고,
     화면에 현재 문장이 벗어나 있을 때만 돌아가기 버튼을 띄운다. */
  const JUMP = { hold: false, lastAuto: 0 };
  function noteAutoScroll() { JUMP.lastAuto = Date.now(); }
  function currentSegEl() { return R.doc ? (R.segEls[R.idx] || null) : null; }
  let scrollBoxCache = { at: 0, el: null };
  function invalidateScrollBox() { scrollBoxCache = { at: 0, el: null }; }
  function bodyScroller() {
    const now = Date.now();
    if (now - scrollBoxCache.at < 400) return scrollBoxCache.el;
    const body = $('readerBody');
    let box = null;
    if (body && body.scrollHeight > body.clientHeight + 4 && getComputedStyle(body).overflowY === 'auto') box = body;
    scrollBoxCache = { at: now, el: box };
    return box;
  }
  function segVisible(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const box = bodyScroller();
    if (box) {
      const br = box.getBoundingClientRect();
      return r.bottom > br.top + 6 && r.top < br.bottom - 6;
    }
    return r.bottom > 4 && r.top < window.innerHeight - 4;
  }
  function updateJumpBtn() {
    const btn = $('jumpNow');
    if (!btn) return;
    const el = currentSegEl();
    if (!el) { btn.hidden = true; return; }
    if (segVisible(el)) {
      btn.hidden = true;
      if (JUMP.hold) JUMP.hold = false;
      return;
    }
    const r = el.getBoundingClientRect();
    const box = bodyScroller();
    const mid = box ? (box.getBoundingClientRect().top + box.clientHeight / 2) : window.innerHeight / 2;
    const ico = btn.querySelector('i');
    if (ico) ico.textContent = r.top > mid ? '↓' : '↑';
    btn.hidden = false;
  }
  function jumpToCurrent() {
    JUMP.hold = false;
    const el = currentSegEl();
    if (el) scrollToEl(el, true);
    updateJumpBtn();
  }

  function highlight(i, charIdx, noScroll) {
    const prev = qs('.reader-body .s.cur');
    if (prev) {
      prev.classList.remove('cur');
      qsa('w.on', prev).forEach((w) => w.classList.remove('on'));
    }
    const el = R.segEls[i];
    if (!el) return;
    el.classList.add('cur');
    if (charIdx >= 0 && S.wordHL) markWordEl(el, charIdx);
    if (!noScroll && S.autoScroll && !JUMP.hold) scrollToEl(el);
    updateReadProgress();
    updatePlayUI();
    updateJumpBtn();
  }
  function markWordEl(el, charIndex) {
    if (!el) return;
    const words = qsa('w', el);
    if (!words.length) return;
    words.forEach((w) => w.classList.remove('on'));
    let acc = 0;
    let hit = words[0];
    for (let k = 0; k < words.length; k++) {
      const len = words[k].textContent.length;
      if (charIndex < acc + len) { hit = words[k]; break; }
      acc += len + 1;
      hit = words[k];
    }
    if (hit) hit.classList.add('on');
  }
  /* 단어 경계 이벤트가 없는 플랫폼용 추정 하이라이트 */
  let paceTimer = null;
  let paceToken = null;
  function stopWordPacing() {
    if (paceTimer) { clearInterval(paceTimer); paceTimer = null; }
    paceToken = null;
  }
  function startWordPacing(el, token) {
    stopWordPacing();
    if (!el || !S.wordHL) return;
    const words = qsa('w', el);
    if (words.length < 2) return;
    const cps = 11 * clamp(S.rate, 0.5, 3);
    let acc = 0;
    const marks = words.map((w) => { acc += w.textContent.length + 1; return (acc / cps) * 1000; });
    const t0 = Date.now();
    paceToken = token;
    paceTimer = setInterval(() => {
      if (paceToken !== token || R.paused || !R.playing) return;
      const passed = Date.now() - t0;
      let k = 0;
      while (k < marks.length - 1 && marks[k] < passed) k++;
      const w = words[k];
      if (w && !w.classList.contains('on')) {
        qsa('w.on', el).forEach((x) => x.classList.remove('on'));
        w.classList.add('on');
      } else if (k >= marks.length - 1 && passed > marks[marks.length - 1] + 2000) {
        stopWordPacing();
      }
    }, 120);
  }
  function scrollToEl(el, force) {
    if (!el) return;
    noteAutoScroll();
    // 가로보기처럼 본문 상자가 직접 스크롤되면 그 상자를 움직인다
    const box = bodyScroller();
    if (box) {
      const r = el.getBoundingClientRect();
      const br = box.getBoundingClientRect();
      const top = box.scrollTop + (r.top - br.top);
      const target = top - box.clientHeight * 0.32;
      if (force || Math.abs((r.top - br.top) - box.clientHeight * 0.38) > 60) {
        box.scrollTo({ top: Math.max(0, target), behavior: 'smooth' });
      }
      return;
    }
    const rect = el.getBoundingClientRect();
    const top = window.scrollY + rect.top;
    const target = top - window.innerHeight * 0.34;
    if (force || Math.abs(top - (window.scrollY + window.innerHeight * 0.4)) > 60) {
      window.scrollTo({ top: Math.max(0, target), behavior: 'smooth' });
    }
  }
  function updateReadProgress() {
    const pct = R.segs.length ? ((R.idx + 1) / R.segs.length) * 100 : 0;
    const bar = $('readProgress');
    if (bar) bar.style.width = pct.toFixed(2) + '%';
  }

  /* ───────────── playback ───────────── */
  function speechOK() { return 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window; }

  /* 목소리 잠금 — 읽는 동안 목소리가 바뀌지 않게, 고른 목소리를 한 번 정하고 문서 끝까지 쓴다.
     안드로이드 크롬은 음성 목록을 늦게 채우기 때문에 문장마다 다시 고르면 문장 중간에 목소리가 바뀐다. */
  function clearVoiceLock() { R.voiceLock = Object.create(null); }
  function lockedVoice(lang) {
    if (!R.voiceLock) R.voiceLock = Object.create(null);
    let v = R.voiceLock[lang];
    if (!v) {
      v = pickVoice(lang);
      if (v) R.voiceLock[lang] = v;
    }
    return v || null;
  }
  /* 읽기 시작 전에 이 문서에 나오는 언어의 목소리를 한 번에 정해 둔다.
     음성 목록이 늦게 도착하면 앞 문장과 뒤 문장의 목소리가 달라지기 때문이다. */
  function primeVoiceLock() {
    if (!('speechSynthesis' in window)) return;
    if (!allVoices.length) {
      try {
        const v = window.speechSynthesis.getVoices();
        if (v && v.length) { allVoices = v.slice(); renderVoiceRows(); }
      } catch (e) {}
    }
    const langs = {};
    R.segs.forEach((s) => { langs[s.lang] = 1; });
    Object.keys(langs).forEach((l) => lockedVoice(l));
  }

  /* 사람 목소리 엔진 (서버 TTS를 문장별로 받아 이어 읽기) */
  const AI_CACHE_MAX = 14;
  const AI = {
    cache: new Map(),
    down: false,
    status: '',
    route: '',
    error: '',
    phraseAudio: null
  };

  /* ── 끊김 없는 이어 읽기 + 피치 보존 배속 — 단일 <audio> 요소를 재사용하고 preservesPitch=true로
     속도를 높여도 목소리 톤·음질을 유지하며, 다음 문장을 미리 합성해 문장 끝마다 곧바로 이어 붙인다. */
  const SILENT_WAV_URL = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
  const AP = {
    el: null, active: false, gen: 0, idx: -1, curUrl: '', unlocked: false, playingIdx: -1, startedIdx: -1, curEnt: null
  };
  let apEntryHook = null;

  /* ── 무료 AI 배속: 오디오를 억지로 늘이고 줄이면(타임 스트레치) 2배 이상에서 목소리가 뭉개진다.
     그래서 Supertonic 모델에 속도를 직접 넣어 말 자체를 빠르게 만들고(최대 2.0x),
     그 이상만 <audio> 배속으로 살짝 보탠다. 3x = 모델 2.0x × 재생 1.5x. */
  const OND_SPEEDS = [0.7, 0.85, 1, 1.2, 1.4, 1.6, 1.8, 2.0];
  function ondModelSpeed(rate) {
    const r = clamp(Number(rate) || 1, 0.5, 3.0);
    let best = OND_SPEEDS[0];
    for (let k = 0; k < OND_SPEEDS.length; k++) if (OND_SPEEDS[k] <= r + 1e-6) best = OND_SPEEDS[k];
    return best;
  }
  function apPlayRate(ent) {
    const r = clamp(S.rate, 0.5, 3.0);
    const sp = ent && ent.speed ? ent.speed : 1;
    return clamp(r / sp, 0.5, 3.0);
  }

  function apEl() {
    if (AP.el) return AP.el;
    const el = new Audio();
    el.preload = 'auto';
    el.preservesPitch = true;
    el.mozPreservesPitch = true;
    el.webkitPreservesPitch = true;
    AP.el = el;
    return el;
  }
  function apUnlock() {
    const el = apEl();
    if (AP.unlocked) return true;
    try {
      el.muted = true;
      el.src = SILENT_WAV_URL;
      const p = el.play();
      if (p && p.then) {
        p.then(() => {
          AP.unlocked = true;
          try { if (el.src === SILENT_WAV_URL) el.pause(); } catch (e) {}
          el.muted = false;
        }).catch(() => { el.muted = false; });
      } else {
        AP.unlocked = true;
        el.muted = false;
      }
    } catch (e) { el.muted = false; }
    return true;
  }
  function apStop() {
    AP.gen++;
    AP.active = false;
    AP.idx = -1;
    AP.playingIdx = -1;
    AP.startedIdx = -1;
    AP.curUrl = '';
    stopWordPacing();
    if (AP.el) {
      AP.el.onended = null;
      AP.el.onerror = null;
      AP.el.onplay = null;
      try { AP.el.pause(); } catch (e) {}
      try { AP.el.removeAttribute('src'); AP.el.load(); } catch (e) {}
    }
  }
  function updateMediaSession() {
    if (!('mediaSession' in navigator) || !R.doc) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: R.doc.title || 'SayText',
        artist: 'SayText · 무료 AI',
        album: (R.idx + 1) + ' / ' + R.segs.length + ' 문장'
      });
      navigator.mediaSession.playbackState = R.playing ? (R.paused ? 'paused' : 'playing') : 'none';
      navigator.mediaSession.setActionHandler('play', () => { if (R.paused) togglePlay(); });
      navigator.mediaSession.setActionHandler('pause', () => { if (R.playing && !R.paused) togglePlay(); });
      navigator.mediaSession.setActionHandler('previoustrack', () => jump(-1));
      navigator.mediaSession.setActionHandler('nexttrack', () => jump(1));
    } catch (e) {}
  }
  function apFail(i, err) {
    const label = engineKind() === 'ond' ? '무료 AI' : '서버 AI';
    const detail = err && err.message ? ' (' + err.message + ')' : '';
    const needModel = engineKind() === 'ond' && !OND.ready;
    stopPlayback(false);
    if (needModel) {
      toast('무료 AI 모델을 받아야 다음 문장을 만들 수 있어요. 재생을 다시 누르면 안내해 드려요.', 4400);
      return;
    }
    toast(label + ' 음성을 만들지 못해 멈췄어요. 잠시 뒤 다시 재생해 주세요.' + detail, 4400);
  }
  async function apPlayIndex(i, gen) {
    if (gen !== AP.gen || !R.playing) return;
    if (i < 0 || i >= R.segs.length) {
      stopPlayback(true);
      return;
    }
    AP.idx = i;
    AP.playingIdx = i;
    R.idx = i;
    ensureRendered(i);
    highlight(i, -1);
    saveDocPos();
    updatePlayUI();
    aiPrefetch(i);
    const ent = apEntry(i);
    if (!ent) { stopPlayback(true); return; }
    if (!ent.url) {
      if (ent.failed) { apFail(i, ent.err); return; }
      setOndStatus(OND.ready ? '만드는 중…' : '모델 준비…');
      try { await ent.promise; } catch (e) {}
      if (gen !== AP.gen || !R.playing) return;
      /* 목소리·속도 변경으로 대기열에서 빠진 문장이면 새 설정으로 곧바로 다시 만든다 */
      if (!ent.url && !ent.failed) { apPlayIndex(i, gen).catch(() => {}); return; }
      if (!ent.url) { apFail(i, ent.err); return; }
    }
    if (R.paused) return;
    const el = apEl();
    AP.curEnt = ent;
    const rate = apPlayRate(ent);
    el.onended = null;
    el.onerror = null;
    el.muted = false;
    AP.curUrl = ent.url;
    el.src = ent.url;
    el.defaultPlaybackRate = rate;
    el.playbackRate = rate;
    el.preservesPitch = true;
    el.mozPreservesPitch = true;
    el.webkitPreservesPitch = true;
    el.onended = () => {
      if (gen !== AP.gen || !R.playing || R.paused) return;
      stopWordPacing();
      apPlayIndex(i + 1, gen).catch(() => {});
    };
    el.onerror = () => {
      if (gen !== AP.gen || !R.playing) return;
      apFail(i, new Error('오디오 재생 오류'));
    };
    setOndStatus('');
    updateMediaSession();
    try {
      await el.play();
      AP.unlocked = true;
      AP.startedIdx = i;
      startWordPacing(R.segEls[i], gen + ':' + i);
    } catch (e) {
      if (gen !== AP.gen || !R.playing) return;
      /* 잠깐 대기 후 1회 재시도 */
      await new Promise((r) => setTimeout(r, 120));
      if (gen !== AP.gen || !R.playing) return;
      try {
        await el.play();
        AP.unlocked = true;
        AP.startedIdx = i;
        startWordPacing(R.segEls[i], gen + ':' + i);
      } catch (e2) {
        apFail(i, e2);
      }
    }
  }
  async function apPlay(i) {
    apStop();
    const gen = AP.gen;
    AP.active = true;
    AP.idx = i;
    apPlayIndex(i, gen);
    return true;
  }
  function apPause() {
    stopWordPacing();
    const cur = qs('#readerBody .s.cur');
    if (cur) qsa('w.on', cur).forEach((w) => w.classList.remove('on'));
    if (AP.el && !AP.el.paused) { try { AP.el.pause(); } catch (e) {} }
  }
  /* 일시정지 뒤 재생: 요소가 이미 이 문장을 재생한 상태면 이어서, 아니면(합성 대기 중 멈춘 경우 등)
     지금 문장을 처음부터 다시 건다. */
  function apResume() {
    if (!AP.active) { if (R.doc && R.segs.length) speakAt(R.idx); return; }
    if (!AP.el) return;
    if (AP.startedIdx !== AP.idx || AP.el.ended) { apPlayIndex(AP.idx, AP.gen).catch(() => {}); return; }
    AP.el.preservesPitch = true;
    AP.el.mozPreservesPitch = true;
    AP.el.webkitPreservesPitch = true;
    AP.el.playbackRate = apPlayRate(AP.curEnt);
    const p = AP.el.play();
    if (p && p.then) {
      p.then(() => startWordPacing(R.segEls[AP.idx], AP.gen + ':' + AP.idx)).catch(() => {});
    } else {
      startWordPacing(R.segEls[AP.idx], AP.gen + ':' + AP.idx);
    }
  }
  function apRateChange() {
    if (!AP.el) return;
    const rate = apPlayRate(AP.curEnt);
    if (engineKind() === 'ond' && AP.lastSpeed !== ondModelSpeed(S.rate)) { AP.lastSpeed = ondModelSpeed(S.rate); ondDropAll(); }
    AP.el.preservesPitch = true;
    AP.el.mozPreservesPitch = true;
    AP.el.webkitPreservesPitch = true;
    AP.el.defaultPlaybackRate = rate;
    AP.el.playbackRate = rate;
    /* 모델 속도 단계가 바뀌었으면 다음 문장들을 새 속도로 미리 만들어 둔다 */
    if (engineKind() === 'ond' && AP.idx >= 0) { try { aiPrefetch(AP.idx); } catch (e) {} }
  }
  function apEntry(i) {
    if (apEntryHook) return apEntryHook(i);
    return engineKind() === 'ond' ? ondEntry(i) : aiEntry(i);
  }
  /* 무료 AI는 재생하는 동안 쉬지 않고 뒤 문장들을 계속 만들어 둔다 (한 문장 읽을 때마다 창이 앞으로 밀림) */
  const OND_AHEAD = 40;
  function aiPrefetch(from) {
    if (engineKind() === 'dev') return;
    const depth = engineKind() === 'ond' ? OND_AHEAD : 3;
    for (let j = from + 1; j <= Math.min(from + depth, R.segs.length - 1); j++) {
      if (engineKind() === 'ond') ondEntry(j, true);
      else apEntry(j);
    }
  }

  function aiKey(i) {
    const seg = R.segs[i];
    if (!seg) return '';
    return readModel() + '|' + readVoice() + '|' + seg.text;
  }
  function detachAudio(el) {
    if (!el) return;
    el.onended = null; el.onerror = null; el.ontimeupdate = null; el.onplay = null; el.onpause = null;
  }
  function stopAiAudio() {
    AI.status = '';
    if (AI.phraseAudio) { detachAudio(AI.phraseAudio); try { AI.phraseAudio.pause(); } catch (e) {} AI.phraseAudio = null; }
  }
  function trimEngineCache(cache, max) {
    if (cache.size <= max) return;
    const keep = AP.playingIdx >= 0 ? AP.playingIdx : R.idx;
    cache.forEach((ent, key) => {
      if (cache.size <= max) return;
      if (ent && typeof ent.i === 'number' && ent.i >= keep - 3 && ent.i <= keep + OND_AHEAD) return;
      if (ent && ent.url && ent.url !== AP.curUrl) {
        try { URL.revokeObjectURL(ent.url); } catch (e) {}
        ent.url = '';
      }
      cache.delete(key);
    });
  }
  function aiEntry(i) {
    const key = aiKey(i);
    if (!key) return { i: i, buf: null, promise: null, failed: true, err: null, text: '' };
    let ent = AI.cache.get(key);
    if (ent) return ent;
    const seg = R.segs[i];
    const model = readModel();
    const voice = readVoice();
    ent = { i: i, buf: null, promise: null, failed: false, err: null, text: seg.text, ab: null, blobType: '' };
    ent.promise = (async () => {
      const blob = await serverTts(seg.text, (route) => { AI.route = route; }, model, voice);
      const ab = await blob.arrayBuffer();
      const isWav = /gemini|wav/i.test(model) || /wav/i.test(blob.type || '');
      ent.ab = ab;
      ent.blobType = isWav ? 'audio/wav' : 'audio/mpeg';
      ent.buf = await apDecode(ab);
      if (!ent.buf) throw new Error('오디오를 해석하지 못했어요');
      return ent;
    })();
    ent.promise.catch((e) => {
      ent.failed = true;
      ent.err = e;
      AI.error = (e && e.message) || '음성 생성 실패';
    });
    AI.cache.set(key, ent);
    trimEngineCache(AI.cache, AI_CACHE_MAX);
    return ent;
  }
  function setAiStatus(text) {
    AI.status = text || '';
    if (engineKind() === 'srv') updatePlayUI();
  }
  function speakAiAt(i) { return speakEngineAt(i); }
  /* 서버 AI·무료 AI 공통 재생기 — 엔진만 다르고 예약·표시·오류 처리는 같다. */
  async function speakEngineAt(i) {
    if (!R.doc || !R.segs.length) return;
    if (i < 0 || i >= R.segs.length) { stopPlayback(true); return; }
    const k = engineKind();
    if (k === 'srv' && !String(S.tts.key || '').trim()) {
      toast('서버 음성 키가 없어요. 설정에서 키를 넣거나 목소리를 기기·Edge로 바꿔 주세요.', 3800);
      R.playing = false; updatePlayUI();
      return;
    }
    R.idx = i;
    ensureRendered(i);
    highlight(i, -1);
    R.playing = true;
    R.paused = false;
    const my = ++speakId;
    /* 모델 준비를 기다리기 전에 사용자 클릭 제스처 안에서 오디오 재생 잠금을 먼저 풀어 둔다. */
    apUnlock();
    if (k === 'ond') { ondDropPrefetch(); setOndStatus(OND.ready ? '만드는 중…' : '모델 준비…'); }
    else setAiStatus('준비…');
    updatePlayUI();
    if (k === 'ond' && !OND.ready) {
      /* 이미 만든 문장 음성이 있으면 모델을 묻지 않고 바로 재생한다 (오프라인 재청취) */
      const cached = await hasCachedAudio(i);
      if (!cached) {
        try { await ondPrepare(true); } catch (e) {
          if (my !== speakId) return;
          setOndStatus('');
          toast('무료 AI 모델을 열지 못했어요. 설정에서 모델을 다시 받아 주세요.', 3800);
          R.playing = false; updatePlayUI();
          return;
        }
        if (my !== speakId) return;
        if (!OND.ready) { setOndStatus(''); R.playing = false; updatePlayUI(); return; }
      }
    }
    if (my !== speakId) return;
    const ok = await apPlay(i);
    if (my !== speakId) return;
    if (!ok) {
      R.playing = false; updatePlayUI();
      toast('소리를 켜 주세요. 재생을 한 번 더 눌러 주세요.', 3000);
      return;
    }
    updatePlayUI();
    saveDocPos();
  }
  function engineKind() { return 'ond'; }
  function engineLabel() {
    const k = engineKind();
    return k === 'srv' ? '서버 AI' : (k === 'ond' ? '무료 AI' : '기기·Edge');
  }
  function speakAt(i) {
    const k = engineKind();
    if (k === 'dev') return speakDeviceAt(i);
    return speakEngineAt(i);
  }

  /* ───────────── 무료 AI (온디바이스 · Supertonic 3) ───────────── */
  const ST_WORKER_CFG = {
    base: ST_REPO,
    cache: ST_CACHE,
    ort: ST_ORT_VER,
    files: ST_FILES,
    total: ST_TOTAL,
    langs: ['en', 'ko', 'ja', 'ar', 'bg', 'cs', 'da', 'de', 'el', 'es', 'et', 'fi', 'fr', 'hi', 'hr', 'hu', 'id', 'it', 'lt', 'lv', 'nl', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sv', 'tr', 'uk', 'vi', 'na']
  };

  /* 워커 본문: 페이지와 같은 스레드를 막지 않도록 별도 워커에서 모델을 돌린다.
     모델 파일 내려받기·캐시는 페이지가 하고(워커에는 Cache Storage가 없다), 워커는 계산만 한다.
     (템플릿 문자열 대신 함수 본문을 그대로 직렬화해 이스케이프 문제를 없앤다) */
  function stWorkerMain() {
    'use strict';
    var C = self.__ST_CFG || {};
    var BASE = C.base;
    var ORT_VER = C.ort;
    var LANGS = C.langs || ['en', 'ko'];
    var ort = null, cfg = null, indexer = null, sessions = {}, styles = {}, backend = '', chain = Promise.resolve();

    function post(m, t) { self.postMessage(m, t || []); }
    function mask(n) { var a = new Float32Array(n); a.fill(1); return a; }

    async function fetchJsonWithTimeout(url, ms) {
      var ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var t = ac ? setTimeout(function () { ac.abort(); }, ms || 12000) : null;
      try {
        var r = await fetch(url, ac ? { signal: ac.signal } : undefined);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return await r.json();
      } finally {
        if (t) clearTimeout(t);
      }
    }

    async function init(gpu, cfgData, idxData) {
      if (!ort) {
        importScripts('https://cdn.jsdelivr.net/npm/onnxruntime-web@' + ORT_VER + '/dist/ort.webgpu.min.js');
        ort = self.ort;
        ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@' + ORT_VER + '/dist/';
        ort.env.wasm.numThreads = 1;
      }
      if (gpu) {
        if (!(self.navigator && self.navigator.gpu)) throw new Error('이 브라우저에는 WebGPU가 없어요');
      }
      cfg = cfgData || await fetchJsonWithTimeout(BASE + '/onnx/tts.json', 12000);
      indexer = idxData || await fetchJsonWithTimeout(BASE + '/onnx/unicode_indexer.json', 12000);
      backend = gpu ? 'webgpu' : 'wasm';
      sessions = {};
    }

    async function addModel(key, bytes, ep) {
      sessions[key] = await ort.InferenceSession.create(new Uint8Array(bytes), { executionProviders: [ep] });
    }

    async function loadStyle(voice, styleData) {
      if (styles[voice]) return styles[voice];
      var st = styleData || await fetchJsonWithTimeout(BASE + '/voice_styles/' + voice + '.json', 12000);
      styles[voice] = {
        ttl: new ort.Tensor('float32', new Float32Array(st.style_ttl.data.flat(Infinity)), st.style_ttl.dims),
        dp: new ort.Tensor('float32', new Float32Array(st.style_dp.data.flat(Infinity)), st.style_dp.dims)
      };
      return styles[voice];
    }

    var EMOJI = /[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F700}-\u{1F77F}\u{1F780}-\u{1F7FF}\u{1F800}-\u{1F8FF}\u{1F900}-\u{1F9FF}\u{1FA00}-\u{1FA6F}\u{1FA70}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F1E6}-\u{1F1FF}]+/gu;
    var REPLACE_FROM = ['–', '‑', '—', '_', '\u201C', '\u201D', '\u2018', '\u2019', '´', '`', '[', ']', '|', '/', '#', '→', '←', '♥', '☆', '♡', '©', String.fromCharCode(92)];
    var REPLACE_TO = ['-', '-', '-', ' ', '"', '"', "'", "'", "'", "'", ' ', ' ', ' ', ' ', ' ', ' ', ' ', '', '', '', '', ''];
    var END_PUNCT = /[.!?;:,'")\] }…。」』】〉》›»]$/;

    function preprocess(text, lang) {
      text = String(text).normalize('NFKD');
      text = text.replace(EMOJI, '');
      for (var k = 0; k < REPLACE_FROM.length; k++) text = text.split(REPLACE_FROM[k]).join(REPLACE_TO[k]);
      text = text.replace(/@/g, ' at ');
      text = text.replace(/ ,/g, ',').replace(/ \./g, '.').replace(/ !/g, '!').replace(/ \?/g, '?').replace(/ ;/g, ';').replace(/ :/g, ':').replace(/ '/g, "'");
      text = text.replace(/\s+/g, ' ').trim();
      if (!END_PUNCT.test(text)) text += '.';
      if (LANGS.indexOf(lang) < 0) lang = 'na';
      return '<' + lang + '>' + text + '</' + lang + '>';
    }

    function chunkText(text, maxLen) {
      var out = [];
      String(text).split(/\n+/).forEach(function (p) {
        p = p.trim();
        if (!p) return;
        if (p.length <= maxLen) { out.push(p); return; }
        var sents = p.split(/(?<=[.!?。！？…])\s+/);
        var cur = '';
        sents.forEach(function (s) {
          if ((cur + ' ' + s).trim().length > maxLen && cur) { out.push(cur.trim()); cur = s; }
          else cur = (cur ? cur + ' ' : '') + s;
        });
        if (cur.trim()) out.push(cur.trim());
      });
      return out.length ? out : [String(text).slice(0, maxLen)];
    }

    async function synthOne(text, lang, style, steps, idx, count, speed) {
      var prep = preprocess(text, lang);
      var cps = Array.from(prep), len = cps.length;
      var ids = new BigInt64Array(len);
      for (var j = 0; j < len; j++) {
        var cp = cps[j].codePointAt(0);
        ids[j] = BigInt(cp < indexer.length ? indexer[cp] : -1);
      }
      var textIds = new ort.Tensor('int64', ids, [1, len]);
      var textMask = new ort.Tensor('float32', mask(len), [1, 1, len]);
      var dpOut = await sessions.duration_predictor.run({ text_ids: textIds, style_dp: style.dp, text_mask: textMask });
      var dur = Number(dpOut.duration.data[0]) / (speed > 0 ? speed : 1);
      var teOut = await sessions.text_encoder.run({ text_ids: textIds, style_ttl: style.ttl, text_mask: textMask });
      var textEmb = teOut.text_emb;
      var sr = cfg.ae.sample_rate;
      var chunkSize = cfg.ae.base_chunk_size * cfg.ttl.chunk_compress_factor;
      var latentDim = cfg.ttl.latent_dim * cfg.ttl.chunk_compress_factor;
      var wavLen = Math.floor(dur * sr);
      var latentLen = Math.max(1, Math.floor((wavLen + chunkSize - 1) / chunkSize));
      var xt = new Float32Array(latentDim * latentLen);
      for (var i = 0; i < xt.length; i++) {
        var u1 = Math.max(0.0001, Math.random()), u2 = Math.random();
        xt[i] = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      }
      var latentMask = new ort.Tensor('float32', mask(latentLen), [1, 1, latentLen]);
      var totalStepT = new ort.Tensor('float32', new Float32Array([steps]), [1]);
      for (var step = 0; step < steps; step++) {
        post({ type: 'step', idx: idx, count: count, step: step + 1, total: steps });
        var out = await sessions.vector_estimator.run({
          noisy_latent: new ort.Tensor('float32', xt, [1, latentDim, latentLen]),
          text_emb: textEmb,
          style_ttl: style.ttl,
          latent_mask: latentMask,
          text_mask: textMask,
          current_step: new ort.Tensor('float32', new Float32Array([step]), [1]),
          total_step: totalStepT
        });
        xt = new Float32Array(out.denoised_latent.data);
      }
      var voc = await sessions.vocoder.run({ latent: new ort.Tensor('float32', xt, [1, latentDim, latentLen]) });
      return trimSilence(new Float32Array(voc.wav_tts.data), sr);
    }

    /* 문장 앞뒤의 무음을 잘라 문장 사이가 비지 않게 한다 (끝에 아주 짧은 여유만 남김) */
    function trimSilence(w, sr) {
      var th = 0.012, n = w.length, a = 0, b = n - 1;
      while (a < n && Math.abs(w[a]) < th) a++;
      while (b > a && Math.abs(w[b]) < th) b--;
      if (a >= b) return w;
      var padA = Math.floor(0.015 * sr), padB = Math.floor(0.05 * sr);
      a = Math.max(0, a - padA); b = Math.min(n, b + 1 + padB);
      var out = w.slice(a, b);
      var fade = Math.min(Math.floor(0.008 * sr), out.length >> 2);
      for (var k = 0; k < fade; k++) { var g = k / fade; out[k] *= g; out[out.length - 1 - k] *= g; }
      return out;
    }

    async function speak(id, text, lang, voice, steps, styleData, speed) {
      speed = Number(speed) > 0 ? Number(speed) : 1;
      try {
        if (!sessions.vector_estimator) throw new Error('모델이 아직 준비되지 않았어요');
        var style = await loadStyle(voice, styleData);
        var maxLen = (lang === 'ko' || lang === 'ja') ? 120 : 300;
        var pieces = chunkText(text, maxLen);
        var sr = cfg.ae.sample_rate;
        var gap = 0; /* 조각 사이 강제 무음 없음 */
        var total = 0;
        var parts = [];
        for (var p = 0; p < pieces.length; p++) {
          var wav = await synthOne(pieces[p], lang, style, steps, p, pieces.length, speed);
          parts.push(wav);
          total += wav.length + (p < pieces.length - 1 ? gap : 0);
        }
        var pcm = new Float32Array(total);
        var off = 0;
        for (var i = 0; i < parts.length; i++) {
          pcm.set(parts[i], off);
          off += parts[i].length + (i < parts.length - 1 ? gap : 0);
        }
        post({ type: 'audio', id: id, sr: sr, pcm: pcm.buffer }, [pcm.buffer]);
      } catch (e) {
        post({ type: 'error', id: id, message: (e && e.message) || String(e) });
      }
    }

    self.onmessage = function (ev) {
      var m = ev.data || {};
      if (m.type === 'init') {
        chain = chain.then(function () {
          return init(!!m.gpu, m.cfgData, m.idxData).then(
            function () { post({ type: 'ready', id: m.id, backend: backend }); },
            function (e) { post({ type: 'error', id: m.id, message: (e && e.message) || String(e) }); }
          );
        });
      } else if (m.type === 'model') {
        chain = chain.then(function () {
          return addModel(m.key, m.bytes, m.ep).then(
            function () { post({ type: 'ready', id: m.id, key: m.key }); },
            function (e) { post({ type: 'error', id: m.id, message: (e && e.message) || String(e) }); }
          );
        });
      } else if (m.type === 'speak') {
        chain = chain.then(function () { return speak(m.id, m.text, m.lang, m.voice, m.steps, m.styleData, m.speed); });
      }
    };
  }

  const ST_WORKER_SRC = 'self.__ST_CFG = ' + JSON.stringify(ST_WORKER_CFG) + ';(' + stWorkerMain.toString() + ')();';

  const OND = {
    worker: null, ready: false, state: 'idle', pct: 0, phase: '', backend: '', error: '',
    loading: null, waiters: new Map(), seq: 0, audio: null, cache: new Map(), cacheMax: 48,
    status: '', down: false, step: null, phraseAudio: null,
    queue: [], busy: false
  };

  function ondWorkerInit() {
    if (OND.worker) return OND.worker;
    let url = '';
    try { url = URL.createObjectURL(new Blob([ST_WORKER_SRC], { type: 'text/javascript' })); } catch (e) {}
    const w = new Worker(url);
    w.onmessage = (ev) => {
      const m = ev.data || {};
      if (m.type === 'progress') {
        OND.pct = m.pct || 0;
        OND.phase = m.phase === 'init' ? '모델 준비' : '모델 받는 중';
        if (OND.state === 'loading') renderOndStatus();
        setOndStatus(OND.phase + ' ' + OND.pct + '%');
        updatePlayUI();
        return;
      }
      if (m.type === 'step') {
        OND.step = m;
        /* 이미 재생 중인 문장이 있으면 진행 표시로 화면을 다시 그리지 않는다 */
        if (!AP.el || AP.el.paused) { setOndStatus('AI ' + m.step + '/' + m.total); updatePlayUI(); }
        return;
      }
      const waiter = OND.waiters.get(m.id);
      if (!waiter) return;
      OND.waiters.delete(m.id);
      if (m.type === 'error') waiter.reject(new Error(m.message || '온디바이스 음성 오류'));
      else if (m.type === 'ready') { OND.backend = m.backend || ''; waiter.resolve(m); }
      else waiter.resolve(m);
    };
    w.onerror = (e) => {
      OND.error = (e && e.message) || '엔진 오류';
      OND.state = 'error';
      OND.waiters.forEach((wt) => wt.reject(new Error(OND.error)));
      OND.waiters.clear();
      renderOndStatus();
    };
    OND.worker = w;
    return w;
  }
  function ondCall(type, payload, transfer) {
    const w = ondWorkerInit();
    const id = 'r' + (++OND.seq);
    return new Promise((resolve, reject) => {
      let timer = null;
      if (type === 'speak') {
        timer = setTimeout(() => {
          if (OND.waiters.has(id)) {
            OND.waiters.delete(id);
            ondResetWorker();
            OND.ready = false;
            OND.state = 'cached';
            reject(new Error('음성 만들기 시간이 너무 오래 걸려 다시 준비할게요'));
          }
        }, 45000);
      }
      OND.waiters.set(id, {
        resolve: (v) => { if (timer) clearTimeout(timer); resolve(v); },
        reject: (e) => { if (timer) clearTimeout(timer); reject(e); }
      });
      try { w.postMessage(Object.assign({ type: type, id: id }, payload || {}), transfer || []); }
      catch (e) { if (timer) clearTimeout(timer); OND.waiters.delete(id); reject(e); }
    });
  }
  function ondPump() {
    if (OND.busy || !OND.queue.length) return;
    OND.busy = true;
    const job = OND.queue.shift();
    ondCall('speak', job.payload)
      .then(job.resolve, job.reject)
      .finally(() => { OND.busy = false; ondPump(); });
  }
  function ondSpeakQueued(payload, isPrefetch) {
    return new Promise((resolve, reject) => {
      const job = { payload: payload, prefetch: !!isPrefetch, resolve: resolve, reject: reject };
      if (isPrefetch) {
        OND.queue.push(job);
      } else {
        /* 지금 읽을 문장은 미리 만들기(prefetch)보다 먼저 실행한다 */
        let idx = OND.queue.findIndex((q) => q.prefetch);
        if (idx < 0) OND.queue.push(job);
        else OND.queue.splice(idx, 0, job);
      }
      ondPump();
    });
  }
  function ondDropPrefetch() {
    if (!OND.queue.length) return;
    const keep = [];
    OND.queue.forEach((job) => {
      if (job.prefetch) job.reject(new Error('대기 취소'));
      else keep.push(job);
    });
    OND.queue = keep;
  }
  function ondResetWorker() {
    if (OND.worker) { try { OND.worker.terminate(); } catch (e) {} }
    OND.worker = null;
    OND.busy = false;
    OND.queue.forEach((job) => job.reject(new Error('다시 준비해요')));
    OND.queue = [];
    OND.waiters.forEach((w2) => w2.reject(new Error('다시 준비해요')));
    OND.waiters.clear();
  }
  /* 모델 파일: 받으면서 Cache Storage에 저장한다(다음부터는 꺼내 쓰기만). */
  async function stDownload(url, onPct) {
    let cache = null;
    try { cache = await caches.open(ST_CACHE); } catch (e) { cache = null; }
    if (cache) {
      let hit = null;
      try { hit = await cache.match(url); } catch (e) { hit = null; }
      if (hit) {
        if (onPct) onPct(1);
        return new Uint8Array(await hit.arrayBuffer());
      }
    }
    const res = await fetch(url);
    if (!res.ok) throw new Error('모델 내려받기 실패 (HTTP ' + res.status + ')');
    const total = Number(res.headers.get('content-length') || 0);
    const reader = res.body.getReader();
    const chunks = [];
    let got = 0;
    while (true) {
      const r = await reader.read();
      if (r.done) break;
      chunks.push(r.value);
      got += r.value.length;
      if (total && onPct) onPct(got / total);
    }
    const blob = new Blob(chunks, { type: 'application/octet-stream' });
    chunks.length = 0;
    if (cache) { try { await cache.put(url, new Response(blob)); } catch (e) {} }
    return new Uint8Array(await blob.arrayBuffer());
  }
  const ST_JSON_MEM = new Map();
  async function stDownloadJson(url) {
    if (ST_JSON_MEM.has(url)) return ST_JSON_MEM.get(url);
    const bytes = await stDownload(url);
    const obj = JSON.parse(new TextDecoder().decode(bytes));
    ST_JSON_MEM.set(url, obj);
    return obj;
  }
  async function ondLoadAll() {
    const wantGpu = !!(S.ondGpu && navigator.gpu);
    const eps = wantGpu ? ['webgpu', 'wasm'] : ['wasm'];
    let lastErr = null;
    const cfgData = await stDownloadJson(ST_REPO + '/onnx/tts.json').catch(() => null);
    const idxData = await stDownloadJson(ST_REPO + '/onnx/unicode_indexer.json').catch(() => null);
    for (const ep of eps) {
      try {
        ondResetWorker();
        await ondCall('init', { gpu: ep === 'webgpu', cfgData: cfgData, idxData: idxData });
        let acc = 0;
        for (const f of ST_FILES) {
          const base = acc;
          OND.phase = '모델 받는 중';
          OND.pct = Math.min(99, Math.round((base / ST_TOTAL) * 100));
          if (OND.state === 'loading') renderOndStatus();
          const bytes = await stDownload(ST_REPO + '/onnx/' + f.file, (p) => {
            OND.pct = Math.min(99, Math.round(((base + p * f.bytes) / ST_TOTAL) * 100));
            if (OND.state === 'loading') renderOndStatus();
            setOndStatus('모델 ' + OND.pct + '%');
            updatePlayUI();
          });
          OND.phase = '모델 준비';
          OND.pct = Math.min(99, Math.round(((base + f.bytes) / ST_TOTAL) * 100));
          if (OND.state === 'loading') renderOndStatus();
          setOndStatus('모델 준비 중');
          updatePlayUI();
          const buf = bytes.buffer;
          await ondCall('model', { key: f.key, bytes: buf, ep: ep }, [buf]);
          acc += f.bytes;
        }
        OND.pct = 100;
        OND.backend = ep;
        return true;
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr || new Error('모델을 열지 못했어요');
  }
  async function ondModelsCached() {
    try {
      if (typeof caches === 'undefined') return false;
      const c = await caches.open(ST_CACHE);
      for (const f of ST_FILES) {
        const hit = await c.match(ST_REPO + '/onnx/' + f.file);
        if (!hit) return false;
      }
      return true;
    } catch (e) { return false; }
  }
  async function ondClearModels() {
    try { await caches.delete(ST_CACHE); } catch (e) {}
    OND.ready = false;
    OND.state = 'idle';
    OND.pct = 0;
    OND.backend = '';
    OND.cache.clear();
    renderOndStatus();
  }
  function ondAskDownload() {
    return new Promise((resolve) => {
      const done = (v) => { sheetDismiss = null; closeSheet(); resolve(v); };
      openSheet('<h3>무료 AI 목소리 준비</h3>' +
        '<p class="hint">Supertonic 3 모델을 이 기기에 한 번만 받아 두면, 인터넷이나 크레딧 없이 한국어·영어·일본어 목소리를 만들어요.</p>' +
        '<div class="note">받을 양 <b>약 398MB</b> · Wi-Fi에서 받는 걸 권해요. 받아 둔 모델은 설정에서 지울 수 있어요.</div>' +
        '<div class="row gap" style="margin-top:14px"><button class="btn primary grow" id="ondGo">받기</button><button class="btn ghost grow" id="ondNo">나중에</button></div>',
        () => resolve(false));
      $('ondGo').addEventListener('click', () => done(true));
      $('ondNo').addEventListener('click', () => done(false));
    });
  }
  async function ondPrepare(ask) {
    if (OND.ready) return true;
    if (OND.loading) return OND.loading;
    if (!(await ondModelsCached())) {
      if (ask === false) return false;
      const ok = await ondAskDownload();
      if (!ok) return false;
    }
    OND.state = 'loading';
    OND.pct = 0;
    OND.phase = '모델 받는 중';
    OND.error = '';
    renderOndStatus();
    OND.loading = ondLoadAll().then(() => {
      OND.ready = true;
      OND.state = 'ready';
      try { ondWarmStyles(); } catch (e) {}
      OND.pct = 100;
      OND.loading = null;
      OND.cache.clear();
      renderOndStatus();
      updatePlayUI();
      ondModelsCached().then((ok) => { OND.cachedOk = ok; renderOndStatus(); });
      return true;
    }).catch((e) => {
      OND.state = 'error';
      OND.error = (e && e.message) || '모델을 열지 못했어요';
      OND.loading = null;
      renderOndStatus();
      updatePlayUI();
      throw e;
    });
    return OND.loading;
  }
  function renderOndStatus() {
    const prog = $('ondProgress'), bar = $('ondBar'), txt = $('ondProgressText'), hint = $('ondHint'), btn = $('btnOndLoad');
    const loading = OND.state === 'loading';
    if (prog) prog.hidden = !loading;
    if (bar) bar.style.width = (OND.pct || 0) + '%';
    if (txt && loading) txt.textContent = OND.phase + ' ' + OND.pct + '%';
    if (hint) {
      if (loading) hint.textContent = '처음 한 번만 받아요 (약 398MB). 받아 둔 모델은 이 기기에 남아 다음에는 바로 읽어요.';
      else if (OND.state === 'ready') hint.textContent = '이 기기에서만 계산해요. 인터넷·크레딧 없이 44.1kHz 음성으로 읽어요.' + (OND.backend ? ' · ' + (OND.backend === 'webgpu' ? 'GPU' : 'CPU') : '') + (OND.cachedOk === false ? ' (저장 공간이 부족해 모델을 기기에 남기지 못했어요.)' : '') + (Number(S.ondSteps) === 4 ? '' : ' 휴대폰에서 소리가 끊기면 음질 단계를 빠름(4단계)으로 바꿔 보세요.');
      else if (OND.state === 'error') hint.textContent = '모델을 열지 못했어요: ' + OND.error;
      else if (OND.state === 'cached') hint.textContent = '모델을 받아 둔 상태예요 (약 398MB). 읽기를 시작하면 이 기기에서 바로 준비해요.';
      else hint.textContent = '한 번만 모델(약 398MB)을 받으면 인터넷·크레딧 없이 AI 목소리로 읽어요.';
    }
    if (btn) btn.textContent = OND.state === 'ready' ? '모델 다시 준비' : (OND.state === 'cached' ? '지금 준비' : '모델 받기 (약 398MB)');
  }
  function pcmWav(pcm, sr) {
    const len = pcm.length;
    let peak = 0;
    for (let i = 0; i < len; i++) { const v = pcm[i] < 0 ? -pcm[i] : pcm[i]; if (v > peak) peak = v; }
    const gain = peak > 0 ? Math.min(2.6, 0.9 / peak) : 1;
    const buf = new ArrayBuffer(44 + len * 2);
    const view = new DataView(buf);
    const ws = (off, str) => { for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i)); };
    ws(0, 'RIFF'); view.setUint32(4, 36 + len * 2, true); ws(8, 'WAVE'); ws(12, 'fmt ');
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, sr, true); view.setUint32(28, sr * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    ws(36, 'data'); view.setUint32(40, len * 2, true);
    let o = 44;
    for (let i = 0; i < len; i++, o += 2) {
      const s = clamp(pcm[i] * gain, -1, 1);
      view.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return new Blob([view], { type: 'audio/wav' });
  }
  function stopOndAudio() {
    if (OND.phraseAudio) { detachAudio(OND.phraseAudio); try { OND.phraseAudio.pause(); } catch (e) {} OND.phraseAudio = null; }
  }

  /* ── 오프라인 재청취 — 만든 문장 음성을 기기 캐시에 남겨, 다음에 모델·인터넷 없이도 바로 재생한다. */
  const AUDIO_CACHE = 'saytext-audio-v1';
  function audioKey(seg) {
    if (!seg) return '';
    const sp = ondModelSpeed(S.rate);
    const s = 'v2|' + S.ondVoice + '|' + (Number(S.ondSteps) || 8) + (sp === 1 ? '' : '|s' + sp) + '|' + seg.lang + '|' + seg.text;
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return location.origin + '/__saytext_audio/' + (h >>> 0).toString(36) + '-' + s.length.toString(36);
  }
  async function audioCacheOpen() {
    try { return await caches.open(AUDIO_CACHE); } catch (e) { return null; }
  }
  async function audioCacheGet(url) {
    const c = await audioCacheOpen();
    if (!c) return null;
    try {
      const r = await c.match(url);
      return r ? await r.arrayBuffer() : null;
    } catch (e) { return null; }
  }
  /* 이미 들어 둔 문장 음성이 있으면 모델을 받기 전에도 바로 들을 수 있다. */
  async function hasCachedAudio(i) {
    if (S.offlineCache === false) return false;
    const seg = R.segs[i];
    if (!seg) return false;
    const key = audioKey(seg);
    if (!key) return false;
    try {
      const hit = await audioCacheGet(key);
      return !!(hit && hit.byteLength > 44);
    } catch (e) { return false; }
  }
  async function audioCachePut(url, blob) {
    const c = await audioCacheOpen();
    if (!c || !blob) return;
    try { await c.put(url, new Response(blob, { headers: { 'content-type': 'audio/wav' } })); } catch (e) {}
  }
  async function audioCacheCount() {
    const c = await audioCacheOpen();
    if (!c) return 0;
    try { return (await c.keys()).length; } catch (e) { return 0; }
  }
  async function clearAudioCache() {
    try { await caches.delete(AUDIO_CACHE); } catch (e) {}
    updateAudioCacheInfo();
  }
  async function updateAudioCacheInfo() {
    const el = $('audioCacheInfo');
    if (!el) return;
    const n = await audioCacheCount();
    el.textContent = n ? '이 기기에 저장된 문장 음성 ' + n + '개 · 다시 들을 때 바로 재생해요.' : '이 기기에 저장된 음성이 없어요. 한 번 들은 문장은 다음에 바로 재생돼요.';
  }

  function ondKey(i) {
    const seg = R.segs[i];
    if (!seg) return '';
    return 'ond|' + S.ondVoice + '|' + (Number(S.ondSteps) || 8) + '|s' + ondModelSpeed(S.rate) + '|' + seg.lang + '|' + seg.text;
  }
  function ondEntry(i, isPrefetch) {
    const key = ondKey(i);
    if (!key) return { i: i, url: '', promise: null, failed: true, err: null, text: '' };
    let ent = OND.cache.get(key);
    if (ent) {
      /* 이미 prefetch로 대기 중이던 문장을 지금 당장 읽어야 하면 우선순위를 끌어올린다 */
      if (!isPrefetch && ent.pendingJob) ent.pendingJob();
      return ent;
    }
    const seg = R.segs[i];
    ent = { i: i, url: '', promise: null, failed: false, err: null, text: seg.text, pendingJob: null, speed: ondModelSpeed(S.rate) };
    ent.promise = (async () => {
      const akey = audioKey(seg);
      if (S.offlineCache !== false && akey) {
        const hit = await audioCacheGet(akey);
        if (hit && hit.byteLength > 44) {
          ent.url = URL.createObjectURL(new Blob([hit], { type: 'audio/wav' }));
          ent.fromCache = true;
          return ent;
        }
      }
      if (!isPrefetch && (!AP.el || AP.el.paused)) setOndStatus('목소리 준비…');
      const styleData = await stDownloadJson(ST_REPO + '/voice_styles/' + S.ondVoice + '.json').catch(() => null);
      if (!isPrefetch && (!AP.el || AP.el.paused)) setOndStatus('만드는 중…');
      const res = await new Promise((resolve, reject) => {
        const job = { payload: { text: seg.text, lang: seg.lang, voice: S.ondVoice, steps: Number(S.ondSteps) || 8, styleData: styleData, speed: ent.speed }, prefetch: !!isPrefetch, resolve: resolve, reject: reject };
        ent.pendingJob = () => {
          job.prefetch = false;
          const curIdx = OND.queue.indexOf(job);
          if (curIdx > 0) {
            OND.queue.splice(curIdx, 1);
            const firstPre = OND.queue.findIndex((q) => q.prefetch);
            if (firstPre < 0) OND.queue.push(job);
            else OND.queue.splice(firstPre, 0, job);
          }
        };
        if (isPrefetch) OND.queue.push(job);
        else {
          const firstPre = OND.queue.findIndex((q) => q.prefetch);
          if (firstPre < 0) OND.queue.push(job);
          else OND.queue.splice(firstPre, 0, job);
        }
        ondPump();
      });
      ent.pendingJob = null;
      const pcm = new Float32Array(res.pcm);
      const sr = res.sr || 44100;
      if (pcm.length) {
        const wavBlob = pcmWav(pcm, sr);
        ent.url = URL.createObjectURL(wavBlob);
        if (S.offlineCache !== false && akey) {
          try { audioCachePut(akey, wavBlob); } catch (e) {}
        }
      }
      ent.sr = sr;
      return ent;
    })();
    ent.promise.catch((e) => {
      ent.pendingJob = null;
      if (e && e.message === '대기 취소') { OND.cache.delete(key); return; }
      ent.failed = true;
      ent.err = e;
      OND.error = (e && e.message) || '음성 생성 실패';
    });
    OND.cache.set(key, ent);
    trimEngineCache(OND.cache, OND.cacheMax);
    return ent;
  }
  function setOndStatus(text) {
    OND.status = text || '';
    if (engineKind() === 'ond') updatePlayUI();
  }
  function stopEveryAudio() {
    apStop();
    if (AI.phraseAudio) { detachAudio(AI.phraseAudio); try { AI.phraseAudio.pause(); } catch (e) {} AI.phraseAudio = null; }
    if (OND.phraseAudio) { detachAudio(OND.phraseAudio); try { OND.phraseAudio.pause(); } catch (e) {} OND.phraseAudio = null; }
  }

  /* 기기·Edge 목소리 — 문장을 하나 미리 큐에 넣어 문장 사이 공백을 줄인다 */
  const DEV = { ahead: -1, stall: 0, rescues: 0 };
  function devUtter(i, my) {
    const seg = R.segs[i];
    const u = new SpeechSynthesisUtterance(seg.text);
    const v = lockedVoice(seg.lang);
    if (v) { u.voice = v; u.lang = v.lang; } else { u.lang = (LANGS[seg.lang] || LANGS.ko).tag; }
    u.rate = clamp(S.rate, 0.5, 2.5);
    u.pitch = clamp(S.pitch, 0, 2);
    u.onstart = () => {
      if (my !== speakId) return;
      DEV.stall = 0;
      DEV.rescues = 0;
      R.playing = true; R.paused = false;
      if (i !== R.idx) {
        R.idx = i;
        ensureRendered(i);
        highlight(i, -1);
      } else {
        updatePlayUI();
      }
      devQueue(i, my);
      saveDocPos();
    };
    u.onend = () => {
      if (my !== speakId) return;
      if (i + 1 >= R.segs.length) {
        if (DEV.ahead <= i) stopPlayback(true);
        return;
      }
      devQueue(i + 1, my);
    };
    u.onerror = (ev) => {
      if (my !== speakId) return;
      const err = ev && ev.error;
      if (err === 'interrupted' || err === 'canceled') return;
      if (err === 'not-allowed') { toast('소리를 켜 주세요'); R.playing = false; updatePlayUI(); return; }
      if (i + 1 < R.segs.length) devQueue(i + 1, my);
      else stopPlayback(true);
    };
    return u;
  }
  function devQueue(from, my) {
    const target = Math.min(from + 2, R.segs.length - 1);
    while (DEV.ahead < target) {
      const j = DEV.ahead + 1;
      DEV.ahead = j;
      try { window.speechSynthesis.speak(devUtter(j, my)); } catch (e) { break; }
    }
  }
  function speakDeviceAt(i) {
    if (!R.doc || !R.segs.length) return;
    if (!speechOK()) { toast('이 브라우저는 음성 읽기를 지원하지 않아요'); return; }
    if (i < 0 || i >= R.segs.length) { stopPlayback(true); return; }
    primeVoiceLock();
    try { window.speechSynthesis.cancel(); } catch (e) {}
    const my = ++speakId;
    R.idx = i;
    ensureRendered(i);
    highlight(i, -1);
    R.playing = true;
    R.paused = false;
    DEV.ahead = i - 1;
    DEV.stall = 0;
    /* cancel 직후 speak을 안 받는 안드로이드 크롬 버그를 피하려고 잠깐 띄운다 */
    setTimeout(() => {
      if (my !== speakId) return;
      devQueue(i, my);
      try { if (window.speechSynthesis.paused) window.speechSynthesis.resume(); } catch (e) {}
    }, 60);
    updatePlayUI();
    saveDocPos();
  }
  /* 안드로이드 크롬은 긴 낭독을 스스로 멈추기도 한다. 멈추면 현재 문장부터 다시 건다. */
  function devWatchStart() {
    setInterval(() => {
      if (engineKind() !== 'dev' || !R.playing || R.paused || !speechOK()) { DEV.stall = 0; return; }
      const ss = window.speechSynthesis;
      if (ss.paused) { try { ss.resume(); } catch (e) {} }
      if (ss.speaking || ss.pending) { DEV.stall = 0; return; }
      DEV.stall++;
      if (DEV.stall < 2) return;
      DEV.stall = 0;
      DEV.rescues++;
      if (DEV.rescues > 4) {
        stopPlayback(false);
        toast('기기 목소리로 읽지 못했어요. 목소리를 바꾸거나 화면을 켜 둔 채 다시 시도해 주세요.', 4000);
        return;
      }
      speakDeviceAt(R.idx);
    }, 1500);
  }

  function togglePlay() {
    if (!R.doc) { startReadFromInput(); return; }
    const k = engineKind();
    if (k === 'dev' && !speechOK()) { toast('이 브라우저는 음성 읽기를 지원하지 않아요'); return; }
    if (R.playing && !R.paused) {
      if (k === 'dev') { try { window.speechSynthesis.pause(); } catch (e) {} }
      else apPause();
      R.paused = true;
      updatePlayUI();
      updateMediaSession();
      saveDocPos(true);
      return;
    }
    if (R.playing && R.paused) {
      R.paused = false;
      if (k === 'dev') { try { window.speechSynthesis.resume(); } catch (e) {} }
      else apResume();
      updatePlayUI();
      updateMediaSession();
      return;
    }
    speakAt(R.idx);
  }
  function stopPlayback(finished) {
    speakId++;
    stopWordPacing();
    try { window.speechSynthesis.cancel(); } catch (e) {}
    apStop();
    AI.status = '';
    OND.status = '';
    DEV.ahead = -1;
    DEV.stall = 0;
    if (AI.phraseAudio) { detachAudio(AI.phraseAudio); try { AI.phraseAudio.pause(); } catch (e) {} AI.phraseAudio = null; }
    if (OND.phraseAudio) { detachAudio(OND.phraseAudio); try { OND.phraseAudio.pause(); } catch (e) {} OND.phraseAudio = null; }
    R.playing = false;
    R.paused = false;
    R.utt = null;
    updatePlayUI();
    saveDocPos(true);
    if (finished) {
      toast('끝까지 읽었어요');
      setTimeout(() => { playNextQueued(); }, 600);
    }
  }
  function jump(delta) {
    if (!R.doc) return;
    const n = clamp(R.idx + delta, 0, R.segs.length - 1);
    speakAt(n);
  }
  function updatePlayUI() {
    const wasPlaying = R.playing;
    $('pPlay').textContent = R.playing ? (R.paused ? '▶' : '❚❚') : '▶';
    const title = $('pTitle');
    if (title) title.textContent = R.doc ? R.doc.title : '—';
    $('pCount').textContent = R.doc ? (R.idx + 1) + ' / ' + R.segs.length : '0 / 0';
    $('pRate').textContent = rateText(S.rate);
    const pEng = $('pEngine');
    if (pEng) pEng.textContent = OND.status || '무료 AI';
    if ($('lbCount')) $('lbCount').textContent = R.doc ? (R.idx + 1) + ' / ' + R.segs.length + ' 문장' : '0 / 0 문장';
    if ($('lbPlayIco')) {
      $('lbPlayIco').textContent = R.playing ? (R.paused ? '▶' : '❚❚') : '▶';
      $('lbPlayTxt').textContent = R.playing && !R.paused ? '일시정지' : '재생';
    }
    if ('mediaSession' in navigator) {
      try { navigator.mediaSession.playbackState = R.playing ? (R.paused ? 'paused' : 'playing') : 'none'; } catch (e) {}
    }
    if (!R.doc) showPlayer(false);
    renderQueueUI();
    void wasPlaying;
  }
  function showPlayer(on) {
    $('player').hidden = !on;
    document.body.classList.toggle('player-on', !!on);
  }

  /* ───────────── 가로보기 ───────────── */
  /* 폰을 돌려도 자동 회전이 꺼져 있거나 설치 앱이 세로로 잠겨 있을 수 있다.
     읽기 화면에서 버튼 하나로 전체화면 + 화면 회전을 요청하고, 안 되면 넓은 한 줄 배치로 보여 준다. */
  let forceLand = false;
  function naturalLand() { return window.innerWidth > window.innerHeight && window.innerHeight <= 640; }
  function landOn() { return forceLand || naturalLand(); }
  function paintLand() {
    const on = landOn();
    document.body.classList.toggle('land', on);
    document.body.classList.toggle('phys-portrait', window.innerHeight > window.innerWidth);
    invalidateScrollBox();
    const btn = $('btnOrient');
    if (btn) {
      btn.classList.toggle('on', on);
      btn.textContent = on ? '⤡' : '⤢';
      btn.title = on ? '세로로 보기' : '가로보기';
      btn.setAttribute('aria-label', btn.title);
    }
  }
  async function setForceLand(on) {
    forceLand = !!on;
    if (forceLand) {
      try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); } catch (e) {}
      const so = screen.orientation;
      let locked = false;
      try { if (so && so.lock) { await so.lock('landscape'); locked = true; } } catch (e) {}
      if (!locked) { try { if (so && so.lock) { await so.lock('landscape-primary'); locked = true; } } catch (e) {} }
      if (!locked) toast('화면 회전을 켜거나 폰을 옆으로 돌려 주세요. 한 줄 배치로 보여 드릴게요.', 3200);
    } else {
      try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (e) {}
      try { if (document.fullscreenElement) await document.exitFullscreen(); } catch (e) {}
    }
    paintLand();
  }
  function toggleLand() { return setForceLand(!forceLand); }

  /* ───────────── sleep timer ───────────── */
  function setSleep(min) {
    R.sleepMin = min;
    clearInterval(R.sleepTick);
    if (!min) {
      R.sleepEnd = 0;
      $('sleepHint').textContent = '지금은 꺼져 있어요.';
      $('pSleep').textContent = '⏱';
      qsa('#sleepRow .chip').forEach((c) => c.classList.toggle('active', c.dataset.min === '0'));
      return;
    }
    R.sleepEnd = Date.now() + min * 60000;
    qsa('#sleepRow .chip').forEach((c) => c.classList.toggle('active', Number(c.dataset.min) === min));
    const tick = () => {
      const left = R.sleepEnd - Date.now();
      if (left <= 0) {
        clearInterval(R.sleepTick);
        R.sleepEnd = 0;
        R.sleepMin = 0;
        stopPlayback(false);
        qsa('#sleepRow .chip').forEach((c) => c.classList.toggle('active', c.dataset.min === '0'));
        $('sleepHint').textContent = '타이머가 끝나 재생을 멈췄어요.';
        toast('취침 타이머 종료');
        return;
      }
      const m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000);
      $('sleepHint').textContent = m + '분 ' + String(s).padStart(2, '0') + '초 뒤에 멈춰요.';
      $('pSleep').textContent = m + '′';
    };
    tick();
    R.sleepTick = setInterval(tick, 1000);
  }

  /* ───────────── mode / views ───────────── */
  function setMode(mode) {
    const edit = $('modeEdit'), read = $('modeRead');
    edit.classList.toggle('active', mode === 'edit');
    read.classList.toggle('active', mode === 'read');
    $('composer').hidden = mode !== 'edit';
    $('readingPane').hidden = mode !== 'read';
    document.body.classList.toggle('is-reading', mode === 'read' && !!R.doc);
    if (mode === 'read' && !R.doc) { setMode('edit'); }
  }
  function switchView(name) {
    qsa('.view').forEach((v) => { v.hidden = v.id !== 'view-' + name; });
    qsa('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === name));
    document.body.classList.toggle('view-read', name === 'read');
    window.scrollTo({ top: 0 });
    if (name === 'lib') refreshLibrary();
    if (name === 'import') refreshRecent();
    if (name === 'set') { updateAudioCacheInfo(); syncSettingsUI(); }
  }

  /* 브라우저가 폼 상태를 복원하면 저장값과 화면이 어긋날 수 있어, 설정 화면을 열 때마다 저장값으로 맞춘다. */
  function syncSettingsUI() {
    if ($('setFocus')) $('setFocus').checked = !!S.focus;
    if ($('setAutoScroll')) $('setAutoScroll').checked = !!S.autoScroll;
    if ($('setWordHL')) $('setWordHL').checked = !!S.wordHL;
    if ($('setSkipJunk')) $('setSkipJunk').checked = !!S.skipJunk;
    if ($('setSkipParens')) $('setSkipParens').checked = S.skipParens !== false;
    if ($('setSkipUrls')) $('setSkipUrls').checked = S.skipUrls !== false;
    if ($('setSkipNums')) $('setSkipNums').checked = S.skipNumLines !== false;
    const box = $('skipOpts');
    if (box) box.style.opacity = S.skipJunk ? '1' : '.45';
    if ($('setOffline')) $('setOffline').checked = S.offlineCache !== false;
    if ($('rateRange')) $('rateRange').value = String(S.rate);
    if ($('rateVal')) $('rateVal').textContent = rateLabel();
    if ($('fontRange')) $('fontRange').value = String(S.fontSize);
    renderOndControls();
  }

  /* ───────────── phrases ───────────── */
  function renderPhrases() {
    const list = $('phraseList');
    if (!list) return;
    list.innerHTML = '';
    if (!S.phrases.length) {
      $('phraseHint').textContent = '문구를 추가하면 한 번에 읽을 수 있어요.';
      return;
    }
    S.phrases.forEach((p, i) => {
      const row = document.createElement('div');
      row.className = 'phrase';
      const btn = document.createElement('button');
      btn.className = 'txt';
      btn.textContent = p;
      btn.addEventListener('click', () => speakPhrase(p));
      const del = document.createElement('button');
      del.className = 'del';
      del.textContent = '✕';
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        S.phrases.splice(i, 1);
        saveSettings();
        renderPhrases();
      });
      row.appendChild(btn);
      row.appendChild(del);
      list.appendChild(row);
    });
  }
  async function speakPhrase(text) {
    const t = String(text || '').trim();
    if (!t) return;
    if (R.playing) stopPlayback(false);
    const k = engineKind();
    if (k === 'ond') {
      try {
        OND.status = '준비…';
        updatePlayUI();
        if (!OND.ready) {
          const ok = await ondPrepare(true).catch(() => false);
          if (!OND.ready || !ok) {
            OND.status = '';
            updatePlayUI();
            toast('무료 AI 모델을 먼저 받아 주세요');
            return;
          }
        }
        const lang = detectLang(t);
        const res = await ondCall('speak', { text: t, lang: lang, voice: S.ondVoice, steps: Number(S.ondSteps) || 4 });
        const blob = pcmWav(new Float32Array(res.pcm), res.sr || 44100);
        const url = URL.createObjectURL(blob);
        if (OND.phraseAudio) { detachAudio(OND.phraseAudio); try { OND.phraseAudio.pause(); } catch (e) {} }
        const el = new Audio(url);
        el.preservesPitch = true;
        el.playbackRate = clamp(S.rate, 0.25, 4);
        el.onended = () => { detachAudio(el); try { URL.revokeObjectURL(url); } catch (e) {} };
        OND.phraseAudio = el;
        OND.status = '';
        const pr = el.play();
        if (pr && pr.catch) await pr.catch(() => {});
        updatePlayUI();
        return;
      } catch (e) {
        OND.status = '';
        updatePlayUI();
        toast('무료 AI 음성을 만들지 못해 기기 목소리로 읽어요');
      }
    }
    if (k === 'srv' && !AI.down && String(S.tts.key || '').trim()) {
      try {
        const model = readModel();
        const blob = await serverTts(t, (r) => { AI.route = r; }, model, readVoice());
        const isWav = /gemini|wav/i.test(model) || /wav/i.test(blob.type || '');
        const url = URL.createObjectURL(new Blob([await blob.arrayBuffer()], { type: isWav ? 'audio/wav' : 'audio/mpeg' }));
        if (AI.phraseAudio) { detachAudio(AI.phraseAudio); try { AI.phraseAudio.pause(); } catch (e) {} }
        const el = new Audio(url);
        el.playbackRate = clamp(S.rate, 0.25, 4);
        el.onended = () => { detachAudio(el); try { URL.revokeObjectURL(url); } catch (e) {} };
        AI.phraseAudio = el;
        const pr = el.play();
        if (pr && pr.catch) await pr.catch(() => {});
        return;
      } catch (e) {
        toast('사람 목소리를 못 받아 기기 목소리로 읽어요');
      }
    }
    if (!speechOK()) { toast('이 브라우저는 음성 읽기를 지원하지 않아요'); return; }
    speakId++;
    try { window.speechSynthesis.cancel(); } catch (e) {}
    primeVoiceLock();
    const lang = detectLang(t);
    const u = new SpeechSynthesisUtterance(t);
    const v = lockedVoice(lang);
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = (LANGS[lang] || LANGS.ko).tag;
    u.rate = clamp(S.rate, 0.5, 2.5);
    u.pitch = clamp(S.pitch, 0, 2);
    window.speechSynthesis.speak(u);
  }

  /* ───────────── 속도 / 엔진 전환 ───────────── */
  const RATE_STEPS = [0.5, 0.7, 0.8, 0.9, 1, 1.2, 1.4, 1.5, 1.7, 2, 2.2, 2.5, 3];
  /* 0.75처럼 소수 둘째 자리가 필요한 배속은 그대로 보여 준다 */
  function rateText(v) {
    const n = Number(v);
    const label = Math.round(n * 100) % 10 === 0 ? n.toFixed(1) : n.toFixed(2);
    return label + 'x';
  }
  function rateLabel() { return rateText(S.rate); }
  function renderLandRate() {
    const sel = $('lbRate');
    if (!sel) return;
    const vals = RATE_STEPS.slice();
    if (vals.indexOf(S.rate) < 0) vals.push(S.rate);
    vals.sort((a, b) => a - b);
    sel.innerHTML = vals.map((v) => '<option value="' + v + '">' + rateText(v) + '</option>').join('');
    sel.value = String(S.rate);
  }
  function renderLandVoice() {
    const sel = $('lbVoice');
    if (!sel) return;
    sel.innerHTML = '<optgroup label="무료 AI 목소리 (기기 안)">' +
      ST_STYLE_IDS.map((id) => '<option value="ond:' + id + '">' + esc(ST_STYLE_NAME[id]) + '</option>').join('') +
      '</optgroup>';
    sel.value = 'ond:' + S.ondVoice;
  }
  function applyRateToPlayers() {
    const r = clamp(S.rate, 0.25, 4);
    if (AI.phraseAudio) { try { AI.phraseAudio.playbackRate = r; } catch (e) {} }
    if (OND.phraseAudio) { try { OND.phraseAudio.playbackRate = r; } catch (e) {} }
    if (AP.active) apRateChange();
  }
  function setRate(v, silent) {
    S.rate = Number(v);
    saveSettings();
    if ($('rateVal')) $('rateVal').textContent = rateLabel();
    if ($('rateRange')) $('rateRange').value = String(S.rate);
    if ($('pRate')) $('pRate').textContent = rateLabel();
    renderLandRate();
    if (AI.phraseAudio || OND.phraseAudio) applyRateToPlayers();
    else if (R.playing && !R.paused && engineKind() === 'dev') speakDeviceAt(R.idx);
    else if (AP.active) apRateChange();
    if (!silent) showRateBadge(rateLabel());
  }
  function cycleRate() {
    let idx = 0, best = Infinity;
    RATE_STEPS.forEach((v, i) => { const d = Math.abs(v - S.rate); if (d < best) { best = d; idx = i; } });
    setRate(RATE_STEPS[(idx + 1) % RATE_STEPS.length]);
  }
  function openRateSheet() {
    const cur = Number(S.rate);
    const btns = RATE_STEPS.map((v) => {
      const on = Math.abs(v - cur) < 0.01;
      const lbl = rateText(v);
      return '<button class="chip' + (on ? ' active' : '') + '" data-rate="' + v + '" style="min-width:68px;justify-content:center">' + lbl + '</button>';
    }).join('');
    openSheet('<h3>읽기 속도</h3><p class="hint">원하는 배속을 바로 골라 주세요.</p>' +
      '<div class="row gap wrap" id="rateSheetRow" style="margin-top:12px">' + btns + '</div>' +
      '<div class="row gap" style="margin-top:14px"><button class="btn ghost grow" id="rateSheetClose">닫기</button></div>');
    qsa('#rateSheetRow .chip').forEach((b) => b.addEventListener('click', () => {
      setRate(Number(b.dataset.rate));
      closeSheet();
    }));
    $('rateSheetClose').addEventListener('click', closeSheet);
  }
  function renderEngineUI() {
    const chip = $('btnEngineChip');
    if (chip) chip.textContent = '🎧 무료 AI · ' + (ST_STYLE_NAME[S.ondVoice] || S.ondVoice).replace(/^[A-Z]\d · /, '');
    renderOndControls();
    updatePlayUI();
  }
  function setEngine(eng, silent) {
    S.engine = 'ond';
    AI.down = false;
    AI.error = '';
    OND.down = false;
    clearVoiceLock();
    saveSettings();
    renderEngineUI();
    renderLandVoice();
    updatePlayUI();
    if (!silent) toast('무료 AI 목소리로 읽어요 (기기 안)');
    if (R.doc && R.playing && !R.paused) {
      const at = R.idx;
      stopPlayback(false);
      speakAt(at);
    } else {
      warmCurrentVoice();
    }
  }
  function warmCurrentVoice() {
    if (!R.doc || !R.segs || !R.segs.length) return;
    if (engineKind() === 'ond' && OND.state === 'ready') {
      const from = Math.max(0, R.idx || 0);
      ondEntry(from, true);
      if (from + 1 < R.segs.length) ondEntry(from + 1, true);
    }
  }
  function clearAiCache() { AI.cache.clear(); }
  /* 목소리·속도를 바꾸면 예전 설정으로 줄 서 있던 문장들을 모두 버려, 새 목소리가 곧바로 만들어지게 한다 */
  function ondDropAll() {
    const q = OND.queue; OND.queue = [];
    q.forEach((job) => { try { job.reject(new Error('대기 취소')); } catch (e) {} });
  }
  function clearOndAudioCache() {
    ondDropAll();
    OND.cache.forEach((ent) => { if (ent && ent.url && ent.url !== AP.curUrl) { try { URL.revokeObjectURL(ent.url); } catch (e) {} } });
    OND.cache.clear();
  }
  /* 모든 목소리 스타일을 미리 받아 두어 바꿀 때 내려받기 대기가 없게 한다 */
  function ondWarmStyles() {
    ST_STYLE_IDS.forEach((id) => { stDownloadJson(ST_REPO + '/voice_styles/' + id + '.json').catch(() => {}); });
  }
  function restartIfPlaying() {
    if (R.doc && R.playing && !R.paused) { const at = R.idx; stopPlayback(false); speakAt(at); }
    else warmCurrentVoice();
  }
  function applyVoiceChoice(value) {
    if (!value) return;
    clearVoiceLock();
    if (value.indexOf('ond:') !== 0) return;
    const id = value.slice(4);
    if (ST_STYLE_IDS.indexOf(id) < 0 || id === S.ondVoice) return;
    S.ondVoice = id;
    saveSettings();
    clearOndAudioCache();
    /* setEngine이 재생 중이면 알아서 새 목소리로 다시 건다 */
    setEngine('ond', true);
    renderLandVoice();
    toast('무료 AI · ' + (ST_STYLE_NAME[id] || id));
  }
  function setOndVoice(id) {
    if (ST_STYLE_IDS.indexOf(id) < 0) return;
    if (S.ondVoice !== id) clearOndAudioCache();
    S.ondVoice = id;
    saveSettings();
    renderOndControls();
    renderLandVoice();
    if (engineKind() === 'ond') restartIfPlaying();
  }  function renderOndControls() {
    const vSel = $('setOndVoice'), sSel = $('setOndSteps'), gpu = $('setOndGpu');
    if (vSel) {
      vSel.innerHTML = ST_STYLE_IDS.map((id) => '<option value="' + id + '"' + (id === S.ondVoice ? ' selected' : '') + '>' + esc(ST_STYLE_NAME[id]) + '</option>').join('');
    }
    if (sSel) sSel.value = String(Number(S.ondSteps) === 4 ? 4 : 8);
    if (gpu) gpu.checked = !!S.ondGpu;
    renderOndStatus();
  }

  /* ───────────── 목소리 바로 바꾸기 (읽기 화면) ───────────── */
  function openVoiceSheet() {
    ondWarmStyles();
    const row = (v, name, sub, on) => '<button class="vs-row' + (on ? ' on' : '') + '" data-v="' + esc(v) + '">' +
      '<span class="vs-name">' + esc(name) + '</span><span class="vs-sub">' + esc(sub) + '</span>' +
      '<span class="vs-ck">' + (on ? '✓' : '') + '</span></button>';
    const list = '<div class="vs-group">무료 AI 목소리 · 기기 안에서 만들어요</div>' +
      ST_STYLE_IDS.map((id) => row('ond:' + id, ST_STYLE_NAME[id], '한국어 · 영어 · 일본어', id === S.ondVoice)).join('');
    const note = OND.state === 'ready'
      ? '이 기기에서 바로 만들어요. 처음 문장은 몇 초 걸릴 수 있어요.'
      : (OND.state === 'loading' ? '모델 준비 중 ' + OND.pct + '%'
        : (OND.state === 'cached' ? '모델을 받아 뒀어요. 고르면 준비해서 읽어요.' : '모델(약 398MB)을 한 번 받아야 해요.'));
    openSheet('<h3>목소리</h3>' +
      '<div class="vs-list">' + list + '</div>' +
      '<p class="hint" style="margin-top:10px">' + esc(note) + '</p>' +
      (OND.state !== 'ready' ? '<button class="btn primary grow" id="vsOndLoad" style="margin-top:8px">' + (OND.state === 'cached' ? '지금 준비' : '모델 받기 (약 398MB)') + '</button>' : '') +
      '<div class="row gap" style="margin-top:10px"><button class="btn ghost grow" id="vsMore">설정에서 자세히</button><button class="btn ghost grow" id="vsClose">닫기</button></div>');
    qsa('#sheetBody .vs-row').forEach((b) => b.addEventListener('click', () => {
      applyVoiceChoice(b.dataset.v);
      closeSheet();
    }));
    const more = $('vsMore');
    if (more) more.addEventListener('click', () => { closeSheet(); switchView('set'); renderEngineUI(); });
    const cl = $('vsClose');
    if (cl) cl.addEventListener('click', closeSheet);
    const ld = $('vsOndLoad');
    if (ld) ld.addEventListener('click', async () => {
      closeSheet();
      try { await ondPrepare(true); toast('무료 AI 준비 완료'); } catch (e) { toast('모델을 열지 못했어요: ' + ((e && e.message) || '오류'), 3600); }
    });
  }
  async function previewAiVoice() {
    const out = $('engineHint');
    const old = out ? out.textContent : '';
    if (out) out.textContent = '목소리 준비 중… (' + readModel() + ' / ' + readVoice() + ')';
    try {
      const text = '안녕하세요. 이 목소리로 책을 읽어 드릴게요. 오늘은 날씨가 좋네요.';
      const model = readModel();
      const blob = await serverTts(text, (r) => { AI.route = r; }, model, readVoice());
      const isWav = /gemini|wav/i.test(model) || /wav/i.test(blob.type || '');
      const url = URL.createObjectURL(new Blob([await blob.arrayBuffer()], { type: isWav ? 'audio/wav' : 'audio/mpeg' }));
      if (AI.phraseAudio) { detachAudio(AI.phraseAudio); try { AI.phraseAudio.pause(); } catch (e) {} }
      const el = new Audio(url);
      el.playbackRate = clamp(S.rate, 0.25, 4);
      el.onended = () => { detachAudio(el); try { URL.revokeObjectURL(url); } catch (e) {} };
      AI.phraseAudio = el;
      const pr = el.play();
      if (pr && pr.catch) await pr.catch(() => {});
      if (out) out.textContent = old;
      renderEngineUI();
    } catch (e) {
      if (out) out.textContent = '목소리를 받지 못했어요: ' + ((e && e.message) || '오류') + ' — 중계 주소를 바꾸거나 기기 목소리로 들어 보세요.';
    }
  }
  function renderReadModelOptions() {
    const mSel = $('setReadModel'), vSel = $('setReadVoice');
    if (mSel) {
      mSel.innerHTML = AI_MODELS.map((m) => '<option value="' + esc(m.id) + '"' + (m.id === readModel() ? ' selected' : '') + '>' + esc(m.name) + '</option>').join('');
    }
    if (vSel) {
      const list = AI_VOICES[readModel()] || [];
      vSel.innerHTML = list.map((v) => '<option value="' + esc(v[0]) + '"' + (v[0] === readVoice() ? ' selected' : '') + '>' + esc(v[1]) + '</option>').join('');
    }
  }

  /* ───────────── 재생 대기열 ───────────── */
  const Q_KEY = 'saytext.queue.v1';
  let Q = { ids: [], at: 0 };
  function loadQueue() {
    try {
      const q = JSON.parse(localStorage.getItem(Q_KEY) || 'null');
      if (q && Array.isArray(q.ids)) Q = { ids: q.ids.filter((x) => typeof x === 'string'), at: Number(q.at) || 0 };
    } catch (e) { Q = { ids: [], at: 0 }; }
  }
  function saveQueue() {
    try { localStorage.setItem(Q_KEY, JSON.stringify(Q)); } catch (e) {}
    renderQueueUI();
  }
  loadQueue();
  function syncQueueWithDoc() {
    if (!R.doc) return;
    const i = Q.ids.indexOf(R.doc.id);
    if (i >= 0 && Q.at !== i) { Q.at = i; saveQueue(); }
    else renderQueueUI();
  }
  async function queueDocs() {
    let items = [];
    try { items = await idbAll('items'); } catch (e) { items = []; }
    const map = {};
    items.forEach((it) => { map[it.id] = it; });
    const live = [];
    Q.ids.forEach((id) => { if (map[id]) live.push(map[id]); });
    if (live.length !== Q.ids.length) { Q.ids = live.map((it) => it.id); saveQueue(); }
    return live;
  }
  async function queueAdd(id, silent) {
    if (!id) return false;
    if (Q.ids.indexOf(id) >= 0) { if (!silent) toast('이미 대기열에 있어요'); return false; }
    Q.ids.push(id);
    saveQueue();
    if (!silent) toast('대기열에 추가했어요 · ' + Q.ids.length + '개');
    return true;
  }
  async function queueAddCurrent() {
    if (!R.doc) { toast('읽을 글을 먼저 열어 주세요'); return; }
    if (!R.doc.saved) await saveToLibrary(true);
    await queueAdd(R.doc.id);
    openQueueSheet();
  }
  function queueRemove(id) {
    const i = Q.ids.indexOf(id);
    if (i >= 0) Q.ids.splice(i, 1);
    if (Q.ids.length && Q.at >= Q.ids.length) Q.at = Q.ids.length - 1;
    saveQueue();
  }
  async function queueNextDoc(id) {
    const cur = R.doc ? Q.ids.indexOf(R.doc.id) : -1;
    if (cur >= 0) Q.at = cur;
    const at = Q.ids.indexOf(id);
    if (at >= 0) Q.ids.splice(at, 1);
    const pos = cur >= 0 ? Math.min(cur + 1, Q.ids.length) : 0;
    Q.ids.splice(pos, 0, id);
    saveQueue();
    return pos;
  }
  async function playNextQueued() {
    if (!R.doc) return false;
    const i = Q.ids.indexOf(R.doc.id);
    const nextId = i >= 0 ? Q.ids[i + 1] : Q.ids[0];
    if (!nextId) { renderQueueUI(); return false; }
    if (nextId === R.doc.id) return false;
    const it = await idbGet('items', nextId);
    if (!it) { queueRemove(nextId); return playNextQueued(); }
    openDoc(it, { pos: it.pos || 0, autoplay: true });
    toast('다음 문서 · ' + (it.title || ''), 2600);
    return true;
  }
  async function queuePlayFrom(id) {
    const it = await idbGet('items', id);
    if (!it) { queueRemove(id); return; }
    closeSheet();
    openDoc(it, { pos: it.pos || 0, autoplay: true });
  }
  function renderQueueUI() {
    const pill = $('pQueue');
    if (!pill) return;
    let remain = Q.ids.length;
    if (R.doc) {
      const i = Q.ids.indexOf(R.doc.id);
      remain = i >= 0 ? Q.ids.length - i - 1 : Q.ids.length;
    }
    pill.hidden = remain <= 0;
    pill.textContent = '다음 ' + remain;
  }
  async function openQueueSheet() {
    const docs = await queueDocs();
    const rows = docs.map((it, i) => {
      const cur = R.doc && it.id === R.doc.id;
      const played = Q.ids.indexOf(it.id) < Q.ids.indexOf(R.doc ? R.doc.id : '');
      return '<div class="q-row' + (cur ? ' now' : '') + '">' +
        '<button class="sheet-item q-go" data-go="' + esc(it.id) + '">' +
        '<span class="si-ico">' + iconFor(it.type) + '</span>' +
        '<span class="pk-body"><span class="pk-title">' + esc(it.title) + '</span>' +
        '<span class="si-sub">' + (cur ? '지금 읽는 중' : (played ? '읽음' : '다음 순서')) + ' · ' + esc(typeName(it.type)) + '</span></span>' +
        '</button>' +
        '<button class="q-del" data-del="' + esc(it.id) + '" title="대기열에서 빼기">✕</button></div>';
    }).join('');
    openSheet('<h3>대기열</h3><p class="hint">한 문서가 끝나면 다음 문서로 이어 읽어요.</p>' +
      (docs.length ? '<div class="sheet-list">' + rows + '</div>' : '<p class="hint" style="margin-top:12px">대기열이 비어 있어요. 보관함 항목에서 ⋯ → 대기열에 추가를 누르세요.</p>') +
      '<div class="row gap" style="margin-top:12px">' +
      (docs.length ? '<button class="btn ghost sm grow" id="qClear">대기열 비우기</button>' : '') +
      '<button class="btn ghost sm grow" id="qClose">닫기</button></div>');
    qsa('#sheetBody .q-go').forEach((b) => b.addEventListener('click', () => queuePlayFrom(b.dataset.go)));
    qsa('#sheetBody .q-del').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      queueRemove(b.dataset.del);
      openQueueSheet();
    }));
    const clr = $('qClear');
    if (clr) clr.addEventListener('click', () => { Q = { ids: [], at: 0 }; saveQueue(); openQueueSheet(); });
    const cl = $('qClose');
    if (cl) cl.addEventListener('click', closeSheet);
  }

  /* ───────────── save / last session ───────────── */
  let savePosTimer = null;
  let savePosPending = null;
  /* 문장마다 큰 문서 전체를 저장하면 느려진다 — 위치만 모아 두었다가 잠금·정지·화면을 떠날 때 확실히 쓴다. */
  function saveDocPos(flush) {
    if (!R.doc) return;
    R.doc.pos = R.idx;
    const id = R.doc.id;
    if (id && !String(id).startsWith('doc-')) {
      savePosPending = { id: id, pos: R.idx };
      clearTimeout(savePosTimer);
      const write = async () => {
        const job = savePosPending;
        savePosPending = null;
        if (!job) return;
        try {
          const it = await idbGet('items', job.id);
          if (it && it.pos !== job.pos) {
            it.pos = job.pos;
            it.updatedAt = Date.now();
            await idbPut('items', it);
          }
        } catch (e) {}
      };
      if (flush) write();
      else savePosTimer = setTimeout(write, 4000);
    }
    saveLastSession();
  }
  let lastSessionTimer = null;
  let lastSessionKey = '';
  function saveLastSession() {
    if (!R.doc) return;
    clearTimeout(lastSessionTimer);
    const doc = R.doc;
    const pos = R.idx;
    const key = doc.id + '|' + pos + '|' + (doc.title || '');
    lastSessionTimer = setTimeout(async () => {
      if (key === lastSessionKey) return;
      lastSessionKey = key;
      try {
        await idbPut('meta', {
          k: 'last',
          at: Date.now(),
          doc: {
            id: doc.id, title: doc.title, type: doc.type, source: doc.source,
            paras: doc.paras, chapters: doc.chapters,
            createdAt: doc.createdAt, updatedAt: doc.updatedAt, fav: doc.fav, tags: tagsOf(doc)
          },
          pos: pos
        });
      } catch (e) {}
    }, 3000);
  }
  async function saveDocToLibrary(doc) {
    let prev = null;
    if (doc.id && !String(doc.id).startsWith('doc-')) {
      try { prev = await idbGet('items', doc.id); } catch (e) { prev = null; }
    }
    const item = {
      id: doc.id && !String(doc.id).startsWith('doc-') ? doc.id : 'item-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      title: doc.title || '제목 없음', type: doc.type || 'text', source: doc.source || '',
      paras: doc.paras || [], chapters: doc.chapters || [],
      createdAt: doc.createdAt || Date.now(), updatedAt: Date.now(),
      fav: !!doc.fav, pos: doc.pos || 0,
      tags: (doc.tags && doc.tags.length ? doc.tags : ((prev && prev.tags) || []))
    };
    await idbPut('items', item);
    doc.id = item.id;
    doc.tags = item.tags;
    doc.saved = true;
    return item;
  }
  async function saveToLibrary(silent) {
    if (!R.doc) return;
    await saveDocToLibrary(R.doc);
    $('btnSaveToLib').textContent = R.doc.fav ? '★' : '☆';
    if (!silent) toast('보관함에 저장했어요');
    refreshRecent();
  }

  /* ───────────── recent / library ───────────── */
  async function refreshRecent() {
    const box = $('recentImports');
    if (!box) return;
    let items = [];
    try { items = await idbAll('items'); } catch (e) {}
    items.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    items = items.slice(0, 5);
    box.innerHTML = '';
    if (!items.length) { box.innerHTML = '<p class="hint">아직 없어요. 문서나 사진을 가져오면 여기에 남아요.</p>'; return; }
    items.forEach((it) => {
      const b = document.createElement('button');
      b.className = 'mini-row';
      b.innerHTML = '<span class="mr-type">' + iconFor(it.type) + '</span><span class="mr-body"><span class="mr-title">' + esc(it.title) + '</span><span class="mr-sub">' + fmtDate(it.updatedAt) + ' · ' + esc(typeName(it.type)) + '</span></span>';
      b.addEventListener('click', () => openFromItem(it));
      box.appendChild(b);
    });
  }
  function iconFor(t) { return { text: '📝', doc: '📄', ocr: '🖼', web: '🌐', stt: '🎙' }[t] || '📝'; }
  function typeName(t) { return { text: '텍스트', doc: '문서', ocr: '사진', web: '웹', stt: '녹음' }[t] || '글'; }

  let libCache = [];
  const LIB = { q: '', type: 'all', fav: false, sort: 'recent', tag: '' };

  function libTagList(items) {
    const out = [];
    items.forEach((it) => tagsOf(it).forEach((t) => { if (out.indexOf(t) < 0) out.push(t); }));
    return out;
  }
  function renderLibFilterChips() {
    qsa('#libChips .chip').forEach((c) => {
      const f = c.dataset.f;
      c.classList.toggle('active', f === 'fav' ? LIB.fav : LIB.type === f);
    });
    const box = $('libTags');
    if (!box) return;
    const tags = libTagList(libCache);
    box.hidden = !tags.length;
    box.innerHTML = '<button class="chip' + (LIB.tag ? '' : ' active') + '" data-tag="">태그 전체</button>' +
      tags.map((t) => '<button class="chip' + (LIB.tag === t ? ' active' : '') + '" data-tag="' + esc(t) + '">#' + esc(t) + '</button>').join('');
    qsa('#libTags .chip').forEach((c) => c.addEventListener('click', () => {
      LIB.tag = c.dataset.tag || '';
      refreshLibrary();
    }));
  }
  function sortLib(items) {
    const arr = items.slice();
    if (LIB.sort === 'title') arr.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'ko'));
    else if (LIB.sort === 'old') arr.sort((a, b) => (a.updatedAt || 0) - (b.updatedAt || 0));
    else if (LIB.sort === 'progress') arr.sort((a, b) => (b.pos || 0) - (a.pos || 0) || (b.updatedAt || 0) - (a.updatedAt || 0));
    else arr.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return arr;
  }
  async function refreshLibrary() {
    const list = $('libList');
    try { libCache = (await idbAll('items')).map(normItem).filter(Boolean); } catch (e) { libCache = []; }
    const q = (($('libSearch') && $('libSearch').value) || '').trim().toLowerCase();
    LIB.q = q;
    let items = libCache.filter((it) => {
      if (LIB.fav && !it.fav) return false;
      if (LIB.type !== 'all' && it.type !== LIB.type) return false;
      if (LIB.tag && tagsOf(it).indexOf(LIB.tag) < 0) return false;
      if (!q) return true;
      if ((it.title || '').toLowerCase().indexOf(q) >= 0) return true;
      const text = (it.paras || []).map((p) => p.text).join(' ').toLowerCase();
      return text.indexOf(q) >= 0;
    });
    items = sortLib(items);
    renderLibFilterChips();
    list.innerHTML = '';
    $('libEmpty').hidden = items.length > 0;
    items.forEach((it) => {
      const div = document.createElement('div');
      div.className = 'lib-item';
      const total = (it.paras || []).length;
      const pct = total ? Math.min(100, Math.round(((it.pos || 0) / Math.max(1, total)) * 100)) : 0;
      const tags = tagsOf(it);
      div.innerHTML =
        '<span class="li-icon">' + iconFor(it.type) + '</span>' +
        '<div class="li-body"><div class="li-title">' + esc(it.title) + '</div>' +
        (tags.length ? '<div class="li-tags">' + tags.map((t) => '<span>#' + esc(t) + '</span>').join('') + '</div>' : '') +
        '<div class="li-sub">' + fmtDate(it.updatedAt) + ' · ' + esc(typeName(it.type)) + (it.pos ? ' · ' + (it.pos + 1) + '번째 문장' : '') + '</div>' +
        '<div class="li-prog"><i style="width:' + pct + '%"></i></div></div>' +
        '<div class="li-actions"><button class="li-star ' + (it.fav ? 'on' : '') + '" title="즐겨찾기">' + (it.fav ? '★' : '☆') + '</button><button class="li-more" title="더보기">⋯</button></div>';
      div.querySelector('.li-star').addEventListener('click', async (e) => {
        e.stopPropagation();
        it.fav = !it.fav;
        it.updatedAt = Date.now();
        await idbPut('items', it);
        refreshLibrary();
      });
      div.querySelector('.li-more').addEventListener('click', (e) => {
        e.stopPropagation();
        openLibItemSheet(it);
      });
      div.addEventListener('click', () => openFromItem(it));
      list.appendChild(div);
    });
  }

  function openLibItemSheet(it) {
    const inQ = Q.ids.indexOf(it.id) >= 0;
    const tags = tagsOf(it);
    openSheet('<h3>' + esc(it.title) + '</h3>' +
      '<p class="hint">' + esc(typeName(it.type)) + ' · ' + fmtDate(it.updatedAt) + (tags.length ? ' · ' + tags.map((t) => '#' + esc(t)).join(' ') : '') + '</p>' +
      '<div class="sheet-list">' +
      '<button class="sheet-item" data-a="play"><span class="si-ico">▶</span><span>지금 읽기</span></button>' +
      '<button class="sheet-item" data-a="queue"><span class="si-ico">＋</span><span>대기열에 추가</span>' + (inQ ? '<span class="si-state">있음</span>' : '') + '</button>' +
      '<button class="sheet-item" data-a="next"><span class="si-ico">⏭</span><span>다음으로 재생</span></button>' +
      '<button class="sheet-item" data-a="fav"><span class="si-ico">' + (it.fav ? '★' : '☆') + '</span><span>' + (it.fav ? '즐겨찾기 해제' : '즐겨찾기') + '</span></button>' +
      '<button class="sheet-item" data-a="tag"><span class="si-ico">🏷</span><span>태그 편집</span></button>' +
      '<hr>' +
      '<button class="sheet-item danger" data-a="del"><span class="si-ico">✕</span><span>보관함에서 지우기</span></button>' +
      '</div>');
    qsa('#sheetBody .sheet-item').forEach((b) => b.addEventListener('click', async () => {
      const a = b.dataset.a;
      if (a === 'play') { closeSheet(); openFromItem(it, { autoplay: true }); }
      else if (a === 'queue') { closeSheet(); await queueAdd(it.id); }
      else if (a === 'next') { closeSheet(); await queueNextDoc(it.id); openFromItem(it, { autoplay: true }); toast('대기열 다음으로 재생해요', 2200); }
      else if (a === 'fav') {
        it.fav = !it.fav;
        it.updatedAt = Date.now();
        await idbPut('items', it);
        closeSheet();
        toast(it.fav ? '즐겨찾기에 넣었어요' : '즐겨찾기 해제');
        refreshLibrary();
      } else if (a === 'tag') openTagSheet(it);
      else if (a === 'del') {
        openSheet('<h3>보관함에서 지우기</h3><p class="hint">' + esc(it.title) + '</p>' +
          '<div class="row gap" style="margin-top:14px"><button class="btn danger grow" id="liDelOk">지우기</button><button class="btn ghost grow" id="liDelNo">취소</button></div>');
        $('liDelOk').addEventListener('click', async () => {
          await idbDel('items', it.id);
          const last = await idbGet('meta', 'last');
          if (last && last.doc && last.doc.id === it.id) await idbDel('meta', 'last');
          queueRemove(it.id);
          closeSheet();
          refreshLibrary();
          toast('지웠어요');
        });
        $('liDelNo').addEventListener('click', closeSheet);
      }
    }));
  }

  function openTagSheet(it) {
    const all = libTagList(libCache);
    openSheet('<h3>태그</h3><p class="hint">쉼표로 구분해 여러 개 넣을 수 있어요. 예) 논문, 시험, 3장</p>' +
      '<input id="tagInput" class="text-input single" style="margin-top:10px" value="' + esc(tagsOf(it).join(', ')) + '" placeholder="태그">' +
      (all.length ? '<div class="chip-row" style="margin-top:10px">' + all.map((t) => '<button class="chip" data-add="' + esc(t) + '">#' + esc(t) + '</button>').join('') + '</div>' : '') +
      '<div class="row gap" style="margin-top:12px"><button class="btn primary grow" id="tagOk">저장</button><button class="btn ghost grow" id="tagNo">취소</button></div>');
    $('tagInput').focus();
    qsa('#sheetBody .chip').forEach((b) => b.addEventListener('click', () => {
      const inp = $('tagInput');
      const cur = inp.value.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
      if (cur.indexOf(b.dataset.add) < 0) cur.push(b.dataset.add);
      inp.value = cur.join(', ');
    }));
    $('tagNo').addEventListener('click', closeSheet);
    $('tagOk').addEventListener('click', async () => {
      const v = $('tagInput').value.split(/[,\n]+/).map((s) => s.trim().replace(/^#/, '')).filter(Boolean);
      it.tags = v.slice(0, 12);
      await idbPut('items', it);
      closeSheet();
      toast(v.length ? '태그를 저장했어요' : '태그를 지웠어요');
      refreshLibrary();
    });
  }
  function openFromItem(it, opts) {
    switchView('read');
    setMode('read');
    openDoc(it, { pos: it.pos || 0, autoplay: !!(opts && opts.autoplay) });
    $('btnSaveToLib').textContent = it.fav ? '★' : '☆';
  }

  /* 읽기 탭에서 바로 보관함 파일 고르기 */
  async function openFilePicker() {
    let items = [];
    try { items = await idbAll('items'); } catch (e) { items = []; }
    items.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const curId = R.doc ? R.doc.id : '';
    const rows = items.map((it) => {
      const cur = it.id === curId;
      const inQ = Q.ids.indexOf(it.id) >= 0;
      return '<div class="q-row">' +
        '<button class="sheet-item pk-row q-go" data-id="' + esc(it.id) + '">' +
        '<span class="si-ico">' + iconFor(it.type) + '</span>' +
        '<span class="pk-body"><span class="pk-title">' + esc(it.title) + '</span>' +
        '<span class="si-sub">' + fmtDate(it.updatedAt) + ' · ' + esc(typeName(it.type)) + (it.pos ? ' · ' + (it.pos + 1) + '번째 문장' : '') + '</span></span>' +
        '<span class="pk-go">' + (cur ? '읽는 중' : '▶') + '</span></button>' +
        '<button class="q-del pk-add" data-add="' + esc(it.id) + '" title="대기열에 추가">' + (inQ ? '✓' : '＋') + '</button></div>';
    }).join('');
    openSheet('<h3>보관함</h3><p class="hint">고르면 바로 읽어요. ＋는 대기열에 추가해요.</p>' +
      (items.length ? '<div class="sheet-list pk-list">' + rows + '</div>' : '<p class="hint" style="margin-top:10px">보관함이 비어 있어요. 가져오기에서 문서를 넣어 보세요.</p>') +
      '<div class="row gap" style="margin-top:12px"><button class="btn ghost grow" id="pkImport">＋ 파일 가져오기</button><button class="btn ghost grow" id="pkClose">닫기</button></div>');
    $('pkClose').addEventListener('click', closeSheet);
    $('pkImport').addEventListener('click', () => { closeSheet(); switchView('import'); });
    qsa('#sheetBody .pk-row').forEach((b) => b.addEventListener('click', () => {
      const it = items.find((x) => x.id === b.dataset.id);
      if (!it) return;
      closeSheet();
      openFromItem(it, { autoplay: true });
    }));
    qsa('#sheetBody .pk-add').forEach((b) => b.addEventListener('click', async (e) => {
      e.stopPropagation();
      await queueAdd(b.dataset.add);
      b.textContent = '✓';
    }));
  }

  /* ───────────── reader toolbar ───────────── */
  function updateChapterNav() {
    const chs = R.doc && R.doc.chapters ? R.doc.chapters : [];
    const prev = $('btnPrevChapter'), next = $('btnNextChapter'), label = $('chapterLabel');
    if (!chs.length) { prev.hidden = true; next.hidden = true; label.textContent = ''; return; }
    const pi = R.segs[R.idx] ? R.segs[R.idx].pi : 0;
    let cur = 0;
    chs.forEach((c, i) => { if (c.para <= pi) cur = i; });
    const c = chs[cur];
    label.textContent = c.title ? (c.title.length > 22 ? c.title.slice(0, 22) + '…' : c.title) : '';
    prev.hidden = cur === 0;
    next.hidden = cur >= chs.length - 1;
  }
  function jumpChapter(delta) {
    const chs = R.doc && R.doc.chapters ? R.doc.chapters : [];
    if (!chs.length) return;
    const pi = R.segs[R.idx] ? R.segs[R.idx].pi : 0;
    let cur = 0;
    chs.forEach((c, i) => { if (c.para <= pi) cur = i; });
    const t = clamp(cur + delta, 0, chs.length - 1);
    const para = chs[t].para;
    const si0 = R.segs.findIndex((s) => s.pi === para);
    const si = si0 >= 0 ? si0 : R.segs.findIndex((s) => s.pi >= para);
    if (si >= 0) speakAt(si);
    else toast('이동할 문장을 찾지 못했어요');
    updateChapterNav();
  }

  /* ───────────── input → read ───────────── */
  function startReadFromInput() {
    const text = $('textInput').value.trim();
    if (!text) { toast('읽을 글을 먼저 입력해 주세요'); return; }
    const first = text.split('\n')[0].slice(0, 40);
    openDoc({ title: first || '내 글', type: 'text', source: '', paras: textToParas(text) }, { autoplay: true });
  }

  /* ───────────── 서버 TTS (MP3) ───────────── */
  async function fetchWithTimeout(url, opts, ms) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms || 45000);
    try { return await fetch(url, Object.assign({}, opts, { signal: ctl.signal })); }
    finally { clearTimeout(t); }
  }
  async function serverTts(text, onTry, modelOverride, voiceOverride) {
    const base = S.tts.base;
    const model = modelOverride || S.tts.model;
    const voice = voiceOverride || S.tts.voice;
    const payload = { model: model, input: text, voice: voice };
    if (!/gemini/i.test(model)) payload.response_format = 'mp3';
    const headers = {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + S.tts.key,
      'X-Upstream-Authorization': 'Bearer ' + S.tts.key
    };
    const attempts = [{ name: 'direct', url: base }];
    (S.tts.relays || []).forEach((tpl, i) => {
      if (!tpl) return;
      attempts.push({ name: 'relay' + (i + 1), url: tpl.replace(/\{url\}|\{enc\}/g, encodeURIComponent(base)) });
    });
    let lastErr = null;
    for (const a of attempts) {
      if (onTry) onTry(a.name);
      try {
        const r = await fetchWithTimeout(a.url, { method: 'POST', headers: headers, body: JSON.stringify(payload) }, 60000);
        if (!r.ok) { lastErr = new Error(a.name + ' HTTP ' + r.status); continue; }
        const ct = (r.headers.get('content-type') || '').toLowerCase();
        if (ct.indexOf('json') >= 0 || ct.indexOf('html') >= 0 || ct.indexOf('text/') === 0) {
          lastErr = new Error(a.name + ' 응답 형식 오류');
          continue;
        }
        const blob = await r.blob();
        if (blob.size < 512) { lastErr = new Error(a.name + ' 빈 응답'); continue; }
        return blob;
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr || new Error('음성 생성 실패');
  }
  function chunkForTts(text, max) {
    max = max || 1800;
    const sents = splitSentences(text, 300);
    const chunks = [];
    let cur = '';
    sents.forEach((s) => {
      if ((cur + ' ' + s).length > max && cur) { chunks.push(cur.trim()); cur = s; }
      else cur += (cur ? ' ' : '') + s;
    });
    if (cur.trim()) chunks.push(cur.trim());
    return chunks.filter(Boolean);
  }
  function mergeBuffers(buffers) {
    const total = buffers.reduce((a, b) => a + b.byteLength, 0);
    const out = new Uint8Array(total);
    let off = 0;
    buffers.forEach((b) => { out.set(new Uint8Array(b), off); off += b.byteLength; });
    return out;
  }
  function writeString(view, off, str) {
    for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
  }
  function encodeWav(channelData, sampleRate) {
    const data = channelData;
    const len = data.length;
    const buffer = new ArrayBuffer(44 + len * 2);
    const view = new DataView(buffer);
    writeString(view, 0, 'RIFF');
    view.setUint32(4, 36 + len * 2, true);
    writeString(view, 8, 'WAVE');
    writeString(view, 12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeString(view, 36, 'data');
    view.setUint32(40, len * 2, true);
    let o = 44;
    for (let i = 0; i < len; i++, o += 2) {
      const s = clamp(data[i], -1, 1);
      view.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return new Blob([view], { type: 'audio/wav' });
  }
  async function decodeToMono(arrayBuffer) {
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC();
    const ab = await ctx.decodeAudioData(arrayBuffer.slice(0));
    let mono;
    if (ab.numberOfChannels === 1) mono = ab.getChannelData(0).slice(0);
    else {
      const l = ab.getChannelData(0), r = ab.getChannelData(1);
      mono = new Float32Array(l.length);
      for (let i = 0; i < l.length; i++) mono[i] = (l[i] + r[i]) / 2;
    }
    const sr = ab.sampleRate;
    try { ctx.close(); } catch (e) {}
    return { data: mono, sampleRate: sr };
  }

  let lastExportScope = 'all';
  function exportAudio(format, scope) {
    if (!R.doc) { toast('읽을 글을 먼저 열어 주세요'); return; }
    lastExportScope = scope || 'all';
    const allText = R.doc.paras.map((p) => p.text).join('\n');
    let text = allText;
    if (scope === 'sentence') {
      const s = R.segs[R.idx];
      text = s ? s.text : allText;
    }
    const chunks = chunkForTts(text);
    if (!chunks.length) { toast('내보낼 글이 없어요'); return; }
    const chars = text.length;
    openSheet('<h3>' + (format === 'wav' ? 'WAV' : 'MP3') + '로 저장</h3>' +
      '<p class="hint">' + nf(chars) + '자 · 서버 요청 ' + chunks.length + '회 · 음성 ' + esc(S.tts.model) + ' / ' + esc(S.tts.voice) + '</p>' +
      (chars > 2000 ? '<div class="note" style="margin-top:10px">분량이 많아 서버 음성 사용량(비용)이 제법 들어요. 짧게 시험해 보고 진행해도 돼요.</div>' : '') +
      '<p class="hint" style="margin-top:10px">글이 중계 서버를 거쳐 음성으로 만들어져요. 만드는 동안 화면을 유지해 주세요.</p>' +
      '<div class="row gap" style="margin-top:14px"><button class="btn primary grow" id="exStart">만들기</button><button class="btn ghost grow" id="exCancel0">취소</button></div>');
    $('exCancel0').addEventListener('click', closeSheet);
    $('exStart').addEventListener('click', () => runExport(format, chunks));
  }

  async function runExport(format, chunks) {
    openSheet('<h3>' + (format === 'wav' ? 'WAV' : 'MP3') + '로 저장</h3>' +
      '<div class="progress-box" style="margin-top:10px"><div class="bar"><i id="exBar"></i></div><span id="exStat">시작하는 중…</span></div>' +
      '<div class="row gap" style="margin-top:14px"><button class="btn ghost grow" id="exCancel">취소</button></div>');
    const bar = $('exBar'), stat = $('exStat'), cancel = $('exCancel');
    let cancelled = false;
    cancel.addEventListener('click', () => { cancelled = true; stat.textContent = '취소하는 중…'; });
    const blobs = [];
    let srcType = '';
    const t0 = Date.now();
    try {
      for (let i = 0; i < chunks.length; i++) {
        if (cancelled) throw new Error('cancelled');
        stat.textContent = '음성 만드는 중… ' + (i + 1) + ' / ' + chunks.length + ' (경로: ' + (window.__lastTtsRoute || '—') + ')';
        bar.style.width = Math.round((i / chunks.length) * 100) + '%';
        const blob = await serverTts(chunks[i], (route) => { window.__lastTtsRoute = route; });
        if (!srcType) srcType = (blob.type || '').toLowerCase();
        blobs.push(await blob.arrayBuffer());
        bar.style.width = Math.round(((i + 1) / chunks.length) * 100) + '%';
      }
      const merged = mergeBuffers(blobs);
      const stem = (R.doc.title || 'saytext').replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').slice(0, 36).replace(/[.\s]+$/, '').trim() || 'saytext';
      const needWav = format === 'wav' || srcType.indexOf('wav') >= 0;
      let outBlob, ext;
      if (needWav) {
        stat.textContent = 'WAV로 변환 중…';
        const parts = [];
        let sr = 0;
        for (const buf of blobs) {
          const d = await decodeToMono(buf);
          sr = sr || d.sampleRate;
          parts.push(d.data);
        }
        const total = parts.reduce((a, b) => a + b.length, 0);
        const all = new Float32Array(total);
        let off = 0;
        parts.forEach((p) => { all.set(p, off); off += p.length; });
        outBlob = encodeWav(all, sr || 24000);
        ext = 'wav';
      } else {
        outBlob = new Blob([merged], { type: 'audio/mpeg' });
        ext = 'mp3';
      }
      const url = URL.createObjectURL(outBlob);
      const secs = Math.round((Date.now() - t0) / 1000);
      openSheet(doneSheetHtml(url, stem + '.' + ext, outBlob.size, secs, chunks.length));
      $('exClose').addEventListener('click', closeSheet);
    } catch (e) {
      const msg = e && e.message === 'cancelled'
        ? '취소했어요.'
        : '음성 만들기에 실패했어요. 설정의 고급 설정에서 API 주소·키·중계를 확인해 주세요. (' + (e && e.message ? e.message : '오류') + ')';
      openSheet('<h3>음성 저장</h3><div class="note warn">' + esc(msg) + '</div><div class="row gap" style="margin-top:12px"><button class="btn grow" id="exRetry">다시 시도</button><button class="btn ghost grow" id="exClose">닫기</button></div>');
      const rt = $('exRetry');
      if (rt) rt.addEventListener('click', () => { closeSheet(); exportAudio(format, lastExportScope); });
      const cl = $('exClose');
      if (cl) cl.addEventListener('click', closeSheet);
    }
  }
  /* ── 무료 AI(온디바이스)로 WAV 저장 ── */
  function exportOndWav(scope) {
    if (!R.doc) { toast('읽을 글을 먼저 열어 주세요'); return; }
    const segs = scope === 'sentence' ? [R.segs[R.idx]].filter(Boolean) : R.segs.slice();
    if (!segs.length) { toast('저장할 문장이 없어요'); return; }
    const chars = segs.reduce((a, s) => a + s.text.length, 0);
    openSheet('<h3>무료 AI로 WAV 저장</h3>' +
      '<p class="hint">' + nf(chars) + '자 · ' + segs.length + '문장 · ' + esc(ST_STYLE_NAME[S.ondVoice] || S.ondVoice) + ' · ' + (Number(S.ondSteps) === 4 ? '빠름(4단계)' : '표준(8단계)') + '</p>' +
      '<div class="note" style="margin-top:10px">이 기기에서 계산해요. 크레딧은 들지 않고, 398MB 모델을 받아 두지 않았으면 먼저 받아요.</div>' +
      (segs.length > 30 ? '<p class="hint" style="margin-top:8px">문장이 많으면 만드는 데 시간이 꽤 걸려요. 화면을 켜 두세요.</p>' : '') +
      '<div class="row gap" style="margin-top:14px"><button class="btn primary grow" id="ondExGo">만들기</button><button class="btn ghost grow" id="ondExNo">취소</button></div>');
    $('ondExNo').addEventListener('click', closeSheet);
    $('ondExGo').addEventListener('click', () => runOndExport(segs));
  }
  async function runOndExport(segs) {
    openSheet('<h3>무료 AI로 WAV 저장</h3><div class="progress-box" style="margin-top:10px"><div class="bar"><i id="ondExBar"></i></div><span id="ondExStat">준비 중…</span></div><div class="row gap" style="margin-top:14px"><button class="btn ghost grow" id="ondExCancel">취소</button></div>');
    const bar = $('ondExBar'), stat = $('ondExStat');
    let cancelled = false;
    $('ondExCancel').addEventListener('click', () => { cancelled = true; stat.textContent = '취소하는 중…'; });
    try {
      if (!OND.ready) { stat.textContent = '모델 준비 중…'; await ondPrepare(true); }
      const parts = [];
      let sr = 44100;
      for (let i = 0; i < segs.length; i++) {
        if (cancelled) throw new Error('cancelled');
        stat.textContent = (i + 1) + ' / ' + segs.length + ' 문장 만드는 중…';
        bar.style.width = Math.round((i / segs.length) * 100) + '%';
        const res = await ondCall('speak', { text: segs[i].text, lang: segs[i].lang, voice: S.ondVoice, steps: Number(S.ondSteps) || 4 });
        sr = res.sr || sr;
        parts.push(new Float32Array(res.pcm));
        bar.style.width = Math.round(((i + 1) / segs.length) * 100) + '%';
      }
      if (!parts.length) throw new Error('내보낼 문장이 없어요');
      const gap = Math.floor(0.22 * sr);
      const total = parts.reduce((a, p) => a + p.length, 0) + gap * (parts.length - 1);
      const all = new Float32Array(total);
      let off = 0;
      parts.forEach((p, i) => { all.set(p, off); off += p.length; if (i < parts.length - 1) off += gap; });
      const blob = pcmWav(all, sr);
      const stem = (R.doc.title || 'saytext').replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').slice(0, 36).trim() || 'saytext';
      const url = URL.createObjectURL(blob);
      openSheet('<h3>완성됐어요</h3><p class="hint">' + esc(stem) + '.wav · ' + (blob.size / 1048576).toFixed(1) + 'MB · ' + Math.round(all.length / sr) + '초</p>' +
        '<audio class="audio-preview" controls src="' + url + '"></audio>' +
        '<div class="row gap" style="margin-top:12px"><a class="btn primary grow" id="ondExDl" href="' + url + '" download="' + esc(stem) + '.wav">파일로 저장</a><button class="btn ghost" id="ondExDone">닫기</button></div>');
      $('ondExDone').addEventListener('click', closeSheet);
    } catch (e) {
      const msg = e && e.message === 'cancelled' ? '취소했어요.' : 'WAV를 만들지 못했어요: ' + ((e && e.message) || '오류');
      openSheet('<h3>무료 AI로 WAV 저장</h3><div class="note warn">' + esc(msg) + '</div><div class="row gap" style="margin-top:12px"><button class="btn ghost grow" id="ondExClose">닫기</button></div>');
      $('ondExClose').addEventListener('click', closeSheet);
    }
  }

  function exportSheetHtml(format, chars, chunks) {    return '<h3>' + (format === 'wav' ? 'WAV' : 'MP3') + '로 저장</h3>' +
      '<p class="hint">' + nf(chars) + '자 · 요청 ' + chunks + '회</p>';
  }
  function doneSheetHtml(url, filename, size, secs, chunks) {
    return '<h3>완성됐어요</h3>' +
      '<p class="hint">' + esc(filename) + ' · ' + (size / 1024 < 1024 ? Math.round(size / 1024) + 'KB' : (size / 1048576).toFixed(1) + 'MB') + ' · ' + secs + '초 걸림 · ' + chunks + '회 요청</p>' +
      '<audio class="audio-preview" controls src="' + url + '"></audio>' +
      '<div class="row gap" style="margin-top:12px"><a class="btn primary grow" id="exDl" href="' + url + '" download="' + esc(filename) + '">파일로 저장</a><button class="btn ghost" id="exClose">닫기</button></div>' +
      '<p class="hint" style="margin-top:10px">안 되면 아래 버튼을 길게 눌러 "링크 저장"을 해 보세요.</p>';
  }

  /* ───────────── sheet ───────────── */
  /* 시트를 배경 탭·Esc로 닫아도 시트를 기다리던 코드가 멈추지 않게 알려 준다. */
  let sheetDismiss = null;
  function openSheet(html, onDismiss) {
    if (sheetDismiss) { const prev = sheetDismiss; sheetDismiss = null; try { prev(); } catch (e) {} }
    sheetDismiss = onDismiss || null;
    $('sheetBody').innerHTML = html;
    $('sheetWrap').hidden = false;
    document.body.classList.add('sheet-open');
    const sh = $('sheet');
    if (sh) sh.scrollTop = 0;
  }
  function closeSheet() {
    const dismiss = sheetDismiss;
    sheetDismiss = null;
    $('sheetWrap').hidden = true;
    $('sheetBody').innerHTML = '';
    document.body.classList.remove('sheet-open');
    if (dismiss) { try { dismiss(); } catch (e) {} }
  }

  /* ───────────── 문서 가져오기 ───────────── */
  function loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = () => res(true);
      s.onerror = () => rej(new Error('불러오기 실패: ' + src));
      document.head.appendChild(s);
    });
  }
  let pdfjsLib = null;
  async function loadPdfJs() {
    if (pdfjsLib) return pdfjsLib;
    const mod = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4/build/pdf.min.mjs');
    mod.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4/build/pdf.worker.min.mjs';
    pdfjsLib = mod;
    return mod;
  }
  let jszipPromise = null;
  function loadJSZip() {
    if (window.JSZip) return Promise.resolve(window.JSZip);
    if (!jszipPromise) jszipPromise = loadScript('https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js').then(() => window.JSZip);
    return jszipPromise;
  }
  let mammothPromise = null;
  function loadMammoth() {
    if (window.mammoth) return Promise.resolve(window.mammoth);
    if (!mammothPromise) mammothPromise = loadScript('https://cdn.jsdelivr.net/npm/mammoth@1.8.0/mammoth.browser.min.js').then(() => window.mammoth);
    return mammothPromise;
  }

  function progressUI(kind, on, text, pct) {
    if (kind === 'doc') {
      if (!on && importBatch) return; // 여러 파일 처리 중에는 진행 표시를 유지
      $('docProgress').hidden = !on;
      if (text) $('docProgressText').textContent = (importBatch && on ? '[' + (importBatch.idx + 1) + '/' + importBatch.total + '] ' : '') + text;
      const bar = qs('#docProgress .bar i');
      if (bar && typeof pct === 'number') bar.style.width = pct + '%';
    } else if (kind === 'ocr') {
      $('ocrProgress').hidden = !on;
      if (text) $('ocrProgressText').textContent = text;
      const bar = qs('#ocrProgress .bar i');
      if (bar && typeof pct === 'number') bar.style.width = pct + '%';
    } else if (kind === 'url') {
      $('urlProgress').hidden = !on;
      if (text) $('urlProgressText').textContent = text;
    }
  }

  let importBatch = null; // { total, idx, docs }

  async function finishImport(docObj) {
    const doc = Object.assign({
      id: 'doc-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      title: '제목 없음', type: 'doc', source: '', paras: [], chapters: [], createdAt: Date.now(), fav: false
    }, docObj);
    if (importBatch) {
      importBatch.docs.push(doc);
      return doc;
    }
    openDoc(doc, { autoplay: false });
    await saveToLibrary(true);
    return doc;
  }

  async function importFiles(files) {
    const arr = Array.prototype.slice.call(files || []).filter(Boolean);
    if (!arr.length) return;
    if (arr.length === 1) { importBatch = null; await importFile(arr[0]); return; }
    importBatch = { total: arr.length, idx: 0, docs: [] };
    const failed = [];
    for (let i = 0; i < arr.length; i++) {
      importBatch.idx = i;
      progressUI('doc', true, arr[i].name + ' 불러오는 중…', Math.round((i / arr.length) * 100));
      const before = importBatch.docs.length;
      try { await importFile(arr[i]); } catch (e) {}
      if (importBatch.docs.length === before) failed.push(arr[i].name || '?');
    }
    progressUI('doc', true, '보관함에 저장하는 중…', 97);
    const docs = importBatch.docs.slice();
    importBatch = null;
    const saved = [];
    for (const d of docs) {
      try { saved.push(await saveDocToLibrary(d)); } catch (e) {}
    }
    progressUI('doc', false);
    const bar = qs('#docProgress .bar i');
    if (bar) bar.style.width = '0';
    if (!saved.length) {
      toast('가져오지 못했어요' + (failed.length ? ' (' + failed.join(', ') + ')' : ''), 4000);
      return;
    }
    openDoc(saved[0], { autoplay: false });
    refreshRecent();
    toast(saved.length + '개 파일 보관함에 저장 · 첫 파일을 열었어요' + (failed.length ? ' (실패 ' + failed.length + '개)' : ''), 3200);
  }

  async function importFile(file) {
    const name = file.name || '문서';
    const ext = (name.split('.').pop() || '').toLowerCase();
    try {
      if (ext === 'pdf') return await importPdf(file);
      if (ext === 'docx') return await importDocx(file);
      if (ext === 'epub') return await importEpub(file);
      return await importPlain(file);
    } catch (e) {
      progressUI('doc', false);
      toast('가져오지 못했어요: ' + (e && e.message ? e.message : '오류'), 4000);
    }
  }

  async function importPdf(file) {
    progressUI('doc', true, 'PDF 불러오는 중…', 3);
    const pdfjs = await loadPdfJs();
    const buf = await file.arrayBuffer();
    const pdf = await pdfjs.getDocument({ data: buf }).promise;
    try {
      const paras = [];
      const chapters = [];
      let scanned = 0;
      for (let p = 1; p <= pdf.numPages; p++) {
        progressUI('doc', true, 'PDF ' + p + ' / ' + pdf.numPages + '쪽 읽는 중…', Math.round((p / pdf.numPages) * 100));
        const page = await pdf.getPage(p);
        const tc = await page.getTextContent();
        let text = '';
        let lastY = null;
        tc.items.forEach((it) => {
          if (typeof it.str !== 'string') return;
          const y = it.transform ? Math.round(it.transform[5]) : null;
          if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) text += '\n';
          text += it.str;
          if (it.hasEOL) text += '\n';
          lastY = y;
        });
        if (text.replace(/\s/g, '').length < 30) {
          progressUI('doc', true, 'PDF ' + p + '쪽은 글자가 없어 사진 인식(OCR) 중…', Math.round((p / pdf.numPages) * 100));
          try {
            text = await ocrPdfPage(page);
            scanned++;
          } catch (e) { text = ''; }
        }
        chapters.push({ title: p + '쪽', para: paras.length });
        textToParas(text).forEach((t) => paras.push(t));
      }
      progressUI('doc', false);
      if (!paras.length) { toast('PDF에서 글자를 찾지 못했어요'); return; }
      if (scanned) {
        $('docScanNote').hidden = false;
        $('docScanNote').textContent = scanned + '쪽은 글자가 없는 사진이라 OCR로 읽었어요. 오타가 있을 수 있어요.';
      } else {
        $('docScanNote').hidden = true;
      }
      const pdfName = (file && file.name) || 'PDF 문서';
      const pdfDoc = await finishImport({ title: pdfName.replace(/\.pdf$/i, ''), type: 'doc', source: pdfName, paras: paras, chapters: chapters });
      if (!importBatch) toast(pdf.numPages + '쪽 · ' + nf(paras.length) + '문단 준비됐어요');
      return pdfDoc;
    } finally {
      /* 큰 PDF를 여러 개 열어도 메모리가 쌓이지 않게 문서를 정리한다 */
      try { await pdf.destroy(); } catch (e) {}
    }
  }

  async function ocrPdfPage(page) {
    const scale = 2;
    const viewport = page.getViewport({ scale: scale });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext('2d');
    await page.render({ canvasContext: ctx, viewport: viewport }).promise;
    const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.85));
    const worker = await getOcrWorker();
    const { data } = await worker.recognize(blob);
    return data.text || '';
  }

  async function importDocx(file) {
    progressUI('doc', true, 'Word 문서 읽는 중…', 20);
    const mammoth = await loadMammoth();
    const arrayBuffer = await file.arrayBuffer();
    const result = await mammoth.extractRawText({ arrayBuffer: arrayBuffer });
    progressUI('doc', true, '문단 정리 중…', 85);
    const paras = textToParas(result.value || '');
    progressUI('doc', false);
    if (!paras.length) { toast('문서에서 글자를 찾지 못했어요'); return; }
    const docxDoc = await finishImport({ title: (file.name || 'Word 문서').replace(/\.docx$/i, ''), type: 'doc', source: file.name, paras: paras });
    if (!importBatch) toast(nf(paras.length) + '문단 준비됐어요');
    return docxDoc;
  }

  async function importPlain(file) {
    let text = '';
    try { text = decodeTextBuffer(await file.arrayBuffer()); }
    catch (e) { text = await file.text(); }
    text = String(text || '').replace(/^\uFEFF/, '');
    if (/\.(md|markdown)$/i.test(file.name || '')) text = stripMd(text);
    const paras = textToParas(text);
    if (!paras.length) { toast('빈 파일이에요'); return; }
    return await finishImport({ title: (file.name || '메모').replace(/\.[^.]+$/, ''), type: 'doc', source: file.name, paras: paras });
  }
  /* UTF-8이 아닌 예전 한국어 TXT(EUC-KR/CP949)도 깨지지 않게 읽는다. */
  function decodeTextBuffer(buf) {
    const bytes = new Uint8Array(buf);
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (e) {
      try { return new TextDecoder('euc-kr').decode(bytes); } catch (e2) { return new TextDecoder('utf-8').decode(bytes); }
    }
  }
  function stripMd(t) {
    let x = String(t || '');
    x = x.replace(/!\[[^\]]*\]\([^)]*\)/g, '');
    x = x.replace(/\[([^\[\]]*)\]\([^)]*\)/g, '$1');
    x = x.replace(/^\s{0,3}#{1,6}\s*/gm, '');
    x = x.replace(/^\s*[-*+]\s+/gm, '');
    x = x.replace(/\*\*([^*]+)\*\*/g, '$1');
    x = x.replace(/`{1,3}([^`]*)`{1,3}/g, '$1');
    x = x.replace(/^\s*>\s?/gm, '');
    x = x.replace(/^\s*\|.*\|\s*$/gm, '');
    return x;
  }

  async function importEpub(file) {
    progressUI('doc', true, 'EPUB 여는 중…', 8);
    const JSZip = await loadJSZip();
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const containerFile = zip.file('META-INF/container.xml');
    if (!containerFile) throw new Error('EPUB 구조를 찾지 못했어요');
    const container = new DOMParser().parseFromString(await containerFile.async('text'), 'text/xml');
    const rootPath = container.querySelector('rootfile') && container.querySelector('rootfile').getAttribute('full-path');
    if (!rootPath) throw new Error('OPF 경로를 찾지 못했어요');
    const rootDir = rootPath.indexOf('/') >= 0 ? rootPath.slice(0, rootPath.lastIndexOf('/') + 1) : '';
    const opfFile = zip.file(rootPath);
    if (!opfFile) throw new Error('EPUB 본문 목록(OPF)을 찾지 못했어요');
    const opf = new DOMParser().parseFromString(await opfFile.async('text'), 'text/xml');
    const manifest = {};
    qsa('manifest > item', opf).forEach((it) => { manifest[it.getAttribute('id')] = it.getAttribute('href'); });
    const spine = qsa('spine > itemref', opf).map((ir) => manifest[ir.getAttribute('idref')]).filter(Boolean);
    if (!spine.length) throw new Error('목차를 찾지 못했어요');
    const paras = [], chapters = [];
    let n = 0;
    for (const href of spine) {
      n++;
      progressUI('doc', true, 'EPUB 장 ' + n + ' / ' + spine.length + ' 읽는 중…', Math.round((n / spine.length) * 100));
      const clean = String(href || '').split('#')[0];
      let path = rootDir + clean;
      try { path = rootDir + decodeURIComponent(clean); } catch (e) {}
      const f = zip.file(path) || zip.file(clean);
      if (!f) continue;
      const html = await f.async('text');
      const dom = new DOMParser().parseFromString(html, 'text/html');
      qsa('script,style,nav', dom).forEach((x) => x.remove());
      const titleEl = dom.querySelector('h1,h2,title');
      const title = titleEl ? (titleEl.textContent || '').trim().replace(/\s+/g, ' ') : '장 ' + n;
      const chapStart = paras.length;
      let blocks = qsa('p,h1,h2,h3,h4,li,blockquote,div', dom);
      blocks = blocks.filter((b) => {
        if (['P', 'LI', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4'].indexOf(b.tagName) < 0) return false;
        if (b.querySelector('p,li,h1,h2,h3,blockquote')) return false;
        return (b.textContent || '').trim().length > 1;
      });
      const firstText = blocks.length ? (blocks[0].textContent || '').replace(/\s+/g, ' ').trim().slice(0, 90) : '';
      if (title && firstText !== title.slice(0, 90)) paras.push({ text: title.slice(0, 90), isHeading: true });
      if (!blocks.length) {
        textToParas(dom.body ? dom.body.textContent : '').forEach((t) => paras.push(t));
      } else {
        blocks.forEach((b) => {
          const t = (b.textContent || '').replace(/\s+/g, ' ').trim();
          if (t) paras.push({ text: t, isHeading: ['H1', 'H2', 'H3'].indexOf(b.tagName) >= 0 });
        });
      }
      chapters.push({ title: title.slice(0, 70) || '장 ' + n, para: chapStart });
    }
    progressUI('doc', false);
    if (!paras.length) { toast('EPUB에서 글자를 찾지 못했어요'); return; }
    const epubDoc = await finishImport({ title: file.name.replace(/\.epub$/i, ''), type: 'doc', source: file.name, paras: paras, chapters: chapters });
    if (!importBatch) toast(chapters.length + '장 · ' + nf(paras.length) + '문단 준비됐어요');
    return epubDoc;
  }

  /* ───────────── OCR ───────────── */
  let ocrWorker = null;
  let ocrWorkerLang = '';
  async function getOcrWorker(onProgress) {
    if (ocrWorker && ocrWorkerLang === 'kor+eng') return ocrWorker;
    if (!window.Tesseract) {
      if (onProgress) onProgress('글자 인식 엔진 불러오는 중…');
      await loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js');
    }
    if (onProgress) onProgress('한국어·영어 인식 데이터 준비 중… (처음 한 번만)');
    ocrWorker = await window.Tesseract.createWorker('kor+eng', 1, {
      logger: (m) => {
        if (m && m.status === 'recognizing text' && ocrWorker.__cb) ocrWorker.__cb(m.progress);
      }
    });
    ocrWorkerLang = 'kor+eng';
    return ocrWorker;
  }
  const ocrPages = [];
  function updateOcrCount() {
    const el = $('ocrCount');
    if (el) el.textContent = ocrPages.length ? ocrPages.length + '장' : '';
  }
  function loadImageEl(src) {
    return new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = rej;
      im.src = src;
    });
  }
  async function ocrBlobFor(pg) {
    if (!pg.rot) return pg.file;
    const im = await loadImageEl(pg.url);
    const rad = (pg.rot * Math.PI) / 180;
    const swap = pg.rot % 180 === 90;
    const cv = document.createElement('canvas');
    cv.width = swap ? im.naturalHeight : im.naturalWidth;
    cv.height = swap ? im.naturalWidth : im.naturalHeight;
    const ctx = cv.getContext('2d');
    ctx.translate(cv.width / 2, cv.height / 2);
    ctx.rotate(rad);
    ctx.drawImage(im, -im.naturalWidth / 2, -im.naturalHeight / 2);
    return await new Promise((res) => cv.toBlob((b) => res(b || pg.file), 'image/jpeg', 0.92));
  }
  function renderOcrList() {
    const box = $('ocrList');
    box.innerHTML = '';
    $('ocrActions').hidden = ocrPages.length === 0;
    updateOcrCount();
    ocrPages.forEach((pg, i) => {
      const rot = pg.rot || 0;
      const div = document.createElement('div');
      div.className = 'ocr-item';
      div.innerHTML = '<div class="oi-thumb"><img src="' + pg.url + '" alt="" style="transform:rotate(' + rot + 'deg) scale(' + (rot % 180 === 90 ? 1.32 : 1) + ')"></div>' +
        '<div class="oi-body"><div class="oi-name">' + esc(pg.name) + '</div><div class="oi-status">' + esc(pg.status || '대기') + (rot ? ' · ' + rot + '°' : '') + '</div></div>' +
        '<div class="oi-btns"><button data-a="rot" title="90도 돌리기">⟳</button><button data-a="up" title="위로">↑</button><button data-a="down" title="아래로">↓</button><button data-a="del" title="빼기">✕</button></div>';
      div.querySelector('[data-a="rot"]').addEventListener('click', () => {
        pg.rot = ((pg.rot || 0) + 90) % 360;
        pg.status = '대기';
        pg.text = '';
        renderOcrList();
      });
      div.querySelector('[data-a="up"]').addEventListener('click', () => { if (i > 0) { const t = ocrPages[i - 1]; ocrPages[i - 1] = ocrPages[i]; ocrPages[i] = t; renderOcrList(); } });
      div.querySelector('[data-a="down"]').addEventListener('click', () => { if (i < ocrPages.length - 1) { const t = ocrPages[i + 1]; ocrPages[i + 1] = ocrPages[i]; ocrPages[i] = t; renderOcrList(); } });
      div.querySelector('[data-a="del"]').addEventListener('click', () => { URL.revokeObjectURL(pg.url); ocrPages.splice(i, 1); renderOcrList(); });
      box.appendChild(div);
    });
  }
  function addOcrFiles(files) {
    Array.prototype.slice.call(files).forEach((f) => {
      if (!/^image\//.test(f.type)) return;
      ocrPages.push({ file: f, url: URL.createObjectURL(f), name: f.name || '사진', status: '대기', text: '', rot: 0 });
    });
    renderOcrList();
  }
  async function runOcr() {
    if (!ocrPages.length) return;
    $('btnOcrRun').disabled = true;
    progressUI('ocr', true, '준비 중…', 2);
    try {
      const worker = await getOcrWorker((t) => progressUI('ocr', true, t, 5));
      for (let i = 0; i < ocrPages.length; i++) {
        const pg = ocrPages[i];
        pg.status = '인식 중…';
        renderOcrList();
        worker.__cb = (p) => progressUI('ocr', true, (i + 1) + '/' + ocrPages.length + '번째 사진 인식 중… ' + Math.round((p || 0) * 100) + '%', Math.round(((i + p) / ocrPages.length) * 100));
        const input = await ocrBlobFor(pg);
        const { data } = await worker.recognize(input);
        pg.text = data.text || '';
        pg.status = pg.text.trim() ? '완료 (' + pg.text.trim().length + '자)' : '글자를 못 찾음';
        renderOcrList();
      }
      worker.__cb = null;
      progressUI('ocr', false);
      showOcrResultSheet();
    } catch (e) {
      progressUI('ocr', false);
      toast('인식에 실패했어요: ' + (e && e.message ? e.message : '오류'), 4000);
    } finally {
      $('btnOcrRun').disabled = false;
    }
  }
  function showOcrResultSheet() {
    const joined = ocrPages.map((p, i) => '── ' + (i + 1) + '번째 사진 ──\n' + (p.text || '').trim()).join('\n\n');
    openSheet('<h3>인식된 글자</h3><p class="hint">고쳐서 바로 읽을 수 있어요.</p>' +
      '<textarea id="ocrEdit" class="text-input" rows="12" style="margin-top:8px">' + esc(joined) + '</textarea>' +
      '<div class="row gap" style="margin-top:12px"><button class="btn primary grow" id="ocrRead">이 글 읽기</button>' +
      '<button class="btn" id="ocrSave">보관함 저장</button></div>' +
      '<div class="row gap" style="margin-top:8px"><button class="btn ghost sm grow" id="ocrCopy">복사</button><button class="btn ghost sm grow" id="ocrSheetClose">닫기</button></div>');
    $('ocrRead').addEventListener('click', () => {
      const text = $('ocrEdit').value;
      if (!text.trim()) { toast('글자가 없어요'); return; }
      closeSheet();
      openDoc({ title: '사진 ' + ocrPages.length + '장', type: 'ocr', source: ocrPages.map((p) => p.name).join(', '), paras: textToParas(stripPageMarks(text)) }, { autoplay: true });
      saveToLibrary(true);
    });
    $('ocrSave').addEventListener('click', () => {
      const text = $('ocrEdit').value;
      closeSheet();
      openDoc({ title: '사진 ' + ocrPages.length + '장', type: 'ocr', source: '', paras: textToParas(stripPageMarks(text)) }, {});
      saveToLibrary();
    });
    $('ocrCopy').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText($('ocrEdit').value); toast('복사했어요'); } catch (e) { toast('복사가 안 됐어요'); }
    });
    $('ocrSheetClose').addEventListener('click', closeSheet);
  }
  function stripPageMarks(t) { return String(t).replace(/──\s*\d+번째 사진\s*──/g, '').trim(); }

  /* ───────────── 웹페이지 ───────────── */
  async function importUrl(rawUrl) {
    let url = (rawUrl || '').trim();
    if (!url) { toast('주소를 넣어 주세요'); return; }
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    progressUI('url', true, '본문 추출 중…');
    try {
      let text = '';
      let title = '';
      try {
        const r = await fetchWithTimeout('https://r.jina.ai/' + url, { headers: { 'Accept': 'text/plain' } }, 45000);
        if (r.ok) {
          const raw = await r.text();
          const m = raw.match(/^Title:\s*(.+)$/m);
          title = m ? m[1].trim() : '';
          const body = raw.indexOf('Markdown Content:');
          text = body >= 0 ? raw.slice(body + 17) : raw;
        }
      } catch (e) {}
      if (!text || text.replace(/\s/g, '').length < 80) {
        progressUI('url', true, '다른 방법으로 시도 중…');
        const r2 = await fetchWithTimeout('https://api.allorigins.win/raw?url=' + encodeURIComponent(url), {}, 30000);
        if (!r2.ok) throw new Error('HTTP ' + r2.status);
        const html = await r2.text();
        const doc = new DOMParser().parseFromString(html, 'text/html');
        title = title || (doc.querySelector('title') ? doc.querySelector('title').textContent : '');
        qsa('script,style,nav,header,footer,aside,form,noscript,iframe,svg', doc).forEach((x) => x.remove());
        const main = doc.querySelector('article') || doc.querySelector('main') || doc.body;
        text = qsa('p,h1,h2,h3,li,blockquote', main).map((e) => (e.textContent || '').replace(/\s+/g, ' ').trim()).filter((t) => t.length > 25).join('\n\n');
        if (!text.trim() && main) text = (main.textContent || '').replace(/\s+/g, ' ').trim();
      }
      text = cleanupArticle(text);
      progressUI('url', false);
      if (!text || text.length < 40) { toast('본문을 찾지 못했어요. 다른 주소로 해 보세요.'); return; }
      const paras = textToParas(text);
      openDoc({ title: (title || url).slice(0, 80), type: 'web', source: url, paras: paras }, { autoplay: false });
      await saveToLibrary(true);
      toast(nf(paras.length) + '문단 추출 완료');
    } catch (e) {
      progressUI('url', false);
      toast('가져오지 못했어요: ' + (e && e.message ? e.message : '오류'), 4000);
    }
  }
  function cleanupArticle(md) {
    let t = String(md || '');
    t = t.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ');
    // 위키 각주 [[1]](url) 형태
    t = t.replace(/\[\[[^\]]*\]\]\([^)]*\)/g, ' ');
    // 일반 링크 [글](url) — 중첩 괄호 때문에 두 번 적용
    t = t.replace(/\[([^\[\]]*)\]\([^)]*\)/g, '$1');
    t = t.replace(/\[([^\[\]]*)\]\([^)]*\)/g, '$1');
    t = t.replace(/\[\[?[^\]]*\]\]?/g, ' ');
    t = t.replace(/\]\([^)]*\)/g, ' ');
    // 표·구분선줄 제거
    t = t.split('\n').filter((l) => !/^\s*\|/.test(l)).join('\n');
    t = t.replace(/^\s{0,3}#{1,6}\s*/gm, '');
    t = t.replace(/^\s*[-*+>]\s+/gm, '');
    t = t.replace(/\*\*([^*]+)\*\*/g, '$1');
    t = t.replace(/`{1,3}([^`]*)`{1,3}/g, '$1');
    t = t.replace(/^\s*(Image|이미지)\s*\d+.*$/gim, '');
    t = t.replace(/[ \t]{2,}/g, ' ');
    t = t.replace(/\n{3,}/g, '\n\n');
    return t.trim();
  }

  /* ───────────── STT ───────────── */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null, recOn = false, recStart = 0, recTick = null, recBaseText = '';
  function startRec() {
    if (!SR) { toast('이 브라우저는 음성 인식을 지원하지 않아요 (Chrome 권장)'); return; }
    if (recOn) return;
    try {
      rec = new SR();
      rec.lang = $('recLang').value;
      rec.continuous = true;
      rec.interimResults = true;
      recBaseText = $('recText').value ? $('recText').value.replace(/\s*$/, ' ') : '';
      rec.onstart = () => {
        recOn = true;
        $('recOrb').classList.add('on');
        $('recStatus').textContent = '듣는 중…';
        $('btnRecStart').disabled = true;
        $('btnRecStop').disabled = false;
        recStart = Date.now();
        clearInterval(recTick);
        recTick = setInterval(() => { $('recTimer').textContent = fmtTime((Date.now() - recStart) / 1000); }, 500);
      };
      rec.onresult = (ev) => {
        let interim = '';
        let add = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const res = ev.results[i];
          if (res.isFinal) add += res[0].transcript;
          else interim += res[0].transcript;
        }
        if (add) {
          recBaseText += add + (add.slice(-1) === ' ' ? '' : ' ');
          $('recText').value = recBaseText;
        }
        $('recStatus').textContent = interim ? '듣는 중 · ' + interim.slice(-24) : '듣는 중…';
      };
      rec.onerror = (ev) => {
        const map = { 'not-allowed': '마이크 허용이 필요해요', 'no-speech': '소리가 안 들렸어요', 'network': '인식 서버에 연결하지 못했어요', 'aborted': '' };
        const m = map[ev.error];
        if (m) toast(m);
        if (ev.error === 'not-allowed') stopRec();
      };
      rec.onend = () => {
        if (recOn) {
          // 브라우저가 끊으면 자동 재시작 (계속 듣기)
          try { rec.start(); return; } catch (e) {}
        }
        recOn = false;
        $('recOrb').classList.remove('on');
        $('btnRecStart').disabled = false;
        $('btnRecStop').disabled = true;
        clearInterval(recTick);
        $('recStatus').textContent = '정지됨';
      };
      rec.start();
    } catch (e) {
      toast('녹음을 시작하지 못했어요');
    }
  }
  function stopRec() {
    recOn = false;
    if (rec) { try { rec.stop(); } catch (e) {} }
    $('recOrb').classList.remove('on');
    $('btnRecStart').disabled = false;
    $('btnRecStop').disabled = true;
    clearInterval(recTick);
    $('recStatus').textContent = '정지됨';
  }

  /* ───────────── 읽기 화면 도구 ───────────── */
  function toggleFocus(force) {
    R.focus = typeof force === 'boolean' ? force : !R.focus;
    S.focus = R.focus;
    saveSettings();
    const body = $('readerBody');
    if (body) body.classList.toggle('focus-mode', R.focus);
    const sw = $('setFocus');
    if (sw) sw.checked = R.focus;
  }
  function editCurrentDoc() {
    if (!R.doc) return;
    stopPlayback(false);
    $('textInput').value = R.doc.paras.map((p) => p.text).join('\n');
    $('charCount').textContent = nf($('textInput').value.length) + '자';
    $('langDetect').textContent = langLabel($('textInput').value);
    setMode('edit');
  }
  function applySkipChange() {
    saveSettings();
    if (!R.doc) return;
    const atPi = R.segs[R.idx] ? R.segs[R.idx].pi : 0;
    R.segs = buildSegments(R.doc.paras);
    R.segEls = new Array(R.segs.length);
    R.renderedParas = 0;
    let at = R.segs.findIndex((s) => s.pi === atPi);
    if (at < 0) at = R.segs.findIndex((s) => s.pi >= atPi);
    if (at < 0) at = 0;
    R.idx = R.segs.length ? clamp(at, 0, R.segs.length - 1) : 0;
    renderReaderBody();
    const jb = $('jumpNow');
    if (jb) jb.hidden = true;
    const meta = $('docMeta');
    if (meta) meta.textContent = docMetaLine();
    updateChapterNav();
    updatePlayUI();
    updateReadProgress();
    JUMP.hold = false;
    invalidateScrollBox();
    if (R.playing && !R.paused) { stopPlayback(false); speakAt(R.idx); }
    else warmCurrentVoice();
  }
  function openFilterSheet() {
    const chk = (v) => (v ? ' checked' : '');
    openSheet('<h3>읽기 필터</h3><p class="hint">논문·교재에서 본문만 들려줘요. 바꾸면 지금 글에 바로 적용돼요.</p>' +
      '<label class="switch-row" style="margin-top:10px"><span><b>읽기 필터 사용</b></span><input type="checkbox" id="fltOn" class="switch"' + chk(S.skipJunk) + '></label>' +
      '<div class="skip-opts">' +
      '<label class="switch-row"><span>괄호 안 글자 ( … ) [ … ]</span><input type="checkbox" id="fltParen" class="switch"' + chk(S.skipParens !== false) + '></label>' +
      '<label class="switch-row"><span>인터넷 주소 (http…)</span><input type="checkbox" id="fltUrl" class="switch"' + chk(S.skipUrls !== false) + '></label>' +
      '<label class="switch-row"><span>숫자만 있는 줄·각주</span><input type="checkbox" id="fltNum" class="switch"' + chk(S.skipNumLines !== false) + '></label>' +
      '</div>' +
      '<p class="hint" style="margin-top:8px">건너뛴 부분은 화면에서도 숨기고 읽지 않아요.</p>' +
      '<div class="row gap" style="margin-top:12px"><button class="btn ghost grow" id="fltClose">닫기</button></div>');
    const sync = () => {
      S.skipJunk = $('fltOn').checked;
      S.skipParens = $('fltParen').checked;
      S.skipUrls = $('fltUrl').checked;
      S.skipNumLines = $('fltNum').checked;
      const sw = $('setSkipJunk'); if (sw) sw.checked = S.skipJunk;
      const p1 = $('setSkipParens'); if (p1) p1.checked = S.skipParens;
      const p2 = $('setSkipUrls'); if (p2) p2.checked = S.skipUrls;
      const p3 = $('setSkipNums'); if (p3) p3.checked = S.skipNumLines;
      applySkipChange();
    };
    ['fltOn', 'fltParen', 'fltUrl', 'fltNum'].forEach((id) => { const el = $(id); if (el) el.addEventListener('change', sync); });
    $('fltClose').addEventListener('click', closeSheet);
  }
  function openRenameSheet() {
    if (!R.doc) return;
    openSheet('<h3>제목 바꾸기</h3><input id="tTitle" class="text-input single" style="margin-top:8px" value="' + esc(R.doc.title) + '">' +
      '<div class="row gap" style="margin-top:10px"><button class="btn primary grow" id="tOk">저장</button><button class="btn ghost grow" id="tNo">취소</button></div>');
    $('tTitle').focus();
    $('tOk').addEventListener('click', async () => {
      R.doc.title = $('tTitle').value.trim() || R.doc.title;
      $('docTitle').textContent = R.doc.title;
      updatePlayUI();
      await saveToLibrary(true);
      closeSheet();
    });
    $('tNo').addEventListener('click', closeSheet);
  }
  function openMoreSheet() {
    const item = (act, ico, label, state, cls) => '<button class="sheet-item' + (cls ? ' ' + cls : '') + '" data-act="' + act + '">' +
      '<span class="si-ico">' + ico + '</span><span>' + label + '</span>' +
      (state != null ? '<span class="si-state">' + state + '</span>' : '') + '</button>';
    openSheet('<h3>더보기</h3><div class="sheet-list">' +
      item('filter', '⧗', '읽기 필터', S.skipJunk ? '켜짐' : '꺼짐') +
      item('focus', '◎', '포커스 뷰', R.focus ? '켜짐' : '꺼짐') +
      item('edit', '✎', '글로 고쳐 쓰기', null) +
      '<hr>' +
      item('queue', '☰', '대기열', Q.ids.length + '개') +
      item('qadd', '＋', '이 글을 대기열에 추가', null) +
      '<hr>' +
      item('ondwav', '🎁', '이 글 WAV로 저장', '무료') +
      item('ondsent', '🔉', '지금 문장만 저장', '무료') +
      item('mp3', '🎧', '서버 음성 MP3로 저장', '고급') +
      '<hr>' +
      item('rename', '✏', '제목 바꾸기', null) +
      item('copy', '⧉', '글 전체 복사', null) +
      item('txt', '⬇', 'TXT 파일로 저장', null) +
      item('save', '☆', '보관함에 저장', null) +
      '<hr>' +
      item('sleep', '⏱', '취침 타이머', null) +
      item('close', '✕', '읽기 닫기', null, 'danger') +
      '</div>');
    qsa('#sheetBody .sheet-item').forEach((b) => b.addEventListener('click', async () => {
      const act = b.dataset.act;
      if (act === 'rename') { openRenameSheet(); return; }
      closeSheet();
      if (act === 'filter') openFilterSheet();
      else if (act === 'focus') { toggleFocus(); toast(R.focus ? '포커스 뷰 켜짐' : '포커스 뷰 꺼짐'); }
      else if (act === 'edit') editCurrentDoc();
      else if (act === 'queue') openQueueSheet();
      else if (act === 'qadd') queueAddCurrent();
      else if (act === 'ondwav') exportOndWav('all');
      else if (act === 'ondsent') exportOndWav('sentence');
      else if (act === 'mp3') exportAudio('mp3', 'all');
      else if (act === 'copy') { try { await navigator.clipboard.writeText(R.doc.paras.map((p) => p.text).join('\n')); toast('복사했어요'); } catch (e) { toast('복사 실패'); } }
      else if (act === 'txt') downloadText(R.doc.paras.map((p) => p.text).join('\n\n'), (R.doc.title || 'saytext') + '.txt');
      else if (act === 'save') saveToLibrary();
      else if (act === 'sleep') { $('pSleep').click(); }
      else if (act === 'close') {
        stopPlayback(false);
        R.doc = null;
        showPlayer(false);
        setMode('edit');
        updatePlayUI();
        const jb = $('jumpNow'); if (jb) jb.hidden = true;
      }
    }));
  }

  /* ───────────── init wiring ───────────── */
  function init() {
    applyTheme();
    watchScheme();
    refreshVoices();
    if ('speechSynthesis' in window) {
      window.speechSynthesis.onvoiceschanged = refreshVoices;
      setTimeout(refreshVoices, 400);
      setTimeout(refreshVoices, 1500);
    }
    renderPhrases();
    renderVoiceRows();
    renderAbout();

    // theme
    $('btnTheme').addEventListener('click', () => {
      S.theme = S.theme === 'auto' ? 'dark' : S.theme === 'dark' ? 'light' : 'auto';
      saveSettings();
      applyTheme();
      toast('테마: ' + ({ auto: '자동', dark: '다크', light: '라이트' }[S.theme]));
    });

    // tabs
    qsa('.tab').forEach((t) => t.addEventListener('click', () => switchView(t.dataset.view)));
    qsa('.ms-btn').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.mode === 'read' && !R.doc) { startReadFromInput(); return; }
      setMode(b.dataset.mode);
    }));

    // input
    const ta = $('textInput');
    const updateCount = () => {
      $('charCount').textContent = nf(ta.value.length) + '자';
      $('langDetect').textContent = ta.value.trim().length > 3 ? langLabel(ta.value) : '언어 감지 대기';
    };
    ta.addEventListener('input', updateCount);
    $('btnStartRead').addEventListener('click', startReadFromInput);
    $('btnPaste').addEventListener('click', async () => {
      try {
        const t = await navigator.clipboard.readText();
        if (!t) { toast('클립보드가 비어 있어요'); return; }
        ta.value = ta.value ? ta.value + '\n' + t : t;
        updateCount();
        toast('붙여넣었어요');
      } catch (e) { toast('붙여넣기는 길게 눌러 직접 해 주세요'); ta.focus(); }
    });
    $('btnClearText').addEventListener('click', () => { ta.value = ''; updateCount(); });
    $('btnLangBadge').addEventListener('click', () => { toast(ta.value.trim() ? langLabel(ta.value) : '글을 넣으면 언어를 알아봐요'); });

    // phrases
    $('btnAddPhrase').addEventListener('click', () => {
      openSheet('<h3>문구 추가</h3><p class="hint">한 번 누르면 바로 읽어줘요.</p>' +
        '<textarea id="phInput" class="text-input" rows="3" style="margin-top:8px" placeholder="예) 물 한 잔 주세요"></textarea>' +
        '<div class="row gap" style="margin-top:10px"><button class="btn primary grow" id="phSave">저장</button><button class="btn ghost" id="phCancel">취소</button></div>');
      $('phInput').focus();
      $('phSave').addEventListener('click', () => {
        const v = $('phInput').value.trim();
        if (!v) { toast('내용을 넣어 주세요'); return; }
        S.phrases.unshift(v);
        saveSettings();
        renderPhrases();
        closeSheet();
      });
      $('phCancel').addEventListener('click', closeSheet);
    });

    // reader toolbar
    $('btnSaveToLib').addEventListener('click', async () => {
      if (!R.doc) return;
      if (R.doc.fav) {
        R.doc.fav = false;
        await saveToLibrary(true);
        $('btnSaveToLib').textContent = '☆';
        toast('즐겨찾기 해제');
      } else {
        R.doc.fav = true;
        await saveToLibrary(true);
        $('btnSaveToLib').textContent = '★';
        toast('보관함에 저장했어요');
      }
    });
    $('btnPrevChapter').addEventListener('click', () => jumpChapter(-1));
    $('btnNextChapter').addEventListener('click', () => jumpChapter(1));

    // 가로보기
    paintLand();
    if ($('btnOrient')) $('btnOrient').addEventListener('click', toggleLand);
    if ($('lbExit')) $('lbExit').addEventListener('click', () => setForceLand(false));
    let landTimer = null;
    const onViewportChange = () => {
      clearTimeout(landTimer);
      landTimer = setTimeout(paintLand, 120);
    };
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('orientationchange', onViewportChange);
    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement && forceLand) { forceLand = false; paintLand(); }
    });

    // player
    $('pPlay').addEventListener('click', togglePlay);
    $('pPrev').addEventListener('click', () => jump(-1));
    $('pNext').addEventListener('click', () => jump(1));
    $('pSleep').addEventListener('click', () => {
      openSheet('<h3>취침 타이머</h3><p class="hint">정한 시간이 지나면 읽기를 멈춰요.</p>' +
        '<div class="sheet-list">' + [5, 15, 30, 60].map((m) => '<button class="sheet-item" data-min="' + m + '"><span class="si-ico">⏱</span><span>' + m + '분</span></button>').join('') +
        '<hr><button class="sheet-item" data-min="0"><span class="si-ico">✕</span><span>끄기</span></button></div>');
      qsa('#sheetBody .sheet-item').forEach((b) => b.addEventListener('click', () => {
        setSleep(Number(b.dataset.min));
        closeSheet();
        toast(Number(b.dataset.min) ? b.dataset.min + '분 뒤 멈춰요' : '타이머를 껐어요');
      }));
    });

    // more sheet
    $('btnMore').addEventListener('click', openMoreSheet);

    // 지금 문장으로 돌아가기 · 대기열
    if ($('jumpNow')) $('jumpNow').addEventListener('click', jumpToCurrent);
    const onUserScroll = () => {
      if (!R.doc) return;
      if (Date.now() - JUMP.lastAuto < 650) return;
      JUMP.hold = true;
      updateJumpBtn();
    };
    window.addEventListener('scroll', onUserScroll, { passive: true });
    if ($('readerBody')) $('readerBody').addEventListener('scroll', onUserScroll, { passive: true });
    if ($('pQueue')) $('pQueue').addEventListener('click', openQueueSheet);
    renderQueueUI();

    // import: doc (여러 파일 한 번에)
    $('fileDoc').addEventListener('change', (e) => {
      const files = e.target.files ? Array.prototype.slice.call(e.target.files) : [];
      e.target.value = '';
      if (files.length) importFiles(files);
    });
    const dz = $('dropDoc');
    ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => {
      e.preventDefault(); e.stopPropagation(); dz.classList.add('over');
    }));
    ['dragleave', 'dragend'].forEach((ev) => dz.addEventListener(ev, (e) => {
      e.preventDefault(); dz.classList.remove('over');
    }));
    dz.addEventListener('drop', (e) => {
      e.preventDefault(); e.stopPropagation();
      dz.classList.remove('over');
      const files = e.dataTransfer && e.dataTransfer.files ? Array.prototype.slice.call(e.dataTransfer.files) : [];
      const docs = files.filter((f) => /\.(pdf|docx|epub|txt|md|markdown)$/i.test(f.name || ''));
      if (!docs.length) { toast('PDF·Word·EPUB·TXT 파일을 끌어다 놓아 주세요'); return; }
      importFiles(docs);
    });
    $('fileCam').addEventListener('change', (e) => {
      const f = e.target.files;
      if (f && f.length) addOcrFiles(f);
      e.target.value = '';
    });
    $('fileImg').addEventListener('change', (e) => {
      const f = e.target.files;
      if (f && f.length) addOcrFiles(f);
      e.target.value = '';
    });
    $('btnOcrRun').addEventListener('click', runOcr);
    $('btnOcrClear').addEventListener('click', () => {
      ocrPages.forEach((p) => URL.revokeObjectURL(p.url));
      ocrPages.length = 0;
      renderOcrList();
      progressUI('ocr', false);
    });
    $('btnFetchUrl').addEventListener('click', () => importUrl($('urlInput').value));
    $('urlInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') importUrl($('urlInput').value); });

    // recording
    $('btnRecStart').addEventListener('click', startRec);
    $('btnRecStop').addEventListener('click', stopRec);
    $('btnRecClear').addEventListener('click', () => { $('recText').value = ''; recBaseText = ''; });
    $('btnRecRead').addEventListener('click', () => {
      const t = $('recText').value.trim();
      if (!t) { toast('받아쓴 글이 없어요'); return; }
      switchView('read');
      openDoc({ title: '녹음 ' + new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }), type: 'stt', source: '', paras: textToParas(t) }, { autoplay: true });
    });
    $('btnRecSave').addEventListener('click', async () => {
      const t = $('recText').value.trim();
      if (!t) { toast('받아쓴 글이 없어요'); return; }
      await idbPut('items', {
        id: 'item-' + Date.now(), title: '녹음 ' + new Date().toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
        type: 'stt', source: '', paras: textToParas(t), chapters: [], createdAt: Date.now(), updatedAt: Date.now(), fav: false, pos: 0
      });
      toast('보관함에 저장했어요');
      refreshRecent();
    });
    $('btnRecCopy').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText($('recText').value); toast('복사했어요'); } catch (e) { toast('복사 실패'); }
    });
    $('btnRecDownload').addEventListener('click', () => {
      const t = $('recText').value;
      if (!t.trim()) { toast('저장할 글이 없어요'); return; }
      downloadText(t, '받아쓰기-' + Date.now() + '.txt');
    });

    // library
    if ($('libSearch')) {
      let searchTimer = null;
      $('libSearch').addEventListener('input', () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(refreshLibrary, 180);
      });
    }
    if ($('libSort')) $('libSort').addEventListener('change', (e) => { LIB.sort = e.target.value; refreshLibrary(); });
    qsa('#libChips .chip').forEach((c) => c.addEventListener('click', () => {
      const f = c.dataset.f;
      if (f === 'fav') { LIB.fav = !LIB.fav; }
      else { LIB.type = f; LIB.fav = false; }
      refreshLibrary();
    }));

    // settings: 속도
    $('rateRange').addEventListener('input', (e) => {
      S.rate = Number(e.target.value);
      if ($('rateVal')) $('rateVal').textContent = rateLabel();
      if ($('pRate')) $('pRate').textContent = rateLabel();
      showRateBadge(rateLabel());
    });
    $('rateRange').addEventListener('change', () => {
      saveSettings();
      if (R.playing && !R.paused && engineKind() === 'dev') speakDeviceAt(R.idx);
      else applyRateToPlayers();
      showRateBadge(rateLabel());
    });
    $('rateRange').value = S.rate;
    $('rateVal').textContent = rateLabel();
    $('setFocus').checked = !!S.focus;
    $('setAutoScroll').checked = !!S.autoScroll;
    $('setWordHL').checked = !!S.wordHL;
    $('fontRange').value = S.fontSize;
    if ($('setFocus')) $('setFocus').addEventListener('change', (e) => { toggleFocus(e.target.checked); });
    if ($('setAutoScroll')) $('setAutoScroll').addEventListener('change', (e) => { S.autoScroll = e.target.checked; saveSettings(); });
    if ($('setWordHL')) $('setWordHL').addEventListener('change', (e) => {
      S.wordHL = e.target.checked;
      saveSettings();
      if (!S.wordHL) {
        stopWordPacing();
        qsa('#readerBody .s.cur w.on').forEach((w) => w.classList.remove('on'));
      } else {
        const el = currentSegEl();
        if (el) startWordPacing(el, AP.gen + ':' + R.idx);
      }
    });
    if ($('fontRange')) {
      $('fontRange').addEventListener('input', (e) => { S.fontSize = Number(e.target.value); applyFont(); });
      $('fontRange').addEventListener('change', saveSettings);
    }
    qsa('#sleepRow .chip').forEach((c) => c.addEventListener('click', () => setSleep(Number(c.dataset.min))));
    qsa('#sleepRow .chip').forEach((c) => c.classList.toggle('active', c.dataset.min === '0'));

    // 읽기 필터
    const setSkipUI = () => {
      const on = !!S.skipJunk;
      if ($('setSkipJunk')) $('setSkipJunk').checked = on;
      if ($('setSkipParens')) $('setSkipParens').checked = S.skipParens !== false;
      if ($('setSkipUrls')) $('setSkipUrls').checked = S.skipUrls !== false;
      if ($('setSkipNums')) $('setSkipNums').checked = S.skipNumLines !== false;
      const box = $('skipOpts');
      if (box) box.style.opacity = on ? '1' : '.45';
    };
    setSkipUI();
    const onSkipToggle = () => {
      S.skipJunk = $('setSkipJunk').checked;
      S.skipParens = $('setSkipParens').checked;
      S.skipUrls = $('setSkipUrls').checked;
      S.skipNumLines = $('setSkipNums').checked;
      setSkipUI();
      applySkipChange();
      toast(S.skipJunk ? '읽기 필터 켜짐' : '읽기 필터 꺼짐');
    };
    ['setSkipJunk', 'setSkipParens', 'setSkipUrls', 'setSkipNums'].forEach((id) => {
      const el = $(id);
      if (el) el.addEventListener('change', onSkipToggle);
    });

    // 오프라인 재청취
    if ($('setOffline')) {
      $('setOffline').checked = S.offlineCache !== false;
      $('setOffline').addEventListener('change', (e) => {
        S.offlineCache = e.target.checked;
        saveSettings();
        toast(S.offlineCache ? '들은 문장 음성을 기기에 저장해요' : '음성을 저장하지 않아요');
      });
    }
    if ($('btnClearAudio')) $('btnClearAudio').addEventListener('click', async () => {
      await clearAudioCache();
      toast('저장된 음성을 지웠어요');
    });
    if ($('btnSetWav')) $('btnSetWav').addEventListener('click', () => { switchView('read'); exportOndWav('all'); });
    updateAudioCacheInfo();

    // 온디바이스 무료 AI 설정
    renderOndControls();
    ondModelsCached().then((ok) => {
      if (ok && OND.state === 'idle') { OND.state = 'cached'; renderOndStatus(); }
    });
    if ($('setOndVoice')) $('setOndVoice').addEventListener('change', (e) => setOndVoice(e.target.value));
    if ($('setOndSteps')) $('setOndSteps').addEventListener('change', (e) => {
      S.ondSteps = Number(e.target.value) === 4 ? 4 : 8;
      saveSettings();
      clearOndAudioCache();
      toast('음질 단계 ' + S.ondSteps + '단계');
      if (engineKind() === 'ond') restartIfPlaying();
    });
    if ($('setOndGpu')) $('setOndGpu').addEventListener('change', (e) => {
      S.ondGpu = e.target.checked;
      saveSettings();
      toast(S.ondGpu ? '다음에 모델을 열 때 GPU를 먼저 시도해요' : 'CPU로 계산해요');
    });
    if ($('btnOndLoad')) $('btnOndLoad').addEventListener('click', async () => {
      try { await ondPrepare(true); toast('무료 AI 준비 완료'); } catch (e) { toast('모델을 열지 못했어요: ' + ((e && e.message) || '오류'), 3600); }
    });
    if ($('btnOndClear')) $('btnOndClear').addEventListener('click', async () => {
      await ondClearModels();
      toast('받아 둔 모델을 지웠어요 (약 398MB 확보)');
    });
    if ($('btnOndPreview')) $('btnOndPreview').addEventListener('click', () => {
      speakPhrase('안녕하세요. 이 목소리로 책을 읽어 드릴게요. 오늘은 날씨가 좋네요.');
    });

    // 가로 바 · 목소리 칩 · 속도
    renderEngineUI();
    renderLandVoice();
    renderLandRate();
    if ($('lbPlay')) $('lbPlay').addEventListener('click', togglePlay);
    if ($('lbPrev')) $('lbPrev').addEventListener('click', () => jump(-1));
    if ($('lbNext')) $('lbNext').addEventListener('click', () => jump(1));
    if ($('lbRate')) $('lbRate').addEventListener('change', (e) => setRate(Number(e.target.value)));
    if ($('lbVoice')) $('lbVoice').addEventListener('change', (e) => {
      applyVoiceChoice(e.target.value);
      renderLandVoice();
    });
    if ($('btnEngineChip')) $('btnEngineChip').addEventListener('click', openVoiceSheet);
    if ($('pEngine')) $('pEngine').addEventListener('click', openVoiceSheet);
    if ($('pRate')) $('pRate').addEventListener('click', openRateSheet);
    if ($('btnFilePicker')) $('btnFilePicker').addEventListener('click', openFilePicker);

    // tts settings
    $('setTtsModel').value = S.tts.model;
    if (!$('setTtsModel').value) { S.tts.model = 'tts-1'; $('setTtsModel').value = 'tts-1'; saveSettings(); }
    $('setTtsVoice').value = S.tts.voice;
    if (!$('setTtsVoice').value) { S.tts.voice = 'nova'; $('setTtsVoice').value = 'nova'; saveSettings(); }
    $('setTtsBase').value = S.tts.base;
    $('setTtsKey').value = S.tts.key;
    $('setTtsRelays').value = (S.tts.relays || []).join('\n');
    $('setTtsModel').addEventListener('change', (e) => { S.tts.model = e.target.value; saveSettings(); });
    $('setTtsVoice').addEventListener('change', (e) => { S.tts.voice = e.target.value; saveSettings(); });
    $('setTtsBase').addEventListener('change', (e) => { S.tts.base = e.target.value.trim() || DEFAULT_TTS.base; saveSettings(); });
    $('setTtsKey').addEventListener('change', (e) => { S.tts.key = e.target.value.trim(); saveSettings(); });
    $('setTtsRelays').addEventListener('change', (e) => {
      S.tts.relays = e.target.value.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean);
      saveSettings();
    });
    $('btnTestTts').addEventListener('click', async () => {
      const out = $('ttsTestOut');
      out.hidden = false;
      out.textContent = '시험 중…';
      try {
        const t0 = Date.now();
        const blob = await serverTts('안녕하세요. 음성 시험입니다.', (r) => { out.textContent = '시험 중… (' + r + ')'; });
        const url = URL.createObjectURL(blob);
        out.innerHTML = '성공 · ' + Math.round(blob.size / 1024) + 'KB · ' + Math.round((Date.now() - t0) / 1000) + '초<audio class="audio-preview" controls src="' + url + '"></audio>';
      } catch (e) {
        out.innerHTML = '실패: ' + esc(e && e.message ? e.message : '오류');
      }
    });

    $('btnExportAll').addEventListener('click', async () => {
      const items = await idbAll('items');
      downloadText(JSON.stringify({ exportedAt: new Date().toISOString(), items: items }, null, 2), 'saytext-backup.json');
    });
    let resetArmed = false;
    $('btnResetAll').addEventListener('click', async (e) => {
      const b = e.currentTarget;
      if (!resetArmed) {
        resetArmed = true;
        b.classList.add('armed');
        b.textContent = '한 번 더 누르면 지워요';
        setTimeout(() => { resetArmed = false; b.classList.remove('armed'); b.textContent = '모두 지우기'; }, 4000);
        return;
      }
      await idbClear('items');
      await idbClear('meta');
      b.classList.remove('armed');
      b.textContent = '모두 지우기';
      toast('보관함을 비웠어요');
      refreshLibrary();
    });

    // sheet close
    $('sheetBack').addEventListener('click', closeSheet);

    // install
    let deferred = null;
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferred = e;
      $('btnInstall').hidden = false;
    });
    $('btnInstall').addEventListener('click', async () => {
      if (!deferred) { toast('브라우저 메뉴에서 "홈 화면에 추가"를 눌러 주세요'); return; }
      deferred.prompt();
      const res = await deferred.userChoice;
      if (res && res.outcome === 'accepted') $('btnInstall').hidden = true;
      deferred = null;
    });

    // key handling
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !$('sheetWrap').hidden) { closeSheet(); return; }
      const tag = e.target && e.target.tagName;
      if (tag && /INPUT|TEXTAREA|SELECT|BUTTON|A|SUMMARY/.test(tag)) return;
      if (e.target && e.target.isContentEditable) return;
      if (!$('sheetWrap').hidden) return;
      if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
      else if (e.code === 'ArrowRight') jump(1);
      else if (e.code === 'ArrowLeft') jump(-1);
    });

    // resume last session
    document.body.classList.add('view-read');
    restoreLastSession();
    devWatchStart();
    paintLand();
    setTimeout(syncSettingsUI, 300);

    const tabParam = (location.search.match(/[?&]tab=(read|import|rec|lib|set)/) || [])[1];
    if (tabParam) switchView(tabParam);
    window.__saytextReady = true;
    window.__saytextDebug = () => ({
      title: R.doc ? R.doc.title : null,
      idx: R.idx,
      total: R.segs.length,
      playing: R.playing,
      paused: R.paused,
      voices: allVoices.length,
      rate: S.rate,
      engine: S.engine,
      ondVoice: S.ondVoice,
      ond: { state: OND.state, ready: OND.ready, pct: OND.pct, backend: OND.backend, error: OND.error, cache: OND.cache.size, step: Number(S.ondSteps) },
      readModel: readModel(),
      readVoice: readVoice(),
      ai: {
        down: AI.down,
        status: AI.status,
        cache: AI.cache.size,
        loaded: Array.from(AI.cache.values()).filter((e) => !!e.buf).length,
        route: AI.route,
        error: AI.error
      },
      ap: {
        active: AP.active,
        state: AP.el ? (AP.el.paused ? 'paused' : 'playing') : 'none',
        idx: AP.idx,
        playingIdx: AP.playingIdx,
        rate: AP.el ? AP.el.playbackRate : S.rate,
        preservesPitch: AP.el ? AP.el.preservesPitch : true
      },
      voiceLock: Object.keys(R.voiceLock || {}).map((k) => k + '=' + ((R.voiceLock[k] && R.voiceLock[k].name) || '기본')),
      skip: { on: !!S.skipJunk, parens: S.skipParens !== false, urls: S.skipUrls !== false, nums: S.skipNumLines !== false },
      queue: { ids: Q.ids.slice(), at: Q.at },
      jump: { hold: JUMP.hold },
      rateMax: 3,
      paras: R.doc ? R.doc.paras.length : 0,
      rendered: R.renderedParas,
      segs: R.segs.slice(0, 12).map((s) => s.lang + '|' + s.text.slice(0, 24))
    });
    window.__saytextFilterParts = (text) => filterParts(String(text || ''));
    window.__saytextDemo = (text, title) => openDoc({ title: title || '시험 글', type: 'text', paras: textToParas(String(text || '')) }, { autoplay: false });
    window.__saytextSeek = (i, noScroll) => {
      if (!R.doc) return false;
      R.idx = clamp(Number(i) || 0, 0, Math.max(0, R.segs.length - 1));
      ensureRendered(R.idx);
      highlight(R.idx, -1, noScroll !== false);
      return R.idx;
    };
    window.__saytextSave = () => saveToLibrary(true);
    window.__saytextRendered = () => ({
      paras: R.renderedParas, segs: R.segs.length, idx: R.idx,
      segTexts: R.segs.slice(0, 6).map((s) => s.text),
      skTexts: qsa('#readerBody .sk').slice(0, 6).map((e) => e.textContent.slice(0, 40)),
      jumpHidden: !!($('jumpNow') && $('jumpNow').hidden),
      queue: Q.ids.slice()
    });
    window.__saytextPipeProbe = () => ({
      active: AP.active,
      gen: AP.gen,
      state: AP.el ? (AP.el.ended ? 'ended' : (AP.el.paused ? 'paused' : 'playing')) : 'none',
      idx: AP.idx,
      playingIdx: AP.playingIdx,
      startedIdx: AP.startedIdx,
      time: AP.el ? Math.round((AP.el.currentTime || 0) * 10) / 10 : 0,
      dur: AP.el && isFinite(AP.el.duration) ? Math.round(AP.el.duration * 10) / 10 : 0,
      rate: AP.el ? AP.el.playbackRate : S.rate,
      preservesPitch: AP.el ? AP.el.preservesPitch : true,
      wordHL: !!S.wordHL,
      marked: qsa('#readerBody .s.cur w.on').length
    });
    window.__saytextPlayAt = (i) => { speakAt(clamp(Number(i) || 0, 0, Math.max(0, R.segs.length - 1))); return R.idx; };
    window.__saytextStop = () => { stopPlayback(false); return true; };
    window.__saytextLib = async () => {
      try { return (await idbAll('items')).map((i) => ({ id: i.id, title: i.title, type: i.type, paras: (i.paras || []).length })); }
      catch (e) { return []; }
    };
    window.__saytextOnd = {
      prepare: (gpu) => { if (typeof gpu === 'boolean') S.ondGpu = gpu; return ondPrepare(true); },
      synth: (text, lang) => ondCall('speak', { text: text, lang: lang || 'ko', voice: S.ondVoice, steps: Number(S.ondSteps) || 4 }),
      cached: ondModelsCached,
      clear: ondClearModels,
      state: () => ({ state: OND.state, pct: OND.pct, backend: OND.backend, ready: OND.ready, error: OND.error }),
      playText: async (text, lang) => {
        const res = await ondCall('speak', { text: text, lang: lang || 'ko', voice: S.ondVoice, steps: Number(S.ondSteps) || 4 });
        const url = URL.createObjectURL(pcmWav(new Float32Array(res.pcm), res.sr || 44100));
        const el = new Audio(url);
        stopOndAudio();
        OND.phraseAudio = el;
        await el.play().catch(() => {});
        return { url: url, secs: new Float32Array(res.pcm).length / (res.sr || 44100), sr: res.sr };
      }
    };

    // service worker
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        let refreshing = false;
        /* 처음 설치할 때는 controllerchange가 바로 일어난다 — 그때 새로고침하면
           방금 연 화면이 스스로 다시 열린다. 기존 워커를 새 버전으로 갈아끼울 때만 새로고침한다. */
        const hadController = !!navigator.serviceWorker.controller;
        navigator.serviceWorker.addEventListener('controllerchange', () => {
          if (!hadController) return;
          if (refreshing || sessionStorage.getItem('saytext.sw.reloaded') === '45') return;
          refreshing = true;
          sessionStorage.setItem('saytext.sw.reloaded', '45');
          location.reload();
        });
        navigator.serviceWorker.register('./sw.js').then((reg) => {
          try { reg.update(); } catch (e) {}
        }).catch(() => {});
      });
    }

    // global engine
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && R.playing) saveDocPos(true);
    });
    window.addEventListener('beforeunload', () => { if (R.playing) saveDocPos(true); });
    updateCount();
    console.log('[SayText] ready');
  }

  async function restoreLastSession() {
    try {
      const last = await idbGet('meta', 'last');
      if (!last || !last.doc || typeof last.doc !== 'object') return;
      if (Date.now() - (Number(last.at) || 0) > 14 * 86400000) return;
      const doc = Object.assign({}, last.doc, { paras: normParas(last.doc.paras) });
      if (!doc.paras.length) return;
      const pos = clamp(Number(last.pos) || 0, 0, Math.max(0, doc.paras.length - 1));
      const box = document.createElement('div');
      box.className = 'card resume-card';
      box.innerHTML = '<div class="card-head"><h3>이어서 읽기</h3><button class="mini-btn" id="resumeX">✕</button></div>' +
        '<button class="mini-row" id="resumeGo"><span class="mr-type">' + iconFor(doc.type) + '</span><span class="mr-body">' +
        '<span class="mr-title">' + esc(doc.title || '') + '</span><span class="mr-sub">' + (pos + 1) + '번째 문장부터 · ' + fmtDate(last.at) + '</span></span></button>';
      const composer = $('composer');
      if (!composer) return;
      const old = composer.querySelector('.resume-card');
      if (old) old.remove();
      composer.insertBefore(box, composer.firstChild);
      box.querySelector('#resumeX').addEventListener('click', () => box.remove());
      box.querySelector('#resumeGo').addEventListener('click', () => {
        openDoc(doc, { pos: pos, autoplay: true });
        box.remove();
      });
    } catch (e) {}
  }

  function renderAbout() {
    const kv = $('aboutKv');
    if (!kv) return;
    const hasSynth = 'speechSynthesis' in window;
    kv.innerHTML =
      '<dt>버전</dt><dd>1.4.1 (v45)</dd>' +
      '<dt>읽기 목소리</dt><dd>무료 AI (기기 안)</dd>' +
      '<dt>모델</dt><dd>' + (OND.ready ? '준비됨' : (OND.state === 'cached' ? '받아 둠' : '받지 않음')) + '</dd>' +
      '<dt>음성 인식</dt><dd>' + (SR ? '지원' : '미지원') + '</dd>' +
      '<dt>저장 공간</dt><dd>기기 내부(IndexedDB)</dd>' +
      '<dt>서버</dt><dd>정적 페이지 · 계정 없음</dd>';
    void hasSynth;
  }

  function downloadText(text, filename) {
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
