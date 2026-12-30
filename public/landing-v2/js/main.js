/* Fundir landing page behaviour. Plain JavaScript, no dependencies.
   Every loop runs only while its element is on screen, and reduced-motion
   visitors get each figure in its finished state. */
(function () {
  'use strict';
  var doc = document, root = doc.documentElement;
  var RM = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $ = function (s, r) { return (r || doc).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || doc).querySelectorAll(s)); };
  var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  var FF = window.FundirField;

  /* ── one frame loop for the page ─────────────────────────────────────── */
  var live = [], raf = 0, last = 0;
  function tick(now) {
    raf = 0; var dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
    for (var i = 0; i < live.length; i++) if (live[i].on) live[i].fn(dt, now);
    if (live.some(function (l) { return l.on; }) && !doc.hidden) raf = requestAnimationFrame(tick);
  }
  function kick() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } }
  function loop(el, fn, margin) {
    var l = { on: false, fn: fn }; live.push(l);
    new IntersectionObserver(function (es) { l.on = es[es.length - 1].isIntersecting; if (l.on) kick(); }, { rootMargin: margin || '0px' }).observe(el);
    return l;
  }
  doc.addEventListener('visibilitychange', function () { if (!doc.hidden) kick(); });
  function once(el, cb, th) { var io = new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) { io.disconnect(); cb(); } }, { threshold: th || 0.25 }); io.observe(el); }
  function fit(c) {
    var w = c.clientWidth, h = c.clientHeight, d = Math.min(2, window.devicePixelRatio || 1); if (!w || !h) return null;
    if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); }
    var g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); return { g: g, w: w, h: h, d: d };
  }

  /* ── reveals ─────────────────────────────────────────────────────────── */
  var rio = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in-v'); rio.unobserve(e.target); } }); }, { rootMargin: '0px 0px -10% 0px', threshold: 0.05 });
  $$('[data-reveal]').forEach(function (el) { rio.observe(el); });

  /* ── hero and story ──────────────────────────────────────────────────── */
  var track = $('[data-track]'), stage = $('[data-stage]'), canvas = $('[data-field]'), hd = $('[data-hd]'), ft = $('[data-ft]');
  var steps = $$('.step', stage), ovRec = $('[data-ov=record]'), ovList = $('[data-ov=list]'), tks = $$('[data-go]', stage);
  var field = new FF.Field(canvas, { reduce: RM, reserve: function () { return 128 + Math.max.apply(null, steps.map(function (s) { return s.offsetHeight; })); } }), u = 0, cur = -1, inked = false;
  var AT = [0, 1.36, 2.4, 3.36, 4.34]; /* where each step is centred, in screens */

  function placeOverlays(f, rec, list, box) {
    var r = f.r; [rec, list].forEach(function (o) { if (!o) return; o.style.setProperty('--rx', r.x + 'px'); o.style.setProperty('--ry', r.y + 'px'); o.style.setProperty('--rw', r.w + 'px'); o.style.setProperty('--rh', r.h + 'px'); });
    if (rec) { $('.rec-h', rec).style.top = f.pitch * 0.25 + 'px'; $$('[data-rec]', rec).forEach(function (e, i) { e.style.top = f.pitch * (f.real[i] + 1.1) + 'px'; }); $('[data-recnote]', rec).style.top = f.pitch * (f.rowN + 0.45) + 'px'; }
    if (list) { var b = box.getBoundingClientRect(); f.setBars($$('[data-bar]', list).map(function (e) { var q = e.getBoundingClientRect(); return { x: q.left - b.left, y: q.top - b.top, w: q.width, h: q.height, score: +e.getAttribute('data-bar') }; })); }
  }
  function build() { if (field.build()) placeOverlays(field, ovRec, ovList, stage); }

  function target() { var h = stage.clientHeight || 1; return clamp(-track.getBoundingClientRect().top / h, 0, (track.offsetHeight - h) / h); }
  function setStep(n) {
    if (n === cur) return; cur = n;
    steps.forEach(function (s, i) { s.classList.toggle('is-on', i + 1 === n); s.classList.toggle('is-gone', n > 0 && i + 1 < n); });
    ovRec.classList.toggle('is-on', n === 2); ovList.classList.toggle('is-on', n === 4);
    tks.forEach(function (t, i) { if (i + 1 === n) t.setAttribute('aria-current', 'step'); else t.removeAttribute('aria-current'); });
  }
  var dawn = $('.dawn'), dusk = $('.dusk');
  function header() {
    /* the bar takes its colour from whatever is behind it */
    var y = window.scrollY || 0, mid = 32, a = track.getBoundingClientRect(), b = dawn.getBoundingClientRect(), c = dusk.getBoundingClientRect();
    var onStage = a.bottom > mid, ink = onStage ? (u > 0.7 && !RM) : b.bottom > mid ? b.top + b.height * 0.38 > mid : c.top + c.height * 0.64 < mid;
    hd.classList.toggle('up', y > 40); hd.classList.toggle('on-ink', ink); var plates = RM && $('.rm-story'), pr = plates && plates.getBoundingClientRect(), onPlates = !!pr && pr.top < mid && pr.bottom > mid; if (onPlates) hd.classList.add('on-ink');
    hd.classList.toggle('solid', onPlates || (onStage && !RM && a.bottom < innerHeight - 6) || (!onStage && b.bottom <= mid + 20 && c.top > mid + 32) || ft.getBoundingClientRect().top < mid - 10);
    hd.classList.toggle('veil', onStage && !RM && u > 0.36 && u < 0.76);
  }
  function frame(dt) {
    var g = target(); u += (g - u) * (1 - Math.exp(-dt * 10)); if (Math.abs(g - u) < 0.0004) u = g;
    if (!field.w) return;
    field.draw(u, dt);
    var T = FF.T, ink = u >= T.iris[1]; if (ink !== inked) { inked = ink; stage.classList.toggle('inked', ink); }
    stage.classList.toggle('past-hero', u > 0.14); stage.classList.toggle('in-story', u > 0.98);
    setStep(u < 0.96 ? 0 : u < T.m2[0] + 0.12 ? 1 : u < T.m2[1] - 0.12 ? -2 : u < T.m3[0] + 0.1 ? 2 : u < T.m3[1] - 0.16 ? -3 : u < T.m4[0] + 0.1 ? 3 : u < T.m4[1] - 0.12 ? -4 : 4);
    tks.forEach(function (t, i) { t.style.setProperty('--p', clamp((u - (AT[i + 1] - 0.4)) / 0.94, 0, 1).toFixed(3)); });
    header();
  }

  if (!RM) {
    build(); loop(track, frame);
    var lw = innerWidth, lh = innerHeight, rt;
    addEventListener('resize', function () {
      /* phones fire resize when the address bar hides; that is not a layout change */
      if (innerWidth === lw && Math.abs(innerHeight - lh) < 130 && innerWidth < 900) return; lw = innerWidth; lh = innerHeight;
      clearTimeout(rt); rt = setTimeout(function () { field.bg = null; field.lens.x = 0; build(); }, 120);
    });
    stage.addEventListener('pointermove', function (e) {
      if (e.pointerType === 'touch') return; var b = stage.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, L = field.L;
      field.lens.on = Math.hypot(x - field.mx, y - field.my) < L * 0.6; field.lens.px = x; field.lens.py = y;
    });
    stage.addEventListener('pointerleave', function () { field.lens.on = false; });
    tks.forEach(function (t) { t.addEventListener('click', function () { window.scrollTo({ top: track.offsetTop + AT[+t.getAttribute('data-go')] * stage.clientHeight, behavior: 'smooth' }); }); });
    if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(function () { build(); });
  } else {
    /* reduced motion: the hero holds still and the story becomes four plates */
    root.classList.add('rm');
    var wrap = doc.createElement('div'); wrap.className = 'rm-story'; track.parentNode.insertBefore(wrap, track.nextSibling);
    var solos = steps.map(function (s, i) {
      var p = doc.createElement('div'), figr = doc.createElement('div'), c = doc.createElement('canvas'); p.className = 'rm-plate'; figr.className = 'rm-fig'; c.setAttribute('aria-hidden', 'true');
      figr.appendChild(c); p.appendChild(s); p.appendChild(figr); wrap.appendChild(p); var ov = i === 1 ? ovRec : i === 3 ? ovList : null; if (ov) figr.appendChild(ov);
      return { f: new FF.Field(c, { solo: i + 1, reduce: true }), fig: figr, ov: ov, i: i };
    });
    var still = function () {
      if (field.build()) field.draw(0, 0);
      solos.forEach(function (s) { if (!s.f.build()) return; if (s.ov) placeOverlays(s.f, s.i === 1 ? s.ov : null, s.i === 3 ? s.ov : null, s.fig); s.f.draw([1.4, 2.4, 3.3, 4.4][s.i], 0); });
    };
    still(); if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(still); var st; addEventListener('resize', function () { clearTimeout(st); st = setTimeout(still, 150); });
  }
  addEventListener('scroll', header, { passive: true }); header();

  /* ── the memory figure: braid, burst, globe, ribbon ──────────────────── */
  (function () {
    var box = $('[data-mem]'); if (!box) return;
    var c = $('[data-braid]', box), stats = $$('[data-stat]', box), cap = $('[data-memcap]', box), axis = $('[data-axis]', box);
    var CAP = ['Each line is one person, followed from your board to the funders they can reach.', 'Each line is one trustee named in a filing, fanned out from the record that lists them.', 'Each arc is a passage from your own documents, placed by what it is about.', 'Each thread is a path into a funder, from the first one found to the latest.'];
    var L = 84, K = 28, R = FF.rng(23), sL = [], sR = [], sA = [], sT = []; for (var i = 0; i < L; i++) { sL.push(R()); sR.push(R()); sA.push(R()); sT.push(R()); }
    var order = sR.map(function (v, i) { return [v, i]; }).sort(function (a, b) { return a[0] - b[0]; }).map(function (x) { return x[1]; });
    function shape(mode, w, h) {
      var out = [], i, k, t, line; for (i = 0; i < L; i++) {
        var n = i / (L - 1); line = [];
        if (mode === 0) { var yl = h * (0.2 + 0.7 * n), yr = h * (0.2 + 0.7 * (order[i] / (L - 1))), xl = w * (0.07 + 0.07 * sT[i]), xr = w * (0.79 + 0.14 * sA[i]), px = w * 0.5, py = h * 0.66 + (sA[i] - 0.5) * 12;
          for (k = 0; k < K; k++) { t = k / (K - 1); if (t < 0.5) { var s = t * 2; line.push([xl + (px - xl) * s, (1 - s) * (1 - s) * yl + 2 * (1 - s) * s * yl + s * s * py]); } else { var q = (t - 0.5) * 2; line.push([px + (xr - px) * q, (1 - q) * (1 - q) * py + 2 * (1 - q) * q * yr + q * q * yr]); } }
        } else if (mode === 1) { var ang = -Math.PI + 0.12 + (Math.PI - 0.24) * n + (sA[i] - 0.5) * 0.05, rad = Math.min(h * 0.9, w * 0.56) * (0.44 + 0.5 * sT[i]); for (k = 0; k < K; k++) { t = k / (K - 1); line.push([w * 0.5 + Math.cos(ang) * rad * t, h * 0.97 + Math.sin(ang) * rad * t]); }
        } else if (mode === 2) { var lat = 0.06 + 1.35 * sT[i], lon0 = -1.35 + 2 * sL[i], dl = 0.5 + 0.9 * sA[i], Rr = Math.min(h * 0.66, w * 0.44); for (k = 0; k < K; k++) { var lon = lon0 + dl * k / (K - 1); line.push([w * 0.5 + Rr * Math.cos(lat) * Math.sin(lon), h * 0.92 - Rr * Math.sin(lat) * 0.92 + Rr * Math.cos(lat) * Math.cos(lon) * 0.22]); }
        } else { var tt = n * Math.PI * 4, x4 = w * 0.5 + w * 0.34 * Math.cos(tt), yt = h * 0.26 + n * h * 0.32 + Math.sin(tt) * h * 0.07; for (k = 0; k < K; k++) line.push([x4, yt + (h * 0.95 - yt) * k / (K - 1)]); }
        out.push(line);
      } return out;
    }
    var mode = 0, from = null, to = null, now = null, p = 1, W = 0, H = 0, hold = 0, auto = true, T = 0, mx = -1e4, my = -1e4, DUR = 6;
    function set(m) { mode = m; from = now; p = RM ? 1 : 0; to = null; hold = 0; stats.forEach(function (s, i) { s.setAttribute('aria-pressed', String(i === m)); }); cap.textContent = CAP[m]; axis.classList.toggle('off', m !== 0); if (RM) draw(0); }
    function draw(dt) {
      var f = fit(c); if (!f) return; var g = f.g, w = f.w, h = f.h; T += dt;
      if (w !== W || h !== H || !to) { if (w !== W || h !== H) from = null; W = w; H = h; to = shape(mode, w, h); if (!from) { from = to; p = 1; } }
      p = Math.min(1, p + dt / 1.25); var e = p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2; now = to.map(function (ln, i) { return p === 1 ? ln : ln.map(function (pt, k) { var a = from[i][k]; return [a[0] + (pt[0] - a[0]) * e, a[1] + (pt[1] - a[1]) * e]; }); });
      g.clearRect(0, 0, w, h);
      for (var i = 0; i < L; i++) {
        var ln = now[i], a = ln[0], b = ln[K - 1], near = 1e9, k; if (mx > -1e3) for (k = 0; k < K; k += 3) near = Math.min(near, Math.hypot(ln[k][0] - mx, ln[k][1] - my));
        var hot = near < 26 ? 1 : near < 80 ? 0.35 : 0, gr = g.createLinearGradient(a[0], a[1], b[0], b[1]); gr.addColorStop(0, 'rgba(101,154,128,' + (0.28 + hot * .5) + ')'); gr.addColorStop(0.55, 'rgba(101,154,128,' + (0.72 + hot * .28) + ')'); gr.addColorStop(1, 'rgba(12,107,90,.95)');
        g.strokeStyle = gr; g.lineWidth = 0.9 + sT[i] * 0.7 + hot; g.beginPath(); g.moveTo(a[0], a[1]); for (k = 1; k < K; k++) g.lineTo(ln[k][0], ln[k][1]); g.stroke();
        g.fillStyle = 'rgba(12,107,90,.92)'; g.beginPath(); g.arc(b[0], b[1], 1.7 + sT[i] * 1.2 + hot * 1.4, 0, 6.283); g.fill(); g.fillStyle = 'rgba(101,154,128,.6)'; g.beginPath(); g.arc(a[0], a[1], 1.3 + hot, 0, 6.283); g.fill();
        if (!RM && i % 6 === 0 && p === 1) { var z = ((T * 0.16 + sL[i]) % 1) * (K - 1), z0 = z | 0, fr = z - z0, A = ln[z0], B = ln[Math.min(K - 1, z0 + 1)]; g.fillStyle = 'rgba(12,107,90,' + (Math.sin(z / (K - 1) * Math.PI) * .95) + ')'; g.beginPath(); g.arc(A[0] + (B[0] - A[0]) * fr, A[1] + (B[1] - A[1]) * fr, 2.5, 0, 6.283); g.fill(); }
      }
      if (auto && !RM) { hold += dt; if (hold > DUR) set((mode + 1) % 4); } stats[mode].style.setProperty('--p', auto ? clamp(hold / DUR, 0, 1).toFixed(3) : 1);
    }
    stats.forEach(function (s, i) { s.addEventListener('click', function () { auto = false; set(i); }); s.addEventListener('mouseenter', function () { if (i !== mode) set(i); auto = false; }); });
    c.addEventListener('pointermove', function (e) { var b = c.getBoundingClientRect(); mx = e.clientX - b.left; my = e.clientY - b.top; }); c.addEventListener('pointerleave', function () { mx = my = -1e4; });
    box.addEventListener('mouseleave', function () { auto = true; hold = 0; });
    if (RM) { draw(0); addEventListener('resize', function () { draw(0); }); } else loop(box, draw);
  })();

  /* ── relationship map ────────────────────────────────────────────────── */
  (function () {
    var box = $('[data-map]'); if (!box) return; var svg = $('[data-mapsvg]', box), rail = $('[data-rail]', box), pick = $('[data-pick]', box), NS = 'http://www.w3.org/2000/svg';
    var N = { org: ['Northside Youth', 'your organization', 16, 226, 'root'], h: ['M. Hartigan', 'board chair, 2016 on', 232, 92], l: ['J. Lindqvist', 'treasurer, 2019 on', 232, 226], d: ['A. Delgado', 'director, 2021 to 2024', 232, 360], c: ['Calder Museum', 'shared board, 2019 to 22', 448, 92], v: ['Lakefront Civic Club', 'member since 2020', 448, 226], e: ['Former employer', '2012 to 2018', 448, 360],
      a: ['Aldergate Foundation', 'score 74', 666, 46, 'fn'], m: ['Merrow Foundation', 'score 61', 666, 133, 'fn'], y: ['Calloway Family Fund', 'score 68', 666, 220, 'fn'], w: ['Wrenfield Fund', 'score 55', 666, 307, 'fn'], s: ['Harbor Street Trust', 'score 47', 666, 394, 'fn'] };
    var E = [['org', 'h'], ['org', 'l'], ['org', 'd'], ['h', 'c'], ['l', 'v'], ['d', 'e'], ['c', 'a'], ['c', 'm', 'if'], ['v', 'y'], ['v', 'w', 'pb'], ['e', 's', 'pb']];
    var PATH = {
      a: [['Northside Youth Collaborative', 'Your organization'], ['M. Hartigan', 'Board chair. Source: your board roster'], ['Calder Museum board', 'Shared seat, 2019 to 2022. Source: Form 990'], ['Aldergate Foundation', 'Trustee also served at Calder. Source: Form 990-PF']],
      y: [['Northside Youth Collaborative', 'Your organization'], ['J. Lindqvist', 'Treasurer. Source: your board roster'], ['Lakefront Civic Club', 'Member with L. Marsh. Source: club directory'], ['Calloway Family Fund', 'L. Marsh is a trustee. Source: Form 990-PF']],
      m: [['Northside Youth Collaborative', 'Your organization'], ['M. Hartigan', 'Board chair. Source: your board roster'], ['Calder Museum board', 'Shared seat, 2019 to 2022. Source: Form 990'], ['Merrow Foundation', 'Inferred: officer listed with no dates']],
      w: [['Northside Youth Collaborative', 'Your organization'], ['J. Lindqvist', 'Treasurer. Source: your board roster'], ['Lakefront Civic Club', 'Member since 2020. Source: club directory'], ['Wrenfield Fund', 'Probable: name match, not yet confirmed']],
      s: [['Northside Youth Collaborative', 'Your organization'], ['A. Delgado', 'Former director, 2021 to 2024. Still in the network'], ['Former employer', 'Overlapped 2012 to 2018. Source: staff bio'], ['Harbor Street Trust', 'Probable: program officer, dates approximate']]
    };
    var HOPS = { a: ['org', 'h', 'c', 'a'], m: ['org', 'h', 'c', 'm'], y: ['org', 'l', 'v', 'y'], w: ['org', 'l', 'v', 'w'], s: ['org', 'd', 'e', 's'] }, BW = 178, BH = 56, els = {}, hot, tip, token = 0;
    function mk(t, at, p) { var e = doc.createElementNS(NS, t); for (var k in at) e.setAttribute(k, at[k]); (p || svg).appendChild(e); return e; }
    [['You', 16], ['Board, past and present', 232], ['Shared rooms', 448], ['Funders', 666]].forEach(function (l) { mk('text', { x: l[1], y: 22, class: 'lane' }).textContent = l[0]; });
    function d(a, b) { var A = N[a], B = N[b], x1 = A[2] + BW, y1 = A[3] + BH / 2, x2 = B[2], y2 = B[3] + BH / 2, m = (x1 + x2) / 2; return 'M' + x1 + ' ' + y1 + 'C' + m + ' ' + y1 + ' ' + m + ' ' + y2 + ' ' + x2 + ' ' + y2; }
    E.forEach(function (e) { mk('path', { d: d(e[0], e[1]), class: 'ed ' + (e[2] || '') }); });
    hot = mk('g', {}); Object.keys(N).forEach(function (k) {
      var n = N[k], g = mk('g', { class: 'nd ' + (n[4] || ''), transform: 'translate(' + n[2] + ',' + n[3] + ')' }); mk('rect', { width: BW, height: BH, rx: 5 }, g); mk('text', { x: 13, y: 24 }, g).textContent = n[0]; mk('text', { x: 13, y: 42, class: 's' }, g).textContent = n[1]; els[k] = g;
      if (n[4] === 'fn') g.addEventListener('click', function () { choose(k, true); });
    });
    tip = mk('path', { d: 'M8 0 -5 7 -5 -7Z', fill: '#0C6B5A', opacity: 0 });
    var btns = {}; ['a', 'y', 'm', 'w', 's'].forEach(function (k) { var b = doc.createElement('button'); b.type = 'button'; b.textContent = N[k][0].replace(' Foundation', '').replace(' Family Fund', '').replace(' Fund', '').replace(' Trust', ''); b.setAttribute('aria-label', N[k][0]); b.addEventListener('click', function () { choose(k, true); }); pick.appendChild(b); btns[k] = b; });
    var sel = null, user = false, wait = 0;
    function choose(k, byUser) {
      if (byUser) user = true; if (k === sel) return; sel = k; var me = ++token, h = HOPS[k]; wait = 0;
      Object.keys(btns).forEach(function (b) { btns[b].setAttribute('aria-pressed', String(b === k)); });
      Object.keys(els).forEach(function (n) { els[n].classList.toggle('on', n === 'org'); els[n].classList.toggle('dim', h.indexOf(n) < 0); });
      rail.innerHTML = ''; PATH[k].forEach(function (p) { var li = doc.createElement('li'), b = doc.createElement('b'), s = doc.createElement('span'); b.textContent = p[0]; s.textContent = p[1]; li.appendChild(b); li.appendChild(s); rail.appendChild(li); });
      while (hot.firstChild) hot.removeChild(hot.firstChild);
      var segs = [0, 1, 2].map(function (i) { var p = mk('path', { d: d(h[i], h[i + 1]), class: 'hot' }, hot), L = p.getTotalLength(); p.style.strokeDasharray = L; p.style.strokeDashoffset = RM ? 0 : L; return { p: p, L: L }; });
      if (RM) { h.forEach(function (n) { els[n].classList.add('on'); }); return; }
      var t0 = null; (function step(ts) {
        if (me !== token) return; if (t0 === null) t0 = ts || performance.now(); var t = ((ts || t0) - t0) / 430, i = Math.min(2, t | 0), f = clamp(t - i, 0, 1), e = f * f * (3 - 2 * f), s = segs[i];
        for (var j = 0; j < i; j++) { segs[j].p.style.strokeDashoffset = 0; els[h[j + 1]].classList.add('on'); }
        s.p.style.strokeDashoffset = s.L * (1 - e); var q = s.p.getPointAtLength(s.L * e), r = s.p.getPointAtLength(Math.max(0, s.L * e - 3)); tip.setAttribute('transform', 'translate(' + q.x + ',' + q.y + ') rotate(' + (Math.atan2(q.y - r.y, q.x - r.x) * 57.3) + ')'); tip.setAttribute('opacity', t < 3 && e > .02 ? 1 : 0);
        if (t < 3) requestAnimationFrame(step); else els[h[3]].classList.add('on');
      })();
    }
    var seq = ['a', 'y', 's', 'm', 'w'], si = 0; once(box, function () { choose('a'); }, 0.35);
    if (!RM) loop(box, function (dt) { if (user || !sel || box.matches(':hover')) return; wait += dt; if (wait > 4.6) { si = (si + 1) % seq.length; choose(seq[si]); } });
  })();

  /* ── small figures ───────────────────────────────────────────────────── */
  $$('[data-ring]').forEach(function (r) { once(r, function () { r.style.setProperty('--v', r.getAttribute('data-ring')); }, 0.6); });

  (function () {
    var box = $('[data-reading]'); if (!box) return; var files = $$('[data-file]', box), cols = $('[data-cols] div', box), ST = ['Uploading', 'Extracting text', 'Reading', 'Updating profile', 'Indexed'];
    [22, 30, 26, 41, 38, 52, 47, 60, 55, 71, 66, 80, 74, 92, 86, 100, 90, 78, 84, 70, 62, 74, 58, 66, 50, 56, 44, 52, 40, 46].forEach(function (v, i) { var b = doc.createElement('i'); b.style.setProperty('--h', v + '%'); b.style.transitionDelay = i * 14 + 'ms'; cols.appendChild(b); });
    function set(f, n) { f.style.setProperty('--p', n / 5); $('[data-lbl]', f).textContent = n ? ST[n - 1] : 'Queued'; f.classList.toggle('done', n === 5); }
    if (RM) { files.forEach(function (f) { set(f, 5); }); $('[data-rdlabel]', box).textContent = 'Up to date'; return; }
    var t = 0, key = ''; loop(box, function (dt) { t += dt; if (t > 14) t = 0; var ns = files.map(function (f, i) { return clamp(Math.floor((t - 0.5 - i * 2.6) / 0.48), 0, 5); }), k = ns.join(); if (k === key) return; key = k; ns.forEach(function (n, i) { set(files[i], n); }); var busy = ns[2] < 5; box.classList.toggle('is-live', busy); $('[data-rdlabel]', box).textContent = busy ? 'Reading now' : 'Up to date'; });
  })();

  (function () { /* capacity: grants paid against the payout floor, five filing years */
    var svg = $('.cap-svg'); if (!svg) return; var NS = 'http://www.w3.org/2000/svg', Y = [['2020', 2.31, 2.4], ['2021', 2.62, 2.55], ['2022', 2.44, 2.7], ['2023', 2.3, 2.8], ['2024', 2.12, 2.9]], sc = 52, base = 178, bw = 46, x0 = 8, gap = 87;
    function mk(t, at, tx) { var e = doc.createElementNS(NS, t); for (var k in at) e.setAttribute(k, at[k]); if (tx) e.textContent = tx; svg.appendChild(e); return e; }
    var df = mk('defs', {}); df.innerHTML = '<pattern id="hx" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V6" stroke="#B7A46A" stroke-width="2"/></pattern>';
    mk('path', { d: 'M0 ' + base + '.5H440', stroke: '#CFD7D3' });
    Y.forEach(function (y, i) { var x = x0 + i * gap, h = y[1] * sc, f = y[2] * sc, l = i === 4; if (l) mk('rect', { x: x, y: base - f, width: bw, height: f - h, fill: 'url(#hx)', opacity: .75 }); var r = mk('rect', { x: x, y: base - h, width: bw, height: h, fill: l ? '#0C6B5A' : '#A9C5B6' }); r.style.transformOrigin = '0 ' + base + 'px'; r.style.transition = 'transform .9s cubic-bezier(.2,.7,.2,1) ' + i * 90 + 'ms'; if (!RM) { r.style.transform = 'scaleY(0)'; once(svg, function () { r.style.transform = 'none'; }, .4); } mk('path', { d: 'M' + (x - 6) + ' ' + (base - f) + 'h' + (bw + 12), stroke: '#101917', 'stroke-width': 1.5 }); mk('text', { x: x + bw / 2, y: 199, 'text-anchor': 'middle' }, y[0]); });
    mk('text', { x: 0, y: 14 }, 'Payout floor'); mk('path', { d: 'M82 10h20', stroke: '#101917', 'stroke-width': 1.5 });
  })();

  /* ── glyph wash behind the agent, and the mark in the footer ─────────── */
  function glyphs(c, opt) {
    var at, cells = [], W = 0, H = 0, T = 0, seen = RM ? 1 : 0;
    function lay(f) {
      W = f.w; H = f.h; cells = []; var step = opt.step, R = FF.rng(9), x, y; at = FF.atlas(step, f.d);
      if (opt.mark) { var L = Math.min(f.w * 0.92, opt.max || 760), m = FF.markMap(), n = FF.MAPN, ox = f.w / 2 - L * 0.5, oy = opt.top * f.h - L * 0.12; step = L / 66; at = FF.atlas(step, f.d); for (y = step / 2; y < L; y += step) for (x = step / 2; x < L; x += step) { var v = m[((y / L * n) | 0) * n + ((x / L * n) | 0)]; if (v > .1) cells.push([ox + x, oy + y, v * (1 - y / L * 0.75), R(), R()]); } }
      else { var cx = f.w / 2, cy = f.h / 2, r = Math.max(f.w, f.h) * 0.56; for (y = step / 2; y < f.h; y += step) for (x = step / 2; x < f.w; x += step) { var q = Math.hypot(x - cx, y - cy) / r; if (q < 1) cells.push([x, y, 1 - q, R(), R()]); } }
    }
    function draw(dt) {
      var f = fit(c); if (!f) return; if (f.w !== W || f.h !== H) lay(f); T += dt; if (!RM) seen = Math.min(1, seen + dt / 2.2); var g = f.g, s = at.s, ds = s / f.d; g.clearRect(0, 0, W, H);
      for (var i = 0; i < cells.length; i++) { var p = cells[i], n = (Math.sin(p[0] * .02 + T * .9) + Math.sin(p[1] * .017 - T * .7) + Math.sin((p[0] + p[1]) * .012 + T * 1.1)) / 3, a = opt.a * (0.35 + p[2] * .65) * (0.6 + .4 * n), e = 1; if (opt.mark && seen < 1) { e = 1 - Math.pow(1 - clamp((seen - p[3] * .5) / .5, 0, 1), 3); a *= e; } if (a < .012) continue; g.globalAlpha = a; g.drawImage(at.c, FF.SET[(((n * .5 + .5) * .7 + p[3] * .3) * 11.99) | 0] * s, opt.col * s, s, s, p[0] - ds / 2 + (1 - e) * (p[4] - .5) * 420, p[1] - ds / 2 + (1 - e) * (90 + p[3] * 160), ds, ds); }
      g.globalAlpha = 1;
    }
    if (RM) { draw(0); addEventListener('resize', function () { draw(0); }); } else loop(c, draw);
  }
  var wash = $('[data-wash]'); if (wash) glyphs(wash, { step: 10, a: .3, col: 0 });
  var ftc = $('[data-ftc]'); if (ftc) glyphs(ftc, { mark: true, a: .34, col: 1, top: 0.0, step: 10 });

  /* ── the agent: a typed question and a sourced answer ────────────────── */
  (function () {
    var box = $('[data-agent]'); if (!box) return; var q = $('[data-q]', box), send = $('[data-send]', box), ans = $('[data-ans]', box), prose = $('[data-prose]', box), rows = $$('[data-ar]', box), head = $('thead', ans), notes = $$('[data-notes] li', box);
    var Q = 'Which closed foundations fund early childhood in Cook County?', P = prose.textContent, vis = [head].concat(rows, notes);
    function text(n) { prose.textContent = P.slice(0, n); if (n < P.length) { var s = doc.createElement('span'); s.textContent = P.slice(n); prose.appendChild(s); } }
    if (RM) { q.textContent = Q; q.classList.add('typed'); vis.forEach(function (e) { e.classList.add('v'); }); return; }
    var t = 0, lt = -1, ln = -1; text(0); prose.setAttribute('aria-live', 'off');
    loop(box, function (dt) {
      t += dt; if (t > 17) { t = 0; }
      var k = Math.floor(clamp((t - 0.7) / 2.3, 0, 1) * Q.length); if (k !== lt) { lt = k; q.textContent = k ? Q.slice(0, k) : 'Ask about a funder'; q.classList.toggle('typed', k > 0); }
      q.classList.toggle('caret', t < 3.2); send.classList.toggle('hot', k > 4 && t < 3.9);
      var n = Math.floor(clamp((t - 3.8) / 2.6, 0, 1) * P.length); if (n !== ln) { ln = n; text(n); }
      vis.forEach(function (e, i) { e.classList.toggle('v', t > 6.4 + i * 0.32 + (i > 3 ? 0.5 : 0)); });
    });
  })();

  /* ── the prospecting pass ────────────────────────────────────────────── */
  (function () {
    var box = $('[data-pass]'); if (!box) return; var tabs = $$('[role=tab]', box), panes = $$('[role=tabpanel]', box), raw = $('[data-raw]', box), DUR = [6.5, 6, 6.5, 12], cur = 0, t = 0, auto = !RM;
    var RAW = ['&lt;Return returnVersion="2023v4.0"&gt;', '  &lt;ReturnHeader&gt;', '    &lt;TaxPeriodEndDt&gt;2023-12-31&lt;/TaxPeriodEndDt&gt;', '    &lt;Filer&gt;', '      &lt;EIN&gt;<b>366079185</b>&lt;/EIN&gt;', '      &lt;BusinessNameLine1Txt&gt;<b>JOYCE FOUNDATION</b>', '  &lt;IRS990PF&gt;', '    &lt;AnalysisOfRevenueAndExpenses&gt;', '      &lt;ContriPaidRevAndExpnssAmt&gt;<em>59379627</em>', '    &lt;Form990PFBalanceSheetsGrp&gt;', '      &lt;TotalAssetsEOYAmt&gt;<em>1243336859</em>', '    &lt;OfficerDirTrstKeyEmplInfoGrp&gt;', '    &lt;SupplementaryInformationGrp&gt;'];
    var res = $$('.res tbody tr', box), ctx = $$('.ctx>div', box), sheet = $('[data-sheet]', box), curEl = $('[data-cur]', box), saved = $('[data-saved]', box), ln = -1, ek = '';
    var EV = [[1.2, 's0', 'Intro requested', 'A. Reyes', '#0C6B5A'], [4.2, 'o3', 'JM', 'J. Marsh', '#7D6829'], [7.2, 's4', 'Check board link', 'D. Cole', '#4C6373']], PRE = { o0: 'AR', o1: 'DC', s1: 'Contacted', o2: 'JM', s2: 'Researching', s3: 'Watching', o4: 'DC' };
    function cell(k) { return $('[data-cell=' + k + ']', sheet); }
    function paint() {
      if (cur === 0) { var n = Math.floor(clamp(t / 4.4, 0, 1) * RAW.length); if (n !== ln) { ln = n; raw.innerHTML = RAW.slice(0, Math.max(1, n)).join('\n'); } }
      res.forEach(function (r, i) { r.classList.toggle('v', cur !== 1 || t > 0.3 + i * 0.36); }); ctx.forEach(function (r, i) { r.classList.toggle('v', cur !== 2 || t > 0.25 + i * 0.26); });
      if (cur === 3) { var k = EV.map(function (e) { return t > e[0] + 1.75 ? 3 : t > e[0] + 1 ? 2 : t > e[0] ? 1 : 0; }).join(''); if (k !== ek) { ek = k; EV.forEach(function (e, i) { var td = cell(e[1]); td.textContent = k[i] === '3' ? e[2] : ''; td.classList.toggle('ed-on', k[i] === '2'); td.style.setProperty('--cc', e[4]); if (k[i] === '1' && (i === EV.length - 1 || k[i + 1] === '0')) { var a = td.getBoundingClientRect(), b = sheet.getBoundingClientRect(); curEl.style.color = e[4]; $('span', curEl).textContent = e[3]; $('span', curEl).style.background = e[4]; $('span', curEl).style.color = '#fff'; curEl.style.opacity = 1; curEl.style.transform = 'translate(' + (a.left - b.left + a.width * .3) + 'px,' + (a.top - b.top + a.height * .5) + 'px)'; } }); saved.textContent = k.indexOf('2') >= 0 ? 'Saving' : 'Saved'; if (k === '333') curEl.style.opacity = 0; } }
    }
    function go(i, focus) { cur = i; t = 0; ln = -1; ek = ''; curEl.style.opacity = 0; curEl.style.transform = 'translate(40%,0)'; tabs.forEach(function (b, k) { b.setAttribute('aria-selected', String(k === i)); b.tabIndex = k === i ? 0 : -1; panes[k].classList.toggle('is-on', k === i); }); if (focus) tabs[i].focus(); if (RM) { t = 99; } paint(); }
    Object.keys(PRE).forEach(function (k) { cell(k).textContent = PRE[k]; });
    tabs.forEach(function (b, i) { b.addEventListener('click', function () { auto = false; go(i); }); b.addEventListener('keydown', function (e) { var d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); auto = false; go((i + d + 4) % 4, true); } }); });
    go(0); if (RM) return;
    loop(box, function (dt) { t += dt; paint(); tabs[cur].style.setProperty('--p', auto ? clamp(t / DUR[cur], 0, 1).toFixed(3) : 1); if (auto && t > DUR[cur]) go((cur + 1) % 4); });
  })();

  $$('.trace li').forEach(function (l, i) { l.style.setProperty('--i', i); });
})();
