"use strict";
/* ============================================================
   مستر — موقع يشرح كتابك زي مدرّس حقيقي
   كل الشغل في المتصفح. المفتاح والكتب محفوظين على الجهاز.
   ============================================================ */

const $  = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const API = 'https://generativelanguage.googleapis.com/v1beta';
const TTS_MODELS = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts', 'gemini-2.5-flash-preview-tts'];
const TEXT_FALLBACK = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-4-hydrogen'];
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/pdf.min.mjs';
const PDFJS_W = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/pdf.worker.min.mjs';
const PDFJS_CMAPS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/cmaps/';
const PDFJS_FONTS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/standard_fonts/';
const JSZIP = 'https://cdn.jsdelivr.net/npm/jszip@3.10.2/dist/jszip.min.js';

const LS = {
  key: 'mr_key', model: 'mr_model2', voice: 'mr_voice', voiceName: 'mr_voice_name',
  dialect: 'mr_dialect', depth: 'mr_depth', voices: 'mr_voices', lastBook: 'mr_last_book',
  borrowedFrom: 'vs_key'
};

const S = { key: '', keys: [], model: 'gemini-3.1-flash-lite', voice: '', voiceName: '', dialect: 'eg', depth: 'normal', book: null, idx: 0, voices: [] };

/* ---------------- tiny helpers ---------------- */
function toast(msg, ms) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), ms || 2600);
}
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function words(t) { return (t || '').trim().split(/\s+/).filter(Boolean).length; }
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

/* ---------------- storage ---------------- */
const DB = (() => {
  let p = null;
  function open() {
    if (!p) p = new Promise((res, rej) => {
      const r = indexedDB.open('mister', 1);
      r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv'); };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    return p;
  }
  async function req(mode, fn) {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction('kv', mode);
      let r;
      try { r = fn(t.objectStore('kv')); } catch (e) { rej(e); return; }
      t.onerror = () => rej(t.error);
      if (r && 'onsuccess' in r) { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }
      else t.oncomplete = () => res(r && r.result);
    });
  }
  return {
    get: k => req('readonly', st => st.get(k)),
    set: (k, v) => req('readwrite', st => st.put(v, k)),
    del: k => req('readwrite', st => st.delete(k)),
    keys: () => req('readonly', st => st.getAllKeys())
  };
})();

function nextKey() {
  const ks = (S.keys || []).filter(Boolean);
  if (ks.length < 2) return false;
  const i = ks.indexOf(S.key);
  const n = ks[(i + 1) % ks.length];
  if (!n || n === S.key) return false;
  S.key = n;
  try { localStorage.setItem(LS.key, n); } catch (e) { }
  return true;
}
function loadSettings() {
  try {
    S.key = localStorage.getItem(LS.key) || '';
    if (!S.key) { const b = localStorage.getItem(LS.borrowedFrom); if (b) { S.key = b; } }
    S.model = localStorage.getItem(LS.model) || S.model;
    S.voice = localStorage.getItem(LS.voice) || '';
    S.voiceName = localStorage.getItem(LS.voiceName) || '';
    S.dialect = localStorage.getItem(LS.dialect) || 'eg';
    S.depth = localStorage.getItem(LS.depth) || 'normal';
    S.voices = JSON.parse(localStorage.getItem(LS.voices) || '[]');
    try { S.keys = JSON.parse(localStorage.getItem('mr_keys') || '[]'); } catch (e2) { S.keys = []; }
    if (S.key && !S.keys.includes(S.key)) S.keys.unshift(S.key);
    if (S.keys.length && !S.key) S.key = S.keys[0];
  } catch (e) { console.warn('settings', e); }
}
function saveSettings() {
  try {
    localStorage.setItem(LS.key, S.key);
    localStorage.setItem(LS.model, S.model);
    localStorage.setItem(LS.voice, S.voice);
    localStorage.setItem(LS.voiceName, S.voiceName);
    localStorage.setItem(LS.dialect, S.dialect);
    localStorage.setItem(LS.depth, S.depth);
  } catch (e) { console.warn('save', e); }
}

/* ---------------- errors ---------------- */
function apiError(status, j) {
  const ej = j && j.error;
  let m = (ej && (ej.message || ej.status)) || ('HTTP ' + status);
  if (ej && ej.status && ej.message && ej.status !== ej.message) m = ej.message + ' [' + ej.status + ']';
  const e = new Error(m); e.status = status; e.raw = j;
  e.notFound = status === 404 || /not found|unsupported|not supported|does not support/i.test(m);
  e.quota = status === 429 || /quota|rate limit|exhausted/i.test(m);
  e.auth = status === 401 || status === 403 || /api key|api_key|permission/i.test(m);
  e.retryable = status >= 500 || status === 429 || /UNAVAILABLE|overload|high demand|try again/i.test(m);
  return e;
}
function friendly(e) {
  if (!e) return 'حصل خطأ مش معروف.';
  const m0 = String((e && e.message) || '');
  if (e.auth) return 'المفتاح مش مظبوط أو مش مفعّل. افتح الإعدادات وجرّبه تاني.';
  if (e.quota) {
    const m = /retry in ([0-9hms.\s]+)/i.exec(e.message || '');
    const when = m ? m[1].trim() : '';
    return 'خلص الحد المسموح للنهاردة على المفتاح ده' + (when ? ' — جوجل بتقول جرّب تاني بعد ' + when : '') + '. الدروس اللي خلصت محفوظة عندك، ولسه هتلاقيها زي ما هي.';
  }
  if (/^HTTP 4\d\d$/.test(m0)) return 'جوجل رفض الطلب. لو ده أول استخدام، افتح الإعدادات ودوس «جرّبه» على المفتاح، أو غيّر الموديل. (' + m0 + ')';
  if (/Failed to fetch|NetworkError|load failed/i.test(e.message || '')) return 'النت قطع. جرّب تاني.';
  return e.message || 'حصل خطأ.';
}

/* ---------------- model calls ---------------- */
async function postJSON(path, body, timeoutMs) {
  const tries = Math.max(1, (S.keys || []).length);
  let lastErr = null;
  for (let a = 0; a < tries; a++) {
    try { return await postJSONOnce(path, body, timeoutMs); }
    catch (e) {
      lastErr = e;
      if ((e && (e.quota || e.auth)) && nextKey()) continue;
      throw e;
    }
  }
  throw lastErr || new Error('HTTP 429');
}
async function postJSONOnce(path, body, timeoutMs) {
  const c = new AbortController();
  const to = setTimeout(() => c.abort(), timeoutMs || 90000);
  let r;
  try {
    r = await fetch(API + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': S.key },
      body: JSON.stringify(body),
      signal: c.signal
    });
  } catch (e) {
    clearTimeout(to);
    const err = new Error(c.signal.aborted ? 'الطلب خد وقت أطول من اللازم' : 'فشل الاتصال بجوجل');
    err.retryable = true; err.aborted = c.signal.aborted;
    throw err;
  }
  clearTimeout(to);
  const j = await r.json().catch(() => null);
  if (!r.ok) throw apiError(r.status, j);
  return j;
}
async function getJSON(path) {
  const r = await fetch(API + path, { headers: { 'x-goog-api-key': S.key } });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw apiError(r.status, j);
  return j;
}
function textOf(j) {
  if (!j || typeof j !== 'object') return '';
  if (typeof j.output_text === 'string' && j.output_text.trim()) return j.output_text.trim();
  const parts = [];
  const steps = j.steps || j.outputs || [];
  if (Array.isArray(steps)) {
    steps.forEach(st => {
      const content = st && (st.content || st.parts);
      if (typeof content === 'string') parts.push(content);
      else if (Array.isArray(content)) content.forEach(c => {
        if (!c) return;
        if (typeof c === 'string') parts.push(c);
        else if (typeof c.text === 'string') parts.push(c.text);
        else if (c.type === 'text' && typeof c.data === 'string') parts.push(c.data);
      });
    });
  }
  if (parts.length) return parts.join('').trim();
  return deepText(j, []).join('\n').trim();
}
function deepText(o, out) {
  out = out || [];
  if (!o || typeof o !== 'object') return out;
  if (Array.isArray(o)) { o.forEach(x => deepText(x, out)); return out; }
  if (typeof o.text === 'string' && o.text.trim()) out.push(o.text);
  Object.keys(o).forEach(k => { if (k !== 'text') deepText(o[k], out); });
  return out;
}
async function callText(system, user, opt) {
  opt = opt || {};
  const chain = [S.model].concat(TEXT_FALLBACK.filter(m => m !== S.model));
  let lastErr = null;
  for (const model of chain) {
    const to = opt.timeout || 90000;
    try {
      const j = await postJSON('/models/' + model + ':generateContent', {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { maxOutputTokens: opt.maxTokens || 4096, responseMimeType: 'application/json' }
      }, to);
      const t = textOf(j);
      if (t) return t;
      lastErr = new Error('رد فاضي من الموديل');
    } catch (e) {
      lastErr = e;
      if (e.auth) throw e;
    }
    const base = { model, input: user, system_instruction: system, generation_config: { max_output_tokens: opt.maxTokens || 4096 } };
    const bodies = [];
    if (opt.schema) bodies.push(Object.assign({}, base, { response_format: { type: 'text', mime_type: 'application/json', schema: opt.schema } }));
    bodies.push(Object.assign({}, base, { response_format: { type: 'text', mime_type: 'application/json' } }));
    for (const body of bodies) {
      try {
        const j = await postJSON('/interactions', body, to);
        const t = textOf(j);
        if (t) return t;
      } catch (e) {
        lastErr = e;
        if (e.auth) throw e;
        if (e.notFound) break;
      }
    }
  }
  throw lastErr || new Error('مفيش موديل رد');
}

async function callVision(system, user, images, opt) {
  opt = opt || {};
  const chain = [S.model].concat(TEXT_FALLBACK.filter(m => m !== S.model));
  let lastErr = null;
  for (const model of chain) {
    try {
      const parts = [{ text: user }].concat(images.map(b64 => ({ inline_data: { mime_type: 'image/jpeg', data: b64 } })));
      const j = await postJSON('/models/' + model + ':generateContent', {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts }],
        generationConfig: { maxOutputTokens: opt.maxTokens || 4096, responseMimeType: 'application/json' }
      }, opt.timeout || 120000);
      const t = textOf(j);
      if (t) return t;
      lastErr = new Error('رد فاضي من الموديل');
    } catch (e) { lastErr = e; if (e.auth || e.quota) throw e; }
    try {
      const content = [{ type: 'text', text: user }].concat(images.map(b64 => ({ type: 'image', mime_type: 'image/jpeg', data: b64 })));
      const j2 = await postJSON('/interactions', {
        model,
        system_instruction: system,
        input: [{ type: 'user_input', content }],
        response_format: { type: 'text', mime_type: 'application/json' },
        generation_config: { max_output_tokens: opt.maxTokens || 4096 }
      }, opt.timeout || 120000);
      const t2 = textOf(j2);
      if (t2) return t2;
      lastErr = new Error('رد فاضي من الموديل');
    } catch (e2) { lastErr = e2; if (e2.auth || e2.quota) throw e2; }
  }
  throw lastErr || new Error('مفيش موديل رد');
}


/* streaming: same request, but text arrives as it is written */
async function streamModel(system, user, images, opt, onDelta) {
  opt = opt || {};
  const first = opt.prefer || S.model;
  const chain = [first].concat(TEXT_FALLBACK.filter(m => m !== first));
  let lastErr = null;
  for (const model of chain) {
    const parts = [{ text: user }].concat((images || []).map(b64 => ({ inline_data: { mime_type: 'image/jpeg', data: b64 } })));
    const c = new AbortController();
    const to = setTimeout(() => c.abort(), opt.timeout || 120000);
    let r;
    try {
      r = await fetch(API + '/models/' + model + ':streamGenerateContent?alt=sse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': S.key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts }],
          generationConfig: { maxOutputTokens: opt.maxTokens || 4096, responseMimeType: 'application/json' }
        }),
        signal: c.signal
      });
    } catch (e) {
      clearTimeout(to); lastErr = e; continue;
    }
    clearTimeout(to);
    if (!r.ok) {
      const j = await r.json().catch(() => null);
      const e = apiError(r.status, j);
      lastErr = e;
      if ((e.quota || e.auth) && nextKey()) { /* retry same model with the next key */ }
      else if (e.auth) throw e;
      continue;
    }
    const rd = r.body.getReader();
    const dec = new TextDecoder();
    let buf = '', full = '';
    while (true) {
      const { done, value } = await rd.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const ln of lines) {
        const s = ln.trim();
        if (!s.startsWith('data:')) continue;
        const payload = s.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const j = JSON.parse(payload);
          const t = textOf(j);
          if (t) { full += t; if (onDelta) onDelta(t, full); }
        } catch (e) { }
      }
    }
    if (full.trim()) return full;
    lastErr = new Error('رد فاضي من الموديل');
  }
  throw lastErr || new Error('مفيش موديل رد');
}

/* ---------------- audio ---------------- */
function b64ToBytes(b64) {
  const bin = atob(b64); const n = bin.length; const a = new Uint8Array(n);
  for (let i = 0; i < n; i++) a[i] = bin.charCodeAt(i);
  return a;
}
function findAudioB64(o) {
  let best = '';
  (function walk(x) {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) { x.forEach(walk); return; }
    Object.keys(x).forEach(k => {
      const v = x[k];
      if (typeof v === 'string' && v.length > 2000 && /^[A-Za-z0-9+/=\s]+$/.test(v.slice(0, 200))) {
        if (v.length > best.length) best = v;
      } else if (typeof v === 'object') walk(v);
    });
  })(o);
  return best;
}
function pcmToWav(pcm, rate) {
  rate = rate || 24000;
  const ab = new ArrayBuffer(44 + pcm.length); const dv = new DataView(ab);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); dv.setUint32(4, 36 + pcm.length, true); w(8, 'WAVE');
  w(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true); dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true);
  dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  w(36, 'data'); dv.setUint32(40, pcm.length, true);
  new Uint8Array(ab, 44).set(pcm);
  return new Uint8Array(ab);
}
function asWav(bytes) {
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) return bytes;
  return pcmToWav(bytes, 24000);
}
function concatWav(list) {
  const pcm = [];
  let total = 0;
  list.forEach(b => {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let off = 12, len = 0, start = 44;
    while (off + 8 <= b.byteLength) {
      const id = String.fromCharCode(b[off], b[off + 1], b[off + 2], b[off + 3]);
      const sz = dv.getUint32(off + 4, true);
      if (id === 'data') { len = sz; start = off + 8; break; }
      off += 8 + sz + (sz % 2);
    }
    if (!len) len = b.byteLength - 44;
    pcm.push(b.subarray(start, start + len)); total += len;
  });
  const all = new Uint8Array(total); let at = 0;
  pcm.forEach(p => { all.set(p, at); at += p.length; });
  return pcmToWav(all, 24000);
}
function splitSpeech(text, max) {
  max = max || 1100;
  const clean = String(text).replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return [clean];
  const parts = []; let buf = '';
  clean.split(/(?<=[.!؟?،:])\s+/).forEach(s => {
    if ((buf + ' ' + s).trim().length > max && buf) { parts.push(buf.trim()); buf = s; }
    else buf = (buf + ' ' + s).trim();
  });
  if (buf) parts.push(buf.trim());
  return parts;
}
async function ttsOnce(model, text, voice, style) {
  const body = {
    model,
    response_format: { type: 'audio', mime_type: 'audio/wav' },
    generation_config: { speech_config: [{ voice }] },
    input: [{ type: 'user_input', content: [{ type: 'text', text, annotations: [{ type: 'speech_metadata', style }] }] }]
  };
  let j;
  try {
    j = await postJSON('/interactions', body, 60000);
  } catch (e) {
    if (e.status === 400 && /annotation|user_input|input|content|speech_metadata/i.test(e.message || '')) {
      j = await postJSON('/interactions', {
        model,
        response_format: body.response_format,
        generation_config: body.generation_config,
        input: text
      }, 60000);
    } else throw e;
  }
  const b64 = findAudioB64(j);
  if (!b64) throw new Error('الرد رجع من غير صوت');
  return asWav(b64ToBytes(b64));
}
async function ttsClassic(text, voice) {
  const body = {
    contents: [{ parts: [{ text }] }],
    generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } }
  };
  const j = await postJSON('/models/gemini-2.5-flash-preview-tts:generateContent', body, 60000);
  const p = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts && j.candidates[0].content.parts[0];
  const inline = p && (p.inlineData || p.inline_data);
  if (!inline || !inline.data) throw new Error('الرد رجع من غير صوت');
  return asWav(b64ToBytes(inline.data));
}
const TTS_STYLE = 'warm, friendly Egyptian teacher explaining to one student, natural unhurried pacing, clear and human, not robotic';
async function speakText(text, voice) {
  const chunks = splitSpeech(text);
  const out = [];
  for (let i = 0; i < chunks.length; i++) {
    let got = null, lastErr = null;
    for (const model of TTS_MODELS) {
      try { got = await ttsOnce(model, chunks[i], voice, TTS_STYLE); break; }
      catch (e) {
        lastErr = e;
        if (e.auth || e.quota) throw e;
        console.warn('tts fallback', model, e.message);
      }
    }
    if (!got) {
      try { got = await ttsClassic(chunks[i], voice); }
      catch (e) { throw lastErr || e; }
    }
    out.push(got);
  }
  return out.length === 1 ? out[0] : concatWav(out);
}

/* ---------------- file reading ---------------- */
function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = () => res(); s.onerror = () => rej(new Error('تعذر تحميل أداة مساعدة من النت'));
    document.head.appendChild(s);
  });
}
async function loadJSZip() {
  if (!window.JSZip) await loadScript(JSZIP);
  return window.JSZip;
}
function buildLine(items) {
  const ar = items.reduce((n, it) => n + (it.str.match(/[\u0600-\u06FF\uFB50-\uFEFF]/g) || []).length, 0);
  const la = items.reduce((n, it) => n + (it.str.match(/[A-Za-z0-9]/g) || []).length, 0);
  const rtl = ar >= la && ar > 0;
  const arr = items.slice().sort((a, b) => rtl ? (b.x - a.x) : (a.x - b.x));
  let out = '', prev = null;
  arr.forEach(it => {
    const s = it.str;
    if (!s) return;
    if (prev) {
      const gap = rtl ? (prev.x - (it.x + (it.w || 0))) : (it.x - (prev.x + (prev.w || 0)));
      const fs = it.h || 10;
      if (gap > fs * 0.3 && !/\s$/.test(out) && !/^\s/.test(s)) out += ' ';
    }
    out += s;
    prev = it;
  });
  return out;
}
/* بعض المتصفحات القديمة (خصوصًا على أندرويد) مش عندها الدوال الجديدة
   اللي pdf.js بيستخدمها، فبنحطها قبل ما نحمّل المكتبة. */
function ensureTypedArrayExtras() {
  const U = Uint8Array.prototype;
  if (!U.toHex) Object.defineProperty(U, 'toHex', {
    value: function () { let s = ''; for (let i = 0; i < this.length; i++) s += (this[i] < 16 ? '0' : '') + this[i].toString(16); return s; },
    writable: true, configurable: true
  });
  if (!U.toBase64) Object.defineProperty(U, 'toBase64', {
    value: function () { let s = ''; for (let i = 0; i < this.length; i++) s += String.fromCharCode(this[i]); return btoa(s); },
    writable: true, configurable: true
  });
  if (!U.setFromHex) Object.defineProperty(U, 'setFromHex', {
    value: function (hex) { const n = Math.min(this.length, Math.floor(hex.length / 2)); for (let i = 0; i < n; i++) this[i] = parseInt(hex.substr(i * 2, 2), 16); return { read: n * 2, written: n }; },
    writable: true, configurable: true
  });
  if (!U.setFromBase64) Object.defineProperty(U, 'setFromBase64', {
    value: function (b64) { const bin = atob(b64); const n = Math.min(this.length, bin.length); for (let i = 0; i < n; i++) this[i] = bin.charCodeAt(i); return { read: b64.length, written: n }; },
    writable: true, configurable: true
  });
  if (!Uint8Array.fromHex) Uint8Array.fromHex = function (hex) { const a = new Uint8Array(Math.floor(hex.length / 2)); a.setFromHex(hex); return a; };
  if (!Uint8Array.fromBase64) Uint8Array.fromBase64 = function (b64) { const bin = atob(b64); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return a; };
  if (!Array.prototype.at) Object.defineProperty(Array.prototype, 'at', {
    value: function (i) { i = Math.trunc(i) || 0; if (i < 0) i += this.length; return (i < 0 || i >= this.length) ? undefined : this[i]; },
    writable: true, configurable: true
  });
}
async function pdfText(file, onProg) {
  ensureTypedArrayExtras();
  const pdfjs = await import(PDFJS);
  pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_W;
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    const lines = [];
    let cur = null;
    (tc.items || []).forEach(it => {
      if (!it.str || !it.str.trim()) return;
      const tr = it.transform || [1, 0, 0, 1, 0, 0];
      const x = tr[4], y = tr[5], h = Math.abs(tr[3]) || 10;
      const item = { str: it.str, x, w: it.width || 0, h };
      if (cur && Math.abs(cur.y - y) <= Math.max(2, h * 0.5)) cur.items.push(item);
      else { cur = { y, items: [item] }; lines.push(cur); }
    });
    lines.sort((a, b) => b.y - a.y);
    pages.push(lines.map(l => buildLine(l.items)).join('\n'));
    page.cleanup();
    if (onProg && (i % 5 === 0 || i === doc.numPages)) onProg(i, doc.numPages);
  }
  return { text: pages.join('\n\n'), pages: doc.numPages };
}
function tidyText(t) {
  return String(t || '')
    .normalize('NFKC')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u200e\u200f\u202a-\u202e]/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n');
}
async function epubText(file) {
  const JSZip = await loadJSZip();
  const zip = await JSZip.loadAsync(file);
  const contF = zip.file('META-INF/container.xml');
  if (!contF) throw new Error('الملف مش EPUB سليم');
  const cont = new DOMParser().parseFromString(await contF.async('string'), 'application/xml');
  const rf = cont.querySelector('rootfile');
  const opfPath = rf && rf.getAttribute('full-path');
  if (!opfPath) throw new Error('مش لاقي محتوى الكتاب');
  const base = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
  const opf = new DOMParser().parseFromString(await zip.file(opfPath).async('string'), 'application/xml');
  const items = {};
  Array.from(opf.getElementsByTagName('item')).forEach(it => { items[it.getAttribute('id')] = it.getAttribute('href'); });
  const spine = Array.from(opf.getElementsByTagName('itemref')).map(r => items[r.getAttribute('idref')]).filter(Boolean);
  const parts = [];
  for (const href of spine) {
    const p = base + href;
    const f = zip.file(p) || zip.file(decodeURIComponent(p));
    if (!f) continue;
    const html = await f.async('string');
    const d = new DOMParser().parseFromString(html, 'text/html');
    Array.from(d.querySelectorAll('script,style,nav')).forEach(n => n.remove());
    const t = ((d.body && (d.body.textContent || '')) || '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    if (t.length > 150) parts.push(t);
  }
  return { text: parts.join('\n\n'), pages: spine.length };
}
async function docxText(file) {
  const JSZip = await loadJSZip();
  const zip = await JSZip.loadAsync(file);
  const f = zip.file('word/document.xml');
  if (!f) throw new Error('الملف مش DOCX سليم');
  const xml = await f.async('string');
  const d = new DOMParser().parseFromString(xml, 'application/xml');
  const paras = Array.from(d.getElementsByTagName('w:p')).map(p =>
    Array.from(p.getElementsByTagName('w:t')).map(t => t.textContent).join('')
  );
  return { text: paras.join('\n'), pages: paras.length };
}
async function openPdf(bytes) {
  const pdfjs = await import(PDFJS);
  pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_W;
  // pdf.js transfers the buffer to its worker, which detaches the caller's copy.
  // Always hand it a fresh slice so the stored book bytes stay usable.
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return await pdfjs.getDocument({
    data: copy,
    isEvalSupported: false,
    cMapUrl: PDFJS_CMAPS,
    cMapPacked: true,
    standardFontDataUrl: PDFJS_FONTS,
    useSystemFonts: true
  }).promise;
}
async function pdfProbe(bytes) {
  const doc = await openPdf(bytes);
  const n = doc.numPages;
  let chars = 0, probe = Math.min(4, n);
  for (let i = 1; i <= probe; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    chars += (tc.items || []).map(it => it.str || '').join('').replace(/\s/g, '').length;
    page.cleanup();
  }
  return { pages: n, charsPerPage: chars / Math.max(1, probe) };
}
async function renderPages(bytes, from, to, onProg) {
  ensureTypedArrayExtras();
  const doc = await openPdf(bytes);
  const out = [];
  const total = to - from + 1;
  for (let p = from; p <= to; p++) {
    const page = await doc.getPage(p);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(1.8, 1000 / base.width);
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, canvas, viewport: vp }).promise;
    let url = '';
    try { url = canvas.toDataURL('image/jpeg', 0.76); } catch (e) { url = ''; }
    page.cleanup();
    const b64 = url && url.indexOf(',') > 0 ? url.slice(url.indexOf(',') + 1) : '';
    if (!b64 || b64.length < 500) throw new Error('الصفحة دي مش راضية تترسم على الجهاز ده، جرّب تفتحها تاني');
    out.push(b64);
    if (onProg) onProg(p - from + 1, total);
  }
  try { doc.destroy(); } catch (e) { }
  return out;
}
async function readBook(file, onProg) {
  const name = file.name || 'كتاب';
  const low = name.toLowerCase();
  const title = name.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim() || 'كتاب';
  if (low.endsWith('.pdf')) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const probe = await pdfProbe(bytes);
    if (probe.charsPerPage < 60) {
      let plan = null;
      try { plan = await planScan(bytes, probe.pages); } catch (e) { console.warn('plan failed', e && e.message); }
      return { title: (plan && plan.title) || title, text: '', pages: probe.pages, mode: 'scan', bytes, plan: plan && plan.lessons };
    }
    const r = await pdfText(file, onProg);
    return { title, text: tidyText(r.text), pages: probe.pages, mode: 'text', bytes };
  }
  let r;
  if (low.endsWith('.epub')) r = await epubText(file);
  else if (low.endsWith('.docx')) r = await docxText(file);
  else r = { text: await file.text(), pages: 0 };
  return { title, text: tidyText(r.text), pages: r.pages || 0, mode: 'text' };
}

/* the book's own structure: read the cover + contents and take the real lesson list */
async function planScan(bytes, pages) {
  if (!S.key) return null;
  const upto = Math.min(pages, 8);
  const imgs = await renderPages(bytes, 1, upto);
  if (!imgs.length) return null;
  const sys = `انت بتقرا كتاب مدرسي مصري عشان تحدد دروسه زي ما هي في الكتاب.

هتوصلك صور أول صفحات الكتاب (غلاف، مقدمة، فهرس المحتويات). دور على الفهرس الأول. رجّع JSON بس:
{"title":"اسم الكتاب زي ما هو مكتوب على الغلاف","lessons":[{"title":"عنوان الدرس زي ما هو في الفهرس","from":1,"to":4}]}

قواعد:
- خد العناوين من الفهرس لو موجود، بالنص زي ما هو، من غير ترقيم زيادة.
- "from" و"to" أرقام صفحات حقيقية من 1 لعدد صفحات الكتاب، مرتبة تصاعدي، ومفيش تداخل بين درس ودرس، ومفيش فراغات.
- عدد الدروس زي ما الفهرس بيقول. لو مفيش فهرس، اقسم على العناوين الكبيرة اللي شوفتها.
- لو مش شايف فهرس ولا عناوين واضحة، رجّع {"lessons":[]} ومتخترعش.`;
  const user = `عدد صفحات الكتاب ${pages}. الصور من صفحة 1 لـ ${upto}.`;
  const raw = await callVision(sys, user, imgs, { maxTokens: 1400, timeout: 90000 });
  const j = parseJSON(raw);
  let list = Array.isArray(j.lessons) ? j.lessons : [];
  list = list.map(x => ({
    title: String((x && x.title) || '').trim().slice(0, 90),
    from: Math.max(1, Math.round(Number(x && x.from))),
    to: Math.min(pages, Math.round(Number(x && x.to)))
  })).filter(x => x.title && x.from >= 1 && x.to >= x.from && x.from <= pages);
  list.sort((a, b) => a.from - b.from);
  const out = [];
  let next = 1;
  for (const l of list) {
    if (l.from > next) l.from = next;
    if (l.to < l.from) continue;
    out.push(l); next = l.to + 1;
  }
  if (out.length && out[out.length - 1].to < pages) out[out.length - 1].to = pages;
  if (out.length < 2) return null;
  const title = String(j.title || '').trim();
  return { title: (title && title.length > 2 && !/كتاب|book/i.test(title) ? title : ''), lessons: out };
}

/* ---------------- splitting into lessons ---------------- */
function cleanTitle(t) {
  return t.replace(/\s+/g, ' ').replace(/^[\s\-–—.:]+|[\s\-–—.:]+$/g, '').slice(0, 90);
}
function splitByPages(n, per) {
  per = per || 4;
  const out = [];
  for (let a = 1; a <= n; a += per) {
    const b = Math.min(n, a + per - 1);
    out.push({ title: 'الدرس ' + (out.length + 1), pages: [a, b], text: '' });
  }
  return out;
}
function splitIntoLessons(raw) {
  const text = String(raw).replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  const lines = text.split('\n');
  const headRe = /^\s*(?:الفصل|الباب|الوحدة|الدرس|المبحث|القسم|المحاضرة|chapter|unit|part|lesson|section)\b.{0,80}$/i;
  const numRe = /^\s*(?:\d{1,3}|[IVXLC]{1,6})\s*[-–.)]?\s+\S.{2,70}$/;
  const marks = [];
  lines.forEach((ln, i) => {
    const t = ln.trim();
    if (!t || t.length > 80) return;
    if (headRe.test(t) || (numRe.test(t) && words(t) <= 10)) marks.push({ i, t: cleanTitle(t) });
  });
  let cuts = null;
  if (marks.length >= 3) {
    const gaps = marks.slice(1).map((m, k) => m.i - marks[k].i);
    const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    if (avg >= 8) cuts = marks;
  }
  const out = [];
  if (cuts) {
    if (cuts[0].i > 8) out.push({ title: 'المقدمة', text: lines.slice(0, cuts[0].i).join('\n') });
    cuts.forEach((m, k) => {
      const end = k + 1 < cuts.length ? cuts[k + 1].i : lines.length;
      out.push({ title: m.t || ('الدرس ' + (k + 1)), text: lines.slice(m.i, end).join('\n') });
    });
  } else {
    const paras = text.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
    let buf = [], w = 0, n = 1;
    const flush = () => {
      if (!buf.length) return;
      const body = buf.join('\n\n');
      const first = cleanTitle(buf[0].split(/[.؟!\n]/)[0] || '');
      out.push({ title: (first.length > 8 ? first.slice(0, 60) : 'الجزء ' + n), text: body });
      n++; buf = []; w = 0;
    };
    paras.forEach(p => {
      buf.push(p); w += words(p);
      if (w >= 750) flush();
    });
    flush();
  }
  const lessons = out
    .map((l, i) => ({ title: cleanTitle(l.title) || ('الدرس ' + (i + 1)), text: l.text.trim() }))
    .filter(l => words(l.text) >= 60);
  if (!lessons.length) lessons.push({ title: 'الكتاب', text: text });
  return lessons.slice(0, 120);
}

/* ---------------- prompts ---------------- */
function teacherSystem() {
  const lang = S.dialect === 'msa'
    ? 'بالعربي الفصيح المبسّط (فصحى سهلة قريبة من كلام الطلبة)'
    : 'بالعامية المصرية';
  const depth = {
    short: 'خلّي الشرح مركّز: أهم الأفكار بس، من غير لف ودوران',
    normal: 'خلّي الشرح متوسط الطول: فكرة فكرة، كل واحدة متفسّرة',
    deep: 'خلّي الشرح مفصّل: فكّك كل فكرة، واشرح ليه وإزاي، ورد على اللي ممكن يلخبط الطالب'
  }[S.depth] || '';
  return `انت "المستر": مدرّس خصوصي مصري شغال مع طالب واحد قاعد جنبه على نفس المكتب.

شخصيتك: صبور، دافي، بتحب المادة، وبتشرح زي حد بيفهمك — مش زي حد بيقرا من كتاب.

قواعد الشرح:
- الكلام ${lang}.
- ابدأ من اللي الطالب عارفه، وبعدين ابني عليه.
- كل جملة لازم تضيف معلومة من النص نفسه. ممنوع كلام عام عن "أهمية الموضوع" أو "في عالم اليوم".
- اشرح "ليه" و"إزاي"، مش "إيه" بس. لو في سبب ونتيجة، وضّحهم.
- ده تدريس مش تلخيص: امشي مع الطالب في الدرس نفسه سطر بسطر، فسّر كل فكرة في الصفحة، واربطها باللي قبلها. ممنوع تقول "الدرس بيتكلم عن" — اتكلم انت عن الموضوع نفسه. لو الصفحة فيها تاريخ أو رقم أو خريطة أو رسم، اقراه وفسّره.
- خد بيد الطالب: بعد كل فكرة كبيرة، اسأله سؤال تفكير قصير جوه الشرح (سطر واحد) وبعدين جاوب عليه انت.
- استخدم مثال من حياة طالب مصري في العشرينات (موبايل، مواصلات، مطبخ، مذاكرة، شغل، سوق).
- لو النص فيه مصطلح، فكّه بكلام بسيط الأول وبعدين هات اسمه.
- لو النص ناقص أو غامض، قول كده في "note" بصراحة.
- ${depth}.
- الشغل الأول: لو الطالب طلب حاجة محددة (شرح، امتحان، تلخيص، حل)، اعملها من غير لف. الكلام التحفيزي أو النصيحة جملة واحدة على الأكثر في أول الكلام، وممنوع تحل محل الشغل. ممنوع تقول للطالب يستريح أو يشرب مية أو ياخد بريك إلا لو هو سأل عن التعب.
- متستخدمش رموز ماركداون ولا نجوم ولا شرطات في أول السطر.
- "narration" هو النص اللي هيتقرا بصوت عالي: كلام متصل، جمل قصيرة، من غير أقواس ولا شرطات ولا أرقام ولا رموز، من ١٥٠ لـ ٢٥٠ كلمة، بنفس روح شرحك.`;
}
const LESSON_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    hook: { type: 'string' },
    narration: { type: 'string' },
    sections: { type: 'array', items: { type: 'object', properties: { page: { type: 'integer' }, head: { type: 'string' }, body: { type: 'string' }, board: { type: 'array', items: { type: 'object', properties: { say: { type: 'string' }, ops: { type: 'array', items: { type: 'object', properties: { k: { type: 'string' }, text: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, x1: { type: 'number' }, y1: { type: 'number' }, x2: { type: 'number' }, y2: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' }, r: { type: 'number' }, points: { type: 'array', items: { type: 'array', items: { type: 'number' } } } }, required: ['k'] } } }, required: ['say', 'ops'] } } }, required: ['head', 'body'] } },
    terms: { type: 'array', items: { type: 'object', properties: { t: { type: 'string' }, d: { type: 'string' } }, required: ['t', 'd'] } },
    example: { type: 'string' },
    exam: { type: 'array', items: { type: 'string' } },
    quiz: { type: 'array', items: { type: 'object', properties: { q: { type: 'string' }, opts: { type: 'array', items: { type: 'string' } }, a: { type: 'integer' }, why: { type: 'string' } }, required: ['q', 'opts', 'a', 'why'] } },
    exercises: { type: 'array', items: { type: 'object', properties: { q: { type: 'string' }, how: { type: 'array', items: { type: 'string' } }, answer: { type: 'string' } }, required: ['q', 'how', 'answer'] } },
    board: { type: 'array', items: { type: 'object', properties: { say: { type: 'string' }, ask: { type: 'object', properties: { q: { type: 'string' }, a: { type: 'string' } } }, mark: { type: 'object', properties: { page: { type: 'number' }, x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' } } }, ops: { type: 'array', items: { type: 'object', properties: { k: { type: 'string' }, text: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, x1: { type: 'number' }, y1: { type: 'number' }, x2: { type: 'number' }, y2: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' }, r: { type: 'number' }, points: { type: 'array', items: { type: 'array', items: { type: 'number' } } } }, required: ['k'] } } }, required: ['say', 'ops'] } },
    note: { type: 'string' }
  },
  required: ['title', 'hook', 'narration', 'sections', 'terms', 'example', 'exam', 'quiz', 'exercises', 'board', 'note']
};
const SCHEMA = `رجّع JSON بالمفاتيح دي بالظبط ومفيش أي كلام براها:
{
 "title": "عنوان الدرس بكلامك، ٦ كلمات أو أقل",
 "hook": "سؤال أو موقف بيشد الطالب، سطرين",
 "narration": "نص كلام المستر اللي هيتقرا بصوته",
 "sections": [{"page": 1, "head": "عنوان الصفحة بكلامك", "body": "شرح مطوّل للصفحة دي", "board": [{"say": "جملة بتتقال وانت بترسم", "ops": [{"k": "title", "text": "عنوان", "x": 0.9, "y": 0.14}, {"k": "box", "x": 0.55, "y": 0.3, "w": 0.35, "h": 0.12, "text": "اسم العنصر"}, {"k": "arrow", "x1": 0.5, "y1": 0.36, "x2": 0.35, "y2": 0.36}]}]}],
 "terms": [{"t": "المصطلح", "d": "معناه بكلام بسيط"}],
 "example": "مثال واحد من الحياة اليومية",
 "exam": ["نصيحة للامتحان", "نصيحة تانية"],
 "quiz": [{"q": "سؤال", "opts": ["اختيار ١", "اختيار ٢", "اختيار ٣", "اختيار ٤"], "a": 0, "why": "ليه الإجابة دي صح"}],
 "exercises": [{"q": "نص التمرين أو سؤال التقويم زي ما هو في الكتاب", "how": ["الخطوة الأولى في الحل", "الخطوة التانية", "الخطوة التالتة"], "answer": "الإجابة النهائية"}],
 "board": [{"say": "جملة قصيرة بتتقال وانت بترسم", "ops": [{"k": "title", "text": "عنوان الدرس", "x": 0.9, "y": 0.15}, {"k": "arrow", "x1": 0.2, "y1": 0.4, "x2": 0.6, "y2": 0.6}], "ask": {"q": "سؤال تسأله للطالب وتستنى إجابته", "a": "الإجابة اللي توضحله بعد ما يحاول"}, "mark": {"page": 1, "x": 0.1, "y": 0.2, "w": 0.8, "h": 0.12}}],
 "note": "أي حاجة ناقصة أو غامضة في النص، أو نص فاضي"
}
"sections": واحدة لكل صفحة من صفحات الدرس، بالترتيب، وكل واحدة فيها "page" رقم الصفحة الحقيقية في الكتاب.
كل section دي شرح للصفحة نفسها: اقرا اللي مكتوب فيها بالظبط، واشرحه هو، بكلماته ومصطلحاته وأمثلته. اقتبس جملة أو مصطلح من الصفحة بين علامتي تنصيص لو يساعد، وفسّره. ممنوع تلخيص الموضوع من برة الكتاب، وممنوع تقفز صفحة.
طول الشرح يتبع الكتاب: كل صفحة ليها شرح حوالي دقيقة ونص كلام (١٥٠ لـ ٢٢٠ كلمة)، ولو الصفحة فيها فقرة طويلة أو رسم أو خريطة، فسّرها كلها. الصفحة اللي محتواها قليل (صورة أو عنوان أو صفحة تمارين) ينفع شرحها يكون أقصر، وممنوع تحشو كلام زيادة.
"board" جوه كل section: رسمة متحركة للفكرة اللي في الصفحة دي، ومن ٥ لـ ٨ خطوات بالظبط (أقل من ٥ مرفوض، وكل خطوة ترسم حاجة واحدة جديدة). جملة "say" في كل خطوة لازم تكون عربي سليم زي ما المدرس بيقولها بصوته: كلمات كاملة حقيقية، ممنوع كلمة ملزوقة في كلمة، وممنوع كلمة مخترعة، وجملة واحدة قصيرة (٨ لـ ١٤ كلمة). استخدم أشكال مكتوب جواها ({"k":"box","text":"..."} أو {"k":"circle","text":"..."})، وأسهم للسبب والنتيجة، وخط زمني لو الصفحة فيها تواريخ. ممنوع مستطيل أو دايرة من غير "text"، وممنوع خطوة من غير رسم جديد، وممنوع خطوتين يرَسموا نفس الحاجة.
وأربع أسئلة بالظبط في quiz، وأسئلة على نفس الصفحات دي.
"board": دي السبورة اللي بترسم عليها وانت بتشرح. الرسمة لازم تكون رسمة للمعنى اللي في الدرس، مش مستطيل فاضي.
اختار الشكل اللي يوصّل الفكرة: خط زمني (تواريخ بالترتيب)، أو سهم من سبب لنتيجة، أو مقارنة عمودين، أو خريطة مبسطة، أو هرم/مدرج.
اعمل من ٥ لـ ٨ خطوات بالترتيب، كل خطوة فيها "say" (جملة قصيرة بتقولها وانت بترسم) و"ops" (اللي بترسمه في الخطوة دي). كل خطوة لازم ترسم حاجة جديدة باينة: شكل جديد، أو كلمة جديدة جوه شكل، أو سهم جديد بين حاجتين.
قواعد مهمة:
- أي مستطيل أو دايرة لازم يكون معاه "text" جواه، عشان يطلع الشكل وعليه اسمه. ممنوع مستطيل أو دايرة من غير كلام.
- أي سهم لازم يوصّل بين حاجتين مكتوبين، أو يكون جنبه كلام.
- "title" مرة واحدة بس في أول خطوة.
أنواع الرسم: {"k":"title","text","x","y"} عنوان كبير، {"k":"write","text","x","y"} كتابة، {"k":"arrow","x1","y1","x2","y2"} سهم، {"k":"line","x1","y1","x2","y2"} خط، {"k":"box","x","y","w","h","text"} مستطيل مكتوب جواه، {"k":"circle","x","y","r","text"} دايرة مكتوب جواها، {"k":"underline","x","y","w"} خط تحت الكلام، {"k":"sketch","points":[[x,y],...]} رسم حر.
كل الإحداثيات من 0 لـ 1 (x من الشمال لليمين، y من فوق لتحت)، والكلام عربي قصير (٥ كلمات أو أقل في السطر). سيب مسافة بين العناصر ومتحطش حاجة فوق حاجة.
"ask" (اختياري): حطّه في خطوة واحدة أو اتنين على الأكثر، لما تحب تسأل الطالب سؤال تفكير وتستنى رده قبل ما تكمل. "q" السؤال، و"a" الإجابة اللي هتوضحهاله.
"mark" (اختياري): لو الخطوة دي بتتكلم عن حتة معينة في صفحة من الكتاب، حدد "page" (رقم الصفحة داخل الدرس: 1 لأول صفحة) و"x","y","w","h" (مستطيل حوالين الجزء ده، من 0 لـ 1 في الصفحة). سيبه فاضي لو مفيش حتة محددة. "a" رقم الإجابة الصح (0 = أول اختيار).
"exercises": دي تمارين آخر الدرس أو أسئلة التقويم الموجودة في صفحات الكتاب نفسه. انقل نصها زي ما هو، وبعدين "how" فيها الحل خطوة خطوة زي ما المستر بيحل مع الطالب (٣ لـ ٦ خطوات، كل خطوة جملة واحدة)، و"answer" الإجابة النهائية في الآخر. لو الصفحات مفيهاش تمارين، سيبها مصفوفة فاضية [].`;
function parseJSON(raw) {
  let t = String(raw).trim();
  t = t.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) t = t.slice(a, b + 1);
  try { return JSON.parse(t); }
  catch (e) {
    const m = t.match(/\{[\s\S]*\}/);
    if (m) { try { return JSON.parse(m[0]); } catch (e2) { } }
    throw new Error('رد المستر مش مفهوم، جرّب تاني');
  }
}

/* ---------------- generation ---------------- */
async function bookBytes(book) {
  S.pdfs = S.pdfs || {};
  if (S.pdfs[book.id]) return S.pdfs[book.id];
  const b = await DB.get('pdf:' + book.id);
  if (!b) return null;
  const ab = new Uint8Array(await b.arrayBuffer());
  S.pdfs[book.id] = ab;
  return ab;
}

/* Arabic word-joining repair: light models sometimes glue a function word to the
   next word ("عشاننسمع"). Split only when a known function word is followed by a
   real remainder, so ordinary words are left alone. */
const AR_FUNC = ['عشان','اللي','ماذا','لماذا','لكن','لأن','حتى','عند','بعد','قبل','بين','خلال','حسب','مثل','غير','بعض','نفس','هذا','هذه','ذلك','التي','الذي','علي','الى','إلى','في','من','عن','مع','كان','كانت','هناك','كذلك','أيضا','أيضاً','ولكن','وبعد','وقبل','لذلك','فقط','جدا','جداً','أكثر','أقل','كل','ثم','أو','لا','ما','هل','كيف','أين','متى'];
const AR_FUNC_RE = new RegExp('^(' + AR_FUNC.slice().sort((a,b)=>b.length-a.length).join('|') + ')([\u0621-\u064A]{3,})$');
function fixSpacing(s) {
  if (typeof s !== 'string' || !/[\u0621-\u064A]/.test(s)) return s;
  return s.split(' ').map(w => {
    const m = AR_FUNC_RE.exec(w);
    return m ? m[1] + ' ' + m[2] : w;
  }).join(' ');
}
function fixDeep(o) {
  if (typeof o === 'string') return fixSpacing(o);
  if (Array.isArray(o)) return o.map(fixDeep);
  if (o && typeof o === 'object') { Object.keys(o).forEach(k => { o[k] = fixDeep(o[k]); }); return o; }
  return o;
}


/* if the model returns fewer sections than pages, finish the missing pages one request each */
async function fillMissingPages(book, idx, data, stage, onDelta) {
  const lesson = book.lessons[idx];
  if (book.mode !== 'scan' || !lesson.pages) return data;
  const from = lesson.pages[0], to = lesson.pages[1];
  const have = new Set((data.sections || []).map(s => Number(s.page)).filter(Boolean));
  const need = [];
  for (let p = from; p <= to; p++) if (!have.has(p)) need.push(p);
  if (!need.length) return data;
  const bytes = await bookBytes(book);
  if (!bytes) return data;
  data.sections = data.sections || [];
  for (const p of need) {
    if (stage) stage('بكمّل صفحة ' + p + ' من ' + to + '…');
    let img;
    try { img = await renderPages(bytes, p, p); } catch (e) { continue; }
    if (!img.length) continue;
    const user = `دي صفحة ${p} من كتاب «${book.title}». اشرح الصفحة دي هي بس، بالتفصيل، من كلامها ومصطلحاتها.
ارجع JSON بس:
{"page":${p},"head":"عنوان الصفحة","body":"شرح الصفحة من ٤ لـ ٨ جمل","board":[{"say":"جملة وانت بترسم","ops":[{"k":"box","x":0.5,"y":0.3,"w":0.4,"h":0.14,"text":"اسم"},{"k":"arrow","x1":0.45,"y1":0.37,"x2":0.25,"y2":0.37}]}]}
كل مستطيل أو دايرة لازم يكون معاه "text" جواه.`;
    try {
      const raw = await streamModel(teacherSystem(), user, img, { maxTokens: 1800, timeout: 90000 }, onDelta);
      const s = parseJSON(raw);
      if (s && s.body) { s.page = Number(s.page) || p; data.sections.push(s); }
    } catch (e) { console.warn('page section failed', p, e && e.message); }
  }
  data.sections.sort((a, b) => (Number(a.page) || 0) - (Number(b.page) || 0));
  return data;
}

/* a section board with fewer than five steps is not playable: repair it with a second call */
async function ensureBoardSteps(book, idx, data, stage, onDelta) {
  if (!data || !Array.isArray(data.sections) || !data.sections.length) return data;
  let bytes = null;
  if (book.mode === 'scan') { try { bytes = await bookBytes(book); } catch (e) { bytes = null; } }
  let repairs = 0;
  for (const s of data.sections) {
    const n = (s.board || []).length;
    if (n >= 5) continue;
    if (repairs >= 3) break;
    repairs++;
    if (stage) stage('بكمّل خطوات سبورة صفحة ' + (s.page || '') + '…');
    let imgs = [];
    const pg = Number(s.page) || 0;
    if (bytes && pg) { try { imgs = await renderPages(bytes, pg, pg); } catch (e) { imgs = []; } }
    const user = `دي صفحة ${pg || ''} من كتاب «${book.title}». ده الشرح اللي قلته للطالب عن الصفحة دي:
"""
${String(s.body || '').slice(0, 1400)}
"""
عايز سبورة متحركة للصفحة دي، من ٥ لـ ٨ خطوات بالترتيب، وكل خطوة ترسم حاجة واحدة بس جديدة (عنوان، مستطيل مكتوب جواه، سهم، مقارنة، رقم)، وتتقال بجملة واحدة قصيرة.
ممنوع خطوة فاضية، وممنوع تكرار نفس الرسم، وممنوع مستطيل أو دايرة من غير "text".
ارجع JSON بس:
{"board":[{"say":"جملة وانت بترسم","ops":[{"k":"title","text":"عنوان السبورة","x":0.9,"y":0.12}]},{"say":"جملة","ops":[{"k":"box","x":0.55,"y":0.26,"w":0.34,"h":0.13,"text":"اسم"}]},{"say":"جملة","ops":[{"k":"arrow","x1":0.55,"y1":0.33,"x2":0.4,"y2":0.33}]}]}
كل الإحداثيات من 0 لـ 1.`;
    try {
      const raw = await streamModel(teacherSystem(), user, imgs, { maxTokens: 2400, timeout: 120000 }, onDelta);
      const j = parseJSON(raw);
      const b = (j && Array.isArray(j.board)) ? j.board.filter(x => x && x.say && Array.isArray(x.ops) && x.ops.length) : [];
      if (b.length > n) s.board = fixDeep(b);
    } catch (e) { console.warn('board repair failed', pg, e && e.message); }
  }
  return data;
}

/* captions that a teacher would never say: glued or invented words get one rewrite call per lesson */
const BAD_WORD = /^(وال|بال|فال|كال|لل)[\u0621-\u064A]{5,}ين$|^[\u0621-\u064A]{13,}$/;
function garbled(say) {
  return String(say || '').split(/\s+/).some(w => BAD_WORD.test(w.replace(/[.,،؛:!؟"']/g, '')));
}
async function polishCaptions(book, idx, data, stage, onDelta) {
  if (!data || !Array.isArray(data.sections)) return data;
  const bad = data.sections.filter(s => (s.board || []).some(st => garbled(st.say)));
  if (!bad.length) return data;
  const sec = bad[0];
  const says = (sec.board || []).map(st => String(st.say || ''));
  if (stage) stage('بصلّح كلام السبورة…');
  const user = `دي جمل بتتقال وانت بترسم على السبورة لصفحة ${sec.page || ''} من كتاب «${book.title}»:
${JSON.stringify(says)}
فيها كلمة أو أكتر ملزوقة أو مش كلمة عربية سليمة. رجّع نفس عدد الجمل بنفس الترتيب، وصلّح الكلام: عربي سليم زي ما مدرس بيقوله بصوته، جملة واحدة قصيرة (٨ لـ ١٤ كلمة) لكل جملة، ونفس المعنى.
ارجع JSON بس: {"says":["الجملة الأولى","الجملة التانية"]}`;
  try {
    const raw = await callText(teacherSystem(), user, { maxTokens: 900 });
    const j = parseJSON(raw);
    const out = (j && Array.isArray(j.says)) ? j.says : null;
    if (out && out.length === says.length) {
      sec.board.forEach((st, i) => { if (out[i]) st.say = fixSpacing(String(out[i])); });
    }
  } catch (e) { console.warn('caption polish failed', e && e.message); }
  return data;
}

const JUNK = /نص التمرين|الخطوة الأولى في الحل|عنوان الدرس|سؤال تسأله للطالب|الإجابة اللي توضحله|نصيحة للامتحان|عنوان قصير|معناه بكلام بسيط|شرح من ٢ لـ ٤ جمل|عنوان الدرس بكلامك|مثال واحد من الحياة|اختيار ١|فكرة كبيرة ١/;
function sanitizeLesson(d) {
  if (!d || typeof d !== 'object') return d;
  const ok = s => !!s && !JUNK.test(String(s));
  d.sections = (d.sections || []).filter(x => x && ok(x.head) && ok(x.body));
  d.terms = (d.terms || []).filter(x => x && ok(x.t) && ok(x.d));
  d.exam = (d.exam || []).filter(ok);
  d.quiz = (d.quiz || []).filter(x => x && ok(x.q) && Array.isArray(x.opts) && x.opts.length >= 2 && Number.isInteger(x.a) && x.a >= 0 && x.a < x.opts.length && (x.opts || []).every(ok));
  d.exercises = (d.exercises || []).filter(x => x && ok(x.q) && Array.isArray(x.how) && x.how.length >= 2 && ok(x.answer));
  d.board = (d.board || []).filter(x => x && x.say && Array.isArray(x.ops) && x.ops.length);
  if (!ok(d.title)) d.title = '';
  return fixDeep(d);
}
/* companions: the workbook / assessment books linked to this text book */
async function companionsOf(book) {
  if (!book || !book.group) return [];
  const g = await DB.get('group:' + book.group);
  if (!g) return [];
  const out = [];
  for (const [role, id] of [['work', g.work], ['exam', g.exam]]) {
    if (!id) continue;
    const b = await DB.get('book:' + id);
    if (b) out.push({ role, book: b });
  }
  return out;
}
async function companionBits(book, idx, stage) {
  const comps = await companionsOf(book);
  const imgs = [], blocks = [];
  for (const c of comps) {
    const b = c.book;
    const li = Math.min(idx, Math.max(0, b.lessons.length - 1));
    const l = b.lessons[li];
    if (!l) continue;
    const label = c.role === 'work' ? 'كتاب التمارين' : 'كتاب التقويم والامتحانات';
    if (b.mode === 'scan' && l.pages) {
      if (stage) stage('بجهز صفحات ' + label + '…');
      const bytes = await bookBytes(b);
      if (!bytes) continue;
      const gi = await renderPages(bytes, l.pages[0], l.pages[1]);
      const start = imgs.length + 1;
      gi.forEach(x => imgs.push(x));
      blocks.push(`${label} «${b.title}» — الصور من رقم ${start} لـ ${start + gi.length - 1}، وهي صفحات ${l.pages[0]}–${l.pages[1]} من الملف ده.`);
    } else if (l.text) {
      blocks.push(`${label} «${b.title}» — نص الصفحات:\n"""\n${String(l.text).slice(0, 4000)}\n"""`);
    }
  }
  return { imgs, blocks, comps };
}
async function explainLesson(book, idx, stage, onDelta) {
  const lesson = book.lessons[idx];
  const comp = await companionBits(book, idx, stage);
  const compNote = comp.blocks.length
    ? `\n\nوفيه ملفات مربوطة بالكتاب ده، وهي المصدر الرسمي للتمارين وأسئلة التقويم:\n${comp.blocks.join('\n\n')}\n\nمهم: \"exercises\" لازم تيجي من ملفات التمارين/التقويم دي بالنص زي ما هي، مش من كتاب الشرح، ومش من دماغك. وحط في كل تمرين \"src\" اسم الملف اللي التمرين منه، و\"page\" رقم الصفحة في الملف ده.`
    : `\n\nمفيش ملف تمارين مربوط. \"exercises\" تيجي من تمارين الدرس نفسه في الصفحات دي لو موجودة، وحط \"src\" اسم الكتاب و\"page\" رقم الصفحة.`;
  if (book.mode === 'scan') {
    const bytes = await bookBytes(book);
    if (!bytes || !bytes.byteLength) throw new Error('مش لاقي ملف الكتاب على الجهاز، ارفعه تاني');
    const imgs = await renderPages(bytes, lesson.pages[0], lesson.pages[1], (i, n) => {
      if (stage) stage('بجهز صورة صفحة ' + i + ' من ' + n + '…');
    });
    if (stage) stage('المستر بيقرا الصفحات وبيجهز الشرح…');
    const nPages = lesson.pages[1] - lesson.pages[0] + 1;
    const user = `دي صور ${imgs.length} صفحة من كتاب الشرح «${book.title}» (صفحات ${lesson.pages[0]} لـ ${lesson.pages[1]}).
عدد صفحات الدرس ${nPages}، فلازم ترجع ${nPages} عناصر في "sections" بالظبط، واحدة لكل صفحة، ومفيش صفحة تتسيب. لو الصفحة فيها فقرة أو رسم، فسّرها كلها. درس من صفحة واحدة بس مرفوض. الرد القصير مرفوض.
اقرا اللي في الصفحات دي بالعربي واشرحه للطالب زي ما المستر بيشرح. لو فيها عنوان أو تمرين أو سؤال، خده في حسبانك.${compNote}

${SCHEMA}`;
    const raw = await streamModel(teacherSystem(), user, imgs.concat(comp.imgs), { maxTokens: 8192, timeout: 150000 }, onDelta);
    const data = sanitizeLesson(parseJSON(raw));
    await fillMissingPages(book, idx, data, stage, onDelta);
    await ensureBoardSteps(book, idx, data, stage, onDelta);
    await polishCaptions(book, idx, data, stage, onDelta);
    data._at = Date.now();
    return data;
  }
  const user = `ده نص الدرس من كتاب الشرح «${book.title}»:

"""
${String(lesson.text || '').slice(0, 9000)}
"""${compNote}

${SCHEMA}`;
  const raw = await streamModel(teacherSystem(), user, comp.imgs, { maxTokens: 8192, timeout: 150000 }, onDelta);
  const data = sanitizeLesson(parseJSON(raw));
  await ensureBoardSteps(book, idx, data, stage, onDelta);
  await polishCaptions(book, idx, data, stage, onDelta);
  data._at = Date.now();
  return data;
}
async function askTeacher(book, idx, q) {
  const lesson = book.lessons[idx];
  const data = book.lessons[idx].data || {};
  const sys = teacherSystem() + `

دلوقتي الطالب بيسألك سؤال على الدرس اللي شرحته. جاوب في ٣ لـ ٦ جمل، بنفس أسلوبك. لو السؤال بره الدرس قول كده ووجّهه. رجّع JSON: {"answer":"..."}`;
  const user = `نص الدرس:
"""
${lesson.text.slice(0, 5000)}
"""

الشرح اللي قلته: ${(data.sections || []).map(s => s.head + ': ' + s.body).join(' ').slice(0, 1500)}

سؤال الطالب: ${q}`;
  const raw = await callText(sys, user, { maxTokens: 1200 });
  const j = parseJSON(raw);
  return (j.answer || '').trim();
}
async function buildMap(book) {
  const sys = `انت المستر. الطالب ادالك كتاب وعايز تعمل له خريطة قبل ما يذاكر. رجّع JSON:
{"title":"اسم الكتاب زي ما فهمته","subject":"المادة في ٥ كلمات","ideas":["فكرة كبيرة ١","فكرة كبيرة ٢","فكرة كبيرة ٣","فكرة كبيرة ٤","فكرة كبيرة ٥"],"plan":[{"day":"اليوم ١","what":"ذاكر إيه"}],"advice":"نصيحة واحدة عملية"}`;
  const outline = book.lessons.slice(0, 40).map((l, i) => (i + 1) + ') ' + l.title).join('\n');
  const user = `الكتاب: ${book.title}
عدد الدروس: ${book.lessons.length}
عناوين الدروس:
${outline}

أول جزء من الكتاب:
"""${book.lessons[0].text.slice(0, 2500)}"""`;
  return parseJSON(await callText(sys, user, { maxTokens: 1600 }));
}

/* ---------------- demo ---------------- */
const DEMO_TEXT = `العرض والطلب هما القوتان الأساسيتان في أي سوق. الطلب هو الكمية التي يرغب المستهلكون في شرائها عند سعر معين، والعرض هو الكمية التي يرغب المنتجون في بيعها عند سعر معين.
عندما يرتفع السعر، تقل الكمية المطلوبة، لأن المستهلك يبحث عن بديل أرخص أو يؤجل الشراء. وفي الوقت نفسه، يرتفع العرض، لأن السعر الأعلى يشجع المنتجين على إنتاج المزيد. هذا هو قانون الطلب وقانون العرض.
تلتقي كمية الطلب مع كمية العرض عند سعر واحد يسمى سعر التوازن. عنده لا يوجد نقص ولا فائض: كل من يريد الشراء بهذا السعر يجد ما يشتريه، وكل من يريد البيع يجد من يشتري منه.
إذا ارتفع السعر فوق سعر التوازن ظهر فائض، ويضطر البائعون إلى تخفيض السعر. وإذا انخفض عن سعر التوازن ظهر نقص، فيبدأ المشترون في المنافسة على الكمية المتاحة فيرتفع السعر مرة أخرى.
يتغير التوازن عندما تتغير الظروف: زيادة دخل المستهلكين ترفع الطلب، وارتفاع تكاليف الإنتاج يقلل العرض، وسعر السلع البديلة يؤثر في الاثنين.`;
const DEMO = {
  title: 'الطماطم غليت ليه؟',
  hook: 'رحت السوق النهاردة ولقيت كيلو الطماطم بضعف سعره. إيه اللي حصل في البلد من غير ما حد يقولك حاجة؟',
  narration: 'تعالى نفهم حكاية السعر من أولها. في أي سوق فيه ناس عايزة تشتري، وناس عايزة تبيع. اللي عايز يشتري ده الطلب، واللي عايز يبيع ده العرض. دلوقتي لو السعر طلع، اللي بيشتري هيقلل الكمية أو يستنى، واللي بيبيع هيزود اللي بيبيعه لأنه كسبان. فالسعر الغالي بيكبّر العرض ويصغّر الطلب. والسعر الرخيص بيعمل العكس. وفي الآخر في سعر واحد بيرضي الاتنين، بنسميه سعر التوازن. لو السعر طلع فوقه هيبقى في بضاعة كتير مش لاقية حد يشتريها، فينزل تاني. ولو نزل تحته هيبقى في بضاعة قليلة والناس هتتخانق عليها، فيطلع تاني. ده اللي حصل في الطماطم بالظبط. الحاجة اللي بيتغير فيها الطلب أو العرض بتغيّر السعر، مش العكس دايماً.',
  sections: [
    { head: 'الطلب والعرض: حاجة واحدة من وشين', body: 'الطلب هو اللي الناس عايزة تشتريه بسعر معين. العرض هو اللي البايعين عايزين يبيعوه بنفس السعر. الاتنين بيتحركوا عكس بعض: السعر يطلع، الطلب يقل والعرض يزيد.' },
    { head: 'ليه السعر الغالي يقلل الطلب', body: 'مش لأن الناس بطلت تحب الطماطم. لأن الطالب بيدوّر على بديل أرخص، أو بيأجل الشراء لحد ما السعر ينزل. الحاجة اللي ليها بديل بسهولة، طلبها بيتأثر بالسعر بسرعة.' },
    { head: 'سعر التوازن', body: 'هو السعر اللي عنده الكمية اللي عايزين يشتريها تساوي الكمية اللي عايزين يبيعوها. عنده مفيش نقص ومفيش فايض، ومحدش مضطر يتنازل.' },
    { head: 'الفايض والنقص', body: 'السعر فوق التوازن = فايض، والبائع بينزّل السعر عشان يخلص. السعر تحت التوازن = نقص، والمشتري بيدفع أكتر عشان ياخد حاجة، فالسعر يطلع. السوق بيصحّح نفسه.' },
    { head: 'اللي بيغيّر التوازن', body: 'دخل الناس، تكلفة الإنتاج، وأسعار البدائل. الدخل زاد؟ الطلب يزيد والسعر يطلع. تكلفة الزراعة زادت؟ العرض يقل والسعر يطلع. لاحظ إن الاتنين بيرفعوا السعر بس لأسباب مختلفة.' }
  ],
  terms: [
    { t: 'الطلب', d: 'الكمية اللي الناس عايزة تشتريها عند سعر معين.' },
    { t: 'العرض', d: 'الكمية اللي البايعين عايزين يبيعوها عند سعر معين.' },
    { t: 'سعر التوازن', d: 'السعر اللي عنده الطلب يساوي العرض، مفيش نقص ولا فايض.' },
    { t: 'الفائض', d: 'بضاعة أكتر من الناس اللي عايزة تشتريها، وبيحصل لما السعر يطلع فوق التوازن.' }
  ],
  example: 'تذاكر ماتش كبير. لو السعر رخيص، ألف واحد عايز تذكرة والاستاد فيه ٥٠٠ كرسي — نقص، والسعر يطلع. لو السعر غالي، ٣٠٠ بس هيشتروا وفاضل ٢٠٠ كرسي — فايض، والسعر ينزل. نفس الفكرة في الطماطم والموبايل والشقة.',
  exam: [
    'لو السؤال قال «زاد الطلب» يبقى السبب من ناحية المشتري (دخل، ذوق، سعر بديل). لو قال «قلّ العرض» يبقى من ناحية البائع (تكلفة، تكنولوجيا، عدد البايعين). متلخبطش الاتنين.',
    'ارسم المخطط: خط نازل للطلب وخط طالع للعرض، ونقطة التقاطع هي التوازن. الرسمة بتوفر عليك نص الإجابة.',
    'لو السؤال عن الفايض أو النقص، ابدأ من مقارنة السعر بسعر التوازن، مش من الكمية.'
  ],
  quiz: [
    { q: 'السعر طلع فوق سعر التوازن. إيه اللي بيحصل في السوق؟', opts: ['نقص في البضاعة', 'فايض والبائع ينزّل السعر', 'الطلب يزيد', 'العرض يقل'], a: 1, why: 'السعر العالي بيقلل الطلب ويزود العرض، فالبضاعة تزيد عن اللي عايز يشتري، وده فايض، والبايع بينزّل السعر.' },
    { q: 'تكلفة إنتاج الأرز زادت. إيه اللي بيتحرك الأول؟', opts: ['الطلب يزيد', 'العرض يقل', 'السعر ينزل', 'مفيش حاجة بتتغير'], a: 1, why: 'التكلفة الأعلى بتقلل ربح البايع عند نفس السعر، فبيقلل الكمية اللي بيعرضها. العرض يقل، وبعدين السعر يطلع.' },
    { q: 'دخل الناس زاد. في سوق السلعة العادية، إيه المتوقع؟', opts: ['الطلب يقل والسعر ينزل', 'الطلب يزيد والسعر يطلع', 'العرض يزيد والسعر ينزل', 'التوازن مبيتغيرش'], a: 1, why: 'الدخل الأعلى بيخلي الناس قادرة تشتري أكتر عند نفس السعر، فالطلب يزيد، والسعر يطلع لحد توازن جديد.' },
    { q: 'ليه سعر التوازن اسمه كده؟', opts: ['لأنه أعلى سعر ممكن', 'لأنه السعر اللي عنده الكمية المطلوبة تساوي المعروضة', 'لأن الحكومة بتحدده', 'لأنه أقل سعر ممكن'], a: 1, why: 'عنده مفيش نقص ولا فايض: كل اللي عايز يشتري بيلاقي، وكل اللي عايز يبيع بيلاقي، فالسوق مستقر عنده.' }
  ],
  board: [
    { say: 'نبدأ بخريطة صغيرة: سوق فيه ناس بتشتري وناس بتبيع.', ops: [
      { k: 'title', text: 'السوق', x: 0.5, y: 0.16 },
      { k: 'write', text: 'مشترين', x: 0.28, y: 0.4 }, { k: 'circle', x: 0.22, y: 0.38, r: 0.1 },
      { k: 'write', text: 'بايعين', x: 0.85, y: 0.4 }, { k: 'circle', x: 0.8, y: 0.38, r: 0.1 },
      { k: 'arrow', x1: 0.33, y1: 0.4, x2: 0.68, y2: 0.4 }
    ] },
    { say: 'السعر في النص، هو اللي بيرضي الاتنين: سعر التوازن.', ops: [
      { k: 'write', text: 'سعر التوازن', x: 0.5, y: 0.66 },
      { k: 'underline', x: 0.62, y: 0.7, w: 0.24 },
      { k: 'line', x1: 0.5, y1: 0.28, x2: 0.5, y2: 0.6 }
    ] },
    { say: 'قبل ما نكمل: لو السعر نزل، مين اللي هيكسب أكتر؟', ask: { q: 'لو سعر الطماطم نزل النهاردة، مين اللي هيكسب أكتر: اللي بيشتري ولا اللي بيبيع؟ وليه؟', a: 'اللي بيشتري، لأنه هياخد نفس الكمية بسعر أقل. البايع خسران لأن كل كيلو بيبيعه بأقل.' }, ops: [
      { k: 'write', text: 'مين هيكسب؟', x: 0.5, y: 0.55 }
    ] },
    { say: 'لو السعر طلع فوقه: بضاعة كتير مش لاقية حد يشتري، ده الفايض.', ops: [
      { k: 'write', text: 'فايض', x: 0.3, y: 0.88 },
      { k: 'arrow', x1: 0.5, y1: 0.72, x2: 0.5, y2: 0.86 },
      { k: 'box', x: 0.42, y: 0.8, w: 0.36, h: 0.12 }
    ] },
    { say: 'ولو نزل تحته: بضاعة قليلة والناس تتخانق عليها، فالسعر يرجع يطلع. السوق بيصحح نفسه.', ops: [
      { k: 'write', text: 'نقص', x: 0.72, y: 0.88 },
      { k: 'arrow', x1: 0.5, y1: 0.72, x2: 0.5, y2: 0.95 },
      { k: 'sketch', points: [[0.62, 0.9], [0.66, 0.86], [0.7, 0.9], [0.74, 0.86], [0.78, 0.9]] }
    ] }
  ],
  exercises: [
    { q: 'اشرح: لو سعر كيلو الطماطم نزل تحت سعر التوازن، إيه اللي بيحصل في السوق؟ وإيه اللي بيرجّع السعر تاني؟',
      how: ['ابدأ من التعريف: سعر التوازن هو اللي عنده الكمية المطلوبة تساوي الكمية المعروضة.',
            'لو السعر نزل تحته، الطلب هيزيد والعرض هيقل، فتبقى في بضاعة أقل من الناس اللي عايزة تشتري.',
            'النتيجة نقص: الناس بتتنافس على الكمية القليلة، واللي عايز ياخد بيدفع أكتر.',
            'السعر بيطلع لحد ما يرجع لسعر التوازن، والسوق بيصحح نفسه.'],
      answer: 'نقص في السوق، والمنافسة بين المشترين ترفع السعر لحد ما يرجع لسعر التوازن.' },
    { q: 'قارن بين سببين مختلفين يرفعوا سعر سلعة واحدة، وحدد كل واحد بيأثر في الطلب ولا في العرض.',
      how: ['اختار سلعة واحدة، مثلاً الأرز.',
            'السبب الأول: دخل الناس زاد. ده بيأثر في الطلب — الناس تقدر تشتري أكتر عند نفس السعر.',
            'السبب الثاني: تكلفة الإنتاج زادت. ده بيأثر في العرض — البايع بيقلل الكمية اللي بيعرضها.',
            'في الحالتين السعر بيطلع، لكن اللي اتحرك مختلف: مرة الطلب ومرة العرض.'],
      answer: 'زيادة الدخل ترفع الطلب، وزيادة التكلفة تقلل العرض، والاتنين بيرفعوا السعر لأسباب مختلفة.' }
  ],
  note: ''
};

/* ---------------- views ---------------- */
const nav = { stack: ['home'] };
function go(id, push) {
  $$('.view').forEach(v => v.classList.toggle('on', v.id === 'view-' + id));
  if (push !== false && nav.stack[nav.stack.length - 1] !== id) nav.stack.push(id);
  $('#btn-back').classList.toggle('hidden', nav.stack.length <= 1);
  window.scrollTo(0, 0);
}
function back() {
  nav.stack.pop();
  const to = nav.stack[nav.stack.length - 1] || 'home';
  go(to, false);
  if (to === 'home') renderHome();
  if (to === 'book') renderBook();
}

/* ---------------- home ---------------- */
async function renderHome() {
  $('#keybanner').classList.toggle('hidden', !!S.key);
  try {
    const keys = (await DB.keys()).filter(k => String(k).startsWith('book:'));
    const wrap = $('#library-wrap'), list = $('#library');
    if (!keys.length) { wrap.classList.add('hidden'); return; }
    const books = [];
    for (const k of keys) { const b = await DB.get(k); if (b) books.push(b); }
    books.sort((a, b) => (b.at || 0) - (a.at || 0));
    list.innerHTML = books.map(b => {
      const done = b.lessons.filter(l => l.done).length;
      return `<button class="mini" data-book="${esc(b.id)}">
        <span class="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg></span>
        <span><b>${esc(b.title)}</b><small>${b.lessons.length} درس · خلصت ${done}</small></span></button>`;
    }).join('');
    wrap.classList.remove('hidden');
    $$('#library [data-book]').forEach(el => el.onclick = async () => {
      const b = await DB.get('book:' + el.dataset.book);
      if (b) openBook(b);
    });
  } catch (e) { console.warn(e); }
}

/* ---------------- book ---------------- */
function openBook(book) {
  S.book = book;
  try { localStorage.setItem(LS.lastBook, book.id); } catch (e) { }
  renderBook();
  go('book');
}
function unlockedIndex(b) {
  const i = b.lessons.findIndex(l => !l.done);
  return i < 0 ? b.lessons.length - 1 : i;
}
function renderBook() {
  const b = S.book; if (!b) return;
  const un = unlockedIndex(b);
  const done = b.lessons.filter(l => l.done).length;
  const total = b.lessons.length;
  $('#bk-kicker').textContent = b.source === 'demo' ? 'درس نموذجي جاهز' : 'كتابك';
  $('#bk-title').textContent = b.title;
  $('#bk-count').textContent = total + ' درس';
  $('#bk-progress').textContent = 'خلصت ' + done + ' من ' + total;
  $('#bk-bar').style.width = Math.round(done / total * 100) + '%';
  $('#btn-continue').textContent = done ? 'كمّل من حيث ما وقفت' : 'ابدأ من الأول';
  $('#lessonlist').innerHTML = b.lessons.map((l, i) => `
    <button class="lessonrow ${l.done ? 'done' : ''}" data-i="${i}" ${i > un ? 'data-locked="1" style="opacity:.5"' : ''}>
      <span class="n">${l.done ? '✓' : (i > un ? '🔒' : (i + 1))}</span>
      <span class="t"><b>${esc(l.title)}</b><small>${l.data ? 'متشرح' : 'لسه'} · ${l.pages ? (l.pages[1] - l.pages[0] + 1) + ' صفحة' : words(l.text) + ' كلمة'}</small></span>
      <span class="chev"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M15 6l-6 6 6 6"/></svg></span>
    </button>`).join('');
  $$('#lessonlist [data-i]').forEach(el => el.onclick = () => {
    const i = +el.dataset.i;
    if (el.dataset.locked) { toast('خلّص الدرس اللي قبله الأول'); return; }
    openLesson(i);
  });
  renderMap();
}
function renderMap() {
  const b = S.book, box = $('#mapbox');
  if (!b || !b.map) { box.classList.add('hidden'); box.innerHTML = ''; return; }
  const m = b.map;
  box.classList.remove('hidden');
  box.innerHTML = `<div class="block"><h4>خريطة الكتاب</h4>
    <div class="read"><p><b>${esc(m.subject || '')}</b></p></div>
    <div class="terms">${(m.ideas || []).map((x, i) => `<div class="term"><b>${i + 1}</b><p>${esc(x)}</p></div>`).join('')}</div>
    ${(m.plan || []).length ? `<h4 style="margin-top:16px">خطة المذاكرة</h4><div class="terms">${m.plan.map(p => `<div class="term"><b>${esc(p.day)}</b><p>${esc(p.what)}</p></div>`).join('')}</div>` : ''}
    ${m.advice ? `<div class="note ok" style="margin-top:12px">${esc(m.advice)}</div>` : ''}
  </div>`;
}

/* ---------------- lesson ---------------- */
function openLesson(i) {
  if (S.book && i > unlockedIndex(S.book)) { toast('الترتيب مهم: خلّص الدرس اللي قبله الأول'); return; }
  S.idx = i;
  const b = S.book, l = b.lessons[i];
  b.lastIdx = i; persist();
  $('#ls-kicker').textContent = 'الدرس ' + (i + 1) + ' من ' + b.lessons.length;
  $('#ls-title').textContent = l.data && l.data.title ? l.data.title : l.title;
  const body = $('#ls-body');
  if (!l.data) {
    body.innerHTML = `<div class="block" id="genbox">
      <h4>لسه المستر ماشرحش الدرس ده</h4>
      <div class="read"><p>${l.pages
        ? 'هيقرا صفحات ' + l.pages[0] + ' لـ ' + l.pages[1] + ' من الكتاب (صور الصفحات زي ما هي)، ويشرحهولك بأسلوبه، ويعملك أسئلة في الآخر.'
        : 'هيقرا نص الدرس (' + words(l.text) + ' كلمة) ويشرحهولك بأسلوبه، ويعملك أسئلة في الآخر.'}</p></div>
      <button class="btn wide" id="btn-gen" style="margin-bottom:14px">اشرحلي الدرس ده</button>
      ${l.text ? `<details style="margin-bottom:14px"><summary style="font-size:13px;color:var(--muted);cursor:pointer">شوف نص الدرس الأصلي</summary>
        <div class="read" style="font-size:15px;color:var(--ink2);margin-top:10px">${esc(l.text.slice(0, 4000)).replace(/\n/g, '<br>')}</div>
      </details>` : ''}
    </div>`;
    $('#btn-gen').onclick = () => generate(i);
  } else {
    body.innerHTML = lessonHTML(l.data, i);
    wireLesson(i);
  }
  updateListenBtn();
  go('lesson');
}
function partialNarration(buf) {
  const m = /"narration"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(buf || '');
  if (!m) return '';
  try { return JSON.parse('"' + m[1].replace(/\n/g, ' ') + '"'); }
  catch (e) { return m[1].replace(/\\n/g, ' ').replace(/\\"/g, '"').replace(/\\\\/g, '\\'); }
}
function progOf(l) {
  l.prog = l.prog || { ans: 0, ex: 0, exDone: [], solved: false };
  if (!l.prog.exDone) l.prog.exDone = [];
  return l.prog;
}
function lessonHTML(d, i) {
  const l = S.book.lessons[i], pr = progOf(l);
  const quiz = (d.quiz || []).slice(0, 4);
  const exs = d.exercises || [];
  const secs = (d.sections || []).map((x, si) => `
    <div class="sec" style="margin:0 0 18px">
      <h5 style="margin-bottom:4px">${esc(x.head)}${x.page ? `<span class="pchip">صفحة ${esc(String(x.page))}</span>` : ''}</h5>
      <p>${esc(x.body)}</p>
      
    </div>`).join('');
  const terms = (d.terms || []).map(t => `<div class="term"><b>${esc(t.t)}</b><p>${esc(t.d)}</p></div>`).join('');
  const exam = (d.exam || []).map(x => `<li>${esc(x)}</li>`).join('');
  const quizHTML = quiz.map((q, qi) => `
    <div class="q" data-q="${qi}">
      <div class="qt">${qi + 1}. ${esc(q.q)}</div>
      ${(q.opts || []).map((o, oi) => `<button class="opt" data-o="${oi}"><span class="k">${'أبجد'[oi] || oi + 1}</span><span>${esc(o)}</span></button>`).join('')}
      <div class="why hidden"></div>
    </div>`).join('');
  const exHTML = exs.map((x, xi) => `
    <div class="q" data-ex="${xi}">
      <div class="qt"><b>تمرين ${xi + 1}.</b> ${esc(x.q)}
        ${x.src ? `<span class="src">${esc(x.src)}${x.page ? ' · صفحة ' + esc(x.page) : ''}</span>` : ''}</div>
      <div class="why hidden" data-steps></div>
      <button class="btn sm ghost" data-solve="${xi}" style="margin:4px 0 8px">${pr.ex > xi ? 'كمّل حل التمرين' : 'احلّه معايا خطوة خطوة'}</button>
      <div class="why hidden" data-ans></div>
    </div>`).join('');
  const needQuiz = quiz.length - Math.min(pr.ans, quiz.length);
  return `
    <div class="block" style="padding-bottom:14px"><h4>خطوات الدرس</h4>
      <div class="read" style="font-size:14.5px;font-family:var(--ui)">
        ١ الشرح ${pr.ans >= quiz.length ? '✓' : ''} &nbsp;·&nbsp; ٢ أربع أسئلة (${Math.min(pr.ans, quiz.length)}/${quiz.length}) &nbsp;·&nbsp; ٣ تمارين الكتاب ${pr.solved ? '✓' : ''}
      </div>
    </div>
    ${l.pages ? `<div class="block"><h4>صفحات الدرس من الكتاب</h4>
      <button class="btn sm ghost" id="btn-read-lesson" style="margin:0 0 10px">اقرا الصفحات دي في القارئ</button>
      <div id="bookpages" class="read"><p style="color:var(--muted);font-size:13px">بجيب صور الصفحات…</p></div></div>` : ''}
    ${(d.board && d.board.length && !(d.sections || []).some(x => x.board && x.board.length)) ? `<div class="block"><h4>السبورة</h4>
      <canvas id="wb" style="width:100%;height:auto;display:block;border:1px solid var(--line);border-radius:12px;background:#fff"></canvas>
      <div id="wb-say" class="read" style="margin-top:10px;min-height:2.4em;font-size:16px"></div>
      <div id="wb-ask" class="note warn hidden" style="display:none"></div>
      <div style="display:flex;gap:8px;margin:10px 0 6px;flex-wrap:wrap">
        <button class="btn sm" id="wb-next">ارسم الخطوة اللي بعدها</button>
        <button class="btn sm ghost" id="wb-replay">أعد من الأول</button>
        <button class="btn sm ghost" id="wb-clear">امسح</button>
      </div>
      <div id="wb-chips" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px"></div>
    </div>` : ''}
    <div class="block" style="padding:0;border:0;background:none">
      <button class="btn" data-playlesson="${i}" style="width:100%;font-size:17px;padding:16px">▶ شغّل الدرس كفيديو — الصفحة والسبورة والصوت مع بعض</button>
    </div>
    ${d.hook ? `<div class="block"><h4>قبل ما نبدأ</h4><div class="hook">${esc(d.hook)}</div></div>` : ''}
    <div class="block"><h4>الشرح</h4><div class="read">${secs}</div></div>
    ${terms ? `<div class="block"><h4>مصطلحات لازم تعرفها</h4><div class="terms">${terms}</div></div>` : ''}
    ${d.example ? `<div class="block"><h4>مثال من الدنيا</h4><div class="read"><p>${esc(d.example)}</p></div></div>` : ''}
    ${exam ? `<div class="block"><h4>نصايح امتحان</h4><ul class="exam">${exam}</ul></div>` : ''}
    ${quiz.length ? `<div class="block"><h4>اختبر نفسك — أربع أسئلة</h4><div class="quiz">${quizHTML}</div></div>` : ''}
    <div class="block" id="exblock"><h4>تمارين الكتاب</h4>
      ${exs.length ? `<div class="read"><p>دي تمارين الدرس من الكتاب نفسه. نحلها مع بعض خطوة خطوة، مش نقري الإجابة وخلاص.</p></div><div class="quiz">${exHTML}</div>`
        : `<div class="read"><p>الصفحات دي مفيهاش تمارين أو أسئلة تقويم، فبنعدي على طول للدرس اللي بعده.</p></div>`}
      ${needQuiz > 0 ? `<div class="note warn"><div>لسه فاضل ${needQuiz} سؤال في «اختبر نفسك» فوق. خلّصهم الأول وبعدين نحل التمارين.</div></div>` : ''}
    </div>
    ${d.note ? `<div class="note warn"><div><b>ملاحظة على الصفحات:</b> ${esc(d.note)}</div></div>` : ''}
    <div class="block"><h4>اسأل المستر</h4>
      <div class="ask">
        <div class="chat" id="chat"></div>
        <div class="askbox">
          <textarea id="ask-in" rows="1" placeholder="مثال: الجزء ده لخبطني، اشرحه بطريقة تانية"></textarea>
          <button class="btn sm" id="btn-ask">ابعت</button>
        </div>
      </div>
    </div>
    <div style="display:flex;gap:8px;margin-top:14px">
      <button class="btn soft" id="btn-done" style="flex:1" ${gateOpen(i) ? '' : 'disabled'}>${l.done ? '✓ الدرس خلص' : 'خلّصت الدرس'}</button>
      ${i + 1 < S.book.lessons.length ? `<button class="btn ghost" id="btn-next" ${gateOpen(i) ? '' : 'disabled'}>اللي بعده</button>` : ''}
    </div>`;
}
function gateOpen(i) {
  const l = S.book.lessons[i], pr = progOf(l), d = l.data || {};
  const quizN = Math.min(4, (d.quiz || []).length);
  const quizDone = pr.ans >= quizN;
  const exs = d.exercises || [];
  const exDone = !exs.length || exs.every((e, k) => pr.exDone[k]);
  return quizDone && exDone;
}
function wireLesson(i) {
  const l = S.book.lessons[i], d = l.data, pr = progOf(l);
  if (l.pages) {
    (async () => {
      const box = $('#bookpages'); if (!box) return;
      try {
        const bytes = await bookBytes(S.book);
        if (!bytes) { box.innerHTML = '<p style="font-size:13px;color:var(--muted)">صور الصفحات مش متاحة، ارفع الكتاب تاني.</p>'; return; }
        const imgs = await renderPages(bytes, l.pages[0], l.pages[1]);
        const b2 = $('#bookpages'); if (!b2) return;
        b2.innerHTML = imgs.map((b, k) => `<div class="pgwrap" data-pg="${k}" style="position:relative;margin-bottom:8px"><img src="data:image/jpeg;base64,${b}" alt="صفحة من الكتاب" style="width:100%;display:block;border-radius:10px;border:1px solid var(--line)"><div class="pgmark" style="position:absolute;display:none;border-radius:6px;background:${S.mark || '#FFD34D'};opacity:.45;box-shadow:0 0 0 2px rgba(0,0,0,.15)"></div></div>`).join('');
      } catch (e) { const b3 = $('#bookpages'); if (b3) b3.innerHTML = '<p style="font-size:13px;color:var(--muted)">' + esc(friendly(e)) + '</p>'; }
    })();
  }
  if (window.mountSecBoards) { try { mountSecBoards(d); } catch (e) { console.warn('secboards', e); } }
  if ($('#btn-read-lesson') && l.pages) {
    $('#btn-read-lesson').onclick = () => { try { readerOpen(S.book, l.pages[0]); } catch (e) { toast('القارئ مش جاهز'); } };
  }
  if ($('#wb') && d.board && d.board.length) {
    WB.mount($('#wb'), d.board);
    const say = $('#wb-say'), nextBtn = $('#wb-next'), askBox = $('#wb-ask'), chips = $('#wb-chips');
    const pages = Array.from(document.querySelectorAll('#bookpages .pgwrap'));
    const showMark = m => {
      pages.forEach(pg => { const mk = pg.querySelector('.pgmark'); if (mk) mk.style.display = 'none'; });
      if (!m || !pages.length) return;
      const pg = pages[Math.max(0, (Number(m.page) || 1) - 1)];
      if (!pg) return;
      const mk = pg.querySelector('.pgmark');
      mk.style.display = 'block';
      mk.style.left = (Math.max(0, Math.min(1, m.x || 0)) * 100) + '%';
      mk.style.top = (Math.max(0, Math.min(1, m.y || 0)) * 100) + '%';
      mk.style.width = (Math.max(0.02, Math.min(1, m.w || 0.3)) * 100) + '%';
      mk.style.height = (Math.max(0.01, Math.min(1, m.h || 0.08)) * 100) + '%';
      pg.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    const chipsRender = () => {
      chips.innerHTML = d.board.map((st, k) => `<button class="btn sm ghost" data-k="${k}" style="padding:6px 10px;font-size:12.5px">${k + 1}</button>`).join('');
      chips.querySelectorAll('[data-k]').forEach(b => b.onclick = () => {
        const k = +b.dataset.k;
        WB.replayTo(k);
        say.textContent = (d.board[k] || {}).say || '';
        showMark((d.board[k] || {}).mark);
        nextBtn.disabled = false;
      });
    };
    chipsRender();
    say.textContent = 'دوس «ارسم الخطوة اللي بعدها» وأنا هرسم وأقول. الأرقام اللي تحت بتعيد أي خطوة من أولها.';
    const afterStep = st => {
      say.textContent = st ? (st.say || '') : 'خلصت السبورة.';
      showMark(st && st.mark);
      if (st && st.ask && st.ask.q) {
        askBox.classList.remove('hidden');
        askBox.style.display = 'block';
        askBox.innerHTML = `<div><b>سؤالي ليك:</b> ${esc(st.ask.q)}
          <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
            <input id="wb-ans" placeholder="اكتب إجابتك" style="flex:1;min-width:160px;border:1px solid var(--line2);border-radius:10px;padding:9px 11px;font-size:14px">
            <button class="btn sm" id="wb-send">ابعت</button>
            <button class="btn sm ghost" id="wb-show">وريني الإجابة</button>
          </div>
          <div id="wb-reply" style="margin-top:10px;font-size:14px"></div></div>`;
        nextBtn.disabled = true;
        const reply = $('#wb-reply');
        $('#wb-send').onclick = () => {
          const v = $('#wb-ans').value.trim();
          reply.innerHTML = v ? '<b>إجابتك:</b> ' + esc(v) + '<br><b>وأنا:</b> ' + esc(st.ask.a || '') : '<b>وأنا:</b> ' + esc(st.ask.a || '');
          nextBtn.disabled = false;
        };
        $('#wb-show').onclick = () => { reply.innerHTML = '<b>وأنا:</b> ' + esc(st.ask.a || ''); nextBtn.disabled = false; };
      } else {
        askBox.classList.add('hidden'); askBox.style.display = 'none'; askBox.innerHTML = '';
        nextBtn.disabled = false;
      }
    };
    nextBtn.onclick = () => { const st = WB.next(); if (st) afterStep(st); else say.textContent = 'خلصت السبورة.'; };
    $('#wb-replay').onclick = () => { WB.clear(); chipsRender(); say.textContent = 'من الأول تاني. دوس «ارسم الخطوة اللي بعدها».'; nextBtn.disabled = false; };
    $('#wb-clear').onclick = () => { WB.clear(); say.textContent = 'امسحت السبورة.'; };
  }
  $$('#ls-body .q[data-q]').forEach(qEl => {
    const qi = +qEl.dataset.q, q = d.quiz[qi];
    const ans = Number(q.a) || 0;
    if (pr.ans > qi) {
      qEl.dataset.answered = '1';
      $$('.opt', qEl).forEach((e, k) => { if (k === ans) e.classList.add('good'); });
      const w = $('.why', qEl); w.classList.remove('hidden'); w.innerHTML = '<b>الإجابة: </b>' + esc(q.why || '');
      return;
    }
    $$('.opt', qEl).forEach(oEl => {
      oEl.onclick = () => {
        const oi = +oEl.dataset.o;
        if (qEl.dataset.answered) return;
        qEl.dataset.answered = '1';
        $$('.opt', qEl).forEach((e, k) => {
          if (k === ans) e.classList.add('good');
          else if (k === oi) e.classList.add('bad');
        });
        const why = $('.why', qEl);
        why.classList.remove('hidden');
        why.innerHTML = (oi === ans ? '<b>صح. </b>' : '<b>لأ. </b>') + esc(q.why || '');
        pr.ans = Math.max(pr.ans, qi + 1);
        persist();
        refreshGate(i);
      };
    });
  });
  $$('#ls-body [data-solve]').forEach(btn => {
    btn.onclick = () => {
      const xi = +btn.dataset.solve;
      if (!pr || pr.ans < Math.min(4, (d.quiz || []).length)) { toast('خلّص الأربع أسئلة الأول'); return; }
      const exEl = $(`#ls-body .q[data-ex="${xi}"]`);
      const steps = exEl.querySelector('[data-steps]');
      const ansEl = exEl.querySelector('[data-ans]');
      const ex = d.exercises[xi];
      const shown = pr.ex > xi ? (ex.how || []).length : 0;
      const next = Math.min((ex.how || []).length, shown + 1);
      steps.classList.remove('hidden');
      steps.innerHTML = (ex.how || []).slice(0, next).map((h, k) => `<div style="margin-bottom:6px"><b>${k + 1}.</b> ${esc(h)}</div>`).join('');
      pr.ex = Math.max(pr.ex, next);
      if (next >= (ex.how || []).length) {
        btn.textContent = 'كده التمرين خلص';
        ansEl.classList.remove('hidden');
        ansEl.innerHTML = '<b>الإجابة: </b>' + esc(ex.answer || '');
        pr.exDone[xi] = true;
        if (d.exercises.every((e2, k) => pr.exDone[k])) pr.solved = true;
      } else {
        btn.textContent = 'الخطوة اللي بعدها (' + next + '/' + (ex.how || []).length + ')';
      }
      persist(); refreshGate(i);
    };
  });
  const askIn = $('#ask-in'), chat = $('#chat');
  (l.chat || []).forEach(m => addMsg(chat, m.role, m.text));
  const send = async () => {
    const q = askIn.value.trim();
    if (!q) return;
    askIn.value = '';
    addMsg(chat, 'me', q);
    l.chat = l.chat || []; l.chat.push({ role: 'me', text: q });
    const wait = addMsg(chat, 'tutor', 'بيفكر…');
    try {
      const a = await askTeacher(S.book, i, q);
      wait.innerHTML = esc(a).replace(/\n/g, '<br>');
      l.chat.push({ role: 'tutor', text: a });
      persist();
    } catch (e) { wait.innerHTML = esc(friendly(e)); }
  };
  $('#btn-ask').onclick = send;
  askIn.onkeydown = ev => { if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); send(); } };
  $('#btn-done').onclick = () => {
    if (!gateOpen(i)) { toast('لسه فاضل الأسئلة والتمارين'); return; }
    l.done = true; persist();
    toast('تمام، الدرس خلص ✓');
    if (i + 1 < S.book.lessons.length) openLesson(i + 1); else { renderBook(); go('book'); }
  };
  if ($('#btn-next')) $('#btn-next').onclick = () => {
    if (!gateOpen(i)) { toast('لسه فاضل الأسئلة والتمارين'); return; }
    l.done = true; persist(); openLesson(i + 1);
  };
}
function refreshGate(i) {
  const open = gateOpen(i);
  const b1 = $('#btn-done'), b2 = $('#btn-next');
  if (b1) b1.disabled = !open;
  if (b2) b2.disabled = !open;
  const l = S.book.lessons[i], pr = progOf(l), d = l.data || {};
  const head = $('#ls-body .block .read');
  if (head) head.innerHTML = `١ الشرح ✓ &nbsp;·&nbsp; ٢ أربع أسئلة (${Math.min(pr.ans, Math.min(4, (d.quiz || []).length))}/${Math.min(4, (d.quiz || []).length)}) &nbsp;·&nbsp; ٣ تمارين الكتاب ${pr.solved ? '✓' : ''}`;
}
function addMsg(chat, role, text) {
  const el = document.createElement('div');
  el.className = 'msg ' + (role === 'me' ? 'me' : 'tutor');
  el.textContent = text;
  chat.appendChild(el);
  el.scrollIntoView({ block: 'nearest' });
  return el;
}
let generating = {};
async function generate(i) {
  if (generating[i]) return;
  generating[i] = true;
  let box = $('#genbox');
  if (box) box.innerHTML = `<div class="loading"><div class="spin"></div><span id="genstage">بجهز الدرس…</span><br><small style="font-size:12px" id="genprog">ثانية ٠</small></div><div id="genlive" class="read" style="margin-top:10px;font-size:15.5px;line-height:1.9;min-height:1em"></div>`;
  const t0 = Date.now();
  const tick = setInterval(() => {
    const p = $('#genprog');
    if (p) p.textContent = 'ثانية ' + Math.round((Date.now() - t0) / 1000) + ' · أول درس بياخد حوالي دقيقة، واللي بعده بيبقى جاهز على طول';
  }, 1000);
  const stage = t => { const el = $('#genstage'); if (el) el.textContent = t; };
  try {
    stage(S.book.mode === 'scan' ? 'بجهز صور الصفحات من الكتاب…' : 'بقرا نص الدرس…');
    const data = await explainLesson(S.book, i, stage, (d, all) => {
      const el = $('#genlive'); if (!el) return;
      const t = partialNarration(all);
      if (t) el.textContent = t;
      const st = $('#genstage'); if (st && t) st.textContent = 'المستر بيشرح…';
    });
    clearInterval(tick);
    S.book.lessons[i].data = data;
    S.book.lessons[i].title = data.title || S.book.lessons[i].title;
    persist();
    generating[i] = false;
    if (S.idx === i) openLesson(i);
    prefetchNext(i);
    return;
  } catch (err) {
    clearInterval(tick);
    generating[i] = false;
    box = $('#genbox');
    if (box) {
      box.innerHTML = `<div class="note err"><div>${esc(friendly(err))}
          <div style="font-size:11.5px;opacity:.75;margin-top:6px;direction:ltr;text-align:left">${esc((err && err.message) || '')}</div>
        </div></div>
        <button class="btn wide" id="btn-gen2" style="margin-bottom:14px">جرّب تاني</button>`;
      $('#btn-gen2').onclick = () => generate(i);
    }
  }
}
async function prefetchNext(i) {
  const b = S.book, n = i + 1;
  if (!b || n >= b.lessons.length) return;
  if (b.lessons[n].data || generating[n]) return;
  generating[n] = true;
  try {
    const d = await explainLesson(b, n);
    b.lessons[n].data = d;
    b.lessons[n].title = d.title || b.lessons[n].title;
    persist();
  } catch (e) { console.warn('prefetch failed', e && e.message); }
  generating[n] = false;
}
function persist() {
  if (!S.book) return;
  S.book.at = Date.now();
  DB.set('book:' + S.book.id, JSON.parse(JSON.stringify(S.book))).catch(e => console.warn(e));
}

/* ---------------- listening ---------------- */
function updateListenBtn() {
  const l = S.book && S.book.lessons[S.idx];
  const btn = $('#btn-listen');
  if (!l) return;
  btn.disabled = !l.data;
  $('#ls-listen-lbl').textContent = l.data ? 'خلّي المستر يشرح بصوته' : 'الشرح لسه مجهزش';
  $('#ls-listen-sub').textContent = l.data ? 'صوت مصري · بيتحفظ على جهازك' : 'اضغط «اشرحلي الدرس» الأول';
}
async function listen(i) {
  const l = S.book.lessons[i];
  if (!l.data) return;
  if (!S.key) { toast('محتاج المفتاح الأول'); go('setup'); return; }
  const ck = 'audio:' + S.book.id + ':' + i;
  const btn = $('#btn-listen');
  try {
    let blob = await DB.get(ck);
    if (!(blob instanceof Blob) || !blob.size) {
      btn.classList.add('busy');
      $('#ls-listen-lbl').textContent = 'المستر بيتكلم…';
      $('#ls-listen-sub').textContent = 'بنجهز الصوت، استنى شوية';
      const script = l.data.narration || (l.data.sections || []).map(s => s.body).join(' ');
      const bytes = await speakText(script, S.voice || 'Kore');
      blob = new Blob([bytes], { type: 'audio/wav' });
      await DB.set(ck, blob);
    }
    playBlob(blob, l.data.title || l.title);
  } catch (e) {
    toast(friendly(e), 4000);
  } finally {
    btn.classList.remove('busy');
    updateListenBtn();
  }
}
function playBlob(blob, title) {
  if (!(blob instanceof Blob)) {
    if (blob && blob.buffer instanceof ArrayBuffer) blob = new Blob([blob], { type: 'audio/wav' });
    else { toast('مفيش صوت جاهز، جرّب تاني', 3000); return; }
  }
  if (!blob.size) { toast('الصوت رجع فاضي، جرّب تاني', 3000); return; }
  const url = URL.createObjectURL(blob);
  const a = $('#p-audio');
  a.src = url;
  $('#p-title').textContent = title || 'شرح المستر';
  $('#p-sub').textContent = 'صوت المستر · ' + (blob.size / 1024 / 1024).toFixed(1) + ' ميجا';
  $('#player').classList.add('on');
  document.body.classList.add('playing');
  a.play().catch(() => { });
}
function wirePlayer() {
  const a = $('#p-audio');
  const icon = playing => playing
    ? '<path d="M6 5h4v14H6zM14 5h4v14h-4z"/>'
    : '<path d="M8 5v14l11-7z"/>';
  $('#p-toggle').onclick = () => { if (a.paused) a.play(); else a.pause(); };
  a.onplay = () => { $('#p-toggle').innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor">${icon(true)}</svg>`; };
  a.onpause = () => { $('#p-toggle').innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor">${icon(false)}</svg>`; };
  a.onended = () => { $('#p-toggle').innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor">${icon(false)}</svg>`; };
  $('#p-close').onclick = () => { a.pause(); $('#player').classList.remove('on'); document.body.classList.remove('playing'); };
}

/* ---------------- making a book ---------------- */
function newBookId() { return 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
async function makeBook(title, text, source, extra) {
  extra = extra || {};
  const scan = extra.mode === 'scan';
  const lessons = (scan && extra.plan && extra.plan.length)
    ? extra.plan.map(p => ({ title: p.title, pages: [p.from, p.to], text: '' }))
    : (scan ? splitByPages(extra.pages || 1) : splitIntoLessons(text));
  if (!lessons.length) throw new Error('مفيش حاجة تتشرح في الملف ده');
  if (!scan && words(text) < 40) throw new Error('النص قصير أوي، مفيش فيه حاجة تتشرح');
  // one request can only teach so much: split a long lesson into parts of 8 pages
  const capped = [];
  lessons.forEach(l => {
    if (!l.pages || (l.pages[1] - l.pages[0] + 1) <= 8) { capped.push(l); return; }
    let a = l.pages[0], part = 1;
    while (a <= l.pages[1]) {
      const b = Math.min(l.pages[1], a + 7);
      capped.push({ title: part === 1 ? l.title : l.title + ' — جزء ' + part, pages: [a, b], text: l.text || '' });
      a = b + 1; part++;
    }
  });
  lessons.length = 0; lessons.push.apply(lessons, capped);
  const book = {
    id: newBookId(), title, source: source || 'file', mode: extra.mode || 'text', pages: extra.pages || 0,
    at: Date.now(), lastIdx: 0, map: null,
    lessons: lessons.map(l => ({ title: l.title, text: l.text || '', pages: l.pages || null, data: null, done: false }))
  };
  await DB.set('book:' + book.id, JSON.parse(JSON.stringify(book)));
  if (extra.bytes) {
    S.pdfs = S.pdfs || {};
    S.pdfs[book.id] = extra.bytes;
    try { await DB.set('pdf:' + book.id, new Blob([extra.bytes], { type: 'application/pdf' })); }
    catch (e) { console.warn('pdf store failed', e); }
  }
  return book;
}
async function handleFile(file) {
  const drop = $('#drop');
  const old = drop.innerHTML;
  drop.innerHTML = `<div class="loading"><div class="spin"></div>بقرا «${esc(file.name)}»…<br><small style="font-size:12px" id="prog">استنى</small></div>`;
  try {
    const r = await readBook(file, (i, n) => { const p = $('#prog'); if (p) p.textContent = 'صفحة ' + i + ' من ' + n; });
    if (r.mode !== 'scan' && words(r.text) < 120) throw new Error('مفيش نص مقروء في الملف ده.');
    const book = await makeBook(r.title, r.text, 'file', { mode: r.mode, pages: r.pages, bytes: r.bytes, plan: r.plan });
    openBook(book);
    toast(book.lessons.length + ' درس جاهزين');
  } catch (e) {
    console.error(e);
    drop.innerHTML = old;
    wireHome();
    toast(friendly(e), 5000);
  }
}
async function handlePaste() {
  const txt = $('#paste-text').value.trim();
  if (words(txt) < 40) { toast('النص قصير، اكتب شوية أكتر'); return; }
  const first = txt.split(/[.\n؟]/)[0].trim();
  const book = await makeBook(first.slice(0, 50) || 'النص', txt, 'paste');
  openBook(book);
}
function openDemo() {
  const book = {
    id: 'demo', title: 'درس نموذجي: العرض والطلب', source: 'demo', at: Date.now(), lastIdx: 0,
    lessons: [{ title: DEMO.title, text: DEMO_TEXT, data: DEMO, done: false }], map: null
  };
  openBook(book);
}

/* ---------------- whiteboard ---------------- */
const WB = {
  canvas: null, ctx: null, steps: [], i: -1, raf: 0, W: 900, H: 620, busy: false,
  pen() { return S.pen || '#1B1815'; },
  mount(cv, steps) {
    this.canvas = cv; this.ctx = cv.getContext('2d');
    cv.width = this.W; cv.height = this.H;
    this.steps = steps || []; this.i = -1;
    this.clearAll();
  },
  clearAll() { const c = this.ctx; if (!c) return; c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#FFFFFF'; c.fillRect(0, 0, this.W, this.H); c.restore(); },
  clear() { cancelAnimationFrame(this.raf); this.i = -1; this.clearAll(); },
  redraw(upto) { this.clearAll(); for (let k = 0; k <= upto && k < this.steps.length; k++) ((this.steps[k] || {}).ops || []).forEach(o => this.op(o, 1)); },
  op(o, p) {
    const c = this.ctx; if (!c || !o) return;
    const X = v => (Number(v) || 0) * this.W, Y = v => (Number(v) || 0) * this.H;
    const ink = this.pen();
    c.lineCap = 'round'; c.lineJoin = 'round'; c.strokeStyle = ink; c.fillStyle = ink;
    if (o.k === 'title' || o.k === 'write') {
      const size = o.k === 'title' ? 46 : 30;
      c.font = '700 ' + size + 'px "Noto Naskh Arabic", Cairo, sans-serif';
      c.textAlign = 'right'; c.direction = 'rtl';
      const txt = String(o.text || '');
      const n = Math.max(1, Math.ceil(txt.length * p));
      c.fillText(txt.slice(0, n), X(o.x || 0.92), Y(o.y || 0.16));
    } else if (o.k === 'arrow' || o.k === 'line') {
      const x1 = X(o.x1), y1 = Y(o.y1), x2 = X(o.x2), y2 = Y(o.y2);
      const xe = x1 + (x2 - x1) * p, ye = y1 + (y2 - y1) * p;
      c.lineWidth = 4; c.beginPath(); c.moveTo(x1, y1); c.lineTo(xe, ye); c.stroke();
      if (o.k === 'arrow' && p > 0.85) {
        const a = Math.atan2(y2 - y1, x2 - x1);
        c.beginPath(); c.moveTo(x2, y2);
        c.lineTo(x2 - 16 * Math.cos(a - 0.4), y2 - 16 * Math.sin(a - 0.4));
        c.lineTo(x2 - 16 * Math.cos(a + 0.4), y2 - 16 * Math.sin(a + 0.4));
        c.closePath(); c.fill();
      }
    } else if (o.k === 'box') {
      c.lineWidth = 4; c.globalAlpha = Math.min(1, p * 1.4);
      c.strokeRect(X(o.x), Y(o.y), X(o.w), Y(o.h)); c.globalAlpha = 1;
      if (o.text && p > 0.5) {
        const size = Math.max(16, Math.min(30, (X(o.w) / Math.max(4, String(o.text).length)) * 1.7));
        c.font = '700 ' + Math.round(size) + 'px "Noto Naskh Arabic", Cairo, sans-serif';
        c.textAlign = 'center'; c.direction = 'rtl'; c.textBaseline = 'middle';
        c.fillText(String(o.text).slice(0, Math.ceil(String(o.text).length * p)), X(o.x) + X(o.w) / 2, Y(o.y) + Y(o.h) / 2);
        c.textBaseline = 'alphabetic';
      }
    } else if (o.k === 'circle') {
      c.lineWidth = 4; c.globalAlpha = Math.min(1, p * 1.4);
      const R = (Number(o.r) || 0.1) * this.W;
      c.beginPath(); c.arc(X(o.x), Y(o.y), R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.03, p));
      c.stroke(); c.globalAlpha = 1;
      if (o.text && p > 0.5) {
        const size = Math.max(15, Math.min(28, (R * 1.6) / Math.max(3, String(o.text).length) * 1.8));
        c.font = '700 ' + Math.round(size) + 'px "Noto Naskh Arabic", Cairo, sans-serif';
        c.textAlign = 'center'; c.direction = 'rtl'; c.textBaseline = 'middle';
        c.fillText(String(o.text).slice(0, Math.ceil(String(o.text).length * p)), X(o.x), Y(o.y));
        c.textBaseline = 'alphabetic';
      }
    } else if (o.k === 'underline') {
      c.lineWidth = 5; c.beginPath(); c.moveTo(X(o.x), Y(o.y)); c.lineTo(X(o.x) + X(o.w) * p, Y(o.y)); c.stroke();
    } else if (o.k === 'sketch') {
      const pts = o.points || []; if (pts.length < 2) return;
      const n = Math.max(2, Math.ceil(pts.length * p));
      c.lineWidth = 4; c.beginPath(); c.moveTo(X(pts[0][0]), Y(pts[0][1]));
      for (let i = 1; i < n; i++) c.lineTo(X(pts[i][0]), Y(pts[i][1]));
      c.stroke();
    }
  },
  next() {
    if (this.busy) return null;
    if (this.i + 1 >= this.steps.length) return null;
    this.i++;
    const st = this.steps[this.i];
    cancelAnimationFrame(this.raf);
    const prev = this.i - 1;
    this.busy = true;
    const ops = st.ops || [];
    let k = 0;
    const self = this;
    const finish = () => { self.redraw(self.i); self.busy = false; };
    const drawOne = () => {
      if (k >= ops.length) { finish(); return; }
      const o = ops[k];
      const isText = (o.k === 'title' || o.k === 'write');
      const chars = isText ? String(o.text || '').length : 0;
      const dur = isText ? Math.min(2600, Math.max(500, chars * 55)) : 620;
      const t0 = performance.now();
      const frame = t => {
        const p = Math.min(1, (t - t0) / dur);
        self.redraw(prev);
        for (let j = 0; j < k; j++) self.op(ops[j], 1);
        self.op(o, p);
        if (isText && p < 1) {
          // مؤشر كتابة صغير في آخر الحرف
          const c = self.ctx;
          const size = o.k === 'title' ? 46 : 30;
          const shown = String(o.text || '').slice(0, Math.max(1, Math.ceil(chars * p)));
          c.font = '700 ' + size + 'px "Noto Naskh Arabic", Cairo, sans-serif';
          const w = c.measureText(shown).width;
          const x = (Number(o.x) || 0.92) * self.W - w - 4;
          const y = (Number(o.y) || 0.16) * self.H;
          c.fillRect(x, y - size * 0.78, 3, size * 0.95);
        }
        if (p < 1) self.raf = requestAnimationFrame(frame);
        else { k++; drawOne(); }
      };
      self.raf = requestAnimationFrame(frame);
    };
    drawOne();
    return st;
  },
  replayTo(k) {
    cancelAnimationFrame(this.raf);
    this.busy = false;
    this.i = k;
    this.redraw(k);
  }
};

/* ---------------- setup ---------------- */
const PREBUILT = [
  { id: 'Kore', name: 'Kore — هادي وواضح', desc: 'صوت أنثوي هادي' },
  { id: 'Orus', name: 'Orus — حازم', desc: 'صوت رجالي حازم' },
  { id: 'Puck', name: 'Puck — شبابي', desc: 'صوت شبابي مفعم' },
  { id: 'Charon', name: 'Charon — عميق', desc: 'صوت رجالي عميق هادي' },
  { id: 'Sulafat', name: 'Sulafat — دافي', desc: 'صوت دافي' },
  { id: 'Achird', name: 'Achird — ودود', desc: 'صوت ودود' },
  { id: 'Sadaltager', name: 'Sadaltager — معلّم', desc: 'صوت بيعرف يشرح' },
  { id: 'Algenib', name: 'Algenib — خشن شوية', desc: 'صوت فيه بحة' }
];
const PENS = ['#1B1815', '#0F6B4F', '#1F4FD8', '#B3261E', '#7A3EB1'];
const MARKS = ['#FFD34D', '#A7E8B0', '#9FD3FF', '#FFB3A7', '#E5D5FF'];
function colorRow(boxId, list, cur, onPick) {
  const box = $(boxId); if (!box) return;
  box.innerHTML = list.map(c => `<button data-c="${c}" style="width:38px;height:38px;border-radius:12px;background:${c};border:2px solid ${c === cur ? '#1B1815' : 'transparent'};box-shadow:0 1px 3px rgba(0,0,0,.15)"></button>`).join('');
  box.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { onPick(b.dataset.c); });
}
function renderSetup() {
  colorRow('#pen-colors', PENS, S.pen, c => { S.pen = c; saveSettings(); renderSetup(); });
  colorRow('#mark-colors', MARKS, S.mark, c => { S.mark = c; saveSettings(); renderSetup(); });
  $('#in-key').value = S.key ? '••••••••••••' + S.key.slice(-4) : '';
  $('#key-status').textContent = S.key ? 'في مفتاح محفوظ على الجهاز (' + S.key.slice(-4) + ').' : 'مفيش مفتاح محفوظ.';
  $('#in-model').value = S.model;
  $$('#seg-dialect button').forEach(b => b.classList.toggle('on', b.dataset.v === S.dialect));
  $$('#seg-depth button').forEach(b => b.classList.toggle('on', b.dataset.v === S.depth));
  renderVoices();
}
function renderVoices() {
  const box = $('#voicelist');
  if (!S.voices.length) { box.innerHTML = ''; return; }
  box.innerHTML = S.voices.map(v => `
    <div class="voice ${v.id === S.voice ? 'on' : ''}" data-v="${esc(v.id)}">
      <div class="vn"><b>${esc(v.name || v.id)}</b><small>${esc(v.desc || v.id)}</small></div>
      <button class="btn sm ghost" data-sample="${esc(v.id)}">عيّنة</button>
    </div>`).join('');
  $$('#voicelist [data-v]').forEach(el => el.onclick = ev => {
    if (ev.target.dataset.sample) return;
    S.voice = el.dataset.v;
    const v = S.voices.find(x => x.id === S.voice);
    S.voiceName = v ? (v.name || v.id) : S.voice;
    saveSettings(); renderVoices();
    toast('الصوت اتغير لـ ' + S.voiceName);
  });
  $$('#voicelist [data-sample]').forEach(el => el.onclick = async ev => {
    ev.stopPropagation();
    const id = el.dataset.sample;
    el.textContent = '…';
    try {
      const bytes = await speakText('أهلاً بيك. أنا المستر، وهشرحلك كتابك خطوة خطوة.', id);
      playBlob(new Blob([bytes], { type: 'audio/wav' }), 'عيّنة صوت');
    } catch (e) { toast(friendly(e), 4000); }
    el.textContent = 'عيّنة';
  });
}
async function loadVoices() {
  if (!S.key) { toast('حط المفتاح الأول'); return; }
  const st = $('#voice-status');
  st.textContent = 'بجيب الأصوات…';
  try {
    let all = [];
    let pageToken = '';
    for (let p = 0; p < 3; p++) {
      const q = '/voices?page_size=200&language_code=ar-EG' + (pageToken ? '&page_token=' + encodeURIComponent(pageToken) : '');
      const j = await getJSON(q);
      const arr = j.voices || j.items || [];
      all = all.concat(arr);
      pageToken = j.next_page_token || j.nextPageToken || '';
      if (!pageToken || !arr.length) break;
    }
    let list = all.map(v => ({
      id: v.id || v.name || v.voice || '',
      name: v.display_name || v.displayName || v.name || v.id || '',
      desc: [v.description, v.accent, v.gender, v.persona].filter(Boolean).join(' · ')
    })).filter(v => v.id);
    if (!list.length) {
      list = PREBUILT;
      st.textContent = 'مكتبة الأصوات الموسعة مش متاحة للمفتاح ده، دي الأصوات الأساسية.';
    } else {
      st.textContent = 'لقيت ' + list.length + ' صوت مصري. دوس «عيّنة» تسمع، ودوس على الصوت نفسه تختاره.';
    }
    S.voices = list;
    localStorage.setItem(LS.voices, JSON.stringify(list));
    if (!S.voice || !list.some(v => v.id === S.voice)) {
      const pick = list.find(v => /narrator|storytell|warm|مدرس|معلم/i.test((v.name || '') + ' ' + (v.desc || ''))) || list[0];
      S.voice = pick.id; S.voiceName = pick.name || pick.id; saveSettings();
    }
    renderVoices();
  } catch (e) {
    st.textContent = friendly(e);
  }
}

/* ---------------- wiring ---------------- */
function wireHome() {
  $('#btn-pick').onclick = () => $('#file').click();
  $('#file').onchange = e => { const f = e.target.files && e.target.files[0]; if (f) handleFile(f); e.target.value = ''; };
  const drop = $('#drop');
  ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('hot'); }));
  ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('hot'); }));
  drop.addEventListener('drop', e => { const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) handleFile(f); });
  $('#btn-demo').onclick = openDemo;
  $('#btn-paste').onclick = () => {
    let box = $('#pastebox');
    if (box) { box.remove(); return; }
    box = document.createElement('div');
    box.id = 'pastebox';
    box.className = 'block';
    box.style.marginTop = '12px';
    box.innerHTML = `<h4>الصق النص</h4>
      <textarea id="paste-text" rows="6" placeholder="الصق نص الدرس أو الفصل هنا…" style="width:100%;border:1px solid var(--line2);border-radius:12px;padding:12px;font-size:15px;background:var(--card)"></textarea>
      <button class="btn wide" id="btn-paste-go" style="margin:12px 0 14px">اشرح النص ده</button>`;
    $('#drop').insertAdjacentElement('afterend', box);
    $('#btn-paste-go').onclick = handlePaste;
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  $('#btn-keybanner').onclick = () => { renderSetup(); go('setup'); };
}
function wireSetup() {
  $('#btn-save-key').onclick = () => {
    const v = $('#in-key').value.trim();
    if (v.includes('•')) { toast('المفتاح محفوظ بالفعل'); return; }
    if (!v) { S.key = ''; localStorage.removeItem(LS.key); saveSettings(); renderSetup(); toast('اتشال'); return; }
    if (v.length < 20 || /\s/.test(v)) { toast('المفتاح ده شكله ناقص. انسخه كله من AI Studio وجرّب تاني'); return; }
    S.key = v; saveSettings(); renderSetup(); toast('المفتاح اتحفظ على جهازك');
    renderHome();
  };
  $('#btn-test-key').onclick = async () => {
    const v = $('#in-key').value.trim();
    if (v && !v.includes('•')) { S.key = v; saveSettings(); }
    if (!S.key) { toast('مفيش مفتاح'); return; }
    const st = $('#key-status'); st.textContent = 'بجرّب…';
    try {
      const r = await callText('انت مساعد.', 'اكتب كلمة "تمام" بس. رجّع JSON: {"ok":"تمام"}', { maxTokens: 300, timeout: 20000 });
      parseJSON(r);
      st.textContent = 'المفتاح شغال ✓';
      toast('المفتاح شغال');
      renderHome();
    } catch (e) { st.textContent = friendly(e); }
  };
  $('#in-model').onchange = e => { S.model = e.target.value; saveSettings(); toast('الموديل اتغير'); };
  $$('#seg-dialect button').forEach(b => b.onclick = () => { S.dialect = b.dataset.v; saveSettings(); renderSetup(); });
  $$('#seg-depth button').forEach(b => b.onclick = () => { S.depth = b.dataset.v; saveSettings(); renderSetup(); });
  $('#btn-load-voices').onclick = loadVoices;
  $('#btn-sample').onclick = async () => {
    if (!S.key) { toast('حط المفتاح الأول'); return; }
    const id = S.voice || 'Kore';
    toast('بجهز عيّنة…', 6000);
    try {
      const bytes = await speakText('أهلاً بيك. أنا المستر، وهشرحلك كتابك خطوة خطوة.', id);
      playBlob(new Blob([bytes], { type: 'audio/wav' }), 'عيّنة صوت · ' + (S.voiceName || id));
    } catch (e) { toast(friendly(e), 5000); }
  };
  $('#btn-wipe').onclick = async () => {
    if (!confirm('هتمسح كل الكتب والدروس والصوت من الجهاز. متأكد؟')) return;
    const keys = await DB.keys();
    for (const k of keys) await DB.del(k);
    S.book = null; renderHome(); toast('اتمسح');
  };
}

/* ---------------- boot ---------------- */
async function boot() {
  loadSettings();
  if (!S.voices.length) S.voices = PREBUILT;
  wireHome(); wireSetup(); wirePlayer();
  $('#btn-setup').onclick = () => { renderSetup(); go('setup'); };
  $('#btn-back').onclick = back;
  $('#btn-listen').onclick = () => listen(S.idx);
  $('#btn-continue').onclick = () => openLesson(S.book.lastIdx || 0);
  $('#btn-map').onclick = async () => {
    if (!S.book) return;
    if (S.book.map) { renderMap(); $('#mapbox').scrollIntoView({ behavior: 'smooth' }); return; }
    const btn = $('#btn-map'); btn.disabled = true; btn.textContent = 'بجهز…';
    try {
      S.book.map = await buildMap(S.book);
      persist(); renderMap();
      $('#mapbox').scrollIntoView({ behavior: 'smooth' });
    } catch (e) { toast(friendly(e), 4000); }
    btn.disabled = false; btn.textContent = 'خريطة الكتاب';
  };
  await renderHome();
  go('home', false);
  if (!S.key) {
    setTimeout(() => {
      if (!localStorage.getItem('mr_seen_key')) {
        localStorage.setItem('mr_seen_key', '1');
        toast('جرّب الدرس النموذجي الأول، وبعدين حط مفتاحك المجاني عشان ترفع كتبك', 6000);
      }
    }, 1200);
  }
}
document.addEventListener('DOMContentLoaded', boot);

/* ============================================================
   part5 — linked books (roles), chat over the book set, Drive import
   ============================================================ */

/* ---------------- styles for the new pieces ---------------- */
(function injectStyles() {
  const css = `
  .rolepick{display:flex;gap:6px;margin:0 0 12px;flex-wrap:wrap;justify-content:center}
  .rolepick button{font:inherit;font-size:13px;padding:8px 12px;border-radius:999px;border:1px solid var(--line);background:#fff;color:var(--ink2);cursor:pointer}
  .rolepick button.on{background:var(--green,#0b6b4f);color:#fff;border-color:transparent}
  .src{display:inline-block;font-size:11.5px;color:var(--muted);margin-inline-start:6px;white-space:nowrap}
  #chatwrap{display:flex;flex-direction:column;min-height:60vh}
  .ch-thread{display:flex;flex-direction:column;gap:10px;padding:4px 0 8px}
  .ch-msg{max-width:92%;padding:11px 14px;border-radius:16px;font-size:15.5px;line-height:1.75;white-space:pre-wrap;word-break:break-word}
  .ch-me{align-self:flex-start;background:var(--green,#0b6b4f);color:#fff;border-bottom-right-radius:5px}
  .ch-ai{align-self:flex-end;background:#fff;border:1px solid var(--line);border-bottom-left-radius:5px;color:var(--ink)}
  .ch-sys{align-self:center;font-size:12.5px;color:var(--muted);background:transparent}
  .cites{display:flex;flex-wrap:wrap;gap:6px;margin-top:9px}
  .cite{font:inherit;font-size:11.5px;padding:5px 9px;border-radius:8px;border:1px solid var(--line);background:#f7f6f2;color:var(--ink2);cursor:pointer;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .cite.general{background:#fff6e0;border-color:#f0d79a}
  .ch-bar{position:sticky;bottom:0;background:linear-gradient(180deg,rgba(250,249,246,0),#faf9f6 40%);padding:10px 0 4px}
  .ch-inrow{display:flex;gap:8px;align-items:flex-end}
  .ch-inrow textarea{flex:1;min-height:46px;max-height:140px;resize:none;font:inherit;font-size:15.5px;padding:12px 14px;border-radius:14px;border:1px solid var(--line);background:#fff}
  .ch-tools{display:flex;gap:6px;align-items:center;margin-bottom:8px;flex-wrap:wrap}
  .ch-files{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px}
  .ch-f{font:inherit;font-size:12px;padding:6px 10px;border-radius:999px;border:1px solid var(--line);background:#fff;color:var(--ink2);cursor:pointer}
  .ch-f.on{background:#e8f3ee;border-color:#0b6b4f;color:#0b6b4f}
  .mic{width:46px;height:46px;border-radius:14px;border:1px solid var(--line);background:#fff;display:grid;place-items:center;cursor:pointer}
  .mic.rec{background:#ffe7e3;border-color:#e35b45;animation:pulse 1.1s infinite}
  @keyframes pulse{50%{opacity:.55}}
  .pgview{position:fixed;inset:0;background:rgba(20,18,15,.86);z-index:60;display:none;padding:14px;overflow:auto}
  .pgview.on{display:block}
  .pgview img{width:100%;max-width:760px;display:block;margin:0 auto;border-radius:10px}
  .pgview .x{position:fixed;top:12px;left:12px;background:#fff;border:0;border-radius:10px;padding:9px 13px;font:inherit;cursor:pointer}
  .pgview .cap{color:#fff;text-align:center;font-size:13px;margin:10px 0}
  .typ{display:inline-block;width:7px;height:17px;background:currentColor;vertical-align:-2px;animation:blink .9s steps(1) infinite;border-radius:1px}
  @keyframes blink{50%{opacity:0}}
  `;
  const s = document.createElement('style'); s.textContent = css; document.head.appendChild(s);
})();

/* ---------------- roles + groups ---------------- */
S.role = 'text';
const ROLE_LABEL = { text: 'كتاب الشرح', work: 'كتاب التمارين', exam: 'كتاب التقويم والامتحانات' };

function rolePicker() {
  const drop = $('#drop');
  if (!drop || $('#rolepick')) return;
  const wrap = document.createElement('div');
  wrap.className = 'rolepick'; wrap.id = 'rolepick';
  wrap.innerHTML = Object.keys(ROLE_LABEL).map(r =>
    `<button data-role="${r}" class="${r === S.role ? 'on' : ''}">${ROLE_LABEL[r]}</button>`).join('');
  drop.insertBefore(wrap, drop.querySelector('.big') || drop.firstChild);
  wrap.onclick = ev => {
    const b = ev.target.closest('[data-role]'); if (!b) return;
    S.role = b.dataset.role;
    $$('#rolepick button').forEach(x => x.classList.toggle('on', x.dataset.role === S.role));
  };
}

async function linkBook(book) {
  book.role = book.role || S.role || 'text';
  if (book.role === 'text') {
    if (!book.group) book.group = 'g' + Math.random().toString(36).slice(2, 10);
    let g = await DB.get('group:' + book.group);
    if (!g) g = { id: book.group, text: book.id, at: Date.now() };
    g.text = g.text || book.id;
    await DB.set('group:' + book.group, g);
    return book;
  }
  const keys = (await DB.keys()).filter(k => String(k).startsWith('book:'));
  const books = [];
  for (const k of keys) { const b = await DB.get(k); if (b && b.role === 'text') books.push(b); }
  books.sort((a, b) => (b.at || 0) - (a.at || 0));
  const host = books[0];
  if (!host) return book;
  book.group = host.group || ('g' + Math.random().toString(36).slice(2, 10));
  host.group = book.group;
  const g = (await DB.get('group:' + book.group)) || { id: book.group, text: host.id, at: Date.now() };
  g[book.role] = book.id; g.at = Date.now();
  await DB.set('group:' + book.group, g);
  await DB.set('book:' + host.id, JSON.parse(JSON.stringify(host)));
  book._linkedTo = host.title;
  return book;
}

/* show what is linked, on the book screen */
async function bookSetLine() {
  const b = S.book; if (!b) return;
  const host = $('#bk-set'); if (host) host.remove();
  const list = [];
  if (b.role !== 'text' && b.group) {
    const g = await DB.get('group:' + b.group);
    const t = g && g.text && await DB.get('book:' + g.text);
    if (t) list.push('كتاب الشرح: ' + t.title);
  } else if (b.group) {
    const comps = await companionsOf(b);
    comps.forEach(c => list.push(ROLE_LABEL[c.role] + ': ' + c.book.title));
  }
  if (!list.length) return;
  const box = document.createElement('div');
  box.id = 'bk-set'; box.className = 'note';
  box.style.cssText = 'margin:0 0 12px;font-size:12.5px';
  box.textContent = 'مربوط: ' + list.join(' · ');
  const anchor = $('#bk-title') || $('#view-book .block');
  if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(box, anchor.nextSibling);
}

/* ---------------- page text + page index (for citations) ---------------- */
async function pageTexts(book) {
  const ck = 'ptxt:' + book.id;
  const cached = await DB.get(ck);
  if (cached && cached.length) return cached;
  if (book.mode === 'scan') return null;
  const bytes = await bookBytes(book);
  if (!bytes || !bytes.byteLength) return null;
  const doc = await openPdf(bytes);
  const out = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    out.push({ page: p, text: (tc.items || []).map(i => i.str).join(' ').replace(/\s+/g, ' ').trim() });
    page.cleanup();
  }
  await DB.set(ck, out);
  return out;
}
async function pageIndex(book, onProg) {
  const ck = 'pidx:' + book.id;
  const cached = await DB.get(ck);
  if (cached && cached.length >= Math.min(book.pages || 1, 1)) return cached;
  const bytes = await bookBytes(book);
  if (!bytes || !bytes.byteLength) return [];
  const out = [];
  const step = 4;
  const n = book.pages || 0;
  for (let a = 1; a <= n; a += step) {
    const b = Math.min(n, a + step - 1);
    let imgs;
    try { imgs = await renderPages(bytes, a, b); } catch (e) { break; }
    const sys = 'انت بتفهرس صفحات كتاب عشان تقدر تدوّر فيها بعدين. هتوصلك صور صفحات. رجّع JSON بس: {"pages":[{"page":<رقم الصفحة>,"head":"عنوان الصفحة لو فيه","topics":"٨ لـ ١٢ كلمة مفتاحية من الصفحة نفسها، أسماء وأرقام ومصطلحات"}]}';
    const user = 'الصفحات من ' + a + ' لـ ' + b + '. أول صورة رقمها ' + a + '.';
    try {
      const j = parseJSON(await callVision(sys, user, imgs, { maxTokens: 1100, timeout: 75000 }));
      (j.pages || []).forEach(x => {
        const p = Number(x.page);
        out.push({ page: (p >= a && p <= b) ? p : a, head: String(x.head || ''), topics: String(x.topics || '') });
      });
    } catch (e) { console.warn('index page', a, e && e.message); }
    await DB.set(ck, out);
    if (onProg) onProg(b, n);
  }
  return out;
}


/* the fallback path asks for JSON; unwrap it so the bubble shows prose */
function cleanAnswer(t) {
  let s = String(t || '').trim();
  if (!s) return s;
  const m = /"response"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(s);
  if (m) { try { return JSON.parse('"' + m[1] + '"'); } catch (e) { return m[1].replace(/\\n/g, '\n').replace(/\\"/g, '"'); } }
  if (s.startsWith('{')) {
    try { const j = JSON.parse(s); s = String(j.response || j.answer || j.text || s); } catch (e) { }
  }
  s = s.replace(/\*\*/g, '').replace(/^\s*\*\s+/gm, '• ').replace(/(^|\n)\s*-\s+/g, '$1• ');
  s = s.replace(/([\u0621-\u064A])(\d)/g, '$1 $2').replace(/(\d)([\u0621-\u064A])/g, '$1 $2');
  try { s = fixSpacing(s); } catch (e) { }
  return s;
}

const AR_STOP = /^(في|من|على|عن|الى|إلى|مع|هو|هي|ده|دي|اللي|ايه|إيه|ليه|ازاي|إزاي|كان|كانت|الكتاب|كتاب|صفحة|ولا|او|أو|ثم|كل|بعد|قبل|عند|بين|حتى|لحد|علشان|عشان)$/;
function tokens(t) {
  return String(t || '').toLowerCase().replace(/[^\u0621-\u064Aa-z0-9\s]/g, ' ').split(/\s+/)
    .filter(w => w.length > 2 && !AR_STOP.test(w));
}
function score(q, text) {
  const qs = tokens(q), ts = new Set(tokens(text));
  if (!qs.length || !ts.size) return 0;
  let s = 0;
  qs.forEach(w => { if (ts.has(w)) s += 1; else if (Array.from(ts).some(x => x.includes(w) || w.includes(x))) s += 0.5; });
  return s / qs.length;
}

/* ---------------- chat screen ---------------- */
const CH = { thread: [], books: [], picked: {}, busy: false };

function chatShell() {
  let v = $('#view-chat');
  if (!v) {
    v = document.createElement('section');
    v.className = 'view'; v.id = 'view-chat';
    v.innerHTML = `
      <div class="block" style="padding-bottom:10px">
        <h4 style="margin-bottom:6px">اسأل في كتبك</h4>
        <div class="read" style="font-size:13px;color:var(--muted)">شات عادي، بس شايف الكتب اللي مختارها. لو الإجابة من الكتب هيقولك من أنهي كتاب وأنهي صفحة، ولو مش موجودة هيقولك كده.</div>
        <div class="ch-files" id="ch-files"></div>
      </div>
      <div class="block" id="chatwrap">
        <div class="ch-thread" id="ch-thread"></div>
        <div class="ch-bar">
          <div class="ch-tools"><span id="ch-stage" style="font-size:12px;color:var(--muted)"></span></div>
          <div class="ch-inrow">
            <button class="mic" id="ch-mic" title="اتكلم">🎙</button>
            <textarea id="ch-in" rows="1" placeholder="اسأل أي حاجة في الكتب اللي مختارها…"></textarea>
            <button class="btn sm" id="ch-send">ابعت</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(v);
  }
  return v;
}

async function chatOpen() {
  chatShell();
  CH.books = [];
  const keys = (await DB.keys()).filter(k => String(k).startsWith('book:'));
  for (const k of keys) { const b = await DB.get(k); if (b) CH.books.push(b); }
  CH.books.sort((a, b) => (b.at || 0) - (a.at || 0));
  const wrap = $('#ch-files');
  if (!CH.books.length) {
    wrap.innerHTML = '<span style="font-size:12.5px;color:var(--muted)">لسه مفيش كتب على الجهاز. ارفع كتاب من الشاشة الأولى.</span>';
  } else {
    CH.books.forEach(b => { if (CH.picked[b.id] === undefined) CH.picked[b.id] = true; });
    wrap.innerHTML = CH.books.map(b =>
      `<button class="ch-f ${CH.picked[b.id] ? 'on' : ''}" data-b="${esc(b.id)}">${esc(b.title)}${b.role && b.role !== 'text' ? ' · ' + (b.role === 'work' ? 'تمارين' : 'تقويم') : ''}</button>`).join('');
    wrap.onclick = ev => {
      const x = ev.target.closest('[data-b]'); if (!x) return;
      CH.picked[x.dataset.b] = !CH.picked[x.dataset.b];
      x.classList.toggle('on', CH.picked[x.dataset.b]);
    };
  }
  go('chat');
  renderThread();
  const inp = $('#ch-in');
  inp.onkeydown = ev => { if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); chatSend(); } };
  inp.oninput = () => { inp.style.height = 'auto'; inp.style.height = Math.min(140, inp.scrollHeight) + 'px'; };
  $('#ch-send').onclick = chatSend;
  $('#ch-mic').onclick = chatMic;
  if (!$('#ch-thread').children.length) {
    addSys('اسأل أي حاجة. لو عايز تدوّر في كتاب معين، سيب عليه علامة فوق.');
  }
}

function addSys(t) {
  const el = document.createElement('div');
  el.className = 'ch-msg ch-sys'; el.textContent = t;
  $('#ch-thread').appendChild(el);
  el.scrollIntoView({ block: 'nearest' });
}
function addBubble(role, text) {
  const el = document.createElement('div');
  el.className = 'ch-msg ' + (role === 'me' ? 'ch-me' : 'ch-ai');
  el.textContent = text || '';
  $('#ch-thread').appendChild(el);
  el.scrollIntoView({ block: 'nearest' });
  return el;
}
function renderThread() {
  const t = $('#ch-thread'); if (!t) return;
  t.innerHTML = '';
  CH.thread.forEach(m => {
    if (m.role === 'sys') { addSys(m.text); return; }
    const el = addBubble(m.role === 'user' ? 'me' : 'ai', m.text);
    if (m.cites && m.cites.length) el.appendChild(citeRow(m.cites));
  });
}
function citeRow(cites) {
  const row = document.createElement('div');
  row.className = 'cites';
  cites.forEach(c => {
    const b = document.createElement('button');
    b.className = 'cite' + (c.general ? ' general' : '');
    b.textContent = c.general ? 'إجابة عامة، مش من الكتب' : (c.file + (c.page ? ' · صفحة ' + c.page : ''));
    b.title = c.quote || '';
    if (!c.general) b.onclick = () => openCite(c);
    row.appendChild(b);
  });
  return row;
}

/* evidence gathering */
async function gatherEvidence(q, stage) {
  const picked = CH.books.filter(b => CH.picked[b.id]);
  const ev = [];
  const wide = /امتحان|اختبار|أسئلة|اسئلة|تقويم|امتحن|كويز|quiz|exam/i.test(q);
  const perBook = wide ? 6 : 3;
  for (const b of picked) {
    if (b.mode === 'scan') {
      const idx = await pageIndex(b, (i, n) => stage('بفهرس «' + b.title + '» أول مرة — صفحة ' + i + ' من ' + n));
      const top = idx.map(x => ({ x, s: score(q, (x.head || '') + ' ' + (x.topics || '')) }))
        .sort((a, c) => c.s - a.s).slice(0, perBook);
      top.forEach(t => ev.push({ book: b, page: t.x.page, kind: 'img', s: t.s }));
    } else {
      const pages = (await pageTexts(b)) || [];
      const list = pages.length ? pages : (b.lessons || []).map((l, i) => ({ page: i + 1, text: l.text || '' }));
      const top = list.map(x => ({ x, s: score(q, x.text) })).sort((a, c) => c.s - a.s).slice(0, perBook);
      top.forEach(t => ev.push({ book: b, page: t.x.page, kind: 'txt', text: t.x.text, s: t.s }));
    }
  }
  ev.sort((a, b) => b.s - a.s);
  if (wide) {
    // an exam has to span the unit, not the few pages that happen to score highest:
    // sample pages evenly from the unit's own range (or the whole book).
    const span = [];
    for (const b of picked) {
      let from = 1, to = b.mode === 'scan' ? (b.pages || 1) : Math.max(1, (b.lessons || []).length);
      const ls = b.lessons || [];
      const unitWord = /الوحدة الأولى|الوحدة الاولى|أول وحدة|اول وحدة|الدرس الأول|الدرس الاول/i.test(q);
      if (unitWord && ls.length) {
        const l0 = ls[0];
        if (l0.pages) { from = l0.pages[0]; to = l0.pages[1]; }
      }
      const count = 8;
      const step = Math.max(1, Math.floor((to - from) / Math.max(1, count - 1)));
      for (let p = from, n = 0; p <= to && n < count; p += step, n++) {
        if (b.mode === 'scan') span.push({ book: b, page: p, kind: 'img', s: 0 });
        else span.push({ book: b, page: p, kind: 'txt', s: 0 });
      }
    }
    if (span.length) return span.slice(0, 10);
  }
  if (!ev.length || ev[0].s === 0) {
    const b = picked[0];
    if (b) {
      const first = [];
      if (b.mode === 'scan') { for (let p = 1; p <= Math.min(3, b.pages || 3); p++) first.push({ book: b, page: p, kind: 'img', s: 0 }); }
      else {
        const pages = (await pageTexts(b)) || [];
        const list = pages.length ? pages : (b.lessons || []).map((l, i) => ({ page: i + 1, text: l.text || '' }));
        list.slice(0, 3).forEach(x => first.push({ book: b, page: x.page, kind: 'txt', text: x.text, s: 0 }));
      }
      return first;
    }
  }
  return ev.slice(0, wide ? 10 : 5);
}

async function chatSend() {
  const inp = $('#ch-in');
  const q = (inp.value || '').trim();
  if (!q || CH.busy) return;
  if (!S.key) { toast('محتاج المفتاح الأول'); go('setup'); return; }
  inp.value = ''; inp.style.height = 'auto';
  CH.thread.push({ role: 'user', text: q });
  addBubble('me', q);
  CH.busy = true;
  const stage = t => { const el = $('#ch-stage'); if (el) el.textContent = t || ''; };
  const bubble = addBubble('ai', '');
  const caret = document.createElement('span'); caret.className = 'typ';
  bubble.appendChild(caret);
  try {
    stage('بدوّر في الكتب…');
    const ev = await gatherEvidence(q, stage);
    const imgs = [];
    const lines = [];
    for (const e of ev) {
      if (e.kind === 'img') {
        const bytes = await bookBytes(e.book);
        if (!bytes || !bytes.byteLength) continue;
        const gi = await renderPages(bytes, e.page, e.page);
        if (!gi.length) continue;
        const n = imgs.length + 1;
        imgs.push(gi[0]);
        lines.push(`[صورة ${n}] من «${e.book.title}» صفحة ${e.page}`);
      } else if (e.text) {
        lines.push(`من «${e.book.title}» صفحة ${e.page}: ${String(e.text).slice(0, 1800)}`);
      }
    }
    const sys = `انت مساعد مصري بيقرا مع الطالب. بترد بالعامية المصرية، بسيط ومباشر، من غير حشو.

عندك مقتطفات من كتب الطالب تحت. قواعدك:
- لو الإجابة موجودة في المقتطفات، ارد بيها واذكر المصدر: اسم الملف ورقم الصفحة، بصيغة (كتاب كذا، صفحة رقم).
- لو الإجابة مش في المقتطفات وكانت حاجة عامة تعرفها، ابدأ ردك بـ "مش من كتبك:" وبعدين جاوب في سطرين.
- لو السؤال عن محتوى الكتب والمقتطفات مفيهاش الإجابة، قول "مش لاقي ده في الكتب اللي اخترتها" واقترح صفحة أو درس قريب لو واضح. ممنوع تخترع.
- ممنوع تخترع أرقام صفحات أو أسماء ملفات مش موجودة في المقتطفات.
- خلي الرد قصير: ٣ لـ ٦ جمل، إلا لو الطالب طلب تفصيل.
- ردّك نص عادي بالعامية، مش JSON ومش أكواد.
- الشغل الأول: لو الطالب طلب حاجة (امتحان، أسئلة، تلخيص، حل، شرح)، اعملها من أول سطر. جملة تشجيع واحدة مسموحة، وبعدها الشغل على طول. ممنوع نصايح مذاكرة أو راحة أو "قم كمل" بدل الشغل.
- لو طلب امتحان أو اختبار أو أسئلة على وحدة أو درس: اعمل امتحان حقيقي من صفحات الكتب اللي عندك.
  الشكل: ٦ لـ ١٠ أسئلة، متنوعة (اختيار من متعدد، صح وغلط، مقال قصير)، كل سؤال جنبه درجته بين قوسين، وكل سؤال وراه المصدر (الكتاب والصفحة).
  وبعدين سطر واحد: "امتحان على الوحدة، الدرجة الكاملة X". لو الطالب بعت إجاباته بعد كده، صحح كل إجابة: صح/غلط، والدرجة، وليه غلط في سطر.
- لو الصفحات اللي عندك مش كفاية تغطي الوحدة كلها، قول بوضوح أنهي صفحات ناقصة بدل ما تخترع أسئلة.`;
    const ctx = lines.length ? 'المقتطفات:\n' + lines.join('\n\n') : 'مفيش مقتطفات مطابقة للسؤال في الكتب المختارة.';
    const hist = CH.thread.slice(-9, -1).map(m => ({ role: m.role === 'user' ? 'user' : 'model', parts: [{ text: m.text }] }));
    const contents = hist.concat([{ role: 'user', parts: [{ text: ctx + '\n\nسؤال الطالب: ' + q }] }]);
    stage('بيكتب…');
    const parts = imgs.map(b64 => ({ inline_data: { mime_type: 'image/jpeg', data: b64 } }));
    if (parts.length) contents[contents.length - 1].parts = contents[contents.length - 1].parts.concat(parts);
    let full = '';
    const onDelta = (d, all) => {
      full = all;
      bubble.textContent = cleanAnswer(all);
      bubble.appendChild(caret);
      bubble.scrollIntoView({ block: 'nearest' });
    };
    try {
      await streamChat(contents, sys, onDelta);
    } catch (e) {
      if (!full) {
        const raw = imgs.length
          ? await callVision(sys, ctx + '\n\nسؤال الطالب: ' + q, imgs, { maxTokens: 1200 })
          : await callText(sys, ctx + '\n\nسؤال الطالب: ' + q, { maxTokens: 1200 });
        full = cleanAnswer(raw);
        bubble.textContent = full;
      }
    }
    caret.remove();
    full = cleanAnswer(full);
    bubble.textContent = full;
    const cites = [];
    const seen = new Set();
    const re = /(?:صفحة|صفحه)\s*([0-9٠-٩]{1,4})/g;
    let m;
    while ((m = re.exec(full))) {
      const pg = Number(m[1].replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
      const around = full.slice(Math.max(0, m.index - 60), m.index + 20);
      const bk = CH.books.filter(b => CH.picked[b.id]).find(b => around.includes(b.title) || around.includes(b.title.slice(0, 12)));
      const file = bk ? bk.title : (ev[0] ? ev[0].book.title : '');
      const key = file + ':' + pg;
      if (seen.has(key)) continue;
      seen.add(key);
      const e = ev.find(x => x.page === pg && (!file || x.book.title === file)) || ev.find(x => x.page === pg);
      cites.push({ file, page: pg, bookId: e ? e.book.id : (bk && bk.id), quote: '' });
    }
    if (!cites.length && /مش من كتبك|مش لاقي/.test(full)) cites.push({ general: true });
    CH.thread.push({ role: 'model', text: full, cites });
    if (cites.length) bubble.appendChild(citeRow(cites));
    stage('');
  } catch (e) {
    caret.remove();
    bubble.textContent = friendly(e);
  } finally {
    CH.busy = false;
  }
}

async function streamChat(contents, system, onDelta) {
  const model = S.model;
  const c = new AbortController();
  const to = setTimeout(() => c.abort(), 120000);
  let r;
  try {
    r = await fetch(API + '/models/' + model + ':streamGenerateContent?alt=sse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': S.key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents,
        generationConfig: { maxOutputTokens: 1400, temperature: 0.6 }
      }),
      signal: c.signal
    });
  } finally { clearTimeout(to); }
  if (!r.ok) {
    const j = await r.json().catch(() => null);
    const e = apiError(r.status, j);
    if ((e.quota || e.auth) && nextKey()) return streamChat(contents, system, onDelta);
    throw e;
  }
  const rd = r.body.getReader();
  const dec = new TextDecoder();
  let buf = '', full = '';
  while (true) {
    const { done, value } = await rd.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const ln of lines) {
      const s = ln.trim();
      if (!s.startsWith('data:')) continue;
      const payload = s.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const j = JSON.parse(payload);
        const t = textOf(j);
        if (t) { full += t; onDelta(t, full); }
      } catch (e) { }
    }
  }
  if (!full.trim()) throw new Error('رد فاضي من الموديل');
  return full;
}

/* voice in */
function chatMic() {
  const btn = $('#ch-mic');
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { toast('المتصفح ده مش بيدعم الكلام، اكتب بس', 3500); return; }
  if (CH.rec) { CH.rec.stop(); return; }
  const r = new SR();
  CH.rec = r;
  r.lang = S.dialect === 'msa' ? 'ar-EG' : 'ar-EG';
  r.interimResults = true;
  r.onresult = ev => {
    let t = '';
    for (let i = 0; i < ev.results.length; i++) t += ev.results[i][0].transcript;
    $('#ch-in').value = t;
  };
  r.onerror = () => { btn.classList.remove('rec'); CH.rec = null; };
  r.onend = () => { btn.classList.remove('rec'); CH.rec = null; };
  btn.classList.add('rec');
  try { r.start(); } catch (e) { btn.classList.remove('rec'); CH.rec = null; }
}

/* open a citation: the page image for scans, the excerpt for text books */
async function openCite(c) {
  const b = c.bookId ? await DB.get('book:' + c.bookId) : null;
  if (!b) { toast('مش لاقي الملف ده', 3000); return; }
  let view = $('#pgview');
  if (!view) {
    view = document.createElement('div');
    view.className = 'pgview'; view.id = 'pgview';
    view.innerHTML = '<button class="x">اقفل</button><div class="cap"></div><div class="body"></div>';
    document.body.appendChild(view);
    view.querySelector('.x').onclick = () => view.classList.remove('on');
  }
  const cap = view.querySelector('.cap'), body = view.querySelector('.body');
  cap.textContent = b.title + ' · صفحة ' + c.page;
  body.innerHTML = '<div style="color:#fff;text-align:center;font-size:13px">بجيب الصفحة…</div>';
  view.classList.add('on');
  try {
    if (b.mode === 'scan') {
      const bytes = await bookBytes(b);
      const imgs = await renderPages(bytes, c.page, c.page);
      body.innerHTML = imgs.length ? `<img src="data:image/jpeg;base64,${imgs[0]}" alt="صفحة ${esc(String(c.page))}">` : '<div style="color:#fff;text-align:center">الصفحة مش متاحة</div>';
    } else {
      const pages = await pageTexts(b);
      const p = pages && pages.find(x => x.page === Number(c.page));
      body.innerHTML = `<div style="background:#fff;border-radius:12px;padding:16px;max-width:720px;margin:0 auto;font-size:15px;line-height:1.9">${esc((p && p.text) || 'النص مش متاح للصفحة دي')}</div>`;
    }
  } catch (e) {
    body.innerHTML = '<div style="color:#fff;text-align:center">' + esc(friendly(e)) + '</div>';
  }
}

/* ---------------- Drive import ---------------- */
function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.async = true;
    s.onload = () => res(true);
    s.onerror = () => rej(new Error('مش قادر أحمّل ملف من جوجل'));
    document.head.appendChild(s);
  });
}
function driveSetupSheet() {
  let v = $('#drive-sheet');
  if (!v) {
    v = document.createElement('div');
    v.className = 'pgview'; v.id = 'drive-sheet';
    v.innerHTML = `<button class="x">اقفل</button>
      <div style="max-width:640px;margin:40px auto;background:#fff;border-radius:14px;padding:18px">
        <h3 style="margin:0 0 8px;font-size:18px">ربط Google Drive</h3>
        <p style="font-size:14px;line-height:1.8;color:#3a352f">المطلوب مرة واحدة بس، وبيفضل على جهازك:
        معرّف عميل (Client ID) من مشروعك انت في Google Cloud، مع تفعيل Google Drive API. الملف بيتقرا من درايفك على جهازك، مش بيترفع لأي مكان.</p>
        <label style="display:block;font-size:12.5px;color:#6b645c;margin:12px 0 4px">Client ID</label>
        <input id="drive-cid" dir="ltr" style="width:100%;padding:11px;border:1px solid #e2ddd4;border-radius:10px;font-size:13px" placeholder="xxxxx.apps.googleusercontent.com">
        <label style="display:block;font-size:12.5px;color:#6b645c;margin:12px 0 4px">API key (اختياري)</label>
        <input id="drive-key" dir="ltr" style="width:100%;padding:11px;border-radius:10px;border:1px solid #e2ddd4;font-size:13px">
        <button class="btn wide" id="drive-save" style="margin-top:14px">احفظ</button>
        <p style="font-size:12px;color:#6b645c;margin-top:10px">في Google Cloud: APIs & Services ← Enable APIs ← Google Drive API، وبعدين Credentials ← OAuth client ID ← Web application، وحط <span dir="ltr">kiraorganization.github.io</span> في Authorized JavaScript origins.</p>
      </div>`;
    document.body.appendChild(v);
    v.querySelector('.x').onclick = () => v.classList.remove('on');
    v.querySelector('#drive-save').onclick = () => {
      S.driveClient = ($('#drive-cid').value || '').trim();
      S.driveKey = ($('#drive-key').value || '').trim();
      try {
        localStorage.setItem('mr_drive_client', S.driveClient);
        localStorage.setItem('mr_drive_key', S.driveKey);
      } catch (e) { }
      v.classList.remove('on');
      toast('اتحفظ');
    };
  }
  v.classList.add('on');
  const ci = v.querySelector('#drive-cid'); if (ci && S.driveClient) ci.value = S.driveClient;
  const ki = v.querySelector('#drive-key'); if (ki && S.driveKey) ki.value = S.driveKey;
}

async function driveImport() {
  if (!S.driveClient) { driveSetupSheet(); return; }
  const drop = $('#drop');
  const old = drop.innerHTML;
  drop.innerHTML = '<div class="loading"><div class="spin"></div>بفتح درايف…<br><small style="font-size:12px">اختار الملف من نافذة جوجل</small></div>';
  try {
    await loadScript('https://accounts.google.com/gsi/client');
    await loadScript('https://apis.google.com/js/api.js');
    await new Promise(r => gapi.load('picker', r));
    const token = await new Promise((res, rej) => {
      const c = google.accounts.oauth2.initTokenClient({
        client_id: S.driveClient,
        scope: 'https://www.googleapis.com/auth/drive.readonly',
        callback: t => (t && t.access_token) ? res(t.access_token) : rej(new Error('مفيش تصريح من جوجل'))
      });
      c.requestAccessToken();
    });
    const picked = await new Promise((res, rej) => {
      const view = new google.picker.View(google.picker.ViewId.DOCS);
      view.setMimeTypes('application/pdf,application/epub+zip,text/plain');
      const p = new google.picker.PickerBuilder()
        .enableFeature(google.picker.Feature.MULTISELECT_ENABLED)
        .setOAuthToken(token)
        .setDeveloperKey(S.driveKey || '')
        .addView(view)
        .setCallback(d => {
          if (d.action === google.picker.Action.PICKED) res(d.docs || []);
          if (d.action === google.picker.Action.CANCEL) rej(new Error('مفيش ملف اتختار'));
        }).build();
      p.setVisible(true);
    });
    drop.innerHTML = old; rolePicker(); wireHome();
    for (const doc of picked) {
      const r = await fetch('https://www.googleapis.com/drive/v3/files/' + doc.id + '?alt=media', {
        headers: { Authorization: 'Bearer ' + token }
      });
      if (!r.ok) { toast('مش قادر أقرا «' + doc.name + '»', 4000); continue; }
      const blob = await r.blob();
      const file = new File([blob], doc.name, { type: doc.mimeType || blob.type });
      await handleFile(file);
    }
  } catch (e) {
    drop.innerHTML = old; rolePicker(); wireHome();
    toast(friendly(e), 4500);
  }
}

/* ---------------- wiring ---------------- */
(function hookHome() {
  try {
  const orig = window.renderHome;
  window.renderHome = async function () {
    await orig.apply(this, arguments);
    rolePicker();
    const drop = $('#drop');
    if (drop && !$('#btn-drive')) {
      const b = document.createElement('button');
      b.className = 'btn sm ghost'; b.id = 'btn-drive';
      b.style.cssText = 'margin-top:10px';
      b.textContent = 'هات الكتاب من Google Drive';
      b.onclick = driveImport;
      drop.appendChild(b);
    }
    const cards = document.querySelector('#view-home .cards');
    if (cards && !$('#btn-chat')) {
      const b = document.createElement('button');
      b.className = 'mini'; b.id = 'btn-chat';
      b.innerHTML = `<span class="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9.9 9.9 0 0 1-3.4-.6L3 21l1.7-4.6A8.3 8.3 0 0 1 3.6 11 8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5z"/></svg></span><span><b>اسأل في كتبك</b><small>شات يقرا في الكتب اللي رفعتها ويقولك صفحة كام</small></span>`;
      b.onclick = chatOpen;
      cards.insertBefore(b, cards.firstChild);
    }
  };
  const origBook = window.renderBook;
  if (origBook) window.renderBook = async function () {
    await origBook.apply(this, arguments);
    bookSetLine();
  };
  const origMake = window.makeBook;
  if (origMake) window.makeBook = async function (title, text, source, extra) {
    const book = await origMake.apply(this, arguments);
    await linkBook(book);
    if (book._linkedTo) toast('اتربط بكتاب الشرح: ' + book._linkedTo, 4000);
    return book;
  };
  try {
    S.driveClient = localStorage.getItem('mr_drive_client') || '';
    S.driveKey = localStorage.getItem('mr_drive_key') || '';
    S.role = 'text';
  } catch (e) { }
  setTimeout(() => { try { renderHome(); } catch (e) { } }, 0);
  } catch (e) { console.warn('part5 init', e); }
})();

/* ============================================================
   part6 — plain reading mode (no model, no key, no spinner)
   ============================================================ */

const RD = { book: null, bytes: null, next: 1, zoom: 1, busy: false, host: null, pages: [] };

function readerShell() {
  let v = $('#view-reader');
  if (!v) {
    v = document.createElement('section');
    v.className = 'view'; v.id = 'view-reader';
    v.innerHTML = `
      <div class="rd-bar">
        <button class="rd-btn" id="rd-lesson">ارجع للدرس</button>
        <div class="rd-jump">
          <input id="rd-page" inputmode="numeric" dir="ltr" aria-label="رقم الصفحة">
          <span id="rd-of"></span>
        </div>
        <button class="rd-btn" id="rd-zout">−</button>
        <button class="rd-btn" id="rd-zin">+</button>
      </div>
      <div class="rd-scroll" id="rd-scroll"><div id="rd-pages"></div><div id="rd-sent"></div></div>`;
    document.body.appendChild(v);
    const st = document.createElement('style');
    st.textContent = `
    #view-reader{padding:0}
    .rd-bar{position:sticky;top:56px;z-index:20;display:flex;gap:8px;align-items:center;justify-content:space-between;background:#faf9f6;padding:8px 2px;border-bottom:1px solid var(--line)}
    .rd-btn{font:inherit;font-size:12.5px;padding:7px 10px;border-radius:10px;border:1px solid var(--line);background:#fff;color:var(--ink2);cursor:pointer}
    .rd-jump{display:flex;align-items:center;gap:6px;font-size:12.5px;color:var(--muted)}
    .rd-jump input{width:58px;padding:7px;border:1px solid var(--line);border-radius:9px;font:inherit;font-size:13px;text-align:center}
    .rd-scroll{max-height:none;padding:6px 0 40px}
    .rd-pg{margin:0 0 10px;text-align:center}
    .rd-pg img{width:100%;display:block;border-radius:10px;border:1px solid var(--line);background:#fff}
    .rd-txt{background:#fff;border:1px solid var(--line);border-radius:12px;padding:14px;font-size:15.5px;line-height:1.95;text-align:right;white-space:pre-wrap}
    .rd-no{font-size:11.5px;color:var(--muted);margin:2px 0 6px}
    `;
    document.head.appendChild(st);
  }
  return v;
}

async function readerOpen(book, startPage) {
  readerShell();
  RD.book = book; RD.next = 1; RD.zoom = 1; RD.busy = false; RD.pages = [];
  const start = Math.max(1, Math.min(book.pages || 1, Number(startPage) || 1));
  $('#rd-pages').innerHTML = '';
  const total = book.mode === 'scan' ? (book.pages || 0) : Math.max(1, (book.pages || book.lessons.length));
  $('#rd-of').textContent = 'من ' + total;
  $('#rd-page').value = String(start);
  RD.total = total;
  RD.bytes = book.mode === 'scan' ? await bookBytes(book) : null;
  RD.missing = book.mode === 'scan' && (!RD.bytes || !RD.bytes.byteLength);
  go('reader');
  if (RD.missing) {
    $('#rd-pages').innerHTML = '<div class="rd-txt">ملف الكتاب نفسه مش محفوظ على الجهاز، فمش قادر أعرض الصفحات. ارفع الكتاب تاني من الشاشة الأولى وهيتفتح عادي.</div>';
    return;
  }
  $('#rd-zin').onclick = () => { RD.zoom = Math.min(3, RD.zoom + 0.25); applyZoom(); };
  $('#rd-zout').onclick = () => { RD.zoom = Math.max(1, RD.zoom - 0.25); applyZoom(); };
  $('#rd-page').onchange = () => {
    const n = Math.max(1, Math.min(RD.total, parseInt($('#rd-page').value, 10) || 1));
    jumpTo(n);
  };
  $('#rd-lesson').onclick = () => backToLesson();
  await fill(start);
  const el = $('#rd-pages .rd-pg[data-pg="' + start + '"]');
  if (el) el.scrollIntoView({ block: 'start' });
}

function applyZoom() {
  $$('#rd-pages .rd-pg').forEach(el => {
    const img = el.querySelector('img');
    if (!img) return;
    const base = el.clientWidth || 800;
    img.style.width = Math.round(base * RD.zoom) + 'px';
    img.style.maxWidth = 'none';
    el.style.overflowX = 'auto';
  });
}

async function fill(fromPage) {
  if (!RD.book || RD.busy) return;
  RD.busy = true;
  const box = $('#rd-pages');
  const to = Math.min(RD.total, fromPage + 2);
  for (let p = fromPage; p <= to; p++) {
    if (RD.pages.includes(p)) continue;
    RD.pages.push(p);
    const wrap = document.createElement('div');
    wrap.className = 'rd-pg'; wrap.dataset.pg = p;
    wrap.innerHTML = '<div class="rd-no">صفحة ' + p + '</div>';
    box.appendChild(wrap);
    try {
      if (RD.book.mode === 'scan') {
        if (!RD.bytes) throw new Error('الملف مش موجود على الجهاز');
        const imgs = await renderPages(RD.bytes, p, p);
        const img = document.createElement('img');
        img.src = 'data:image/jpeg;base64,' + imgs[0];
        img.alt = 'صفحة ' + p;
        img.style.width = Math.round(RD.zoom * 100) + '%';
        wrap.appendChild(img);
      } else {
        const pages = await pageTexts(RD.book);
        const t = pages && pages.find(x => x.page === p);
        const d = document.createElement('div');
        d.className = 'rd-txt';
        d.textContent = (t && t.text) || 'الصفحة دي مش فيها نص مقروء.';
        wrap.appendChild(d);
      }
    } catch (e) {
      const d = document.createElement('div');
      d.className = 'rd-txt'; d.textContent = 'مش قادر أعرض الصفحة دي: ' + friendly(e);
      wrap.appendChild(d);
    }
  }
  RD.next = to + 1;
  RD.busy = false;
}

function jumpTo(n) {
  const el = $('#rd-pages .rd-pg[data-pg="' + n + '"]');
  $('#rd-page').value = n;
  if (el) { el.scrollIntoView({ block: 'start' }); return; }
  $('#rd-pages').innerHTML = ''; RD.pages = [];
  fill(n).then(() => {
    const e2 = $('#rd-pages .rd-pg[data-pg="' + n + '"]');
    if (e2) e2.scrollIntoView({ block: 'start' });
  });
}

function currentPage() {
  const H = window.innerHeight;
  let best = 1, bestArea = -1;
  $$('#rd-pages .rd-pg').forEach(el => {
    const r = el.getBoundingClientRect();
    const vis = Math.min(r.bottom, H) - Math.max(r.top, 0);
    if (vis > bestArea) { bestArea = vis; best = Number(el.dataset.pg) || best; }
  });
  return best;
}

function backToLesson() {
  const p = currentPage();
  const b = RD.book;
  let idx = -1;
  if (b && b.lessons) {
    b.lessons.forEach((l, i) => {
      if (l.pages && p >= l.pages[0] && p <= l.pages[1]) idx = i;
    });
  }
  if (idx < 0) { go('book'); return; }
  S.book = b; S.idx = idx;
  openLesson(idx);
  toast('الدرس اللي فيه صفحة ' + p);
}

/* infinite scroll inside the reader */
document.addEventListener('scroll', ev => {
  const sc = $('#rd-scroll');
  if (!sc || !RD.book) return;
  const r = sc.getBoundingClientRect();
  const inp = $('#rd-page');
  if (inp && document.activeElement !== inp) {
    const p = currentPage();
    if (p && inp.value !== String(p)) inp.value = String(p);
  }
  if (r.bottom - window.innerHeight < 400 && RD.next <= RD.total && !RD.busy) fill(RD.next);
}, true);

/* a "اقرا الكتاب" button on the book screen */
(function hookBookReader() {
  try {
  const orig = window.renderBook;
  if (!orig) return;
  window.renderBook = async function () {
    await orig.apply(this, arguments);
    const host = $('#view-book');
    if (!host || !S.book || $('#btn-read')) return;
    const b = document.createElement('button');
    b.className = 'btn soft'; b.id = 'btn-read';
    b.style.cssText = 'margin:0 0 12px';
    b.textContent = 'اقرا الكتاب زي PDF';
    b.onclick = () => readerOpen(S.book);
    const anchor = $('#btn-start') || host.querySelector('.block');
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(b, anchor.nextSibling);
    else host.appendChild(b);
  };
  } catch (e) { console.warn('part6 init', e); }
})();

/* ---------------- per-section boards ---------------- */
function SecDrawer(cv, steps, cap) {
  this.cv = cv; this.steps = steps || []; this.cap = cap;
  cv.width = 900; cv.height = 560;
  this.ctx = cv.getContext('2d'); this.W = 900; this.H = 560;
  this.pen = () => S.pen || '#1B1815';
  this.clearAll();
}
SecDrawer.prototype.clearAll = function () {
  const c = this.ctx; c.save(); c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = '#FFFFFF'; c.fillRect(0, 0, this.W, this.H); c.restore();
};
SecDrawer.prototype.play = async function () {
  this.clearAll();
  for (const st of this.steps) {
    if (this.cap) this.cap.textContent = st.say || '';
    for (const o of (st.ops || [])) await this.drawOp(o);
    await new Promise(r => setTimeout(r, 220));
  }
};
SecDrawer.prototype.drawOp = function (o) {
  return new Promise(res => {
    const slow = (o.k === 'title' || o.k === 'write' || o.text);
    const dur = slow ? 620 : 340;
    const t0 = performance.now();
    const frame = () => {
      const p = Math.min(1, (performance.now() - t0) / dur);
      try { WB.op.call(this, o, p); } catch (e) { }
      if (p < 1) requestAnimationFrame(frame); else res();
    };
    requestAnimationFrame(frame);
  });
};
function secOf(si) {
  const d = S.book && S.book.lessons[S.idx] && S.book.lessons[S.idx].data;
  return d && (d.sections || [])[si];
}

/* bounding box of one drawn op, in 0..1 canvas coords */
function opBox(o) {
  if (!o) return null;
  const W = 900, H = 620;
  if (o.k === 'box') return { x: Number(o.x) || 0, y: Number(o.y) || 0, w: Number(o.w) || 0, h: Number(o.h) || 0 };
  if (o.k === 'circle') {
    const r = Number(o.r) || 0.1;
    return { x: (Number(o.x) || 0) - r, y: (Number(o.y) || 0) - r * W / H, w: 2 * r, h: 2 * r * W / H };
  }
  if (o.k === 'underline') return { x: Number(o.x) || 0, y: (Number(o.y) || 0) - 0.02, w: Number(o.w) || 0.2, h: 0.05 };
  if (o.k === 'title' || o.k === 'write') {
    const size = o.k === 'title' ? 46 : 30;
    const w = Math.max(0.08, String(o.text || '').length * size * 0.46) / W;
    const h = size * 1.3 / H;
    return { x: (Number(o.x) || 0.9) - w, y: (Number(o.y) || 0.16) - h * 0.95, w: w, h: h };
  }
  if (o.k === 'arrow' || o.k === 'line') {
    const x1 = Number(o.x1) || 0, y1 = Number(o.y1) || 0, x2 = Number(o.x2) || 0, y2 = Number(o.y2) || 0;
    return { x: Math.min(x1, x2) - 0.025, y: Math.min(y1, y2) - 0.035, w: Math.abs(x2 - x1) + 0.05, h: Math.abs(y2 - y1) + 0.07 };
  }
  if (o.k === 'sketch') {
    const pts = o.points || [];
    if (!pts.length) return null;
    const xs = pts.map(p => Number(p[0]) || 0), ys = pts.map(p => Number(p[1]) || 0);
    return { x: Math.min.apply(null, xs) - 0.02, y: Math.min.apply(null, ys) - 0.03, w: Math.max.apply(null, xs) - Math.min.apply(null, xs) + 0.04, h: Math.max.apply(null, ys) - Math.min.apply(null, ys) + 0.06 };
  }
  return null;
}
function inBox(b, nx, ny) {
  if (!b) return false;
  const pad = 0.012;
  return nx >= b.x - pad && nx <= b.x + b.w + pad && ny >= b.y - pad && ny <= b.y + b.h + pad;
}
function opName(o) {
  if (!o) return 'شكل';
  if (o.text) return String(o.text);
  if (o.k === 'arrow') return 'السهم';
  if (o.k === 'line') return 'الخط';
  if (o.k === 'box') return 'المستطيل';
  if (o.k === 'circle') return 'الدايرة';
  if (o.k === 'underline') return 'الخط اللي تحت الكلام';
  if (o.k === 'sketch') return 'الرسمة';
  return 'شكل';
}

/* a soft marker around whatever the student tapped */
function markSel() {
  const d = SP.drawer;
  if (!d || !d.ctx || !SP.sel) return;
  const b = opBox(SP.sel.op);
  if (!b) return;
  const c = d.ctx, W = d.W, H = d.H;
  c.save();
  c.globalAlpha = 0.16; c.fillStyle = '#e2a300';
  c.fillRect(b.x * W, b.y * H, b.w * W, b.h * H);
  c.globalAlpha = 1; c.strokeStyle = '#e2a300'; c.lineWidth = 3;
  c.strokeRect(b.x * W, b.y * H, b.w * W, b.h * H);
  c.restore();
}

/* tap on the board: which shape did the student point at? */
function tapBoard(cv, si, ev) {
  const r = cv.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const nx = (ev.clientX - r.left) / r.width;
  const ny = (ev.clientY - r.top) / r.height;
  const sec = secOf(si);
  const steps = (sec && sec.board) || [];
  const upto = (SP.idx === si && SP.stepIdx != null) ? SP.stepIdx : steps.length - 1;
  let hit = null;
  for (let k = upto; k >= 0 && !hit; k--) {
    const ops = (steps[k] || {}).ops || [];
    for (let j = ops.length - 1; j >= 0; j--) { if (inBox(opBox(ops[j]), nx, ny)) { hit = { k: k, op: ops[j] }; break; } }
  }
  if (!hit) {
    for (let k = steps.length - 1; k >= 0 && !hit; k--) {
      const ops = (steps[k] || {}).ops || [];
      for (let j = ops.length - 1; j >= 0; j--) { if (inBox(opBox(ops[j]), nx, ny)) { hit = { k: k, op: ops[j] }; break; } }
    }
  }
  const lbl = document.getElementById('secsel-' + si);
  if (!hit) {
    SP.sel = null;
    if (lbl) lbl.textContent = 'مفيش شكل تحت إيدك — دوس على المستطيل أو السهم أو العنوان نفسه';
    return;
  }
  SP.sel = { si: si, k: hit.k, op: hit.op };
  if (lbl) lbl.textContent = 'مختار: ' + opName(hit.op) + ' · خطوة ' + (hit.k + 1) + ' — اسأل عنه تحت';
  markSel();
}

async function secAsk(si) {
  const inp = document.getElementById('secask-' + si);
  const q = ((inp && inp.value) || '').trim();
  if (!q) { toast('اكتب سؤالك الأول'); return; }
  const sec = secOf(si);
  if (!sec) return;
  const out = document.getElementById('secans-' + si);
  if (out) out.textContent = 'بفكر…';
  const sel = (SP.sel && SP.sel.si === si) ? SP.sel : null;
  let k = (SP.idx === si && SP.stepIdx != null) ? SP.stepIdx : 0;
  if (sel) k = sel.k;
  const step = (sec.board || [])[k] || {};
  const sys = 'انت المستر. الطالب واقف على خطوة في السبورة وبيسأل عنها. جاوب في ٢ لـ ٤ جمل بالعامية المصرية، عن الخطوة دي بالظبط، واربطها بصفحة الكتاب. متتكلمش عن حاجة تانية.';
  const user = 'صفحة ' + (sec.page || '') + ' من «' + S.book.title + '»\nالشرح: ' + String(sec.body || '').slice(0, 1200) +
    '\nالخطوة ' + (k + 1) + ': ' + (step.say || '') +
    '\nاللي مرسوم فيها: ' + ((step.ops || []).map(o => opName(o)).join(' · ')) +
    (sel ? ('\nالطالب بيشاور على: ' + opName(sel.op)) : '') +
    '\nسؤال الطالب: ' + q;
  try {
    const raw = await callText(sys, user, { maxTokens: 700 });
    let t = String(raw || '').trim();
    try { const j = JSON.parse(t); t = j.answer || j.response || t; } catch (e) { }
    t = cleanAnswer(t);
    if (out) out.textContent = t;
    if (S.key) {
      try {
        const bytes = await speakText(t, S.voice || 'Kore');
        const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
        new Audio(url).play().catch(() => { });
      } catch (e) { }
    }
  } catch (e) {
    if (out) out.textContent = friendly(e);
  }
}

function stepLabel(si) {
  const st = document.getElementById('secstep-' + si);
  if (!st) return;
  const steps = SP.steps || [];
  const cur = (SP.stepIdx == null ? 0 : SP.stepIdx);
  st.textContent = steps.length ? ('خطوة ' + (cur + 1) + ' من ' + steps.length) : '';
}

function chipsFor(si) {
  const box = document.getElementById('secchips-' + si);
  const sec = secOf(si);
  const steps = (sec && sec.board) || [];
  if (box) {
    box.innerHTML = '';
    steps.forEach((s, k) => {
      const b = document.createElement('button');
      b.className = 'btn sm ghost';
      b.style.cssText = 'font-size:11.5px;padding:5px 8px';
      b.textContent = 'خطوة ' + (k + 1);
      b.onclick = () => jumpTo(si, k);
      box.appendChild(b);
    });
  }
  const st = document.getElementById('secstep-' + si);
  if (st) {
    const cur = (SP.idx === si && SP.stepIdx != null) ? SP.stepIdx : 0;
    st.textContent = steps.length ? ('خطوة ' + (cur + 1) + ' من ' + steps.length) : '';
  }
}

function mountSecBoards(d) {
  const secs = (d && d.sections) || [];
  $$('canvas.secwb').forEach(cv => {
    const si = Number(cv.dataset.sec);
    const sec = secs[si];
    if (!sec || !sec.board || !sec.board.length) return;
    const drawer = new SecDrawer(cv, sec.board, $('#secsay-' + si));
    drawer.clearAll();
    const on = (sel, fn) => { const b = document.querySelector(sel); if (b) b.onclick = fn; };
    on('[data-play="' + si + '"]', () => { if (SP.playing && SP.idx === si) { pauseSection(); toast('وقفنا هنا، والخطوة محفوظة'); } else playSection(si); });
    on('[data-pause="' + si + '"]', () => { pauseSection(); toast('وقفنا هنا، والخطوة محفوظة'); });
    on('[data-prev="' + si + '"]', () => stepBy(si, -1));
    on('[data-next="' + si + '"]', () => stepBy(si, 1));
    const inp = document.getElementById('secask-' + si);
    if (inp) inp.onkeydown = ev => { if (ev.key === 'Enter') secAsk(si); };
    on('#secaskbtn-' + si, () => secAsk(si));
    cv.onclick = ev => tapBoard(cv, si, ev);
    const wrap = document.getElementById('secb-' + si);
    const fsb = document.querySelector('[data-fs="' + si + '"]');
    if (wrap && fsb) fsb.onclick = () => { wrap.classList.add('fs'); if (wrap.scrollIntoView) wrap.scrollIntoView({ block: 'start' }); };
    const fsx = document.querySelector('[data-fsx="' + si + '"]');
    if (wrap && fsx) fsx.onclick = () => { wrap.classList.remove('fs'); };
    chipsFor(si);
  });
}

(function secStyles(){ const s=document.createElement('style'); s.textContent=`
.pchip{display:inline-block;font-size:11px;font-weight:400;color:#0b6b4f;background:#e8f3ee;border-radius:999px;padding:2px 8px;margin-inline-start:8px;vertical-align:middle}
.sec h5{font-size:15.5px}
.sec p{font-size:15.5px;line-height:1.95}
.secb{background:#fff;border:1px solid var(--line);border-radius:14px;padding:10px;margin-top:8px}
.secb-top{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px}
.secb-ttl{font-size:12.5px;font-weight:700;color:#0b6b4f}
.secb-fsbtn{font-size:12px;padding:6px 10px}
.secb canvas{width:100%;height:auto;display:block;border:1px solid var(--line);border-radius:12px;background:#fff;cursor:pointer}
.secsay{font-size:13.5px;color:var(--muted);margin-top:6px;min-height:1.4em}
.secb-ctl{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:8px}
.secb-n{font-size:12px;color:#0b6b4f}
.secb-chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}
.secb-sel{font-size:12px;color:#8a6d1f;margin-top:6px;min-height:1.2em}
.secb-ask{display:flex;gap:6px;margin-top:6px}
.secb-ask input{flex:1;padding:10px;border:1px solid var(--line);border-radius:10px;font:inherit;font-size:14px;min-width:0}
.secb-ans{font-size:14px;line-height:1.85;margin-top:6px;color:#241f1a}
.secb-close{display:none}
.secb.fs{position:fixed;inset:0;z-index:90;background:#faf9f6;border:0;border-radius:0;padding:10px 12px;margin:0;display:flex;flex-direction:column;overflow:auto}
.secb.fs .secb-close{display:inline-block}
.secb.fs canvas{width:auto;height:auto;max-width:100%;max-height:calc(100dvh - 250px);margin:0 auto;border:0;background:#fff}
.secb.fs .secsay{font-size:15px;color:#241f1a;text-align:center}
.secb.fs .secb-ctl,.secb.fs .secb-chips,.secb.fs .secb-sel,.secb.fs .secb-ask,.secb.fs .secb-ans{flex:0 0 auto}
`; document.head.appendChild(s); })();

/* ---------------- more than one key ---------------- */
(function keysUI() {
  try {
    const host = document.querySelector('#view-setup');
    if (!host || document.querySelector('#keys-extra')) return;
    const box = document.createElement('div');
    box.className = 'block';
    box.innerHTML = `<h4>مفتاح احتياطي (اختياري)</h4>
      <div class="read" style="font-size:13px;color:var(--muted)">لو عندك مفتاح تاني من <b>مشروع تاني</b> في Google، حطه هنا وهيتستخدم لوحده لو الأول وقف. ملحوظة مهمة: الحد اليومي بيتحسب على المشروع مش على المفتاح، فمفتاحين من نفس المشروع ليهم نفس الحد — الزيادة الحقيقية بتيجي من الموديل الأخف ومن إن الدرس اللي اتشرح مش بيكلف طلب تاني.</div>
      <textarea id="keys-extra" rows="3" dir="ltr" placeholder="AIza... (مشروع تاني)" style="width:100%;margin-top:8px;padding:10px;border:1px solid var(--line);border-radius:10px;font-size:13px"></textarea>
      <button class="btn sm" id="keys-save" style="margin-top:8px">احفظ المفاتيح</button>
      <div id="keys-note" style="font-size:12px;color:var(--muted);margin-top:6px"></div>`;
    host.appendChild(box);
    const ta = box.querySelector('#keys-extra'), note = box.querySelector('#keys-note');
    const show = () => {
      const ks = (S.keys && S.keys.length) ? S.keys : (S.key ? [S.key] : []);
      ta.value = ks.join('\n');
      note.textContent = ks.length ? ('المحفوظ: ' + ks.length + ' مفتاح' + (ks.length > 1 ? ' — لو من نفس المشروع مالهمش حد زيادة' : '')) : 'لسه مفيش مفاتيح محفوظة';
    };
    show();
    box.querySelector('#keys-save').onclick = () => {
      const ks = ta.value.split(/\n+/).map(x => x.trim()).filter(Boolean);
      S.keys = ks;
      if (ks.length) S.key = ks[0];
      try {
        localStorage.setItem('mr_keys', JSON.stringify(ks));
        localStorage.setItem('mr_key', S.key || '');
      } catch (e) { }
      show();
      toast(ks.length + ' مفتاح محفوظ');
    };
  } catch (e) { console.warn('keys ui', e); }
})();

/* ---------------- board player: drawing driven by the narration ---------------- */
const SP = { audio: null, url: '', steps: [], bounds: [], idx: -1, raf: 0, playing: false, drawer: null, key: '' };

function secStateKey() {
  try { return 'secpos:' + (S.book && S.book.id) + ':' + (S.idx) + ':' + (SP.idx); } catch (e) { return 'secpos'; }
}
function savePos() {
  try { if (SP.key) localStorage.setItem(SP.key, String(SP.cur || 0)); } catch (e) { }
}
function loadPos() {
  try { return Number(localStorage.getItem(SP.key) || 0) || 0; } catch (e) { return 0; }
}

async function prepSection(si) {
  const d = S.book && S.book.lessons[S.idx] && S.book.lessons[S.idx].data;
  const sec = d && (d.sections || [])[si];
  if (!sec || !sec.board || !sec.board.length) return;
  const cv = document.querySelector('canvas.secwb[data-sec="' + si + '"]');
  if (!cv) return;
  if (SP.drawer) SP.drawer.stop = true;
  SP.idx = si;
  SP.key = 'secpos:' + S.book.id + ':' + S.idx + ':' + si;
  SP.steps = sec.board;
  SP.sel = null;
  SP.stepIdx = 0;
  SP.drawer = new SecDrawer(cv, sec.board, document.getElementById('secsay-' + si));
  SP.drawer.stop = false;
  SP.drawer.clearAll();
  const btn = document.querySelector('[data-play="' + si + '"]');
  const setBtn = t => { if (btn) btn.textContent = t; };
  setBtn('بجهز الصوت…');
  // one narration for the whole section, then time each step by its share of the words
  const lines = SP.steps.map(s => String(s.say || '').trim()).filter(Boolean);
  const chars = lines.map(x => Math.max(6, x.length));
  const totalChars = chars.reduce((a, b) => a + b, 0) || 1;
  let dur = Math.max(4, totalChars / 13);
  try {
    if (S.key && lines.length) {
      const bytes = await speakText(lines.join(' '), S.voice || 'Kore');
      const blob = new Blob([bytes], { type: 'audio/wav' });
      if (SP.url) URL.revokeObjectURL(SP.url);
      SP.url = URL.createObjectURL(blob);
      SP.audio = new Audio(SP.url);
      SP.audio.preload = 'auto';
      await new Promise(res => { SP.audio.onloadedmetadata = res; SP.audio.onerror = res; setTimeout(res, 4000); });
      if (SP.audio.duration && isFinite(SP.audio.duration)) dur = SP.audio.duration;
    }
  } catch (e) { SP.audio = null; }
  let acc = 0;
  SP.bounds = chars.map(c => { const s = acc; acc += c; return { from: s / totalChars * dur, to: acc / totalChars * dur }; });
  setBtn('▶ شغّل');
  chipsFor(si);
}

async function playSection(si) {
  await prepSection(si);
  if (!SP.bounds.length) return;
  await startAt(loadPos(), true);
}

async function jumpTo(si, k) {
  if (SP.idx !== si || !SP.bounds.length) await prepSection(si);
  jumpSection(k);
}

async function stepBy(si, delta) {
  if (SP.idx !== si || !SP.bounds.length) await prepSection(si);
  const n = SP.bounds.length;
  if (!n) return;
  const cur = (SP.stepIdx == null ? 0 : SP.stepIdx);
  jumpSection(Math.max(0, Math.min(n - 1, cur + delta)));
}

async function startAt(sec, autoplay) {
  const d = S.book.lessons[S.idx].data;
  const si = SP.idx;
  const secObj = (d.sections || [])[si];
  if (!secObj) return;
  SP.cur = Math.max(0, Math.min(sec, SP.bounds.length ? SP.bounds[SP.bounds.length - 1].to : 0));
  // redraw everything before SP.cur, in order
  SP.drawer.clearAll();
  const cap = document.getElementById('secsay-' + si);
  for (let k = 0; k < SP.steps.length; k++) {
    const b = SP.bounds[k]; if (!b) continue;
    if (SP.cur >= b.to) { for (const o of (SP.steps[k].ops || [])) WB.op.call(SP.drawer, o, 1); if (cap) cap.textContent = SP.steps[k].say || ''; SP.stepIdx = k; }
    else if (SP.cur > b.from) {
      const p = (SP.cur - b.from) / Math.max(0.01, b.to - b.from);
      for (const o of (SP.steps[k].ops || [])) WB.op.call(SP.drawer, o, p);
      if (cap) cap.textContent = SP.steps[k].say || '';
      SP.stepIdx = k;
    }
  }
  markSel();
  stepLabel(si);
  if (SP.audio) { try { SP.audio.currentTime = SP.cur; } catch (e) { } }
  if (autoplay) { SP.playing = true; if (SP.audio) SP.audio.play().catch(() => { }); tick(); }
  updateChips(si);
}

function tick() {
  if (!SP.playing) return;
  const t = SP.audio && !SP.audio.paused ? SP.audio.currentTime : (SP.lastT || 0) + 0.033;
  SP.lastT = t; SP.cur = t;
  const si = SP.idx, cap = document.getElementById('secsay-' + si);
  for (let k = 0; k < SP.steps.length; k++) {
    const b = SP.bounds[k]; if (!b) continue;
    if (t >= b.from && t < b.to) {
      const p = (t - b.from) / Math.max(0.01, b.to - b.from);
      SP.drawer.clearAll();
      for (let j = 0; j < k; j++) for (const o of (SP.steps[j].ops || [])) WB.op.call(SP.drawer, o, 1);
      for (const o of (SP.steps[k].ops || [])) WB.op.call(SP.drawer, o, p);
      if (cap) cap.textContent = SP.steps[k].say || '';
      SP.stepIdx = k;
      markSel();
      stepLabel(si);
      break;
    }
  }
  const end = SP.bounds.length ? SP.bounds[SP.bounds.length - 1].to : 0;
  if (t >= end || (SP.audio && SP.audio.ended)) { SP.playing = false; savePos(); updateChips(si); return; }
  savePos();
  SP.raf = requestAnimationFrame(tick);
}

function pauseSection() {
  SP.playing = false;
  if (SP.audio) SP.audio.pause();
  cancelAnimationFrame(SP.raf);
  savePos();
  updateChips(SP.idx);
}

function jumpSection(k) {
  if (!SP.bounds[k]) return;
  const wasPlaying = SP.playing;
  SP.playing = false;
  if (SP.audio) SP.audio.pause();
  cancelAnimationFrame(SP.raf);
  SP.lastT = SP.bounds[k].from;
  startAt(SP.bounds[k].from, wasPlaying);
}

function updateChips(si) {
  const box = document.getElementById('secchips-' + si);
  if (!box) return;
  box.innerHTML = '';
  SP.steps.forEach((s, k) => {
    const b = document.createElement('button');
    b.className = 'btn sm ghost';
    b.style.cssText = 'font-size:11.5px;padding:5px 8px';
    b.textContent = 'خطوة ' + (k + 1);
    b.onclick = () => jumpSection(k);
    box.appendChild(b);
  });
  const pb = document.querySelector('[data-play="' + si + '"]');
  if (pb) pb.textContent = SP.playing ? '⏸ شغال…' : '▶ شغّل';
}

/* ============================================================
   part7 — the lesson ON the page: page image + anchored panel + board overlay
   ============================================================ */
const PG = { si: 0, pages: [], zoom: 1, boardOpen: false };

function pagedShell() {
  let v = $('#view-paged');
  if (!v) {
    v = document.createElement('section');
    v.className = 'view'; v.id = 'view-paged';
    v.innerHTML = `
      <div class="pg-bar">
        <button class="rd-btn" id="pg-back">رجوع</button>
        <div class="rd-jump"><input id="pg-num" inputmode="numeric" dir="ltr"><span id="pg-of"></span></div>
        <button class="rd-btn" id="pg-prev">‹</button>
        <button class="rd-btn" id="pg-next">›</button>
        <button class="rd-btn" id="pg-board">السبورة</button>
      </div>
      <div class="pg-stage" id="pg-stage">
        <div class="pg-frame" id="pg-frame"></div>
        <div class="pg-sheet" id="pg-sheet">
          <div class="pg-head" id="pg-head"></div>
          <div class="pg-body" id="pg-body"></div>
        </div>
      </div>
      <div class="pg-board-panel" id="pg-board-panel">
        <div class="pg-bp-head"><b id="pg-bp-title">السبورة</b><button class="rd-btn" id="pg-bp-close">اقفل</button></div>
        <canvas id="pg-canvas" style="width:100%;height:auto;display:block;border-radius:12px;background:#fff"></canvas>
        <div id="pg-cap" style="font-size:13.5px;color:#4a443d;margin-top:8px;min-height:1.4em"></div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
          <button class="btn sm" id="pg-play">شغّل</button>
          <button class="btn sm ghost" id="pg-pause">وقّف</button>
          <div id="pg-chips" style="display:flex;gap:6px;flex-wrap:wrap"></div>
        </div>
        <div id="pg-sel" style="font-size:12px;color:#0b6b4f;margin-top:8px;min-height:1.2em"></div>
        <div style="display:flex;gap:6px;margin-top:6px">
          <input id="pg-ask" placeholder="اسأل عن الخطوة دي…" style="flex:1;padding:10px;border:1px solid var(--line);border-radius:10px;font:inherit;font-size:14px">
          <button class="btn sm" id="pg-ask-btn">اسأل</button>
        </div>
        <div id="pg-ans" style="font-size:14px;line-height:1.8;margin-top:8px;color:#241f1a"></div>
      </div>`;
    document.body.appendChild(v);
    const st = document.createElement('style');
    st.textContent = `
    #view-paged{padding:0}
    .pg-bar{position:sticky;top:56px;z-index:20;display:flex;gap:6px;align-items:center;justify-content:space-between;background:#faf9f6;padding:8px 2px;border-bottom:1px solid var(--line)}
    .pg-stage{position:relative;padding:8px 0 150px}
    .pg-frame{position:relative;border-radius:12px;overflow:hidden;border:1px solid var(--line);background:#fff}
    .pg-frame img{width:100%;display:block}
    .pg-mark{position:absolute;border:2px solid #e2a300;background:rgba(255,211,77,.28);border-radius:6px;pointer-events:none;transition:all .25s}
    .pg-sheet{position:fixed;left:0;right:0;bottom:0;z-index:30;background:#fffdf8;border-top:1px solid var(--line);border-radius:16px 16px 0 0;box-shadow:0 -6px 24px rgba(0,0,0,.08);max-height:46vh;overflow:auto;padding:12px 14px 16px}
    .pg-head{font-weight:700;font-size:15.5px;margin-bottom:6px;color:#1d3b32}
    .pg-body{font-size:15.5px;line-height:1.95;color:#241f1a;white-space:pre-wrap}
    .pg-board-panel{position:fixed;inset:0;z-index:50;background:#faf9f6;padding:12px;display:none;overflow:auto}
    .pg-board-panel.on{display:block}
    .pg-bp-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}
    `;
    document.head.appendChild(st);
  }
  return v;
}

function pagedSections() {
  const l = S.book && S.book.lessons[S.idx];
  const d = l && l.data;
  return (d && d.sections || []).filter(s => s && s.page);
}

async function openPaged(idx) {
  pagedShell();
  S.idx = idx;
  const l = S.book.lessons[idx];
  if (!l.data) { openLesson(idx); return; }
  PG.si = 0;
  go('paged');
  $('#pg-back').onclick = () => openLesson(idx);
  $('#pg-prev').onclick = () => pagedStep(-1);
  $('#pg-next').onclick = () => pagedStep(1);
  $('#pg-num').onchange = () => {
    const n = Number($('#pg-num').value) || 1;
    const secs = pagedSections();
    const k = secs.findIndex(s => Number(s.page) === n);
    if (k >= 0) { PG.si = k; renderPaged(); }
  };
  $('#pg-board').onclick = () => pagedBoard(true);
  $('#pg-bp-close').onclick = () => pagedBoard(false);
  $('#pg-play').onclick = () => { if (SP.playing) pauseSection(); else playPaged(); };
  const pb2 = $('#pg-pause');
  if (pb2) pb2.onclick = () => { pauseSection(); toast('وقفنا هنا، والخطوة محفوظة'); };
  await renderPaged();
}

function pagedStep(delta) {
  const secs = pagedSections();
  if (!secs.length) return;
  PG.si = Math.max(0, Math.min(secs.length - 1, PG.si + delta));
  renderPaged();
}

async function renderPaged() {
  const secs = pagedSections();
  const l = S.book.lessons[S.idx];
  if (!secs.length) {
    $('#pg-frame').innerHTML = '<div class="pg-body">الدرس ده لسه مفيش فيه صفحات مشروحة.</div>';
    $('#pg-head').textContent = l.data.title || '';
    $('#pg-body').textContent = 'اضغط "رجوع" واعمل "اشرحلي الدرس ده".';
    return;
  }
  const sec = secs[PG.si];
  const page = Number(sec.page);
  const from = (l.pages || [1, 1])[0];
  $('#pg-num').value = String(page);
  $('#pg-of').textContent = 'من ' + ((l.pages || [1, 1])[1]);
  $('#pg-head').textContent = (sec.head || '') + ' · صفحة ' + page;
  $('#pg-body').textContent = sec.body || '';
  const frame = $('#pg-frame');
  frame.innerHTML = '<div style="padding:24px;color:#6b645c;font-size:13px">بجيب الصفحة…</div>';
  try {
    const bytes = await bookBytes(S.book);
    if (!bytes) throw new Error('الملف مش محفوظ على الجهاز');
    const imgs = await renderPages(bytes, page, page);
    if (!imgs.length) throw new Error('الصفحة مش متاحة');
    frame.innerHTML = '<img src="data:image/jpeg;base64,' + imgs[0] + '" alt="صفحة ' + page + '">';
    if (sec.mark) {
      const m = sec.mark;
      const el = document.createElement('div');
      el.className = 'pg-mark';
      el.style.left = (Number(m.x) || 0) * 100 + '%';
      el.style.top = (Number(m.y) || 0) * 100 + '%';
      el.style.width = (Number(m.w) || 0.5) * 100 + '%';
      el.style.height = (Number(m.h) || 0.1) * 100 + '%';
      frame.appendChild(el);
    }
  } catch (e) {
    frame.innerHTML = '<div style="padding:24px;color:#8a4b3a;font-size:13.5px">' + esc(friendly(e)) + '</div>';
  }
  const hasBoard = !!(sec.board && sec.board.length);
  $('#pg-board').style.display = hasBoard ? '' : 'none';
  if (hasBoard) { const cv = $('#pg-canvas'); if (cv) { cv.width = 900; cv.height = 560; } }
}

function pagedBoard(open) {
  const panel = $('#pg-board-panel');
  if (!panel) return;
  panel.classList.toggle('on', !!open);
  if (open) {
    const sec = pagedSections()[PG.si];
    $('#pg-bp-title').textContent = 'سبورة: ' + (sec.head || '');
    const cv = $('#pg-canvas');
    cv.width = 900; cv.height = 560;
    SP.drawer = new SecDrawer(cv, sec.board || [], $('#pg-cap'));
    SP.drawer.clearAll();
    SP.steps = sec.board || [];
    SP.idx = PG.si;
    SP.key = 'pgpos:' + S.book.id + ':' + S.idx + ':' + PG.si;
    const chips = $('#pg-chips');
    chips.innerHTML = '';
    (sec.board || []).forEach((s, k) => {
      const b = document.createElement('button');
      b.className = 'btn sm ghost';
      b.style.cssText = 'font-size:11.5px;padding:5px 8px';
      b.textContent = 'خطوة ' + (k + 1);
      b.onclick = () => playPaged(k);
      chips.appendChild(b);
    });
    const cv2 = $('#pg-canvas');
    cv2.onclick = ev => {
      const r = cv2.getBoundingClientRect();
      const x = (ev.clientX - r.left) / r.width, y = (ev.clientY - r.top) / r.height;
      let best = null, bd = 9;
      (sec.board || []).forEach((s, k) => {
        (s.ops || []).forEach(o => {
          const ax = (o.k === 'arrow' || o.k === 'line') ? (Number(o.x1) + Number(o.x2)) / 2 : (o.k === 'box' ? Number(o.x) + Number(o.w) / 2 : Number(o.x));
          const ay = (o.k === 'arrow' || o.k === 'line') ? (Number(o.y1) + Number(o.y2)) / 2 : (o.k === 'box' ? Number(o.y) + Number(o.h) / 2 : Number(o.y));
          if (!isFinite(ax) || !isFinite(ay)) return;
          const d = Math.hypot(ax - x, ay - y);
          if (d < bd) { bd = d; best = { k, o }; }
        });
      });
      PG.sel = best;
      const lbl = $('#pg-sel');
      if (lbl) lbl.textContent = best ? ('المحدد: ' + (best.o.text || best.o.k) + ' · خطوة ' + (best.k + 1)) : '';
    };
    const askBtn = $('#pg-ask-btn');
    if (askBtn) askBtn.onclick = () => askBoard();
    const inp = $('#pg-ask');
    if (inp) inp.onkeydown = ev => { if (ev.key === 'Enter') askBoard(); };
  }
}

async function playPaged(k) {
  const sec = pagedSections()[PG.si];
  if (!sec || !sec.board || !sec.board.length) return;
  const cv = $('#pg-canvas');
  SP.drawer = new SecDrawer(cv, sec.board, $('#pg-cap'));
  SP.steps = sec.board;
  SP.idx = PG.si;
  SP.key = 'pgpos:' + S.book.id + ':' + S.idx + ':' + PG.si;
  const lines = sec.board.map(s => String(s.say || '').trim()).filter(Boolean);
  const chars = lines.map(x => Math.max(6, x.length));
  const total = chars.reduce((a, b) => a + b, 0) || 1;
  let dur = Math.max(4, total / 13);
  try {
    if (S.key && lines.length) {
      const bytes = await speakText(lines.join(' '), S.voice || 'Kore');
      if (SP.url) URL.revokeObjectURL(SP.url);
      SP.url = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
      SP.audio = new Audio(SP.url);
      await new Promise(res => { SP.audio.onloadedmetadata = res; SP.audio.onerror = res; setTimeout(res, 4000); });
      if (SP.audio.duration && isFinite(SP.audio.duration)) dur = SP.audio.duration;
    }
  } catch (e) { SP.audio = null; }
  let acc = 0;
  SP.bounds = chars.map(c => { const s = acc; acc += c; return { from: s / total * dur, to: acc / total * dur }; });
  const at = (typeof k === 'number' && SP.bounds[k]) ? SP.bounds[k].from : 0;
  SP.lastT = at;
  SP.playing = true;
  if (SP.audio) { try { SP.audio.currentTime = at; SP.audio.play().catch(() => { }); } catch (e) { } }
  SP.drawer.clearAll();
  tick();
}

/* a button on the lesson screen: "الدرس على الصفحة" */
(function hookPaged() {
  try {
    const orig = window.openLesson;
    if (!orig) return;
    window.openLesson = function (i) {
      orig.apply(this, arguments);
      const l = S.book && S.book.lessons[i];
      const d = l && l.data;
      if (!d || !(d.sections || []).some(s => s.page)) return;
      const host = document.querySelector('#view-lesson .block');
      if (!host || document.querySelector('#btn-paged')) return;
      const b = document.createElement('button');
      b.className = 'btn wide'; b.id = 'btn-paged';
      b.style.cssText = 'margin:10px 0 0';
      b.textContent = 'اقرا الدرس على صفحات الكتاب';
      b.onclick = () => openPaged(i);
      host.parentNode.insertBefore(b, host.nextSibling);
    };
  } catch (e) { console.warn('paged hook', e); }
})();

async function askBoard() {
  const inp = $('#pg-ask');
  const q = (inp && inp.value || '').trim();
  if (!q) { toast('اكتب سؤالك الأول'); return; }
  const sec = pagedSections()[PG.si];
  const sel = PG.sel;
  const steps = (sec.board || []);
  let stepIdx = sel ? sel.k : 0;
  if (!sel && SP.bounds.length) {
    for (let i = 0; i < SP.bounds.length; i++) { if (SP.cur >= SP.bounds[i].from && SP.cur < SP.bounds[i].to) { stepIdx = i; break; } }
  }
  const step = steps[stepIdx] || {};
  const ans = $('#pg-ans');
  if (ans) ans.textContent = 'بفكر…';
  const sys = 'انت المستر. الطالب واقف على خطوة في السبورة وبيسأل عنها. جاوب في ٢ لـ ٤ جمل بالعامية المصرية، عن الخطوة دي بالظبط، واربطها بصفحة الكتاب. متتكلمش عن حاجة تانية.';
  const user = 'صفحة ' + sec.page + ' من «' + S.book.title + '»\nالشرح: ' + String(sec.body || '').slice(0, 1200) +
    '\nالخطوة ' + (stepIdx + 1) + ': ' + (step.say || '') +
    '\nاللي مرسوم فيها: ' + (step.ops || []).map(o => o.text || o.k).join(' · ') +
    (sel && sel.o && sel.o.text ? '\nالطالب بيشاور على: ' + sel.o.text : '') +
    '\nسؤال الطالب: ' + q;
  try {
    const raw = await callText(sys, user, { maxTokens: 700 });
    let t = String(raw || '').trim();
    try { const j = JSON.parse(t); t = j.answer || j.response || t; } catch (e) { }
    t = cleanAnswer(t);
    if (ans) ans.textContent = t;
    if (S.key) {
      try {
        const bytes = await speakText(t, S.voice || 'Kore');
        const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
        new Audio(url).play().catch(() => { });
      } catch (e) { }
    }
  } catch (e) {
    if (ans) ans.textContent = friendly(e);
  }
}

/* ============================================================
   part8 — الدرس كفيديو واحد: صفحة + سبورة + صوت + شريط وقت
   ============================================================ */

const PL = {
  idx: 0, secs: [], total: 0, T: 0, cur: -1,
  playing: false, raf: 0, audio: null, url: '', drawer: null,
  sel: null, fs: false, loading: false
};

function plEstDur(sec) {
  const says = (sec.board || []).map(x => String(x.say || '')).join(' ');
  return Math.max(5, says.length / 13);
}

function plOffsets() {
  const out = []; let acc = 0;
  for (const s of PL.secs) { out.push(acc); acc += s.dur; }
  return out;
}
function plTotal() { return PL.secs.reduce((a, s) => a + s.dur, 0); }

function plShell() {
  let v = $('#view-play');
  if (!v) {
    v = document.createElement('section');
    v.className = 'view'; v.id = 'view-play';
    v.innerHTML = `
      <div class="pl-bar">
        <button class="rd-btn" id="pl-back">رجوع للدرس</button>
        <div class="pl-ref" id="pl-ref"></div>
      </div>
      <div class="pl-frame" id="pl-frame"></div>
      <canvas id="pl-canvas"></canvas>
      <div class="pl-cap" id="pl-cap"></div>
      <div class="pl-ctl">
        <button class="pl-big" id="pl-play" aria-label="شغّل">▶</button>
        <input type="range" id="pl-scrub" min="0" max="100" step="0.05" value="0">
        <span class="pl-time" id="pl-time">0:00 / 0:00</span>
        <button class="rd-btn" id="pl-fs" aria-label="ملء الشاشة">⛶</button>
      </div>
      <div class="pl-sel" id="pl-sel">دوس على أي شكل في السبورة عشان تسأل عنه</div>
      <div class="pl-ask">
        <input id="pl-ask" placeholder="اسأل عن الشكل اللي مختاره…">
        <button class="btn sm" id="pl-askbtn">اسأل</button>
      </div>
      <div class="pl-ans" id="pl-ans"></div>`;
    document.body.appendChild(v);
    const st = document.createElement('style');
    st.textContent = `
    #view-play{padding:0 0 24px}
    .pl-bar{position:sticky;top:56px;z-index:20;display:flex;gap:8px;align-items:center;justify-content:space-between;background:#faf9f6;padding:8px 2px;border-bottom:1px solid var(--line)}
    .pl-ref{font-size:12.5px;color:var(--muted)}
    .pl-frame{margin:10px 0 0;border-radius:14px;overflow:hidden;border:1px solid var(--line);background:#fff;position:relative}
    .pl-frame img{width:100%;display:block}
    .pl-frame .pg-mark{position:absolute;border:2px solid #e2a300;background:rgba(255,211,77,.28);border-radius:6px;pointer-events:none}
    #pl-canvas{width:100%;height:auto;display:block;margin:10px 0 0;border:1px solid var(--line);border-radius:14px;background:#fff;cursor:pointer}
    .pl-cap{font-size:14.5px;line-height:1.8;color:#241f1a;margin-top:8px;min-height:2.6em;text-align:center}
    .pl-ctl{display:flex;gap:10px;align-items:center;margin-top:10px;background:#fff;border:1px solid var(--line);border-radius:14px;padding:8px 12px}
    .pl-big{width:46px;height:46px;border-radius:50%;background:var(--green);color:#fff;font-size:19px;display:grid;place-items:center;flex:0 0 auto}
    #pl-scrub{flex:1;accent-color:#0F6B4F;height:26px;min-width:0}
    .pl-time{font-size:12.5px;color:var(--muted);direction:ltr;flex:0 0 auto}
    .pl-sel{font-size:12px;color:#8a6d1f;margin-top:8px;min-height:1.2em}
    .pl-ask{display:flex;gap:6px;margin-top:6px}
    .pl-ask input{flex:1;padding:11px;border:1px solid var(--line);border-radius:12px;font:inherit;font-size:14px;min-width:0;background:#fff}
    .pl-ans{font-size:14px;line-height:1.85;margin-top:8px;color:#241f1a}
    #view-play.fs{position:fixed;inset:0;z-index:95;background:#faf9f6;padding:8px 12px 12px;overflow:auto;display:flex;flex-direction:column}
    #view-play.fs .pl-bar{position:static}
    #view-play.fs #pl-canvas{width:auto;height:auto;max-width:100%;max-height:calc(100dvh - 320px);margin:8px auto 0}
    #view-play.fs .pl-frame{max-height:26dvh;overflow:hidden}
    #view-play.fs .pl-frame img{width:auto;max-width:100%;max-height:26dvh;margin:0 auto;display:block}
    `;
    document.head.appendChild(st);
    $('#pl-back').onclick = () => { plPause(); openLesson(PL.idx); };
    $('#pl-play').onclick = () => { if (PL.playing) plPause(); else plPlay(); };
    $('#pl-scrub').oninput = () => { plSeek(Number($('#pl-scrub').value)); };
    $('#pl-fs').onclick = () => { PL.fs = !PL.fs; $('#view-play').classList.toggle('fs', PL.fs); };
    $('#pl-canvas').onclick = ev => plTap(ev);
    $('#pl-askbtn').onclick = () => plAsk();
    $('#pl-ask').onkeydown = ev => { if (ev.key === 'Enter') plAsk(); };
  }
  return v;
}

function fmtT(t) {
  t = Math.max(0, Math.round(t));
  return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
}

async function openPlayer(idx) {
  plShell();
  S.idx = idx;
  const d = S.book.lessons[idx] && S.book.lessons[idx].data;
  const secs = ((d && d.sections) || []).filter(s => s && s.page);
  if (!secs.length) { toast('الدرس ده لسه مفيش فيه صفحات مشروحة'); return; }
  PL.idx = idx; PL.sel = null; PL.playing = false; PL.T = 0; PL.cur = -1;
  PL.secs = secs.map((s, i) => ({
    si: i, page: Number(s.page) || 1, head: s.head || '', body: s.body || '',
    board: s.board || [], mark: s.mark || null,
    dur: plEstDur(s), bounds: null, audio: null, url: '', ready: false, local: 0
  }));
  PL.total = plTotal();
  go('play');
  $('#pl-scrub').max = String(PL.total);
  $('#pl-sel').textContent = 'دوس على أي شكل في السبورة عشان تسأل عنه';
  $('#pl-ans').textContent = '';
  $('#pl-ask').value = '';
  await plShow(0, 0);
}

async function plSetPage(sec) {
  const frame = $('#pl-frame');
  frame.innerHTML = '<div style="padding:20px;color:#6b645c;font-size:13px">بجيب صفحة ' + sec.page + '…</div>';
  try {
    const bytes = await bookBytes(S.book);
    if (!bytes) throw new Error('الملف مش محفوظ على الجهاز');
    const imgs = await renderPages(bytes, sec.page, sec.page);
    if (!imgs.length) throw new Error('الصفحة مش متاحة');
    frame.innerHTML = '<img src="data:image/jpeg;base64,' + imgs[0] + '" alt="صفحة ' + sec.page + '">';
    if (sec.mark) {
      const m = sec.mark, el = document.createElement('div');
      el.className = 'pg-mark';
      el.style.left = (Number(m.x) || 0) * 100 + '%';
      el.style.top = (Number(m.y) || 0) * 100 + '%';
      el.style.width = (Number(m.w) || 0.5) * 100 + '%';
      el.style.height = (Number(m.h) || 0.1) * 100 + '%';
      frame.appendChild(el);
    }
  } catch (e) {
    frame.innerHTML = '<div style="padding:20px;color:#8a4b3a;font-size:13px">' + esc(friendly(e)) + '</div>';
  }
}

function plBounds(sec) {
  const lines = sec.board.map(s => String(s.say || '').trim()).filter(Boolean);
  const chars = lines.map(x => Math.max(6, x.length));
  const totalChars = chars.reduce((a, b) => a + b, 0) || 1;
  const dur = sec.dur;
  let acc = 0;
  return chars.map(c => { const s = acc; acc += c; return { from: s / totalChars * dur, to: acc / totalChars * dur }; });
}

async function plShow(i, local) {
  const sec = PL.secs[i];
  if (!sec) return;
  const first = PL.cur !== i;
  PL.cur = i;
  sec.local = local || 0;
  const cv = $('#pl-canvas');
  cv.width = 900; cv.height = 560;
  PL.drawer = new SecDrawer(cv, sec.board, $('#pl-cap'));
  PL.bounds = plBounds(sec);
  PL.sel = null;
  $('#pl-ref').textContent = (sec.head ? sec.head + ' · ' : '') + 'صفحة ' + sec.page + ' · ' + (i + 1) + ' من ' + PL.secs.length;
  if (first) await plSetPage(sec);
  plDrawAt(PL.cur, sec.local);
  plBar();
  if (i + 1 < PL.secs.length) plEnsureAudio(i + 1).catch(() => { });
}

function plDrawAt(i, local) {
  const sec = PL.secs[i];
  if (!sec || !PL.drawer) return;
  const b = PL.bounds;
  PL.drawer.clearAll();
  let shown = '';
  for (let k = 0; k < sec.board.length; k++) {
    const seg = b[k]; if (!seg) continue;
    if (local >= seg.to) {
      for (const o of (sec.board[k].ops || [])) WB.op.call(PL.drawer, o, 1);
      shown = sec.board[k].say || shown;
    } else if (local > seg.from) {
      const p = (local - seg.from) / Math.max(0.01, seg.to - seg.from);
      for (const o of (sec.board[k].ops || [])) WB.op.call(PL.drawer, o, p);
      shown = sec.board[k].say || shown;
      break;
    } else break;
  }
  $('#pl-cap').textContent = shown;
  plMark();
}

function plMark() {
  const d = PL.drawer;
  if (!d || !d.ctx || !PL.sel) return;
  const b = opBox(PL.sel.op);
  if (!b) return;
  const c = d.ctx, W = d.W, H = d.H;
  c.save();
  c.globalAlpha = 0.16; c.fillStyle = '#e2a300';
  c.fillRect(b.x * W, b.y * H, b.w * W, b.h * H);
  c.globalAlpha = 1; c.strokeStyle = '#e2a300'; c.lineWidth = 3;
  c.strokeRect(b.x * W, b.y * H, b.w * W, b.h * H);
  c.restore();
}

function plBar() {
  const off = plOffsets();
  PL.total = plTotal();
  const scrub = $('#pl-scrub');
  if (scrub) { scrub.max = String(PL.total); scrub.value = String(Math.min(PL.total, PL.T)); }
  const el = $('#pl-time');
  if (el) el.textContent = fmtT(PL.T) + ' / ' + fmtT(PL.total);
  const pb = $('#pl-play');
  if (pb) pb.textContent = PL.playing ? '❚❚' : '▶';
}

async function plEnsureAudio(i) {
  const sec = PL.secs[i];
  if (!sec || sec.ready) return sec;
  if (sec.loading) { while (sec.loading && !sec.ready) await new Promise(r => setTimeout(r, 200)); return sec; }
  sec.loading = true;
  try {
    const lines = sec.board.map(s => String(s.say || '').trim()).filter(Boolean);
    if (!lines.length || !S.key) throw new Error('no audio');
    const bytes = await speakText(lines.join(' '), S.voice || 'Kore');
    const blob = new Blob([bytes], { type: 'audio/wav' });
    sec.url = URL.createObjectURL(blob);
    sec.audio = new Audio(sec.url);
    sec.audio.preload = 'auto';
    await new Promise(res => { sec.audio.onloadedmetadata = res; sec.audio.onerror = res; setTimeout(res, 6000); });
    if (sec.audio.duration && isFinite(sec.audio.duration)) sec.dur = sec.audio.duration;
    sec.bounds = plBounds(sec);
    sec.ready = true;
  } catch (e) { sec.ready = true; }
  sec.loading = false;
  return sec;
}

async function plPlay() {
  if (PL.playing) return;
  const sec = PL.secs[PL.cur];
  if (!sec) return;
  PL.playing = true;
  plBar();
  if (!sec.ready) { $('#pl-play').textContent = '…'; await plEnsureAudio(PL.cur); PL.bounds = plBounds(sec); }
  if (sec.audio) {
    try { sec.audio.currentTime = sec.local || 0; } catch (e) { }
    sec.audio.play().catch(() => { });
  }
  PL.last = performance.now();
  plTick();
}

function plPause() {
  PL.playing = false;
  const sec = PL.secs[PL.cur];
  if (sec && sec.audio) sec.audio.pause();
  cancelAnimationFrame(PL.raf);
  plBar();
}

function plTick() {
  if (!PL.playing) return;
  const sec = PL.secs[PL.cur];
  if (!sec) return;
  let local;
  if (sec.audio && !sec.audio.paused) local = sec.audio.currentTime;
  else {
    const now = performance.now();
    local = (sec.local || 0) + (now - (PL.last || now)) / 1000;
    PL.last = now;
  }
  sec.local = local;
  const off = plOffsets();
  PL.T = (off[PL.cur] || 0) + local;
  plDrawAt(PL.cur, local);
  plBar();
  if (local >= sec.dur - 0.08) { plNext(); return; }
  PL.raf = requestAnimationFrame(plTick);
}

async function plNext() {
  const sec = PL.secs[PL.cur];
  if (sec && sec.audio) { try { sec.audio.pause(); } catch (e) { } }
  if (PL.cur + 1 >= PL.secs.length) {
    PL.playing = false;
    PL.T = plTotal();
    plBar();
    return;
  }
  const wasPlaying = PL.playing;
  const next = PL.cur + 1;
  await plShow(next, 0);
  if (wasPlaying) {
    PL.playing = true;
    await plPlay();
  }
}

async function plSeek(T) {
  T = Math.max(0, Math.min(plTotal(), Number(T) || 0));
  const off = plOffsets();
  let i = 0;
  for (let k = 0; k < off.length; k++) if (T >= off[k]) i = k;
  const local = Math.max(0, T - (off[i] || 0));
  const wasPlaying = PL.playing;
  PL.playing = false;
  cancelAnimationFrame(PL.raf);
  for (const s of PL.secs) if (s.audio) { try { s.audio.pause(); } catch (e) { } }
  PL.T = T;
  if (PL.cur !== i) await plShow(i, local); else { PL.secs[i].local = local; plDrawAt(i, local); plBar(); }
  if (wasPlaying) { await plPlay(); }
}

function plTap(ev) {
  const cv = $('#pl-canvas');
  const r = cv.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const nx = (ev.clientX - r.left) / r.width;
  const ny = (ev.clientY - r.top) / r.height;
  const sec = PL.secs[PL.cur];
  if (!sec) return;
  let hit = null;
  for (let k = sec.board.length - 1; k >= 0 && !hit; k--) {
    const ops = (sec.board[k] || {}).ops || [];
    for (let j = ops.length - 1; j >= 0; j--) { if (inBox(opBox(ops[j]), nx, ny)) { hit = { k: k, op: ops[j] }; break; } }
  }
  const lbl = $('#pl-sel');
  if (!hit) { PL.sel = null; lbl.textContent = 'مفيش شكل تحت إيدك — دوس على المستطيل أو السهم نفسه'; return; }
  PL.sel = { k: hit.k, op: hit.op };
  lbl.textContent = 'مختار: ' + opName(hit.op);
  plDrawAt(PL.cur, sec.local);
}

async function plAsk() {
  const q = ($('#pl-ask').value || '').trim();
  if (!q) { toast('اكتب سؤالك الأول'); return; }
  const sec = PL.secs[PL.cur];
  if (!sec) return;
  const out = $('#pl-ans');
  out.textContent = 'بفكر…';
  let k = 0;
  const b = PL.bounds || [];
  for (let i = 0; i < b.length; i++) if (sec.local >= b[i].from) k = i;
  if (PL.sel) k = PL.sel.k;
  const step = sec.board[k] || {};
  const sys = 'انت المستر. الطالب واقف على خطوة في السبورة وبيسأل عنها. جاوب في ٢ لـ ٤ جمل بالعامية المصرية، عن الخطوة دي بالظبط، واربطها بصفحة الكتاب. متتكلمش عن حاجة تانية.';
  const user = 'صفحة ' + sec.page + ' من «' + S.book.title + '»\nالشرح: ' + String(sec.body || '').slice(0, 1200) +
    '\nالخطوة ' + (k + 1) + ': ' + (step.say || '') +
    '\nاللي مرسوم فيها: ' + ((step.ops || []).map(o => opName(o)).join(' · ')) +
    (PL.sel ? ('\nالطالب بيشاور على: ' + opName(PL.sel.op)) : '') +
    '\nسؤال الطالب: ' + q;
  try {
    const raw = await callText(sys, user, { maxTokens: 700 });
    let t = String(raw || '').trim();
    try { const j = JSON.parse(t); t = j.answer || j.response || t; } catch (e) { }
    t = cleanAnswer(t);
    out.textContent = t;
    if (S.key) {
      try {
        const bytes = await speakText(t, S.voice || 'Kore');
        const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
        new Audio(url).play().catch(() => { });
      } catch (e) { }
    }
  } catch (e) { out.textContent = friendly(e); }
}

document.addEventListener('click', ev => {
  const b = ev.target && ev.target.closest && ev.target.closest('[data-playlesson]');
  if (b) { ev.preventDefault(); openPlayer(Number(b.dataset.playlesson)); }
});

/* the old step-by-step board card in the lesson screen is gone: one player only */
function plHideStepper() {
  try {
    const b = document.getElementById('wb-next');
    if (b) { const blk = b.closest('.block'); if (blk) blk.style.display = 'none'; }
    const chips = document.getElementById('wb-chips');
    if (chips) { const blk = chips.closest('.block'); if (blk) blk.style.display = 'none'; }
  } catch (e) { }
}
document.addEventListener('DOMContentLoaded', plHideStepper);
setTimeout(plHideStepper, 800);
