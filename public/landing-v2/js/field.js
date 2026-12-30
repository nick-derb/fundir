/* Fundir field: the hero mark and the scroll story, drawn by one set of glyphs.

   The same particles carry every state, so nothing on screen is decoration:
     0  mark       the Fundir mark, made of glyphs (from the original field.js)
     1  sources    the glyphs become six separate documents
     2  record     the documents collapse into one table, a row per EIN
     3  network    the rows become the edges between board, rooms and funders
     4  shortlist  five funders keep their glyphs as score bars, the rest settles

   Position is a pure function of scroll, so the story scrubs both ways. Over the
   mark, a soft circle follows the pointer and deepens the glyphs beneath it;
   scrolling fills that circle with ink and opens it until it is the next
   section. No dependencies. */
(function () {
  'use strict';

  var INK = '#101917';
  var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  var lerp = function (a, b, t) { return a + (b - a) * t; };
  var win = function (u, a, b) { return clamp((u - a) / (b - a), 0, 1); };
  var smooth = function (t) { return t * t * (3 - 2 * t); };
  var inOut = function (t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
  var outCubic = function (t) { return 1 - Math.pow(1 - t, 3); };
  function rng(seed) { var s = seed; return function () { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }

  /* ── the mark, traced from fundir-mark.png (425 x 374) ─────────────────── */
  function markPath(g) {
    g.beginPath(); g.arc(239, 187, 186, 0, 6.2832); g.rect(0, 132, 70, 29); g.fill();
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000';
    g.beginPath(); g.moveTo(174, 76); g.lineTo(301, 76); g.lineTo(301, 57); g.lineTo(377, 100); g.lineTo(301, 144);
    g.lineTo(301, 125); g.lineTo(215, 125); g.lineTo(211, 143); g.lineTo(161, 143); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(0, 161); g.lineTo(301, 161); g.quadraticCurveTo(299, 206, 252, 210); g.lineTo(198, 210);
    g.lineTo(181, 296); g.lineTo(131, 296); g.lineTo(148, 210); g.lineTo(0, 210); g.closePath(); g.fill();
    g.globalCompositeOperation = 'source-over';
  }
  var MAPN = 220, MAP = null;
  function markMap() {
    if (MAP) return MAP;
    var c = document.createElement('canvas'); c.width = c.height = MAPN;
    var g = c.getContext('2d', { willReadFrequently: true }), k = MAPN / 440;
    g.setTransform(k, 0, 0, k, 7.5 * k, 33 * k);
    var gr = g.createLinearGradient(70, 40, 400, 340);
    gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.55, 'rgba(0,0,0,.78)'); gr.addColorStop(1, 'rgba(0,0,0,.46)');
    g.fillStyle = gr; markPath(g);
    var d = g.getImageData(0, 0, MAPN, MAPN).data; MAP = new Float32Array(MAPN * MAPN);
    for (var i = 0; i < MAP.length; i++) MAP[i] = d[i * 4 + 3] / 255;
    return MAP;
  }

  /* ── glyph sprites, drawn as strokes so they never wait for a font ─────── */
  var SET = [0, 1, 2, 0, 1, 3, 4, 5, 6, 1, 0, 3];
  var COLORS = ['58,110,88', '143,185,164', '222,238,229', '10,62,52']; /* paper, on ink, lit, under the pointer */
  function atlas(cell, dpr) {
    var s = Math.ceil(cell * dpr), c = document.createElement('canvas'); c.width = s * 7; c.height = s * COLORS.length;
    var g = c.getContext('2d');
    COLORS.forEach(function (col, r) {
      g.strokeStyle = g.fillStyle = 'rgb(' + col + ')'; g.lineWidth = Math.max(1, s * 0.12); g.lineCap = 'round'; g.lineJoin = 'round';
      for (var i = 0; i < 7; i++) {
        g.save(); g.translate(i * s + s / 2, r * s + s / 2); g.scale(s, s); g.lineWidth = Math.max(1 / s, 0.115); g.beginPath();
        if (i === 0) { g.moveTo(-.24, .26); g.lineTo(0, -.28); g.lineTo(.24, .26); g.stroke(); }
        if (i === 1) { g.moveTo(-.24, -.26); g.lineTo(0, .28); g.lineTo(.24, -.26); g.stroke(); }
        if (i === 2) { g.moveTo(-.16, -.34); g.lineTo(.2, .3); g.moveTo(.0, -.04); g.lineTo(-.22, .3); g.stroke(); }
        if (i === 3) { g.arc(0, 0, .1, 0, 6.3); g.fill(); }
        if (i === 4) { g.moveTo(-.24, -.11); g.lineTo(.24, -.11); g.moveTo(-.24, .11); g.lineTo(.24, .11); g.stroke(); }
        if (i === 5) { g.moveTo(-.22, 0); g.lineTo(.22, 0); g.stroke(); }
        if (i === 6) { g.arc(0, -.18, .085, 0, 6.3); g.fill(); g.beginPath(); g.arc(0, .18, .085, 0, 6.3); g.fill(); }
        g.restore();
      }
    });
    return { c: c, s: s };
  }

  var DOCS = [
    { type: 'xml', label: 'IRS 990 and 990-PF e-file', fmt: 'XML' },
    { type: 'table', label: 'Business Master File', fmt: 'CSV' },
    { type: 'cards', label: 'Grants.gov', fmt: 'Portal' },
    { type: 'cols', label: 'State portals', fmt: 'Portal' },
    { type: 'list', label: 'Board rosters', fmt: 'PDF' },
    { type: 'tree', label: 'Your shared drive', fmt: 'DOCX, XLSX' }
  ];

  /* Every person, room and funder below is a specimen. */
  var PATHS = [
    { a: [-1.15, -0.78, -0.5], pl: ['M. Hartigan', 'board chair'], rl: ['Calder Museum board', 'shared seat, 2019 to 2022'], fl: ['Aldergate Foundation', 'no open application'] },
    { a: [2.5, 2.2, 2.55], pl: ['A. Delgado', 'director, 2021 to 2024'], rl: ['Former employer', '2012 to 2018'], fl: ['Harbor Street Trust', 'invitation only'] },
    { a: [0.5, 0.75, 0.42], pl: ['J. Lindqvist', 'treasurer'], rl: ['Lakefront Civic Club', 'member since 2020'], fl: ['Calloway Family Fund', 'invitation only'] }
  ];

  function Field(canvas, opts) {
    this.c = canvas; this.x = canvas.getContext('2d'); this.o = opts || {};
    this.solo = this.o.solo || 0; this.reduce = !!this.o.reduce; this.u = 0; this.t = 0;
    this.lens = { x: 0, y: 0, on: false, px: 0, py: 0, a: 0 };
  }
  var P = Field.prototype;

  P.build = function () {
    var w = this.c.clientWidth, h = this.c.clientHeight; if (!w || !h) return false;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = w; this.h = h; this.dpr = dpr; this.c.width = Math.round(w * dpr); this.c.height = Math.round(h * dpr);
    var small = this.small = w < 900, solo = this.solo, R = rng(77);

    /* where the story visual lives */
    var inner = Math.min(w - (small ? 40 : 80), 1480), x0 = (w - inner) / 2;
    if (solo) this.r = { x: 4, y: 12, w: w - 8, h: h - 24 };
    else if (small) this.r = { x: x0, y: Math.max(84, h * 0.115), w: inner, h: h - Math.max(84, h * 0.115) - (this.o.reserve ? this.o.reserve() : h * 0.41) };
    else this.r = { x: x0 + inner * 0.385, y: h * 0.15, w: inner * 0.615, h: h * 0.73 };
    var r = this.r;

    /* 0 mark */
    var L = this.L = Math.min(w * (small ? 0.8 : 0.56), h * (small ? (w > 600 ? 0.46 : 0.38) : 0.56)), step = this.step = L / (w > 600 ? 58 : 44);
    this.mx = w * (small ? 0.5 : 0.52); this.my = h * (small ? (w > 600 ? 0.4 : 0.355) : 0.485);
    var map = markMap(), cells = [], ox = this.mx - L / 2, oy = this.my - L / 2;
    for (var gy = step / 2; gy < L; gy += step) for (var gx = step / 2; gx < L; gx += step) {
      var m = map[((gy / L * MAPN) | 0) * MAPN + ((gx / L * MAPN) | 0)]; if (m < 0.09) continue;
      cells.push({ x: ox + gx, y: oy + gy, m: m, a: Math.atan2(gy - L / 2, gx - L / 2) });
    }
    cells.sort(function (a, b) { return a.a - b.a; });
    var N = this.N = cells.length, i, k;
    var X = this.X = [], Y = this.Y = [], A = this.A = [], C = this.C = [];
    for (k = 0; k < 5; k++) { X.push(new Float32Array(N)); Y.push(new Float32Array(N)); A.push(new Float32Array(N)); C.push(new Uint8Array(N)); }
    this.hsh = new Float32Array(N); this.dl = new Float32Array(N); this.doc = new Int8Array(N); this.sx = new Float32Array(N); this.sy = new Float32Array(N); this.curl = new Float32Array(N);
    for (i = 0; i < N; i++) {
      var c = cells[i]; X[0][i] = c.x; Y[0][i] = c.y; A[0][i] = 0.2 + c.m * 0.56; C[0][i] = 0;
      this.hsh[i] = R(); this.dl[i] = R(); this.curl[i] = (R() - 0.5) * 0.5;
      var sa = c.a + (R() - 0.5) * 0.9, sr = L * (0.62 + R() * 0.75); this.sx[i] = this.mx + Math.cos(sa) * sr * 1.25; this.sy[i] = this.my + Math.sin(sa) * sr * 0.8;
    }

    /* 1 sources: six documents that do not line up */
    var cols = small && !solo ? 3 : (r.w < 520 ? 2 : 3), rows = 6 / cols, cw = r.w / cols, ch = r.h / rows;
    var jit = [[-.03, .05, -1.6], [.03, -.05, 1.2], [.01, .07, -.8], [-.02, -.02, 1.5], [.0, .06, -1.1], [.02, -.04, 1.9]];
    var fine = this.fine = small ? clamp(cw * 0.89 / 21, 5, 9) : 7;
    var docs = this.docs = DOCS.map(function (d, n) {
      var dw = cw * (small ? 0.89 : 0.86), dh = Math.min(ch * (small ? 0.74 : 0.74), dw * 0.96), cxn = r.x + cw * (n % cols + 0.5), cyn = r.y + ch * (((n / cols) | 0) + 0.5);
      return { d: d, w: dw, h: dh, cx: cxn + jit[n][0] * cw, cy: cyn + jit[n][1] * ch, rot: jit[n][2] * Math.PI / 180, ph: n * 1.7, ang: 0, slots: docSlots(d.type, dw, dh, fine, R) };
    });
    var ordered = docs.slice(); ordered.forEach(function (d) { d.ang = Math.atan2(d.cy - (r.y + r.h / 2), d.cx - (r.x + r.w / 2)); }); ordered.sort(function (a, b) { return a.ang - b.ang; });
    var tot = 0; docs.forEach(function (d) { tot += d.slots.length; });
    var at = 0;
    ordered.forEach(function (d, oi) {
      var n = oi === 5 ? N - at : Math.round(N * d.slots.length / tot), S = d.slots, cs = Math.cos(d.rot), sn = Math.sin(d.rot), di = docs.indexOf(d);
      for (var j = 0; j < n && at < N; j++, at++) {
        var s = S[(j * S.length / n) | 0], px = s[0] - d.w / 2, py = s[1] - d.h / 2, dup = n > S.length && j > 0 && ((j * S.length / n) | 0) === (((j - 1) * S.length / n) | 0);
        X[1][at] = d.cx + px * cs - py * sn; Y[1][at] = d.cy + px * sn + py * cs; A[1][at] = dup ? 0 : s[2]; C[1][at] = s[3] || 1; this.doc[at] = di;
      }
    }, this);

    /* 2 record: one table, a row per EIN. Four rows are read out in type. */
    var RN = this.rowN = small ? 9 : 12, pitch = this.pitch = r.h / (RN + 0.6), real = this.real = small ? [1, 3, 5, 7] : [2, 4, 7, 9], cell = fine * 1.085, slots = [];
    var colsX = [[0, .36], [.47, .6], [.69, .75], [.86, 1]];
    for (var q = 0; q < RN; q++) {
      var isR = real.indexOf(q) >= 0, yq = r.y + pitch * (q + 1.1);
      colsX.forEach(function (cx, ci) {
        var a = r.x + cx[0] * r.w, b = r.x + cx[1] * r.w, len = ci === 0 ? 0.5 + R() * 0.5 : ci === 3 ? 0.55 + R() * 0.45 : 1;
        if (ci === 3) a = b - (b - a) * len; else b = a + (b - a) * len;
        for (var xx = a; xx < b; xx += cell) slots.push([xx, yq, isR ? 0 : 0.4 + R() * 0.24, 1]);
      });
    }
    this.fill(2, slots, function (x, y) { return y * 4 + x * 0.12; }, 1);

    /* 3 network */
    this.net = buildNet(r, small, R);
    var ncx = this.net.cx, ncy = this.net.cy; this.fill(3, this.net.dots, function (x, y) { return Math.atan2(y - ncy, x - ncx); }, 2);

    /* order of arrival: document by document, then row by row, then outward from
       your organization, then line by line */
    var D = this.D = []; for (k = 0; k < 5; k++) D.push(new Float32Array(N));
    var far = Math.max(r.w, r.h) / 2, dn = [0, 2, 4, 1, 3, 5];
    for (i = 0; i < N; i++) {
      var h1 = this.dl[i];
      D[1][i] = dn[this.doc[i]] / 5 * 0.62 + h1 * 0.38;
      D[2][i] = clamp((Y[2][i] - r.y) / r.h, 0, 1) * 0.74 + clamp((X[2][i] - r.x) / r.w, 0, 1) * 0.14 + h1 * 0.12;
      D[3][i] = clamp(Math.hypot(X[3][i] - ncx, Y[3][i] - ncy) / far, 0, 1) * 0.8 + h1 * 0.2;
    }
    this.at = atlas(step * 1.02, dpr); this.at2 = atlas(small ? fine * 1.1 : 7.4, dpr);
    /* 4 short list: filled in by setBars once the list is laid out */
    this.small = small; this.setBars(this.bars || []);
    if (!this.lens.x) { this.lens.x = this.mx; this.lens.y = this.my; }
    return true;
  };

  /* Give state k its targets. Particles and slots are ordered the same way, so
     neighbours travel together instead of crossing the screen at random. */
  P.fill = function (k, slots, order, from) {
    var N = this.N, X = this.X, Y = this.Y, ix = [], j, R = rng(41 + k), A = this.A[k];
    for (j = 0; j < N; j++) ix.push([order(X[from][j], Y[from][j]), j]); ix.sort(function (a, b) { return a[0] - b[0]; });
    var S = slots.map(function (s) { return [order(s[0], s[1]) + R() * 0.02, s]; }).sort(function (a, b) { return a[0] - b[0]; }), n = S.length, prev = -1;
    for (j = 0; j < N; j++) { var q = Math.floor(j * n / N), s = S[q][1], i = ix[j][1]; X[k][i] = s[0]; Y[k][i] = s[1]; A[i] = q === prev ? 0 : s[2]; this.C[k][i] = s[3] || 1; prev = q; }
  };

  function docSlots(type, w, h, cell, R) {
    var out = [], lp = cell * 1.62, pad = cell * 1.6, W = w - pad * 2, top = pad + cell * 1.2, nl = Math.floor((h - top - pad * 0.6) / lp), l, x, y;
    function run(x0, x1, y, a, c) { for (var xx = x0; xx <= x1; xx += cell) out.push([xx, y, Math.min(1, a * 1.5 + R() * 0.22), c || 1]); }
    for (l = 0; l < nl; l++) {
      y = top + l * lp;
      if (type === 'xml') { var ind = [0, 1, 2, 3, 3, 2, 3, 3, 4, 3, 2, 1][l % 12] * cell * 2; run(pad + ind, pad + ind + (W - ind) * (0.35 + R() * 0.6), y, 0.34); }
      if (type === 'table') { [0, .3, .52, .74].forEach(function (c0, n) { run(pad + c0 * W, pad + (c0 + [.22, .14, .14, .24][n]) * W, y, l === 0 ? 0.62 : 0.32); }); }
      if (type === 'cards') { var m = l % 4; if (m === 3) continue; run(pad, pad + W * (m === 0 ? 0.62 : m === 1 ? 0.94 : 0.4 + R() * 0.4), y, m === 0 ? 0.6 : 0.28); }
      if (type === 'cols') { run(pad, pad + W * (0.22 + R() * 0.2), y, 0.3); run(pad + W * 0.54, pad + W * (0.74 + R() * 0.24), y, 0.38); }
      if (type === 'list') { if (l % 2) continue; run(pad, pad, y, 0.7, 2); run(pad + cell * 2.4, pad + W * (0.34 + R() * 0.2), y, 0.46); run(pad + W * 0.66, pad + W * (0.8 + R() * 0.16), y, 0.24); }
      if (type === 'tree') { var dep = [0, 1, 2, 2, 1, 2, 0, 1, 1, 2, 2, 1][l % 12]; run(pad + dep * cell * 2.4, pad + dep * cell * 2.4, y, 0.62, 2); run(pad + dep * cell * 2.4 + cell * 2, pad + dep * cell * 2.4 + W * (0.26 + R() * 0.3), y, 0.36); }
    }
    return out;
  }

  function quad(a, c, b, t) { var m = 1 - t; return [m * m * a[0] + 2 * m * t * c[0] + t * t * b[0], m * m * a[1] + 2 * m * t * c[1] + t * t * b[1]]; }

  function buildNet(r, small, R) {
    var cx = r.x + r.w / 2, cy = r.y + r.h / 2, ry = r.h * 0.47, rx = Math.min(r.w * 0.46, ry * 1.42), net = { cx: cx, cy: cy, people: [], rooms: [], funders: [], edges: [], dots: [], rings: [[.27, rx, ry], [.61, rx, ry], [1, rx, ry]] };
    function ring(n, f, off, j) { var o = []; for (var i = 0; i < n; i++) { var a = off + i / n * 6.2832 + (R() - 0.5) * j, k = f * (1 + (R() - 0.5) * 0.06); o.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]); } return o; }
    net.people = ring(9, 0.27, -1.75, 0.12); net.rooms = ring(small ? 11 : 15, 0.61, -1.45, 0.14); net.funders = ring(small ? 24 : 42, 1, -1.42, 0.06);
    var F = net.funders.length;
    function near(p, list, n, skip) { return list.map(function (q, i) { return [Math.hypot(q[0] - p[0], q[1] - p[1]), i]; }).sort(function (a, b) { return a[0] - b[0]; }).slice(skip || 0, (skip || 0) + n).map(function (x) { return x[1]; }); }
    function edge(a, b, lv, key) { var mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, c = [lerp(mx, cx, 0.16) + (b[1] - a[1]) * 0.09, lerp(my, cy, 0.16) - (b[0] - a[0]) * 0.09]; net.edges.push({ a: a, b: b, c: c, lv: lv, key: key, len: Math.hypot(b[0] - a[0], b[1] - a[1]) }); }
    net.people.forEach(function (p, i) { edge([cx, cy], p, 0, 'o' + i); });
    var have = {};
    function add(a, b, lv, key) { if (have[key]) return; have[key] = 1; edge(a, b, lv, key); }
    var P2 = PATHS.map(function (q) { var g = function (list, ang) { var b = 0, bd = 9; list.forEach(function (z, i) { var d = Math.abs(Math.atan2(Math.sin(Math.atan2((z[1] - cy) / ry, (z[0] - cx) / rx) - ang), Math.cos(Math.atan2((z[1] - cy) / ry, (z[0] - cx) / rx) - ang))); if (d < bd) { bd = d; b = i; } }); return b; }; return { down: q.a[0] > 0, p: g(net.people, q.a[0]), r: g(net.rooms, q.a[1]), f: g(net.funders, q.a[2]), pl: q.pl, rl: q.rl, fl: q.fl }; });
    net.paths = P2;
    P2.forEach(function (q) { add(net.people[q.p], net.rooms[q.r], 1, 'p' + q.p + 'r' + q.r); var f = q.f % F; add(net.rooms[q.r], net.funders[f], 2, 'r' + q.r + 'f' + f); });
    net.people.forEach(function (p, i) { near(p, net.rooms, small ? 2 : 3).forEach(function (j) { add(p, net.rooms[j], 1, 'p' + i + 'r' + j); }); });
    net.rooms.forEach(function (p, i) { near(p, net.funders, small ? 3 : 4).forEach(function (j) { add(p, net.funders[j], 2, 'r' + i + 'f' + j); }); });
    net.byKey = {}; net.edges.forEach(function (e) { net.byKey[e.key] = e; });
    var gap = small ? 7 : 9;
    net.edges.forEach(function (e) { var n = Math.max(2, Math.floor(e.len / gap)); for (var i = 1; i < n; i++) { var p = quad(e.a, e.c, e.b, i / n); net.dots.push([p[0], p[1], e.lv === 0 ? 0.8 : e.lv === 1 ? 0.6 : 0.46]); } });
    net.rings.forEach(function (q, n) { var m = Math.floor(6.2832 * (q[1] + q[2]) / 2 * q[0] / (gap * 1.5)); for (var i = 0; i < m; i++) { var a = i / m * 6.2832; net.dots.push([cx + Math.cos(a) * q[1] * q[0], cy + Math.sin(a) * q[2] * q[0], 0.2]); } });
    return net;
  }

  /* bars: [{x,y,w,h,score}] in canvas coordinates */
  P.setBars = function (bars) {
    this.bars = bars; if (!this.X) return;
    var N = this.N, X = this.X[4], Y = this.Y[4], A = this.A[4], C = this.C[4], R = rng(311), cell = this.small ? 5.6 : 7.4, slots = [], i;
    bars.forEach(function (b, bi) {
      var nx = Math.floor(b.w / cell), ny = Math.max(1, Math.round(b.h / cell)), on = Math.round(nx * b.score / 100);
      for (var yy = 0; yy < ny; yy++) for (var xx = 0; xx < nx; xx++) slots.push([b.x + (xx + 0.5) * cell, b.y + (yy + 0.5) * cell, xx < on ? (bi === 0 ? 1 : 0.86) : 0.12, xx < on && bi === 0 ? 2 : 1]);
    });
    var w = this.w, h = this.h, solo = this.solo;
    /* bars are fed from all over the network; everything else drops where it stands */
    var pk = []; for (i = 0; i < N; i++) pk.push(i); for (i = N - 1; i > 0; i--) { var j = (R() * (i + 1)) | 0, tm = pk[i]; pk[i] = pk[j]; pk[j] = tm; }
    for (var pi = 0; pi < N; pi++) {
      i = pk[pi]; if (pi < slots.length) { var s = slots[pi]; if (this.D) this.D[4][i] = 0.1 + clamp((s[1] - bars[0].y) / this.h, 0, 1) * 0.9 + R() * 0.12; X[i] = s[0]; Y[i] = s[1]; A[i] = s[2]; C[i] = s[3]; }
      else { if (this.D) this.D[4][i] = R() * 0.45; var xs = clamp(this.X[3][i] + (R() - 0.5) * w * 0.34, 4, w - 4), d = Math.pow(R(), 1.7) * h * (solo ? 0.07 : 0.12); X[i] = xs; Y[i] = h - 4 - d - Math.sin(xs * 0.008 + 1) * 10 * (solo ? 0 : 1); A[i] = 0.16 + R() * 0.34; C[i] = 1; }
    }
  };

  /* timeline, in screens of scroll */
  var T = { iris: [0.05, 0.9], m1: [0.5, 1.16], m2: [1.72, 2.18], m3: [2.66, 3.12], m4: [3.62, 4.06] };
  Field.T = T;

  P.draw = function (u, dt) {
    var g = this.x, w = this.w, h = this.h, self = this; if (!w) return;
    this.t += dt; var t = this.t, solo = this.solo, N = this.N, i;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); g.clearRect(0, 0, w, h);

    var intro = solo || this.reduce ? 1 : clamp(t / 1.9, 0, 1);
    var ir = solo ? 1 : win(u, T.iris[0], T.iris[1]), inked = ir >= 1;
    var ln = this.lens, lr = this.L * (this.small ? 0.2 : 0.21), cx, cy, R = 0, ink = 1;

    if (!solo) {
      /* the circle follows the pointer over the mark, and is absent otherwise */
      var near = ln.on && u < 0.12, k = 1 - Math.exp(-dt * (near ? 8 : 2.5));
      if (near && ln.a < 0.02 && ir === 0) { ln.x = ln.px; ln.y = ln.py; }
      if (ir === 0) { ln.x += ((near ? ln.px : ln.a > 0.02 ? ln.x : this.mx) - ln.x) * k; ln.y += ((near ? ln.py : ln.a > 0.02 ? ln.y : this.my) - ln.y) * k; }
      ln.a += ((near ? 1 : 0) - ln.a) * (1 - Math.exp(-dt * (near ? 6 : 4)));
      var e = smooth(win(ir, 0, 0.75)); cx = lerp(ln.x, w / 2, e); cy = lerp(ln.y, h / 2, e);
      var far = Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy)) + 4;
      R = ir > 0 ? lr * (1 - Math.exp(-ir * 13)) + (far - lr) * Math.pow(ir, 2) : 0; ink = R > 0.5 ? 1 : 0;
    }

    /* the mark on paper */
    if (!inked) this.glyphs(0, 0, intro, t, 1, null, ir < 0.3 && ln.a > 0.01 ? [ln.x, ln.y, lr, ln.a] : null);

    /* scrolling fills the circle with ink, and it opens into the room */
    if (inked) { g.fillStyle = this.bg || (this.bg = bg(g, w, h)); if (!solo) { g.fillRect(0, 0, w, h); g.fillStyle = this.gr || (this.gr = grain(g)); g.fillRect(0, 0, w, h); } }
    else if (ink > 0) { g.fillStyle = INK; g.beginPath(); g.arc(cx, cy, R, 0, 6.2832); g.fill(); }

    if (solo || ink > 0) {
      var m1 = win(u, T.m1[0], T.m1[1]), m2 = win(u, T.m2[0], T.m2[1]), m3 = win(u, T.m3[0], T.m3[1]), m4 = win(u, T.m4[0], T.m4[1]);
      var st = m4 > 0 ? 3 : m3 > 0 ? 2 : m2 > 0 ? 1 : 0, mm = m4 > 0 ? m4 : m3 > 0 ? m3 : m2 > 0 ? m2 : m1;
      if (solo) { st = solo - 1; mm = 1; }
      if (st === 0 || (st === 1 && mm < 0.6)) this.docFrames(st === 0 ? win(m1, 0.62, 1) : 1 - win(mm, 0, 0.4), t);
      if ((st === 2 && mm > 0.45) || st === 3) this.network(st === 2 ? win(mm, 0.45, 1) : 1 - win(mm, 0, 0.35), t, st === 2 && mm >= 1, dt);
      this.glyphs(st, st + 1, mm, t, 1, inked ? null : [cx, cy, Math.max(0, R - 3)], null);
    }
  };

  function grain(g) { var c = document.createElement('canvas'), R = rng(5); c.width = c.height = 160; var q = c.getContext('2d'), d = q.createImageData(160, 160); for (var i = 0; i < d.data.length; i += 4) { d.data[i] = d.data[i + 1] = d.data[i + 2] = R() > 0.5 ? 255 : 0; d.data[i + 3] = R() * 9; } q.putImageData(d, 0, 0); return g.createPattern(c, 'repeat'); }
  function bg(g, w, h) { var q = g.createRadialGradient(w * 0.62, h * 0.46, 0, w * 0.62, h * 0.46, Math.max(w, h) * 0.72); q.addColorStop(0, '#16231F'); q.addColorStop(0.55, '#111B18'); q.addColorStop(1, '#101917'); return q; }

  P.drift = function (n, t) { var d = this.docs[n]; return this.reduce || this.solo ? [0, 0] : [Math.sin(t * 0.31 + d.ph) * 7, Math.cos(t * 0.27 + d.ph * 1.6) * 8]; };

  P.glyphs = function (from, to, mm, t, alpha, clip, spot) {
    var g = this.x, N = this.N, X0 = this.X[from], Y0 = this.Y[from], A0 = this.A[from], C0 = this.C[from], X1 = this.X[to], Y1 = this.Y[to], A1 = this.A[to], C1 = this.C[to];
    var mark = from === 0 && to === 0, at0 = this.at, at1 = this.at2, i, tt = this.reduce ? 0.8 : t, dr = null, k, DD = this.D ? this.D[to] : null;
    if (from === 1 || to === 1) { dr = []; for (k = 0; k < 6; k++) dr.push(this.drift(k, t)); }
    for (i = 0; i < N; i++) {
      var x, y, a, c, h = this.hsh[i], e;
      if (mark) {
        x = X0[i]; y = Y0[i]; a = A0[i]; c = 0;
        if (mm < 1) { e = outCubic(clamp((mm - this.dl[i] * 0.42) / 0.58, 0, 1)); x = lerp(this.sx[i], x, e); y = lerp(this.sy[i], y, e); a *= e; }
      } else {
        e = mm >= 1 ? 1 : inOut(clamp((mm - DD[i] * 0.5) / 0.5, 0, 1));
        var xa = X0[i], ya = Y0[i], xb = X1[i], yb = Y1[i];
        if (dr) { var d = dr[this.doc[i]]; if (from === 1) { xa += d[0]; ya += d[1]; } if (to === 1) { xb += d[0]; yb += d[1]; } }
        var dx = xb - xa, dy = yb - ya, arc = e > 0 && e < 1 ? Math.sin(e * Math.PI) : 0;
        x = xa + dx * e - dy * arc * this.curl[i] * 0.55; y = ya + dy * e + dx * arc * this.curl[i] * 0.55;
        a = lerp(from === 0 ? A0[i] * 1.3 : A0[i], A1[i], e) + arc * 0.34; c = e < 0.5 ? (from === 0 ? 1 : C0[i]) : C1[i];
      }
      if (clip) { var qx = x - clip[0], qy = y - clip[1]; if (qx * qx + qy * qy > clip[2] * clip[2]) continue; }
      var n = (Math.sin(x * 0.022 + tt * 0.95) + Math.sin(y * 0.0185 - tt * 0.74) + Math.sin((x + y) * 0.0147 + tt * 1.22)) / 3;
      if (mark && A0[i] < 0.42) a *= 0.72 + 0.28 * n;
      a *= alpha; if (a < 0.012) continue;
      var gi = SET[(((n * 0.5 + 0.5) * 0.7 + h * 0.3) * 11.99) | 0], use = mark || (from === 0 && e < 0.5) ? at0 : at1, s = use.s, ds = s / this.dpr;
      if (to === 3 && e > 0.6) gi = 3; if (from === 3 && e < 0.3) gi = 3;
      g.globalAlpha = a > 1 ? 1 : a; g.drawImage(use.c, gi * s, c * s, s, s, x - ds / 2, y - ds / 2, ds, ds);
      if (spot) { var sx = x - spot[0], sy = y - spot[1], q = Math.sqrt(sx * sx + sy * sy) / spot[2]; if (q < 1) { q = 1 - win(q, 0.55, 1); g.globalAlpha = q * q * (3 - 2 * q) * spot[3] * 0.85; g.drawImage(use.c, gi * s, 3 * s, s, s, x - ds / 2, y - ds / 2, ds, ds); } }
    }
    g.globalAlpha = 1;
  };

  P.docFrames = function (a, t) {
    if (a <= 0) return; var g = this.x, self = this, small = this.small;
    this.docs.forEach(function (d, n) {
      var q = self.drift(n, t); g.save(); g.translate(d.cx + q[0], d.cy + q[1]); g.rotate(d.rot);
      g.strokeStyle = 'rgba(143,185,164,' + (0.26 * a) + ')'; g.lineWidth = 1; g.strokeRect(-d.w / 2, -d.h / 2, d.w, d.h);
      g.textBaseline = 'alphabetic'; g.font = '500 ' + (small ? 10.5 : 12.5) + 'px Inter,system-ui,sans-serif'; g.fillStyle = 'rgba(230,235,232,' + (0.95 * a) + ')';
      var lab = d.d.label; if (small && g.measureText(lab).width > d.w) lab = { xml: 'IRS 990s', table: 'IRS master file', list: 'Board rosters', tree: 'Shared drive' }[d.d.type] || lab;
      g.fillText(lab, -d.w / 2, -d.h / 2 - (small ? 7 : 10));
      if (!small) { g.font = '500 10.5px "JetBrains Mono",ui-monospace,monospace'; g.fillStyle = 'rgba(157,176,166,' + a + ')'; g.textAlign = 'right'; if (g.measureText(d.d.fmt).width + 150 < d.w || d.d.label.length < 20) g.fillText(d.d.fmt, d.w / 2, -d.h / 2 - 10); g.textAlign = 'left'; }
      g.restore();
    });
  };

  P.network = function (a, t, live, dt) {
    if (a <= 0) return; var g = this.x, net = this.net, small = this.small, self = this;
    g.lineWidth = 1;
    net.edges.forEach(function (e) { var ea = clamp(a * 2.2 - e.lv * 0.6, 0, 1); if (!ea) return; g.strokeStyle = 'rgba(143,185,164,' + ((e.lv === 2 ? 0.17 : 0.28) * ea) + ')'; g.beginPath(); g.moveTo(e.a[0], e.a[1]); g.quadraticCurveTo(e.c[0], e.c[1], e.b[0], e.b[1]); g.stroke(); });
    function node(p, r, fill) { g.beginPath(); g.arc(p[0], p[1], r, 0, 6.3); g.fillStyle = fill; g.fill(); }
    net.people.forEach(function (p) { node(p, small ? 2.6 : 3.6, 'rgba(190,216,202,' + a + ')'); });
    net.rooms.forEach(function (p) { g.fillStyle = 'rgba(143,185,164,' + (0.85 * a) + ')'; var s = small ? 4 : 5.5; g.fillRect(p[0] - s / 2, p[1] - s / 2, s, s); });
    net.funders.forEach(function (p) { g.strokeStyle = 'rgba(143,185,164,' + (0.75 * a) + ')'; g.beginPath(); g.arc(p[0], p[1], small ? 2.6 : 3.6, 0, 6.3); g.fillStyle = INK; g.fill(); g.stroke(); });

    /* the arrow leaves the mark and finds a way through */
    var still = this.reduce || this.solo;
    if (live || still) this.pt = (this.pt || 0) + dt; else if (a < 0.6) this.pt = 0;
    var cyc = 5.2, pt = still ? 3.4 : (this.pt || 0), q = net.paths[Math.floor(pt / cyc) % net.paths.length], tt = pt % cyc;
    var F = net.funders.length, E = [net.byKey['o' + q.p], net.byKey['p' + q.p + 'r' + q.r], net.byKey['r' + q.r + 'f' + (q.f % F)]];
    var out = a * (1 - win(tt, cyc - 0.5, cyc)); if (still) out = a;
    var o = [net.cx, net.cy], pts = [o, E[0].b, E[1].b, E[2].b], hop = 0.62, head = null;
    if (live || still) for (var i = 0; i < 3; i++) {
      var k = inOut(win(tt, 0.25 + i * hop, 0.25 + (i + 1) * hop)); if (k <= 0) break;
      var e = E[i]; g.strokeStyle = 'rgba(240,247,243,' + out + ')'; g.lineWidth = small ? 1.4 : 1.8; g.beginPath(); g.moveTo(e.a[0], e.a[1]);
      for (var s = 1; s <= 24 * k; s++) { var z = quad(e.a, e.c, e.b, s / 24); g.lineTo(z[0], z[1]); } var zz = quad(e.a, e.c, e.b, k); g.lineTo(zz[0], zz[1]); g.stroke();
      if (k < 1 || i === 2) { var bk = quad(e.a, e.c, e.b, Math.max(0, k - 0.06)); head = [zz[0], zz[1], Math.atan2(zz[1] - bk[1], zz[0] - bk[0]), k]; }
    }
    node(o, small ? 15 : 21, 'rgba(101,154,128,' + a + ')'); this.miniMark(o[0], o[1], small ? 15 : 21, a);
    if (live || still) {
      for (var n = 1; n < 4; n++) { var on = win(tt, 0.25 + n * hop - 0.08, 0.25 + n * hop + 0.2) * out; if (on <= 0) continue; node(pts[n], (small ? 4 : 5.5), 'rgba(240,247,243,' + on + ')'); g.strokeStyle = 'rgba(158,214,186,' + (0.7 * on) + ')'; g.lineWidth = 1; g.beginPath(); g.arc(pts[n][0], pts[n][1], (small ? 8 : 11) + (1 - on) * 10, 0, 6.3); g.stroke(); this.label(pts[n], [q.pl, q.rl, q.fl][n - 1], on, n === 3, false, small && n === 2); }
      if (head && head[3] < 1) { g.save(); g.translate(head[0], head[1]); g.rotate(head[2]); g.fillStyle = 'rgba(240,247,243,' + out + ')'; g.beginPath(); g.moveTo(9, 0); g.lineTo(-5, 8); g.lineTo(-5, -8); g.closePath(); g.fill(); g.restore(); }
    }
    if (!small || still) this.label(o, ['Your organization', ''], a, false, q.down ? -1 : 1);
  };

  P.miniMark = function (x, y, r, a) {
    var g = this.x, k = r / 186; g.save(); g.beginPath(); g.arc(x, y, r, 0, 6.3); g.clip(); g.translate(x - 239 * k, y - 187 * k); g.scale(k, k); g.fillStyle = 'rgba(247,248,247,' + a + ')';
    g.beginPath(); g.moveTo(174, 76); g.lineTo(301, 76); g.lineTo(301, 57); g.lineTo(377, 100); g.lineTo(301, 144); g.lineTo(301, 125); g.lineTo(215, 125); g.lineTo(211, 143); g.lineTo(161, 143); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(0, 161); g.lineTo(301, 161); g.quadraticCurveTo(299, 206, 252, 210); g.lineTo(198, 210); g.lineTo(181, 296); g.lineTo(131, 296); g.lineTo(148, 210); g.lineTo(0, 210); g.closePath(); g.fill(); g.restore();
  };

  P.label = function (p, l, a, strong, below, flip) {
    var g = this.x, small = this.small, f1 = '500 ' + (small ? 11.5 : 13) + 'px Inter,system-ui,sans-serif', f2 = '400 ' + (small ? 10.5 : 11.5) + 'px Inter,system-ui,sans-serif';
    g.font = f1; var w1 = g.measureText(l[0]).width; g.font = f2; var w2 = l[1] ? g.measureText(l[1]).width : 0, W = Math.max(w1, w2) + 16, H = l[1] ? (small ? 32 : 37) : 24;
    var right = (p[0] <= this.net.cx + 4) !== !!flip, x = right ? p[0] - W - 16 : p[0] + 16, y = p[1] - H / 2; if (below) { x = p[0] - W / 2; y = below < 0 ? p[1] - (small ? 19 : 26) - H : p[1] + (small ? 19 : 26); }
    if (!below && (x < 4 || x + W > this.w - 4)) { x = clamp(p[0] - W / 2, this.solo ? 2 : 6, this.w - W - 6); y = p[1] + (p[1] < this.net.cy ? -H - 15 : 15); }
    g.fillStyle = 'rgba(16,25,23,' + (0.86 * a) + ')'; g.fillRect(x, y, W, H); if (strong) { g.fillStyle = 'rgba(158,214,186,' + a + ')'; g.fillRect(right ? x + W - 2 : x, y, 2, H); }
    g.textBaseline = 'alphabetic'; g.textAlign = right && !below ? 'right' : 'left'; var tx = right && !below ? x + W - 8 : x + 8;
    g.font = f1; g.fillStyle = 'rgba(240,247,243,' + a + ')'; g.fillText(l[0], tx, y + (l[1] ? (small ? 14 : 16) : 16));
    if (l[1]) { g.font = f2; g.fillStyle = 'rgba(166,188,176,' + a + ')'; g.fillText(l[1], tx, y + (small ? 27 : 31)); } g.textAlign = 'left';
  };

  window.FundirField = { Field: Field, T: T, markMap: markMap, MAPN: MAPN, atlas: atlas, SET: SET, rng: rng };
})();
