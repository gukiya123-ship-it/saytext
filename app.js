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
    model: 'tts-1',
    voice: 'nova',
    base: 'https://api.cheaperinference.com/v1/audio/speech',
    key: 'ci_live_5454f4587719a4fc786ed9b45c78b6e7ba2e8bb5c97f489b',
    relays: [
      'https://freeproxy.dev/p?url={url}',
      'https://www.corsproxy.net/?u={url}',
      'https://api.cors.lol/?url={url}'
    ]
  };
  const DEFAULTS = {
    theme: 'auto',
    rate: 1,
    pitch: 1,
    voices: {},
    focus: false,
    autoScroll: true,
    wordHL: true,
    fontSize: 18,
    tts: DEFAULT_TTS,
    phrases: [
      '안녕하세요, 잘 부탁드립니다.',
      '조금 더 천천히 말씀해 주세요.',
      '다시 한 번 말씀해 주시겠어요?',
      '감사합니다.'
    ]
  };
  let S = loadSettings();
  function loadSettings() {
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(SET_KEY) || 'null'); } catch (e) { raw = null; }
    const s = Object.assign({}, DEFAULTS, raw || {});
    s.tts = Object.assign({}, DEFAULT_TTS, (raw && raw.tts) || {});
    if (!Array.isArray(s.tts.relays) || !s.tts.relays.length) s.tts.relays = DEFAULT_TTS.relays.slice();
    return s;
  }
  function saveSettings() {
    try { localStorage.setItem(SET_KEY, JSON.stringify(S)); } catch (e) {}
  }
  function applyTheme() {
    const dark = S.theme === 'dark' || (S.theme === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#0f1117' : '#ffffff');
    applyFont();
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
      renderAbout();
      const badge = $('brandSub');
      if (badge && !badge.dataset.locked) badge.textContent = '음성 ' + allVoices.length + '개 준비됨';
    }
  }
  function pickVoice(lang) {
    const want = S.voices[lang];
    if (want) {
      const found = allVoices.find((v) => v.voiceURI === want);
      if (found) return found;
    }
    const pre = (LANGS[lang] ? LANGS[lang].tag : lang).slice(0, 2).toLowerCase();
    const cands = allVoices.filter((v) => (v.lang || '').toLowerCase().indexOf(pre) === 0);
    if (!cands.length) return null;
    const score = (v) => {
      let s = 0;
      const n = (v.name || '').toLowerCase();
      if ((v.lang || '').toLowerCase() === (LANGS[lang] ? LANGS[lang].tag : '').toLowerCase()) s += 6;
      if (n.indexOf('google') >= 0) s += 4;
      if (n.indexOf('natural') >= 0 || n.indexOf('neural') >= 0 || n.indexOf('premium') >= 0) s += 3;
      if (v.localService) s += 1;
      if (n.indexOf('samsung') >= 0) s += 1;
      return s;
    };
    return cands.slice().sort((a, b) => score(b) - score(a))[0];
  }
  function renderVoiceRows() {
    const wrap = $('voiceRows');
    if (!wrap) return;
    wrap.innerHTML = '';
    Object.keys(LANGS).forEach((code) => {
      const row = document.createElement('div');
      row.className = 'voice-row';
      const avail = allVoices.filter((v) => (v.lang || '').toLowerCase().indexOf(code) === 0);
      let opts = '<option value="">자동 선택</option>';
      avail.forEach((v) => {
        opts += '<option value="' + esc(v.voiceURI) + '"' + (S.voices[code] === v.voiceURI ? ' selected' : '') + '>' + esc(v.name + ' (' + v.lang + ')') + '</option>';
      });
      row.innerHTML = '<span class="vr-lang">' + esc(LANGS[code].name) + '</span><select class="select" data-lang="' + code + '">' + opts + '</select>';
      wrap.appendChild(row);
    });
    qsa('select[data-lang]', wrap).forEach((sel) => {
      sel.addEventListener('change', () => {
        const code = sel.dataset.lang;
        if (sel.value) S.voices[code] = sel.value; else delete S.voices[code];
        saveSettings();
      });
    });
    if (!allVoices.length) {
      wrap.insertAdjacentHTML('beforeend', '<p class="hint">이 브라우저에서 목소리를 찾지 못했어요. 기기 설정에서 TTS 음성을 설치해 보세요.</p>');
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
  function splitAll(text) {
    // 문단 단위로 나눠 문장 배열을 평평하게 반환
    return String(text || '').split(/\n+/).reduce((acc, line) => acc.concat(splitSentences(line)), []);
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

  function buildSegments(paras) {
    const segs = [];
    R.paraSegStart = new Array(paras.length).fill(-1);
    paras.forEach((p, pi) => {
      const sents = splitSentences(p.text);
      if (sents.length && R.paraSegStart[pi] < 0) R.paraSegStart[pi] = segs.length;
      sents.forEach((s) => segs.push({ pi: pi, text: s, lang: detectLang(s) }));
    });
    return segs;
  }

  function openDoc(doc, opts) {
    opts = opts || {};
    switchView('read');
    const cleanParas = (doc.paras || []).map((p) => (typeof p === 'string' ? { text: p } : { text: p.text, isHeading: !!p.isHeading }));
    R.doc = {
      id: doc.id || 'doc-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      title: doc.title || '제목 없음',
      type: doc.type || 'text',
      source: doc.source || '',
      paras: cleanParas,
      chapters: doc.chapters || [],
      createdAt: doc.createdAt || Date.now(),
      updatedAt: Date.now(),
      fav: !!doc.fav
    };
    R.segs = buildSegments(cleanParas);
    R.segEls = new Array(R.segs.length);
    R.renderedParas = 0;
    R.idx = clamp(opts.pos || doc.pos || 0, 0, Math.max(0, R.segs.length - 1));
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
    if (opts.autoplay) speakAt(R.idx);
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
    let segPtr = R.paraSegStart && R.paraSegStart[start] >= 0 ? R.paraSegStart[start] : R.segs.length;
    for (let pi = start; pi < end; pi++) {
      const p = R.doc.paras[pi];
      const el = document.createElement('p');
      if (p.isHeading) el.className = 'ch-title';
      let sents = splitSentences(p.text);
      sents.forEach((s) => {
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
    if (!noScroll && S.autoScroll) scrollToEl(el);
    updateReadProgress();
    updatePlayUI();
  }
  function markWordEl(el, charIndex) {
    qsa('w.on', el).forEach((w) => w.classList.remove('on'));
    let acc = 0;
    for (let n = 0; n < el.childNodes.length; n++) {
      const node = el.childNodes[n];
      const len = node.textContent.length;
      if (charIndex < acc + len || n === el.childNodes.length - 1) {
        if (node.nodeType === 1) node.classList.add('on');
        break;
      }
      acc += len;
    }
  }
  /* 단어 경계 이벤트가 없는 플랫폼용 추정 하이라이트 */
  let paceTimer = null;
  function stopWordPacing() {
    if (paceTimer) { clearInterval(paceTimer); paceTimer = null; }
  }
  function startWordPacing(el, my) {
    stopWordPacing();
    if (!el || !S.wordHL) return;
    const words = qsa('w', el);
    if (words.length < 2) return;
    const cps = 12 * clamp(S.rate, 0.5, 2.5);
    let acc = 0;
    const marks = words.map((w) => { acc += w.textContent.length + 1; return (acc / cps) * 1000; });
    const t0 = Date.now();
    paceTimer = setInterval(() => {
      if (my !== speakId || R.paused) return;
      const passed = Date.now() - t0;
      let k = 0;
      while (k < marks.length - 1 && marks[k] < passed) k++;
      const w = words[k];
      if (w && !w.classList.contains('on')) {
        qsa('w.on', el).forEach((x) => x.classList.remove('on'));
        w.classList.add('on');
      }
    }, 140);
  }
  function scrollToEl(el) {
    const rect = el.getBoundingClientRect();
    const top = window.scrollY + rect.top;
    const target = top - window.innerHeight * 0.34;
    if (Math.abs(top - (window.scrollY + window.innerHeight * 0.4)) > 60) {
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

  function speakAt(i) {
    if (!R.doc || !R.segs.length) return;
    if (!speechOK()) { toast('이 브라우저는 음성 읽기를 지원하지 않아요'); return; }
    if (i < 0 || i >= R.segs.length) { stopPlayback(true); return; }
    R.idx = i;
    ensureRendered(i);
    highlight(i, -1);
    const seg = R.segs[i];
    const u = new SpeechSynthesisUtterance(seg.text);
    const v = pickVoice(seg.lang);
    if (v) { u.voice = v; u.lang = v.lang; } else { u.lang = (LANGS[seg.lang] || LANGS.ko).tag; }
    u.rate = clamp(S.rate, 0.5, 2.5);
    u.pitch = clamp(S.pitch, 0, 2);
    const my = ++speakId;
    u.onstart = () => {
      if (my !== speakId) return;
      R.playing = true; R.paused = false;
      updatePlayUI();
      startWordPacing(R.segEls[i], my);
    };
    u.onboundary = (ev) => {
      if (my !== speakId) return;
      if (typeof ev.charIndex === 'number' && S.wordHL) {
        stopWordPacing();
        const el = R.segEls[i];
        if (el) markWordEl(el, ev.charIndex);
      }
    };
    u.onend = () => {
      if (my !== speakId) return;
      if (R.paused) return;
      advance();
    };
    u.onerror = (ev) => {
      if (my !== speakId) return;
      const err = ev && ev.error;
      if (err === 'interrupted' || err === 'canceled') return;
      if (err === 'not-allowed') { toast('소리를 켜 주세요'); R.playing = false; updatePlayUI(); return; }
      advance();
    };
    R.utt = u;
    R.playing = true;
    R.paused = false;
    try {
      window.speechSynthesis.resume();
      window.speechSynthesis.speak(u);
    } catch (e) {
      advance();
    }
    updatePlayUI();
    saveDocPos();
  }
  function advance() {
    if (R.idx + 1 >= R.segs.length) { stopPlayback(true); return; }
    speakAt(R.idx + 1);
  }
  function togglePlay() {
    if (!R.doc) { startReadFromInput(); return; }
    if (!speechOK()) { toast('이 브라우저는 음성 읽기를 지원하지 않아요'); return; }
    if (R.playing && R.paused) {
      R.paused = false;
      speakAt(R.idx);
      return;
    }
    if (R.playing) {
      speakId++;
      stopWordPacing();
      try { window.speechSynthesis.cancel(); } catch (e) {}
      R.paused = true;
      R.playing = true;
      updatePlayUI();
      return;
    }
    speakAt(R.idx);
  }
  function stopPlayback(finished) {
    speakId++;
    stopWordPacing();
    try { window.speechSynthesis.cancel(); } catch (e) {}
    R.playing = false;
    R.paused = false;
    R.utt = null;
    updatePlayUI();
    saveDocPos();
    if (finished) toast('끝까지 읽었어요');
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
    title.textContent = R.doc ? R.doc.title : '—';
    $('pCount').textContent = R.doc ? (R.idx + 1) + ' / ' + R.segs.length : '0 / 0';
    $('pRate').textContent = Number(S.rate).toFixed(2).replace(/0$/, '') + 'x';
    const badge = $('brandSub');
    if (badge) {
      badge.dataset.locked = R.doc ? '1' : '';
      badge.textContent = R.doc ? (R.doc.title.length > 16 ? R.doc.title.slice(0, 16) + '…' : R.doc.title) : (allVoices.length ? '음성 ' + allVoices.length + '개 준비됨' : '읽어주는 앱');
    }
    if (!R.doc) showPlayer(false);
    void wasPlaying;
  }
  function showPlayer(on) {
    $('player').hidden = !on;
    document.body.classList.toggle('player-on', !!on);
  }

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
    if (mode === 'read' && !R.doc) { setMode('edit'); }
  }
  function switchView(name) {
    qsa('.view').forEach((v) => { v.hidden = v.id !== 'view-' + name; });
    qsa('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === name));
    window.scrollTo({ top: 0 });
    if (name === 'lib') refreshLibrary();
    if (name === 'import') refreshRecent();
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
  function speakPhrase(text) {
    if (!speechOK()) { toast('이 브라우저는 음성 읽기를 지원하지 않아요'); return; }
    speakId++;
    try { window.speechSynthesis.cancel(); } catch (e) {}
    const lang = detectLang(text);
    const u = new SpeechSynthesisUtterance(text);
    const v = pickVoice(lang);
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = (LANGS[lang] || LANGS.ko).tag;
    u.rate = clamp(S.rate, 0.5, 2.5);
    u.pitch = clamp(S.pitch, 0, 2);
    window.speechSynthesis.speak(u);
  }

  /* ───────────── save / last session ───────────── */
  let savePosTimer = null;
  function saveDocPos() {
    if (!R.doc) return;
    R.doc.pos = R.idx;
    if (R.doc.id && !String(R.doc.id).startsWith('doc-')) {
      clearTimeout(savePosTimer);
      savePosTimer = setTimeout(async () => {
        try {
          const it = await idbGet('items', R.doc.id);
          if (it) { it.pos = R.idx; it.updatedAt = Date.now(); await idbPut('items', it); }
        } catch (e) {}
      }, 900);
    }
    saveLastSession();
  }
  let lastSessionTimer = null;
  function saveLastSession() {
    if (!R.doc) return;
    clearTimeout(lastSessionTimer);
    lastSessionTimer = setTimeout(async () => {
      try {
        await idbPut('meta', {
          k: 'last',
          at: Date.now(),
          doc: {
            id: R.doc.id, title: R.doc.title, type: R.doc.type, source: R.doc.source,
            paras: R.doc.paras, chapters: R.doc.chapters,
            createdAt: R.doc.createdAt, updatedAt: R.doc.updatedAt, fav: R.doc.fav
          },
          pos: R.idx
        });
      } catch (e) {}
    }, 1200);
  }
  async function saveToLibrary(silent) {
    if (!R.doc) return;
    const item = {
      id: R.doc.id, title: R.doc.title, type: R.doc.type, source: R.doc.source,
      paras: R.doc.paras, chapters: R.doc.chapters,
      createdAt: R.doc.createdAt, updatedAt: Date.now(), fav: !!R.doc.fav, pos: R.idx
    };
    if (String(item.id).startsWith('doc-')) {
      item.id = 'item-' + Date.now();
      R.doc.id = item.id;
    }
    await idbPut('items', item);
    R.doc.saved = true;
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
  async function refreshLibrary() {
    const list = $('libList');
    try { libCache = await idbAll('items'); } catch (e) { libCache = []; }
    libCache.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const q = ($('libSearch').value || '').trim().toLowerCase();
    const f = $('libFilter').value;
    let items = libCache.filter((it) => {
      if (f !== 'all' && it.type !== f) return false;
      if (!q) return true;
      if ((it.title || '').toLowerCase().indexOf(q) >= 0) return true;
      const text = (it.paras || []).map((p) => p.text).join(' ').toLowerCase();
      return text.indexOf(q) >= 0;
    });
    list.innerHTML = '';
    $('libEmpty').hidden = items.length > 0;
    items.forEach((it) => {
      const div = document.createElement('div');
      div.className = 'lib-item';
      const total = (it.paras || []).length;
      const pct = total ? Math.min(100, Math.round(((it.pos || 0) / Math.max(1, total)) * 100)) : 0;
      div.innerHTML =
        '<span class="li-icon">' + iconFor(it.type) + '</span>' +
        '<div class="li-body"><div class="li-title">' + esc(it.title) + '</div>' +
        '<div class="li-sub">' + fmtDate(it.updatedAt) + ' · ' + esc(typeName(it.type)) + (it.pos ? ' · ' + (it.pos + 1) + '번째 문장' : '') + '</div>' +
        '<div class="li-prog"><i style="width:' + pct + '%"></i></div></div>' +
        '<div class="li-actions"><button class="li-star ' + (it.fav ? 'on' : '') + '">' + (it.fav ? '★' : '☆') + '</button><button class="li-star li-del" title="지우기">✕</button></div>';
      div.querySelector('.li-star:not(.li-del)').addEventListener('click', async (e) => {
        e.stopPropagation();
        it.fav = !it.fav;
        it.updatedAt = Date.now();
        await idbPut('items', it);
        refreshLibrary();
      });
      div.querySelector('.li-del').addEventListener('click', (e) => {
        e.stopPropagation();
        openSheet('<h3>보관함에서 지우기</h3><p class="hint">' + esc(it.title) + '</p>' +
          '<div class="row gap" style="margin-top:14px"><button class="btn danger grow" id="liDelOk">지우기</button><button class="btn ghost grow" id="liDelNo">취소</button></div>');
        $('liDelOk').addEventListener('click', async () => {
          await idbDel('items', it.id);
          const last = await idbGet('meta', 'last');
          if (last && last.doc && last.doc.id === it.id) await idbDel('meta', 'last');
          closeSheet();
          refreshLibrary();
          toast('지웠어요');
        });
        $('liDelNo').addEventListener('click', closeSheet);
      });
      div.addEventListener('click', () => openFromItem(it));
      list.appendChild(div);
    });
  }
  function openFromItem(it) {
    switchView('read');
    setMode('read');
    openDoc(it, { pos: it.pos || 0 });
    $('btnSaveToLib').textContent = it.fav ? '★' : '☆';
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
    const si = R.segs.findIndex((s) => s.pi === para);
    if (si >= 0) speakAt(si);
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
  async function serverTts(text, onTry) {
    const base = S.tts.base;
    const payload = { model: S.tts.model, input: text, voice: S.tts.voice, response_format: 'mp3' };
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
  function exportSheetHtml(format, chars, chunks) {
    return '<h3>' + (format === 'wav' ? 'WAV' : 'MP3') + '로 저장</h3>' +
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
  function openSheet(html) {
    $('sheetBody').innerHTML = html;
    $('sheetWrap').hidden = false;
  }
  function closeSheet() { $('sheetWrap').hidden = true; $('sheetBody').innerHTML = ''; }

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
      $('docProgress').hidden = !on;
      if (text) $('docProgressText').textContent = text;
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
    openDoc({ title: pdfName.replace(/\.pdf$/i, ''), type: 'doc', source: pdfName, paras: paras, chapters: chapters }, { autoplay: false });
    await saveToLibrary(true);
    toast(pdf.numPages + '쪽 · ' + nf(paras.length) + '문단 준비됐어요');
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
    openDoc({ title: (file.name || 'Word 문서').replace(/\.docx$/i, ''), type: 'doc', source: file.name, paras: paras }, { autoplay: false });
    await saveToLibrary(true);
    toast(nf(paras.length) + '문단 준비됐어요');
  }

  async function importPlain(file) {
    let text = await file.text();
    if (/\.(md|markdown)$/i.test(file.name || '')) text = stripMd(text);
    const paras = textToParas(text);
    if (!paras.length) { toast('빈 파일이에요'); return; }
    openDoc({ title: (file.name || '메모').replace(/\.[^.]+$/, ''), type: 'doc', source: file.name, paras: paras }, { autoplay: false });
    await saveToLibrary(true);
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
    const opf = new DOMParser().parseFromString(await zip.file(rootPath).async('text'), 'text/xml');
    const manifest = {};
    qsa('manifest > item', opf).forEach((it) => { manifest[it.getAttribute('id')] = it.getAttribute('href'); });
    const spine = qsa('spine > itemref', opf).map((ir) => manifest[ir.getAttribute('idref')]).filter(Boolean);
    if (!spine.length) throw new Error('목차를 찾지 못했어요');
    const paras = [], chapters = [];
    let n = 0;
    for (const href of spine) {
      n++;
      progressUI('doc', true, 'EPUB 장 ' + n + ' / ' + spine.length + ' 읽는 중…', Math.round((n / spine.length) * 100));
      const clean = href.split('#')[0];
      const path = rootDir + decodeURIComponent(clean);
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
    openDoc({ title: file.name.replace(/\.epub$/i, ''), type: 'doc', source: file.name, paras: paras, chapters: chapters }, { autoplay: false });
    await saveToLibrary(true);
    toast(chapters.length + '장 · ' + nf(paras.length) + '문단 준비됐어요');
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
  function renderOcrList() {
    const box = $('ocrList');
    box.innerHTML = '';
    $('ocrActions').hidden = ocrPages.length === 0;
    ocrPages.forEach((pg, i) => {
      const div = document.createElement('div');
      div.className = 'ocr-item';
      div.innerHTML = '<img src="' + pg.url + '" alt=""><div class="oi-body"><div class="oi-name">' +
        esc(pg.name) + '</div><div class="oi-status">' + esc(pg.status || '대기') + '</div></div>' +
        '<div class="oi-btns"><button data-a="up">↑</button><button data-a="down">↓</button><button data-a="del">✕</button></div>';
      div.querySelector('[data-a="up"]').addEventListener('click', () => { if (i > 0) { const t = ocrPages[i - 1]; ocrPages[i - 1] = ocrPages[i]; ocrPages[i] = t; renderOcrList(); } });
      div.querySelector('[data-a="down"]').addEventListener('click', () => { if (i < ocrPages.length - 1) { const t = ocrPages[i + 1]; ocrPages[i + 1] = ocrPages[i]; ocrPages[i] = t; renderOcrList(); } });
      div.querySelector('[data-a="del"]').addEventListener('click', () => { URL.revokeObjectURL(pg.url); ocrPages.splice(i, 1); renderOcrList(); });
      box.appendChild(div);
    });
  }
  function addOcrFiles(files) {
    Array.prototype.slice.call(files).forEach((f) => {
      if (!/^image\//.test(f.type)) return;
      ocrPages.push({ file: f, url: URL.createObjectURL(f), name: f.name || '사진', status: '대기', text: '' });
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
        const { data } = await worker.recognize(pg.file);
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

  /* ───────────── init wiring ───────────── */
  function init() {
    applyTheme();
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
    $('btnFocus').addEventListener('click', () => {
      R.focus = !R.focus;
      S.focus = R.focus;
      saveSettings();
      $('readerBody').classList.toggle('focus-mode', R.focus);
      $('btnFocus').style.color = R.focus ? 'var(--accent)' : '';
      toast(R.focus ? '포커스 뷰 켜짐' : '포커스 뷰 꺼짐');
    });
    $('btnFocus').style.color = R.focus ? 'var(--accent)' : '';
    $('btnEditText').addEventListener('click', () => {
      if (R.doc) $('textInput').value = R.doc.paras.map((p) => p.text).join('\n');
      $('charCount').textContent = nf($('textInput').value.length) + '자';
      $('langDetect').textContent = langLabel($('textInput').value);
      setMode('edit');
      stopPlayback(false);
    });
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
    $('btnMore').addEventListener('click', () => {
      openSheet('<h3>더보기</h3><div class="sheet-list">' +
        '<button class="sheet-item" data-act="mp3"><span class="si-ico">🎧</span><span>이 글 전체 MP3로 저장</span></button>' +
        '<button class="sheet-item" data-act="wav"><span class="si-ico">💾</span><span>이 글 전체 WAV로 저장</span></button>' +
        '<button class="sheet-item" data-act="sentence"><span class="si-ico">🔉</span><span>지금 문장만 음성 저장</span></button>' +
        '<hr>' +
        '<button class="sheet-item" data-act="rename"><span class="si-ico">✎</span><span>제목 바꾸기</span></button>' +
        '<button class="sheet-item" data-act="copy"><span class="si-ico">⧉</span><span>글 전체 복사</span></button>' +
        '<button class="sheet-item" data-act="txt"><span class="si-ico">⬇</span><span>TXT 파일로 저장</span></button>' +
        '<button class="sheet-item" data-act="save"><span class="si-ico">☆</span><span>보관함에 저장</span></button>' +
        '<hr>' +
        '<button class="sheet-item" data-act="sleep"><span class="si-ico">⏱</span><span>취침 타이머</span></button>' +
        '<button class="sheet-item danger" data-act="close"><span class="si-ico">✕</span><span>읽기 닫기</span></button>' +
        '</div>');
      qsa('#sheetBody .sheet-item').forEach((b) => b.addEventListener('click', async () => {
        const act = b.dataset.act;
        closeSheet();
        if (act === 'mp3') exportAudio('mp3', 'all');
        else if (act === 'wav') exportAudio('wav', 'all');
        else if (act === 'sentence') exportAudio('mp3', 'sentence');
        else if (act === 'copy') { try { await navigator.clipboard.writeText(R.doc.paras.map((p) => p.text).join('\n')); toast('복사했어요'); } catch (e) { toast('복사 실패'); } }
        else if (act === 'txt') downloadText(R.doc.paras.map((p) => p.text).join('\n\n'), (R.doc.title || 'saytext') + '.txt');
        else if (act === 'save') saveToLibrary();
        else if (act === 'sleep') { $('pSleep').click(); }
        else if (act === 'rename') {
          openSheet('<h3>제목 바꾸기</h3><input id="tTitle" class="text-input single" style="margin-top:8px" value="' + esc(R.doc.title) + '">' +
            '<div class="row gap" style="margin-top:10px"><button class="btn primary grow" id="tOk">저장</button><button class="btn ghost" id="tNo">취소</button></div>');
          $('tTitle').focus();
          $('tOk').addEventListener('click', async () => {
            R.doc.title = $('tTitle').value.trim() || R.doc.title;
            $('docTitle').textContent = R.doc.title;
            updatePlayUI();
            await saveToLibrary(true);
            closeSheet();
          });
          $('tNo').addEventListener('click', closeSheet);
        } else if (act === 'close') {
          stopPlayback(false);
          R.doc = null;
          showPlayer(false);
          setMode('edit');
          updatePlayUI();
        }
      }));
    });

    // import: doc
    $('fileDoc').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (f) importFile(f);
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
    $('libSearch').addEventListener('input', refreshLibrary);
    $('libFilter').addEventListener('change', refreshLibrary);

    // settings
    $('rateRange').addEventListener('input', (e) => {
      S.rate = Number(e.target.value);
      $('rateVal').textContent = S.rate.toFixed(2).replace(/0$/, '') + 'x';
      updatePlayUI();
    });
    $('rateRange').addEventListener('change', () => { saveSettings(); });
    $('pitchRange').addEventListener('input', (e) => { S.pitch = Number(e.target.value); $('pitchVal').textContent = S.pitch.toFixed(2); });
    $('pitchRange').addEventListener('change', saveSettings);
    $('rateRange').value = S.rate;
    $('rateVal').textContent = Number(S.rate).toFixed(2).replace(/0$/, '') + 'x';
    $('pitchRange').value = S.pitch;
    $('pitchVal').textContent = Number(S.pitch).toFixed(2);
    $('setFocus').checked = !!S.focus;
    $('setAutoScroll').checked = !!S.autoScroll;
    $('setWordHL').checked = !!S.wordHL;
    $('fontRange').value = S.fontSize;
    $('setFocus').addEventListener('change', (e) => { S.focus = e.target.checked; R.focus = S.focus; saveSettings(); $('readerBody').classList.toggle('focus-mode', S.focus); $('btnFocus').style.color = S.focus ? 'var(--accent)' : ''; });
    $('setAutoScroll').addEventListener('change', (e) => { S.autoScroll = e.target.checked; saveSettings(); });
    $('setWordHL').addEventListener('change', (e) => { S.wordHL = e.target.checked; saveSettings(); });
    $('fontRange').addEventListener('input', (e) => { S.fontSize = Number(e.target.value); applyFont(); });
    $('fontRange').addEventListener('change', saveSettings);
    qsa('#sleepRow .chip').forEach((c) => c.addEventListener('click', () => setSleep(Number(c.dataset.min))));
    qsa('#sleepRow .chip').forEach((c) => c.classList.toggle('active', c.dataset.min === '0'));
    $('btnTestVoice').addEventListener('click', () => speakPhrase('안녕하세요. 지금 목소리로 읽고 있어요. Hello, this is a test.'));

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
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
      else if (e.code === 'ArrowRight') jump(1);
      else if (e.code === 'ArrowLeft') jump(-1);
    });

    // resume last session
    restoreLastSession();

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
      segs: R.segs.slice(0, 12).map((s) => s.lang + '|' + s.text.slice(0, 24))
    });

    // service worker
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      });
    }

    // global engine
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && R.playing) saveDocPos();
    });
    window.addEventListener('beforeunload', () => { if (R.playing) saveDocPos(); });
    updateCount();
    console.log('[SayText] ready');
  }

  async function restoreLastSession() {
    try {
      const last = await idbGet('meta', 'last');
      if (!last || !last.doc || Date.now() - (last.at || 0) > 14 * 86400000) return;
      const box = document.createElement('div');
      box.className = 'card';
      box.innerHTML = '<div class="card-head"><h3>이어서 읽기</h3><button class="mini-btn" id="resumeX">✕</button></div>' +
        '<button class="mini-row" id="resumeGo"><span class="mr-type">' + iconFor(last.doc.type) + '</span><span class="mr-body">' +
        '<span class="mr-title">' + esc(last.doc.title || '') + '</span><span class="mr-sub">' + (last.pos + 1) + '번째 문장부터 · ' + fmtDate(last.at) + '</span></span></button>';
      const composer = $('composer');
      composer.insertBefore(box, composer.firstChild);
      box.querySelector('#resumeX').addEventListener('click', () => box.remove());
      box.querySelector('#resumeGo').addEventListener('click', () => {
        openDoc(last.doc, { pos: last.pos || 0, autoplay: true });
        box.remove();
      });
    } catch (e) {}
  }

  function renderAbout() {
    const kv = $('aboutKv');
    if (!kv) return;
    const hasSynth = 'speechSynthesis' in window;
    kv.innerHTML =
      '<dt>버전</dt><dd>1.0.0</dd>' +
      '<dt>음성 읽기</dt><dd>' + (hasSynth ? '지원 (' + allVoices.length + '개)' : '미지원') + '</dd>' +
      '<dt>음성 인식</dt><dd>' + (SR ? '지원' : '미지원') + '</dd>' +
      '<dt>저장 공간</dt><dd>기기 내부(IndexedDB)</dd>' +
      '<dt>서버</dt><dd>정적 페이지 · 계정 없음</dd>';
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
