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
    const AX = 0.05, AY = 0.05, AW = 0.90, AH = 0.60;
    let k = Math.min(AW / bw, AH / bh);
    k = Math.min(k, 2.6);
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
    '.pl-frame{max-height:24vh;overflow:hidden}',
    '.pl-frame img{max-height:24vh;width:auto;max-width:100%;margin:0 auto;display:block}',
    '#pl-canvas{width:auto;max-width:100%;max-height:calc(100vh - 250px);margin:8px auto 0;display:block}',
    '.pl-ctl{margin-top:8px}'
  ].join('\n');
  document.head.appendChild(st);
})();
