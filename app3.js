/* app3 — طبقة الشكل: تركيب الرسمة جوّه الإطار + الكابشن جوّه الصورة */
(function () {
  'use strict';
  if (typeof PL === 'undefined' || typeof WB === 'undefined') return;

  /* كل شكل في القسم يتظبط جوّه مساحة الرسم، في النص، وبهامش */
  function fitBoard(board) {
    const boxes = [];
    for (const st of (board || [])) for (const o of (st.ops || [])) { const b = opBox(o); if (b) boxes.push(b); }
    if (!boxes.length) return board;
    let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
    for (const b of boxes) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
    const bw = Math.max(0.02, x1 - x0), bh = Math.max(0.02, y1 - y0);
    const AX = 0.07, AY = 0.07, AW = 0.86, AH = 0.56;
    let k = Math.min(AW / bw, AH / bh);
    k = Math.min(k, 1.0);   // never blow a drawing up: small and whole beats big and broken
    const cx = x0 + bw / 2, cy = y0 + bh / 2;
    const tx = (AX + AW / 2) - cx * k, ty = (AY + AH / 2) - cy * k;
    return (board || []).map(st => ({
      say: st.say,
      ops: (st.ops || []).map(o => {
        const n = Object.assign({}, o);
        if (o.k === 'box') { n.x = o.x * k + tx; n.y = o.y * k + ty; n.w = o.w * k; n.h = o.h * k; }
        else if (o.k === 'circle') { n.x = o.x * k + tx; n.y = o.y * k + ty; n.r = o.r * k; }
        else if (o.k === 'arrow' || o.k === 'line') { n.x1 = o.x1 * k + tx; n.y1 = o.y1 * k + ty; n.x2 = o.x2 * k + tx; n.y2 = o.y2 * k + ty; }
        else if (o.k === 'underline') { n.x = o.x * k + tx; n.y = o.y * k + ty; n.w = o.w * k; }
        else if (o.k === 'sketch') { n.points = (o.points || []).map(pt => [pt[0] * k + tx, pt[1] * k + ty]); }
        else { n.x = o.x * k + tx; n.y = o.y * k + ty; }
        return n;
      })
    }));
  }

  /* الكابشن بيتكتب جوّه الإطار، تحت الرسمة */
  function drawCaption(d, txt) {
    if (!d || !d.ctx) return;
    const c = d.ctx, W = d.W, H = d.H;
    const t = String(txt || '').trim();
    const bandH = Math.round(H * 0.28);
    c.save();
    c.globalAlpha = 0.97; c.fillStyle = '#FFFDF6'; c.fillRect(0, H - bandH, W, bandH); c.globalAlpha = 1;
    c.strokeStyle = '#E6DCCC'; c.lineWidth = 2; c.beginPath(); c.moveTo(0, H - bandH); c.lineTo(W, H - bandH); c.stroke();
    if (!t) { c.restore(); return; }
    let fs = 32;
    c.direction = 'rtl'; c.textAlign = 'right';
    const wrap = size => {
      c.font = '600 ' + size + 'px "Noto Naskh Arabic", Cairo, sans-serif';
      const maxW = W - 90; const words = t.split(/\s+/); const lines = []; let cur = '';
      for (const w of words) { const test = cur ? cur + ' ' + w : w; if (c.measureText(test).width > maxW && cur) { lines.push(cur); cur = w; } else cur = test; }
      if (cur) lines.push(cur);
      return lines;
    };
    let lines = wrap(fs);
    while (lines.length > 3 && fs > 20) { fs -= 2; lines = wrap(fs); }
    const lh = Math.round(fs * 1.5);
    const startY = H - bandH + Math.round((bandH - lines.length * lh) / 2) + fs;
    c.fillStyle = '#241f1a';
    lines.forEach((ln, i) => c.fillText(ln, W - 40, startY + i * lh));
    c.restore();
  }

  /* نفس رسم app.js، بس الكابشن جوّه الصورة */
  window.plDrawAt = function (i, local) {
    const sec = PL.secs[i];
    if (!sec || !PL.drawer) return;
    /* قسم من غير سبورة: نفضل نعرض آخر رسمة، والكابشن يبقى كلام القسم نفسه */
    if (!(sec.board || []).length) {
      const last = PL.lastBoard;
      PL.drawer.clearAll();
      if (last) { for (const st of last) for (const o of (st.ops || [])) WB.op.call(PL.drawer, o, 1); }
      const line = String(sec.body || '').split(/(?<=[.!؟])\s/)[0].slice(0, 150);
      const cap0 = document.getElementById('pl-cap');
      if (cap0) cap0.textContent = line;
      drawCaption(PL.drawer, line);
      try { if (window.plMark) window.plMark(); } catch (e) { }
      return;
    }
    PL.lastBoard = sec.board;
    const b = PL.bounds || [];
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
    const cap = document.getElementById('pl-cap');
    if (cap) cap.textContent = shown;
    drawCaption(PL.drawer, shown);
    try { if (window.plMark) window.plMark(); } catch (e) { }
  };


  /* صفحة الكتاب: لو مفيش ملف (الدرس النموذجي) منكسرش اللوحة */
  window.plSetPage = async function (sec) {
    const frame = document.getElementById('pl-frame');
    if (!frame) return;
    frame.innerHTML = '<div style="padding:16px;color:#6b645c;font-size:13px">بجيب صفحة ' + sec.page + '…</div>';
    try {
      const bytes = await bookBytes(S.book);
      if (!bytes) throw new Error('no file');
      const imgs = await renderPages(bytes, sec.page, sec.page);
      if (!imgs || !imgs.length) throw new Error('no page');
      frame.innerHTML = '<img src="data:image/jpeg;base64,' + imgs[0] + '" alt="صفحة ' + sec.page + '">';
    } catch (e) {
      frame.innerHTML = '<div style="padding:14px 16px;color:#7a6f63;font-size:13px;text-align:center">' +
        (sec.head ? esc(sec.head) + ' · ' : '') + 'صفحة ' + sec.page + '</div>';
    }
  };

  /* الدرس النموذجي أقسامه من غير رقم صفحة: نرقّمها بالترتيب بدل ما اللاعب يرفض يفتح */
  const origOpen = window.openPlayer;
  if (origOpen) {
    window.openPlayer = async function (idx) {
      const d = S.book && S.book.lessons[idx] && S.book.lessons[idx].data;
      if (d && Array.isArray(d.sections)) {
        d.sections.forEach((s, i) => { if (!s.page) s.page = i + 1; });
        if (d.board && d.board.length && d.sections.length && !(d.sections[0].board || []).length) {
          d.sections[0].board = d.board;
        }
      }
      return origOpen(idx);
    };
  }

  /* الصوت: محاولة واحدة بس، وبمهلة قصيرة. لو فشلت، الدرس يمشي بسرعة ثابتة */
  window.plEnsureAudio = async function (i) {
    const sec = PL.secs[i];
    if (!sec || sec.ready) return sec;
    if (sec.loading) { while (sec.loading && !sec.ready) await new Promise(r => setTimeout(r, 120)); return sec; }
    sec.loading = true;
    try {
      const lines = sec.board.map(s => String(s.say || '').trim()).filter(Boolean);
      if (!lines.length || !S.key) throw new Error('no audio');
      const bytes = await Promise.race([
        speakText(lines.join(' '), S.voice || 'Kore'),
        new Promise((_, rej) => setTimeout(() => rej(new Error('tts slow')), 4500))
      ]);
      const blob = new Blob([bytes], { type: 'audio/wav' });
      sec.url = URL.createObjectURL(blob);
      sec.audio = new Audio(sec.url);
      sec.audio.preload = 'auto';
      await new Promise(res => { sec.audio.onloadedmetadata = res; sec.audio.onerror = res; setTimeout(res, 2500); });
      if (sec.audio.duration && isFinite(sec.audio.duration)) sec.dur = sec.audio.duration;
      sec.bounds = plBounds(sec);
    } catch (e) { sec.audio = null; }
    sec.ready = true;
    sec.loading = false;
    return sec;
  };

  /* التركيب قبل ما القسم يترسم */
  const origShow = window.plShow;
  if (origShow) {
    window.plShow = async function (i, local) {
      const sec = PL.secs[i];
      if (sec && !sec.fitted) { sec.board = fitBoard(sec.board); sec.fitted = true; }
      return origShow(i, local);
    };
  }

  /* الكابشن القديم تحت الصورة مالوش لازمة، والصورة واللوحة لازم يظبطوا في شاشة واحدة */
  const st = document.createElement('style');
  st.textContent = [
    '#pl-cap{display:none!important}',
    '#view-play .pl-frame{max-height:19vh;overflow:hidden;margin-top:8px}',
    '#view-play .pl-frame img{max-height:19vh;width:auto;max-width:100%;margin:0 auto;display:block}',
    '#view-play #pl-canvas{width:auto;max-width:100%;max-height:calc(100vh - 300px);margin:8px auto 0;display:block}',
    '#view-play .pl-ctl{position:sticky;bottom:6px;z-index:40;margin-top:8px;background:rgba(255,255,255,.96);box-shadow:0 6px 20px -10px rgba(0,0,0,.35)}'
  ].join('\n');
  document.head.appendChild(st);
})();
