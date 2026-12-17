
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
    .pl-frame{margin:10px 0 0;border-radius:14px;overflow:hidden;border:1px solid var(--line);background:#fff;position:relative;max-height:24vh}
    .pl-frame img{max-height:24vh;width:auto;max-width:100%;margin:0 auto;display:block}
    .pl-frame .pg-mark{position:absolute;border:2px solid #e2a300;background:rgba(255,211,77,.28);border-radius:6px;pointer-events:none}
    #pl-canvas{width:100%;height:auto;max-height:calc(100vh - 300px);display:block;margin:10px auto 0;border:1px solid var(--line);border-radius:14px;background:#fff;cursor:pointer}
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
    #view-play.fs #pl-canvas{width:auto;height:auto;max-width:100%;max-height:calc(100vh - 320px);margin:8px auto 0}
    #view-play.fs .pl-frame{max-height:26vh;overflow:hidden}
    #view-play.fs .pl-frame img{width:auto;max-width:100%;max-height:26vh;margin:0 auto;display:block}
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
    frame.innerHTML = '<img src="data:image/jpeg;base64,' + imgs[0] + '" alt="صفحة ' + sec.page + '" style="max-height:24vh;width:auto;max-width:100%;margin:0 auto;display:block">';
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

/* one player only: the old per-section stepper cards are removed from the lesson screen */
(function plStripCards() {
  const strip = () => {
    try {
      document.querySelectorAll('.secb').forEach(el => { el.style.display = 'none'; });
      const b = document.getElementById('wb-next');
      if (b) { const blk = b.closest('.block'); if (blk) blk.style.display = 'none'; }
      const chips = document.getElementById('wb-chips');
      if (chips) { const blk = chips.closest('.block'); if (blk) blk.style.display = 'none'; }
    } catch (e) { }
  };
  document.addEventListener('DOMContentLoaded', strip);
  setTimeout(strip, 600);
  const mo = new MutationObserver(() => strip());
  try { mo.observe(document.body, { childList: true, subtree: true }); } catch (e) { }
})();
