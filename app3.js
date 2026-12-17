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
    const bandH = Math.round(H * 0.20);
    c.save();
    c.globalAlpha = 0.97; c.fillStyle = '#FFFDF6'; c.fillRect(0, H - bandH, W, bandH); c.globalAlpha = 1;
    c.strokeStyle = '#E6DCCC'; c.lineWidth = 2; c.beginPath(); c.moveTo(0, H - bandH); c.lineTo(W, H - bandH); c.stroke();
    if (!t) { c.restore(); return; }
    let fs = 27;
    c.direction = 'rtl'; c.textAlign = 'right';
    const wrap = size => {
      c.font = '600 ' + size + 'px "Noto Naskh Arabic", Cairo, sans-serif';
      const maxW = W - 90; const words = t.split(/\s+/); const lines = []; let cur = '';
      for (const w of words) { const test = cur ? cur + ' ' + w : w; if (c.measureText(test).width > maxW && cur) { lines.push(cur); cur = w; } else cur = test; }
      if (cur) lines.push(cur);
      return lines;
    };
    let lines = wrap(fs);
    while (lines.length > 2 && fs > 20) { fs -= 2; lines = wrap(fs); }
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
    /* قسم من غير سبورة: نمسح السبورة، مينفعش تفضل رسمة قسم تاني تحت كلام قسم */
    if (!(sec.board || []).length) {
      PL.drawer.clearAll();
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
    frame.style.display = '';
    frame.innerHTML = '<div style="padding:16px;color:#6b645c;font-size:13px">بجيب صفحة ' + sec.page + '…</div>';
    try {
      const bytes = await bookBytes(S.book);
      if (!bytes) throw new Error('no file');
      const imgs = await renderPages(bytes, sec.page, sec.page);
      if (!imgs || !imgs.length) throw new Error('no page');
      frame.style.display = '';
      frame.innerHTML = '<img src="data:image/jpeg;base64,' + imgs[0] + '" alt="صفحة ' + sec.page + '">';
    } catch (e) {
      frame.innerHTML = '';
      frame.style.display = 'none';
    }
  };


  /* سبورة الدرس النموذجي بخط اليد: كل شكل متصل بشيء، ومفيش خط سايب */
  /* خمس سبورات بخط اليد، واحدة لكل قسم: كل شكل متصل بشيء، ومفيش خط سايب */
  const DEMO_BOARDS = [
    /* 1 — الطلب والعرض */
    [
      { say: 'الطلب هو اللي الناس عايزة تشتريه بسعر معين، والعرض هو اللي البايعين عايزين يبيعوه.', ops: [
        { k: 'title', text: 'الطلب والعرض', x: 0.66, y: 0.14 } ] },
      { say: 'في النص سوق، وعلى الشمال المشتري وعلى اليمين البايع.', ops: [
        { k: 'circle', x: 0.17, y: 0.44, r: 0.10, text: 'مشترين' },
        { k: 'circle', x: 0.83, y: 0.44, r: 0.10, text: 'بايعين' },
        { k: 'arrow', x1: 0.30, y1: 0.44, x2: 0.70, y2: 0.44 } ] }
    ],
    /* 2 — السعر الغالي يقلل الطلب */
    [
      { say: 'لو السعر طلع، الطلب يقل والعرض يزيد.', ops: [
        { k: 'write', text: 'السعر يطلع', x: 0.62, y: 0.18 },
        { k: 'arrow', x1: 0.42, y1: 0.22, x2: 0.24, y2: 0.38 },
        { k: 'arrow', x1: 0.58, y1: 0.22, x2: 0.76, y2: 0.38 } ] },
      { say: 'المشتري يدوّر على بديل أرخص، والبايع يزود الكمية عشان يكسب.', ops: [
        { k: 'box', x: 0.04, y: 0.40, w: 0.36, h: 0.18, text: 'الطلب يقل' },
        { k: 'box', x: 0.60, y: 0.40, w: 0.36, h: 0.18, text: 'العرض يزيد' } ] }
    ],
    /* 3 — سعر التوازن */
    [
      { say: 'خط الطلب نازل وخط العرض طالع، وبيتقاطعوا في نقطة واحدة.', ops: [
        { k: 'arrow', x1: 0.12, y1: 0.20, x2: 0.86, y2: 0.50 },
        { k: 'arrow', x1: 0.12, y1: 0.50, x2: 0.86, y2: 0.20 } ] },
      { say: 'عند سعر التوازن الكمية المطلوبة تساوي الكمية المعروضة.', ops: [
        { k: 'write', text: 'سعر التوازن', x: 0.58, y: 0.14 },
        { k: 'arrow', x1: 0.50, y1: 0.55, x2: 0.50, y2: 0.40 },
        { k: 'box', x: 0.36, y: 0.56, w: 0.28, h: 0.16, text: 'التوازن' } ] }
    ],
    /* 4 — الفايض والنقص */
    [
      { say: 'فوق التوازن فايض: بضاعة كتير، فالسعر ينزل.', ops: [
        { k: 'box', x: 0.04, y: 0.20, w: 0.34, h: 0.18, text: 'فايض' },
        { k: 'arrow', x1: 0.39, y1: 0.29, x2: 0.57, y2: 0.29 },
        { k: 'box', x: 0.58, y: 0.20, w: 0.38, h: 0.18, text: 'السعر ينزل' } ] },
      { say: 'وتحته نقص: بضاعة قليلة، فالسعر يطلع تاني. السوق بيصحح نفسه.', ops: [
        { k: 'box', x: 0.04, y: 0.48, w: 0.34, h: 0.18, text: 'نقص' },
        { k: 'arrow', x1: 0.39, y1: 0.57, x2: 0.57, y2: 0.57 },
        { k: 'box', x: 0.58, y: 0.48, w: 0.38, h: 0.18, text: 'السعر يطلع' } ] }
    ],
    /* 5 — اللي بيغيّر التوازن */
    [
      { say: 'الدخل وتكلفة الإنتاج وأسعار البدائل هي اللي بتحرك السعر.', ops: [
        { k: 'box', x: 0.03, y: 0.20, w: 0.28, h: 0.18, text: 'الدخل' },
        { k: 'box', x: 0.36, y: 0.20, w: 0.28, h: 0.18, text: 'التكلفة' },
        { k: 'box', x: 0.69, y: 0.20, w: 0.28, h: 0.18, text: 'البدائل' } ] },
      { say: 'والتلاتة بيوصلوا لنفس الحاجة: سعر جديد، مش نفس السعر القديم.', ops: [
        { k: 'arrow', x1: 0.17, y1: 0.38, x2: 0.32, y2: 0.54 },
        { k: 'arrow', x1: 0.50, y1: 0.38, x2: 0.50, y2: 0.54 },
        { k: 'arrow', x1: 0.83, y1: 0.38, x2: 0.68, y2: 0.54 },
        { k: 'box', x: 0.24, y: 0.56, w: 0.52, h: 0.18, text: 'سعر جديد' } ] }
    ]
  ];



  /* الدرس النموذجي أقسامه من غير رقم صفحة: نرقّمها بالترتيب بدل ما اللاعب يرفض يفتح */
  const origOpen = window.openPlayer;
  if (origOpen) {
    window.openPlayer = async function (idx) {
      const d = S.book && S.book.lessons[idx] && S.book.lessons[idx].data;
      if (d && Array.isArray(d.sections)) {
        d.sections.forEach((s, i) => { if (!s.page) s.page = i + 1; });
        if (String(S.book && S.book.id) === 'demo') {
          d.sections.forEach((sec, i) => { if (DEMO_BOARDS[i]) sec.board = DEMO_BOARDS[i]; });
        } else if (d.sections.length && !(d.sections[0].board || []).length) {
          d.sections[0].board = d.board || [];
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
      /* the composing layout pass further down owns the geometry */
      return origShow(i, local);
    };
  }

  /* الكابشن القديم تحت الصورة مالوش لازمة، والصورة واللوحة لازم يظبطوا في شاشة واحدة */
  const st = document.createElement('style');
  st.textContent = [
    '#pl-cap{display:none!important}',
    '#view-play .pl-frame{max-height:52vh;overflow:hidden;margin-top:6px;border-radius:14px}',
    '#view-play .pl-frame img{max-height:52vh;width:auto;max-width:100%;margin:0 auto;display:block}',
    '#view-play #pl-canvas{width:auto;max-width:100%;max-height:22vh;margin:6px auto 0;display:block}',
    '#view-play{padding-bottom:104px!important}',
    '#view-play .pl-ctl{position:fixed!important;left:0!important;right:0!important;bottom:0!important;z-index:80!important;margin:0!important;padding:10px 12px!important;background:rgba(255,255,255,.98)!important;border-top:1px solid #e6dccc!important;box-shadow:0 -6px 20px -12px rgba(0,0,0,.4)!important;border-radius:0!important}',
    '#view-play .pl-sel{margin-top:6px}',
    '#view-play .pl-ask{margin-top:4px}'
  ].join('\n');
  document.head.appendChild(st);
})();
/* ---------- layout: shapes sized to their text, labels tied, whole drawing composed ---------- */
(function () {
  const MEAS = document.createElement('canvas').getContext('2d');
  const CW = 900, CH = 560;
  const tw = (txt, size) => {
    MEAS.font = '700 ' + size + 'px "Noto Naskh Arabic", Cairo, sans-serif';
    return MEAS.measureText(String(txt || '')).width;
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rectOf = o => opBox(o);

  function layoutBoard(board) {
    if (!board || !board.length) return board;
    const out = board.map(st => ({ say: st.say, ops: (st.ops || []).map(o => Object.assign({}, o)) }));
    /* 0. a box with no text adopts the label next to it: the label goes inside, not above */
    for (const st of out) {
      const labels = st.ops.filter(o => (o.k === 'write' || o.k === 'title') && o.text);
      for (const box of st.ops) {
        if ((box.k !== 'box' && box.k !== 'circle') || box.text) continue;
        const b = rectOf(box); if (!b) continue;
        let best = null, bd = 0.22;
        for (const lb of labels) {
          const lx = Math.min(Math.max(lb.x || 0, b.x), b.x + b.w);
          const ly = Math.min(Math.max(lb.y || 0, b.y), b.y + b.h);
          const d = Math.hypot((lb.x || 0) - lx, (lb.y || 0) - ly);
          if (d < bd) { bd = d; best = lb; }
        }
        if (best) { box.text = best.text; best._drop = true; }
      }
      st.ops = st.ops.filter(o => !o._drop);
    }
    /* 1. shapes sized to their own text, centre kept */
    for (const st of out) for (const o of st.ops) {
      if (!o.text) continue;
      const cx = (o.x || 0) + (o.w || 0) / 2, cy = (o.y || 0) + (o.h || 0) / 2;
      if (o.k === 'box') {
        const s = clamp(Math.round(tw(o.text, 30)), 40, 420);
        const w = s + 44, h = 62;
        o.w = w / CW; o.h = h / CH; o.x = cx - o.w / 2; o.y = cy - o.h / 2;
      } else if (o.k === 'circle') {
        const need = Math.max(tw(o.text, 28) / 2 + 24, 42);
        o.r = need / CW;
        o.x = cx || o.x; o.y = cy || o.y;
      }
    }
    /* 2. connectors stop at the edge of any shape they would run through */
    for (const st of out) for (const o of st.ops) {
      if (o.k !== 'arrow' && o.k !== 'line') continue;
      let x1 = o.x1, y1 = o.y1, x2 = o.x2, y2 = o.y2;
      for (const other of st.ops) {
        if (other === o || !other.text) continue;
        const b = rectOf(other); if (!b) continue;
        const pad = 0.012;
        const bx0 = b.x - pad, bx1 = b.x + b.w + pad, by0 = b.y - pad, by1 = b.y + b.h + pad;
        const inside = (x, y) => x > bx0 && x < bx1 && y > by0 && y < by1;
        const tAt = (x, y, dx, dy) => {
          let t = 1;
          if (dx > 0) t = Math.min(t, (bx0 - x) / dx); else if (dx < 0) t = Math.min(t, (bx1 - x) / dx);
          if (dy > 0) t = Math.min(t, (by0 - y) / dy); else if (dy < 0) t = Math.min(t, (by1 - y) / dy);
          return Math.max(0, Math.min(1, t));
        };
        if (inside(x1, y1)) { const t = tAt(x1, y1, x2 - x1, y2 - y1); x1 += (x2 - x1) * t; y1 += (y2 - y1) * t; }
        if (inside(x2, y2)) { const t = tAt(x2, y2, x1 - x2, y1 - y2); x2 += (x1 - x2) * t; y2 += (y1 - y2) * t; }
        /* a connector that crosses the middle of a labelled shape is cut before it */
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        if (inside(mx, my)) {
          const t1 = tAt(x1, y1, x2 - x1, y2 - y1);
          const t2 = tAt(x2, y2, x1 - x2, y1 - y2);
          if (t1 < t2) { x2 = x1 + (x2 - x1) * t1; y2 = y1 + (y2 - y1) * t1; }
          else { x1 = x2 + (x1 - x2) * t2; y1 = y2 + (y1 - y2) * t2; }
        }
      }
      o.x1 = x1; o.y1 = y1; o.x2 = x2; o.y2 = y2;
    }
    /* 2b. a stroke that touches no shape is noise: drop it */
    for (const st of out) {
      const shapes = st.ops.filter(o => o.text && (o.k === 'box' || o.k === 'circle'));
      st.ops = st.ops.filter(o => {
        if (o.k !== 'arrow' && o.k !== 'line' && o.k !== 'underline') return true;
        if (!shapes.length) return true;
        const x1 = o.x1 !== undefined ? o.x1 : o.x, y1 = o.y1 !== undefined ? o.y1 : o.y;
        const x2 = o.x2 !== undefined ? o.x2 : (o.x + (o.w || 0)), y2 = o.y2 !== undefined ? o.y2 : o.y;
        const len = Math.hypot(x2 - x1, y2 - y1);
        if (o.k === 'line' && len < 0.35) return false;   /* lone short stroke: drop it */
        const near = (x, y) => shapes.some(sh => { const b = rectOf(sh); if (!b) return false;
          return x > b.x - 0.035 && x < b.x + b.w + 0.035 && y > b.y - 0.035 && y < b.y + b.h + 0.035; });
        return near(x1, y1) || near(x2, y2);
      });
    }
    /* 3. a free label near a line sits just above it and gets a tie */
    for (const st of out) {
      const lines = st.ops.filter(o => o.k === 'arrow' || o.k === 'line' || o.k === 'underline');
      for (const o of st.ops) {
        if (o.k !== 'write' && o.k !== 'title') continue;
        let best = null, bd = 0.22;
        for (const sh of st.ops) {
          if (sh === o || !sh.text || (sh.k !== 'box' && sh.k !== 'circle')) continue;
          const b = rectOf(sh); if (!b) continue;
          const sx = b.x + b.w / 2, sy = b.y;
          const d = Math.hypot((o.x || 0) - sx, (o.y || 0) - sy);
          if (d < bd) { bd = d; best = { mx: sx, my: sy - 0.01, above: true }; }
        }
        for (const ln of lines) {
          const mx = (ln.x1 !== undefined ? (ln.x1 + ln.x2) / 2 : (ln.x + (ln.w || 0) / 2));
          const my = (ln.y1 !== undefined ? (ln.y1 + ln.y2) / 2 : ln.y);
          const d = Math.hypot((o.x || 0) - mx, (o.y || 0) - my);
          if (d < bd) { bd = d; best = { mx: mx, my: my, above: false }; }
        }
        if (best) {
          o.x = best.mx;
          o.y = best.my - (best.above ? 0.055 : 0.045);
          o._tie = { x: best.mx, y: best.my };
        }
      }
    }
    /* 4. compose everything, then scale the whole group as one unit */
    let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
    for (const st of out) for (const o of st.ops) { const b = rectOf(o); if (!b) continue;
      x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
    if (x1 <= x0 || y1 <= y0) return out;
    const AX = 0.03, AY = 0.03, AW = 0.94, AH = 0.74;
    const bw = x1 - x0, bh = y1 - y0;
    const k = clamp(Math.min(AW / bw, AH / bh), 0.5, 3.2);
    const cx = x0 + bw / 2, cy = y0 + bh / 2;
    const tx = (AX + AW / 2) - cx * k, ty = (AY + AH / 2) - cy * k;
    for (const st of out) {
      st.ops = st.ops.map(o => {
        const n = Object.assign({}, o);
        n._k = k;
        if (o.k === 'box') { n.x = o.x * k + tx; n.y = o.y * k + ty; n.w = o.w * k; n.h = o.h * k; }
        else if (o.k === 'circle') { n.x = o.x * k + tx; n.y = o.y * k + ty; n.r = o.r * k; }
        else if (o.k === 'arrow' || o.k === 'line') { n.x1 = o.x1 * k + tx; n.y1 = o.y1 * k + ty; n.x2 = o.x2 * k + tx; n.y2 = o.y2 * k + ty; }
        else if (o.k === 'underline') { n.x = o.x * k + tx; n.y = o.y * k + ty; n.w = o.w * k; }
        else if (o.k === 'sketch') { n.points = (o.points || []).map(pt => [pt[0] * k + tx, pt[1] * k + ty]); }
        else { n.x = o.x * k + tx; n.y = o.y * k + ty; }
        if (o._tie) n._tie = { x: o._tie.x * k + tx, y: o._tie.y * k + ty };
        return n;
      });
    }
    return out;
  }

  /* text sizes follow the group scale, so a composed drawing grows as one piece */
  const origOp = WB.op;   /* called with the drawer as this, never bound */
  WB.op = function (o, p) {
    if (o && o._tie) {
      const c = this.ctx;
      if (c) {
        c.save(); c.strokeStyle = '#8a8377'; c.lineWidth = 1.5; c.globalAlpha = 0.9;
        c.beginPath(); c.moveTo(o.x * this.W, o.y * this.H + 4); c.lineTo(o._tie.x * this.W, o._tie.y * this.H); c.stroke();
        c.restore();
      }
    }
    if (o && (o.k === 'title' || o.k === 'write') && o._k && o._k !== 1) {
      const c = this.ctx; if (!c) return;
      const size = Math.round((o.k === 'title' ? 46 : 30) * Math.min(o._k, 2.2));
      c.save();
      c.fillStyle = this.pen(); c.textAlign = 'right'; c.direction = 'rtl';
      c.font = '700 ' + size + 'px "Noto Naskh Arabic", Cairo, sans-serif';
      const txt = String(o.text || '');
      c.fillText(txt.slice(0, Math.max(1, Math.ceil(txt.length * p))), (o.x || 0.9) * this.W, (o.y || 0.16) * this.H);
      c.restore();
      return;
    }
    if (o && o.k === 'circle') {
      /* دائرة مقفولة: بنرسمها بنفسنا عشان المسار يتقفل ومايفضلش فتحة فوق */
      const c = this.ctx; if (!c) return;
      const W = this.W, H = this.H;
      const R = (Number(o.r) || 0.1) * W;
      const cx = (Number(o.x) || 0) * W, cy = (Number(o.y) || 0) * H;
      const sweep = Math.max(0.03, p) * Math.PI * 2;
      c.save();
      c.lineWidth = 4; c.strokeStyle = this.pen(); c.fillStyle = this.pen();
      c.globalAlpha = Math.min(1, p * 1.4);
      c.beginPath();
      c.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + sweep);
      if (p >= 1) c.closePath();
      c.stroke();
      c.globalAlpha = 1;
      if (o.text && p > 0.5) {
        const size = Math.max(15, Math.min(28, (R * 1.6) / Math.max(3, String(o.text).length) * 1.8));
        c.font = '700 ' + Math.round(size) + 'px "Noto Naskh Arabic", Cairo, sans-serif';
        c.textAlign = 'center'; c.direction = 'rtl'; c.textBaseline = 'middle';
        c.fillText(String(o.text).slice(0, Math.ceil(String(o.text).length * p)), cx, cy);
      }
      c.restore();
      return;
    }
    return origOp.call(this, o, p);
  };

  const origShow2 = window.plShow;
  window.plShow = async function (i, local) {
    const sec = PL.secs[i];
    if (sec && !sec.fitted) { sec.board = layoutBoard(sec.board); sec.fitted = true; }
    return origShow2(i, local);
  };
})();
