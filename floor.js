// ================= 格局（第一階段）=================
// 在方格紙上點出房子外框 → 指定大門 → 對準量到的座向 → 算中心點、切八方位、判斷缺角凸出。
// 座標單位：公尺，x 往右、y 往下（就是畫面上的方向）。只存座標，不存圖片。
'use strict';
(function () {
  const PKEY = 'luopan.plans';
  const SNAP = 0.5;          // 每格 0.5 公尺
  const RES = 0.1;           // 分析時切成 10 公分小格來算
  const GUA_FAMILY = ['中男（次子）', '少男（么兒）', '長男', '長女', '中女（次女）', '母親・女主人', '少女（么女）', '父親・男主人'];
  const DIR8 = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];

  // ---------- 存取 ----------
  function loadPlans() { try { const a = JSON.parse(localStorage.getItem(PKEY)); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function savePlans(a) { try { localStorage.setItem(PKEY, JSON.stringify(a)); return true; } catch (e) { return false; } }
  let plans = loadPlans();
  let curId = plans[0] ? plans[0].id : null;
  const cur = () => plans.find(p => p.id === curId) || null;
  function newPlan(name) {
    const p = { id: 'p' + Date.now().toString(36), name, main: [], mainDone: false, balc: [], door: null, facing: null, inclBalc: true, t: Date.now() };
    plans.unshift(p); curId = p.id; persist(); return p;
  }
  function persist() {
    const p = cur(); if (p) p.t = Date.now();
    if (!savePlans(plans)) toast('格局沒有存進手機，可能是儲存空間不足', 4000);
  }

  // 匯入檢查：每個欄位都驗證過才收
  const okPt = q => Array.isArray(q) && q.length === 2 && q.every(v => Number.isFinite(v) && Math.abs(v) < 500);
  function cleanPlan(r) {
    if (!r || typeof r !== 'object' || typeof r.id !== 'string' || typeof r.name !== 'string') return null;
    if (!Array.isArray(r.main) || !r.main.every(okPt) || r.main.length > 200) return null;
    const balc = Array.isArray(r.balc) ? r.balc.filter(b => Array.isArray(b) && b.length >= 3 && b.length <= 100 && b.every(okPt)) : [];
    let door = null;
    if (r.door && Number.isInteger(r.door.e) && r.door.e >= 0 && r.door.e < r.main.length && Number.isFinite(r.door.t)) door = { e: r.door.e, t: Math.min(1, Math.max(0, r.door.t)) };
    let facing = null;
    if (r.facing && Number.isFinite(r.facing.deg) && (r.facing.north === '磁北' || r.facing.north === '正北'))
      facing = { deg: norm(r.facing.deg), north: r.facing.north, src: String(r.facing.src || '').slice(0, 40) };
    return { id: r.id.slice(0, 30), name: r.name.slice(0, 30), main: r.main, mainDone: !!r.mainDone && r.main.length >= 3, balc, door, facing, inclBalc: r.inclBalc !== false, t: +r.t || Date.now() };
  }
  window.floorPlansForBackup = () => plans;
  window.floorImport = list => {
    let added = 0, bad = 0;
    const ids = new Set(plans.map(p => p.id));
    (list || []).forEach(raw => { const p = cleanPlan(raw); if (!p) { bad++; return; } if (!ids.has(p.id)) { ids.add(p.id); plans.push(p); added++; } });
    if (added) { if (!curId) curId = plans[0].id; persist(); }
    return { added, bad };
  };

  // ---------- 幾何 ----------
  function inPoly(x, y, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  const screenBearing = (dx, dy) => norm(Math.atan2(dx, -dy) * 180 / Math.PI);   // 畫面上的方向（上=0，順時針）
  // 大門那面牆「往屋外」的方向
  function doorOutward(p) {
    const n = p.main.length, a = p.main[p.door.e], b = p.main[(p.door.e + 1) % n];
    const ex = b[0] - a[0], ey = b[1] - a[1], L = Math.hypot(ex, ey) || 1;
    let nx = ey / L, ny = -ex / L;
    const mx = a[0] + ex * p.door.t, my = a[1] + ey * p.door.t;
    if (inPoly(mx + nx * 0.05, my + ny * 0.05, p.main)) { nx = -nx; ny = -ny; }
    return { x: mx, y: my, nx, ny, b: screenBearing(nx, ny) };
  }
  // 量到的「向」換成磁北度數（傳統羅盤用磁北）
  const facingMag = f => f.north === '正北' ? norm(f.deg - DECL) : f.deg;
  // 畫面方向 → 羅盤方位 要加的角度
  function rotation(p) {
    if (!p.mainDone || !p.door || !p.facing) return null;
    return norm(facingMag(p.facing) - doorOutward(p).b);
  }

  // 把房子切成 10 公分小格，算面積、中心、缺角
  let aKey = '', aVal = null;
  function analyze(p) {
    const key = JSON.stringify([p.main, p.inclBalc ? p.balc : 0]);
    if (key !== aKey) { aKey = key; aVal = analyzeRaw(p); }
    return aVal;
  }
  function analyzeRaw(p) {
    const polys = [p.main].concat(p.inclBalc ? p.balc : []);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    polys.forEach(pl => pl.forEach(([x, y]) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }));
    const W = Math.max(1, Math.round((x1 - x0) / RES)), H = Math.max(1, Math.round((y1 - y0) / RES));
    const fill = new Uint8Array(W * H);
    let cnt = 0, sx = 0, sy = 0;
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const x = x0 + (i + .5) * RES, y = y0 + (j + .5) * RES;
      if (polys.some(pl => inPoly(x, y, pl))) { fill[j * W + i] = 1; cnt++; sx += x; sy += y; }
    }
    if (!cnt) return null;
    const cx = sx / cnt, cy = sy / cnt, area = cnt * RES * RES, boxArea = W * H * RES * RES;
    const centerInside = polys.some(pl => inPoly(cx, cy, pl));

    // 外框長方形裡空著的區塊（一塊一塊找出來）
    const seen = new Uint8Array(W * H), comps = [];
    for (let s = 0; s < W * H; s++) {
      if (fill[s] || seen[s]) continue;
      const q = [s]; seen[s] = 1;
      let n = 0, ax = 0, ay = 0, i0 = W, i1 = -1, j0 = H, j1 = -1;
      while (q.length) {
        const k = q.pop(), i = k % W, j = (k - i) / W;
        n++; ax += i; ay += j; i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j);
        [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]].forEach(([a, b]) => {
          if (a < 0 || b < 0 || a >= W || b >= H) return;
          const kk = b * W + a; if (!fill[kk] && !seen[kk]) { seen[kk] = 1; q.push(kk); }
        });
      }
      comps.push({ n, ax: ax / n, ay: ay / n, i0, i1, j0, j1 });
    }
    const toXY = (i, j) => [x0 + (i + .5) * RES, y0 + (j + .5) * RES];
    // 某範圍內「有房子」的小格中心
    function solidCentroid(fi, fj) {
      let n = 0, ax = 0, ay = 0;
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (fill[j * W + i] && fi(i) && fj(j)) { n++; ax += i; ay += j; }
      return n ? { n, xy: toXY(ax / n, ay / n) } : null;
    }
    const items = [];
    comps.forEach(c => {
      const a = c.n * RES * RES;
      if (a < Math.max(0.3, boxArea * 0.01)) return;        // 太小的凹凸（畫線誤差）不算
      const top = c.j0 === 0, bot = c.j1 === H - 1, left = c.i0 === 0, right = c.i1 === W - 1;
      const sides = top + bot + left + right;
      const w = (c.i1 - c.i0 + 1) / W, h = (c.j1 - c.j0 + 1) / H;     // 空區佔那一邊的比例
      const notch = { kind: 'que', area: a, xy: toXY(c.ax, c.ay) };
      if (sides === 0) { items.push({ kind: 'hole', area: a, xy: notch.xy }); return; }
      if (sides === 2 && (top || bot) && (left || right)) {
        // 角落凹進去：剩下的實心部分如果不到那一邊的 1/3，那段實心算「凸出」，否則這塊空的算「缺角」
        const solidH = 1 - w, solidV = 1 - h;
        if (Math.min(solidH, solidV) <= 1 / 3) {
          let pr;
          if (solidH <= solidV) pr = solidCentroid(() => true, j => j >= c.j0 && j <= c.j1);   // 同高度那一條往上/下凸
          else pr = solidCentroid(i => i >= c.i0 && i <= c.i1, () => true);                    // 同寬度那一條往左/右凸
          if (pr) { items.push({ kind: 'tu', area: pr.n * RES * RES, xy: pr.xy }); return; }
        }
        items.push(notch); return;
      }
      if (sides === 1) {
        // 一面牆中間凹進去：凹口超過那一邊的 2/3，兩端就算凸出
        const frac = (top || bot) ? w : h;
        if (frac >= 2 / 3) {
          const parts = (top || bot)
            ? [solidCentroid(i => i < c.i0, j => j >= c.j0 && j <= c.j1), solidCentroid(i => i > c.i1, j => j >= c.j0 && j <= c.j1)]
            : [solidCentroid(i => i >= c.i0 && i <= c.i1, j => j < c.j0), solidCentroid(i => i >= c.i0 && i <= c.i1, j => j > c.j1)];
          const ok = parts.filter(Boolean);
          if (ok.length) { ok.forEach(pr => items.push({ kind: 'tu', area: pr.n * RES * RES, xy: pr.xy })); return; }
        }
        items.push(notch); return;
      }
      items.push(notch);
    });
    return { cx, cy, area, boxArea, centerInside, items, box: [x0, y0, x1, y1] };
  }

  // 羅盤方位 → 八方位
  function sector(deg) {
    const d = norm(deg), i = Math.round(d / 45) % 8;
    const off = Math.abs(((d - i * 45 + 540) % 360) - 180);    // 離扇形中心幾度
    return { i, edge: off > 22.5 - 5 };
  }

  // ---------- 畫面 ----------
  const page = document.getElementById('p-floor');
  page.innerHTML = `
  <div class="formrow" style="margin-top:4px">
    <select id="flSel" style="flex:1;min-width:0"></select>
    <button class="chip" id="flNew">新增</button><button class="chip" id="flRen">改名</button><button class="chip" id="flDel">刪除</button>
  </div>
  <div class="seg" id="flMode" style="margin-top:10px">
    <button data-v="main" class="on">① 外框</button><button data-v="balc">② 陽台</button><button data-v="door">③ 大門</button>
  </div>
  <p class="muted" id="flHint" style="min-height:42px"></p>
  <div class="flwrap">
    <svg id="flSvg" class="flsvg"></svg>
    <div class="flzoom"><button id="flZin">＋</button><button id="flZout">－</button><button id="flFit">⤢</button></div>
  </div>
  <div class="row"><button class="btn" id="flUndo">上一步</button><button class="btn" id="flDone">完成外框</button><button class="btn" id="flClear">清除</button></div>
  <h2>座向</h2>
  <div class="card" id="flFace"></div>
  <h2>分析</h2>
  <div class="card" id="flRes"></div>
  <p class="muted">方位以磁北（傳統羅盤）計算，「三分之一」判斷法參考常見的家相說法；各派算法不同，參考就好。格局只存在這支手機，會一起放進紀錄頁的備份。</p>`;

  const svg = document.getElementById('flSvg');
  let mode = 'main', draft = [];            // draft：陽台畫到一半的點
  let view = { cx: 6, cy: 6, size: 14 };    // 畫面看的範圍（公尺）

  function fitView() {
    const p = cur(), pts = p ? p.main.concat(...p.balc) : [];
    if (pts.length < 2) { view = { cx: 6, cy: 6, size: 14 }; return; }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    pts.forEach(([x, y]) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); });
    view = { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, size: Math.max(6, Math.max(x1 - x0, y1 - y0) * 1.5 + 3) };
  }
  const vb = () => [view.cx - view.size / 2, view.cy - view.size / 2, view.size, view.size];
  const F = v => +v.toFixed(3);

  function hint() {
    const p = cur(); let t;
    if (!p) t = '按「新增」開始畫一張格局圖。先量好外牆每一段的長度（大概到 0.5 公尺就好）。';
    else if (mode === 'main' && !p.mainDone) t = p.main.length ? `繼續點下一個轉角（每格 0.5 公尺）。點回第一個點或按「完成外框」收尾。` : '在方格上點出房子外牆的轉角，一個接一個繞一圈。一指拖曳可移動畫面。';
    else if (mode === 'main') t = '外框完成。可以拖曳轉角微調；有陽台到「② 陽台」，接著到「③ 大門」點大門那面牆。';
    else if (mode === 'balc') t = draft.length ? '繼續點陽台的轉角，點回第一點完成。' : '沿著陽台外緣點出轉角（要貼著房子外牆畫）。沒有陽台可以跳過。';
    else t = p.mainDone ? '點一下大門所在的那面牆（點的位置就是門的位置）。' : '要先完成外框。';
    document.getElementById('flHint').textContent = t;
    document.getElementById('flDone').disabled = !(p && ((mode === 'main' && !p.mainDone && p.main.length >= 3) || (mode === 'balc' && draft.length >= 3)));
    document.getElementById('flDone').textContent = mode === 'balc' ? '完成陽台' : '完成外框';
  }

  function draw() {
    const p = cur(), [vx, vy, vs] = vb();
    svg.setAttribute('viewBox', `${vx} ${vy} ${vs} ${vs}`);
    const px = vs / (svg.clientWidth || 360);                 // 1 個螢幕像素 = 多少公尺
    let h = '';
    // 方格：細線 0.5m、粗線 1m 不畫太多，每 5m 再加深
    const g0x = Math.floor(vx / SNAP) * SNAP, g0y = Math.floor(vy / SNAP) * SNAP;
    for (let x = g0x; x <= vx + vs; x += SNAP) { const m5 = Math.abs(x / 5 - Math.round(x / 5)) < 1e-6, m1 = Math.abs(x - Math.round(x)) < 1e-6; h += `<line x1="${F(x)}" y1="${vy}" x2="${F(x)}" y2="${vy + vs}" class="${m5 ? 'g5' : m1 ? 'g1' : 'g0'}"/>`; }
    for (let y = g0y; y <= vy + vs; y += SNAP) { const m5 = Math.abs(y / 5 - Math.round(y / 5)) < 1e-6, m1 = Math.abs(y - Math.round(y)) < 1e-6; h += `<line x1="${vx}" y1="${F(y)}" x2="${vx + vs}" y2="${F(y)}" class="${m5 ? 'g5' : m1 ? 'g1' : 'g0'}"/>`; }
    if (p) {
      const R = rotation(p), A = p.mainDone ? analyze(p) : null;
      const ptsStr = a => a.map(q => q.join(',')).join(' ');
      // 陽台
      p.balc.forEach(b => h += `<polygon points="${ptsStr(b)}" class="fl-balc${p.inclBalc ? '' : ' off'}"/>`);
      // 外框
      if (p.mainDone) h += `<polygon points="${ptsStr(p.main)}" class="fl-main"/>`;
      else if (p.main.length) h += `<polyline points="${ptsStr(p.main)}" class="fl-open"/>`;
      // 八方位
      if (A && R != null) {
        const clip = [p.main].concat(p.inclBalc ? p.balc : []).map(pl => `<polygon points="${ptsStr(pl)}"/>`).join('');
        h += `<clipPath id="flClip">${clip}</clipPath><g clip-path="url(#flClip)">`;
        const big = vs * 3;
        for (let k = 0; k < 8; k++) {
          const a1 = rad(k * 45 - 22.5 - R), a2 = rad(k * 45 + 22.5 - R);
          h += `<path d="M${F(A.cx)} ${F(A.cy)}L${F(A.cx + big * Math.sin(a1))} ${F(A.cy - big * Math.cos(a1))}L${F(A.cx + big * Math.sin(a2))} ${F(A.cy - big * Math.cos(a2))}Z" class="fl-sec s${k % 2}"/>`;
        }
        h += '</g>';
        const rr = Math.max(A.box[2] - A.box[0], A.box[3] - A.box[1]) * 0.42;
        for (let k = 0; k < 8; k++) {
          const a = rad(k * 45 - R), b1 = rad(k * 45 + 22.5 - R);
          h += `<line x1="${F(A.cx)}" y1="${F(A.cy)}" x2="${F(A.cx + rr * 1.5 * Math.sin(b1))}" y2="${F(A.cy - rr * 1.5 * Math.cos(b1))}" class="fl-ray"/>`;
          h += `<text x="${F(A.cx + rr * Math.sin(a))}" y="${F(A.cy - rr * Math.cos(a))}" class="fl-lbl${k === 0 ? ' n' : ''}" style="font-size:${F(px * 13)}px">${DIR8[k]}</text>`;
          h += `<text x="${F(A.cx + rr * Math.sin(a))}" y="${F(A.cy - rr * Math.cos(a) + px * 15)}" class="fl-gua" style="font-size:${F(px * 11)}px">${GUA[k].n}</text>`;
        }
        // 缺角/凸出標記
        A.items.forEach(it => {
          const c = it.kind === 'tu' ? 'var(--good)' : 'var(--bad)';
          h += `<circle cx="${F(it.xy[0])}" cy="${F(it.xy[1])}" r="${F(px * 13)}" fill="${c}" opacity=".9"/><text x="${F(it.xy[0])}" y="${F(it.xy[1])}" class="fl-mark" style="font-size:${F(px * 13)}px">${it.kind === 'tu' ? '凸' : it.kind === 'hole' ? '空' : '缺'}</text>`;
        });
        // 北方箭頭（右上角）
        const nx = vx + vs - px * 30, ny = vy + px * 34, nr = px * 18;
        h += `<g transform="translate(${F(nx)} ${F(ny)}) rotate(${F(-R)})"><circle r="${F(nr)}" class="fl-ncirc"/><path d="M0 ${F(-nr * .8)}L${F(nr * .35)} ${F(nr * .3)}L0 ${F(nr * .1)}L${F(-nr * .35)} ${F(nr * .3)}Z" fill="var(--accent)"/></g><text x="${F(nx)}" y="${F(ny + nr + px * 14)}" class="fl-lbl n" style="font-size:${F(px * 11)}px">磁北</text>`;
      }
      // 中心點
      if (A) h += `<circle cx="${F(A.cx)}" cy="${F(A.cy)}" r="${F(px * 6)}" class="fl-center"/>`;
      // 牆長
      const n = p.main.length, segs = p.mainDone ? n : n - 1;
      for (let i = 0; i < segs; i++) {
        const a = p.main[i], b = p.main[(i + 1) % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L < 0.01) continue;
        // 數字放在牆外側，避免跟方位字疊在一起
        let nx = (b[1] - a[1]) / L, ny = -(b[0] - a[0]) / L;
        const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
        if (p.mainDone && inPoly(mx + nx * 0.05, my + ny * 0.05, p.main)) { nx = -nx; ny = -ny; }
        const off = px * (Math.abs(nx) > Math.abs(ny) ? 16 : 10);
        h += `<text x="${F(mx + nx * off)}" y="${F(my + ny * off)}" class="fl-len" style="font-size:${F(px * 11)}px">${+L.toFixed(1)}m</text>`;
      }
      // 大門
      if (p.mainDone && p.door) {
        const d = doorOutward(p), L = px * 34;
        h += `<line x1="${F(d.x)}" y1="${F(d.y)}" x2="${F(d.x + d.nx * L)}" y2="${F(d.y + d.ny * L)}" class="fl-door"/><circle cx="${F(d.x)}" cy="${F(d.y)}" r="${F(px * 7)}" fill="var(--accent)"/><text x="${F(d.x + d.nx * (L + px * 12))}" y="${F(d.y + d.ny * (L + px * 12))}" class="fl-lbl n" style="font-size:${F(px * 12)}px">向</text>`;
      }
      // 轉角點
      p.main.forEach((q, i) => h += `<circle cx="${q[0]}" cy="${q[1]}" r="${F(px * (i === 0 && !p.mainDone ? 8 : 5))}" class="fl-pt${i === 0 && !p.mainDone ? ' first' : ''}"/>`);
      if (draft.length) {
        h += `<polyline points="${ptsStr(draft)}" class="fl-open balc"/>`;
        draft.forEach((q, i) => h += `<circle cx="${q[0]}" cy="${q[1]}" r="${F(px * (i === 0 ? 8 : 5))}" class="fl-pt balc"/>`);
      }
    }
    svg.innerHTML = h;
    hint();
  }

  // ---------- 觸控：點一下＝加點，拖曳＝移動畫面，兩指＝縮放，拖轉角＝微調 ----------
  const ptrs = new Map();
  let gesture = null;
  function toWorld(e) {
    const r = svg.getBoundingClientRect(), [vx, vy, vs] = vb();
    return [vx + (e.clientX - r.left) / r.width * vs, vy + (e.clientY - r.top) / r.height * vs];
  }
  const snap = v => Math.round(v / SNAP) * SNAP;
  svg.addEventListener('pointerdown', e => {
    svg.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()];
      gesture = { type: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), size: view.size };
      return;
    }
    const p = cur(), w = toWorld(e), tol = view.size / (svg.clientWidth || 360) * 16;
    let vi = -1;
    if (p && p.mainDone && mode === 'main') vi = p.main.findIndex(q => Math.hypot(q[0] - w[0], q[1] - w[1]) < tol);
    gesture = vi >= 0 ? { type: 'vertex', vi, moved: false } : { type: 'tap', sx: e.clientX, sy: e.clientY, cx: view.cx, cy: view.cy };
  });
  svg.addEventListener('pointermove', e => {
    if (!ptrs.has(e.pointerId) || !gesture) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const scale = view.size / (svg.clientWidth || 360);
    if (gesture.type === 'pinch' && ptrs.size === 2) {
      const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d > 10) { view.size = Math.min(60, Math.max(4, gesture.size * gesture.d / d)); draw(); }
    } else if (gesture.type === 'vertex') {
      const p = cur(), w = toWorld(e), q = [snap(w[0]), snap(w[1])], old = p.main[gesture.vi];
      if (q[0] !== old[0] || q[1] !== old[1]) { p.main[gesture.vi] = q; gesture.moved = true; draw(); }
    } else if (gesture.type === 'tap' || gesture.type === 'pan') {
      const dx = e.clientX - gesture.sx, dy = e.clientY - gesture.sy;
      if (gesture.type === 'tap' && Math.hypot(dx, dy) > 8) gesture.type = 'pan';
      if (gesture.type === 'pan') { view.cx = gesture.cx - dx * scale; view.cy = gesture.cy - dy * scale; draw(); }
    }
  });
  function endPtr(e) {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.delete(e.pointerId);
    if (!gesture) return;
    if (gesture.type === 'pinch') { if (ptrs.size === 0) gesture = null; return; }
    if (gesture.type === 'vertex' && gesture.moved) { persist(); renderAll(); }
    if (gesture.type === 'tap' && e.type === 'pointerup') tapAt(toWorld(e));
    gesture = null;
  }
  svg.addEventListener('pointerup', endPtr);
  svg.addEventListener('pointercancel', endPtr);
  svg.addEventListener('wheel', e => { e.preventDefault(); view.size = Math.min(60, Math.max(4, view.size * (e.deltaY > 0 ? 1.15 : 1 / 1.15))); draw(); }, { passive: false });

  function tapAt(w) {
    let p = cur();
    if (!p) { p = newPlan('我家'); renderSel(); }
    const q = [snap(w[0]), snap(w[1])], tol = view.size / (svg.clientWidth || 360) * 16;
    if (mode === 'main') {
      if (p.mainDone) return;
      if (p.main.length >= 3 && Math.hypot(q[0] - p.main[0][0], q[1] - p.main[0][1]) < Math.max(tol, 0.01)) { finishMain(); return; }
      const last = p.main[p.main.length - 1];
      if (last && last[0] === q[0] && last[1] === q[1]) return;
      p.main.push(q); persist(); draw();
    } else if (mode === 'balc') {
      if (draft.length >= 3 && Math.hypot(q[0] - draft[0][0], q[1] - draft[0][1]) < Math.max(tol, 0.01)) { finishBalc(); return; }
      const last = draft[draft.length - 1];
      if (last && last[0] === q[0] && last[1] === q[1]) return;
      draft.push(q); draw();
    } else if (mode === 'door') {
      if (!p.mainDone) return;
      // 找最近的牆
      let best = null;
      const n = p.main.length;
      for (let i = 0; i < n; i++) {
        const a = p.main[i], b = p.main[(i + 1) % n], ex = b[0] - a[0], ey = b[1] - a[1], L2 = ex * ex + ey * ey;
        if (!L2) continue;
        const t = Math.min(1, Math.max(0, ((w[0] - a[0]) * ex + (w[1] - a[1]) * ey) / L2));
        const d = Math.hypot(a[0] + ex * t - w[0], a[1] + ey * t - w[1]);
        if (!best || d < best.d) best = { e: i, t, d };
      }
      if (best && best.d < tol * 2.5) { p.door = { e: best.e, t: +best.t.toFixed(3) }; persist(); renderAll(); if (navigator.vibrate) navigator.vibrate(20); }
      else toast('點靠近牆的地方', 2000);
    }
  }
  function finishMain() {
    const p = cur();
    if (!p || p.main.length < 3) return;
    p.mainDone = true; persist(); renderAll();
    if (navigator.vibrate) navigator.vibrate(30);
  }
  function finishBalc() {
    const p = cur();
    if (!p || draft.length < 3) return;
    p.balc.push(draft); draft = []; persist(); renderAll();
  }

  document.getElementById('flDone').onclick = () => mode === 'balc' ? finishBalc() : finishMain();
  document.getElementById('flUndo').onclick = () => {
    const p = cur(); if (!p) return;
    if (mode === 'balc') { if (draft.length) draft.pop(); else if (p.balc.length) { draft = p.balc.pop(); persist(); } renderAll(); return; }
    if (mode === 'door') { p.door = null; persist(); renderAll(); return; }
    if (p.mainDone) { p.mainDone = false; p.door = null; } else p.main.pop();
    persist(); renderAll();
  };
  document.getElementById('flClear').onclick = () => {
    const p = cur(); if (!p) return;
    const what = mode === 'balc' ? '所有陽台' : mode === 'door' ? '大門位置' : '整張外框（陽台、大門一起清掉）';
    if (!confirm(`清除${what}？`)) return;
    if (mode === 'balc') { p.balc = []; draft = []; }
    else if (mode === 'door') p.door = null;
    else { p.main = []; p.mainDone = false; p.balc = []; p.door = null; draft = []; }
    persist(); renderAll();
  };
  document.querySelectorAll('#flMode button').forEach(b => b.onclick = () => {
    mode = b.dataset.v; draft = [];
    document.querySelectorAll('#flMode button').forEach(x => x.classList.toggle('on', x === b));
    draw();
  });
  document.getElementById('flZin').onclick = () => { view.size = Math.max(4, view.size / 1.3); draw(); };
  document.getElementById('flZout').onclick = () => { view.size = Math.min(60, view.size * 1.3); draw(); };
  document.getElementById('flFit').onclick = () => { fitView(); draw(); };

  // ---------- 格局清單 ----------
  function renderSel() {
    const s = document.getElementById('flSel');
    s.innerHTML = plans.length ? plans.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('') : '<option>（還沒有格局圖）</option>';
    s.value = curId || '';
    s.disabled = !plans.length;
    document.getElementById('flRen').disabled = document.getElementById('flDel').disabled = !plans.length;
  }
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  document.getElementById('flSel').onchange = e => { curId = e.target.value; draft = []; fitView(); renderAll(); };
  document.getElementById('flNew').onclick = () => {
    const n = prompt('格局圖名稱', plans.length ? `格局 ${plans.length + 1}` : '我家');
    if (n == null) return;
    newPlan(n.trim().slice(0, 30) || '未命名'); draft = []; setMode('main'); fitView(); renderAll();
  };
  document.getElementById('flRen').onclick = () => {
    const p = cur(); if (!p) return;
    const n = prompt('新名稱', p.name); if (n == null || !n.trim()) return;
    p.name = n.trim().slice(0, 30); persist(); renderSel();
  };
  document.getElementById('flDel').onclick = () => {
    const p = cur(); if (!p || !confirm(`刪除格局圖「${p.name}」？`)) return;
    plans = plans.filter(x => x !== p); curId = plans[0] ? plans[0].id : null; persist(); fitView(); renderAll();
  };
  function setMode(m) { mode = m; document.querySelectorAll('#flMode button').forEach(x => x.classList.toggle('on', x.dataset.v === m)); }

  // ---------- 座向 ----------
  function renderFace() {
    const box = document.getElementById('flFace'), p = cur();
    if (!p) { box.innerHTML = '<p class="muted">先畫外框。</p>'; return; }
    const recs = loadRecs();
    const f = p.facing;
    let opts = '<option value="">— 選一筆量測紀錄 —</option>' + recs.map((r, i) => `<option value="${i}">${esc(r.name)}　${r.deg.toFixed(1)}°（${r.north}）</option>`).join('');
    box.innerHTML = `
      <p class="muted" style="margin-top:0">用羅盤頁量大門「向」的度數（站門內、面朝門外），存成紀錄後在這裡選。</p>
      <select id="flRec" style="width:100%">${opts}</select>
      <div class="formrow"><label>或直接輸入</label><input id="flDeg" type="number" inputmode="decimal" min="0" max="360" step="0.5" placeholder="度數" style="width:96px;font:inherit;font-size:16px;padding:8px;border-radius:12px;border:1px solid var(--line);background:var(--bg);color:var(--ink)">
        <select id="flNorth"><option>磁北</option><option>正北</option></select><button class="chip" id="flDegOk">套用</button></div>
      <p id="flFaceNow" style="margin-bottom:0"></p>
      <div class="chips" style="justify-content:flex-start;margin-top:8px"><button class="chip${p.inclBalc ? ' on' : ''}" id="flBalcBtn">陽台算進房子</button></div>`;
    const now = document.getElementById('flFaceNow');
    if (f) {
      const m = facingMag(f), a = shanInfo(m), b = shanInfo(m + 180);
      now.innerHTML = `目前：<b>坐${SHAN[b.i]}向${SHAN[a.i]}</b>　${f.deg.toFixed(1)}°（${f.north}）${f.src ? '・' + esc(f.src) : ''}` +
        (a.kind === 'edge' ? '　<span class="pill bad">交界</span>' : a.kind === 'jian' ? `　<span class="pill warn">兼${SHAN[a.nb]}</span>` : '');
    } else now.innerHTML = '<span class="muted">還沒指定座向</span>';
    document.getElementById('flRec').onchange = e => {
      const r = recs[+e.target.value]; if (!r) return;
      p.facing = { deg: r.deg, north: r.north, src: r.name }; persist(); renderAll();
    };
    document.getElementById('flDegOk').onclick = () => {
      const v = parseFloat(document.getElementById('flDeg').value);
      if (!Number.isFinite(v) || v < 0 || v > 360) { toast('請輸入 0～360 的度數', 2500); return; }
      p.facing = { deg: norm(v), north: document.getElementById('flNorth').value, src: '手動輸入' }; persist(); renderAll();
    };
    document.getElementById('flBalcBtn').onclick = () => { p.inclBalc = !p.inclBalc; persist(); renderAll(); };
  }

  // ---------- 分析結果 ----------
  function renderRes() {
    const box = document.getElementById('flRes'), p = cur();
    const need = [];
    if (!p || !p.mainDone) need.push('畫好外框');
    if (p && !p.door) need.push('在「③ 大門」點出大門位置');
    if (p && !p.facing) need.push('指定座向');
    const A = p && p.mainDone ? analyze(p) : null;
    let h = '';
    if (A) {
      const ping = A.area / 3.3058;
      h += `<dl class="kv"><dt>面積</dt><dd>約 ${A.area.toFixed(1)} 平方公尺（${ping.toFixed(1)} 坪）${p.balc.length ? (p.inclBalc ? '，含陽台' : '，不含陽台') : ''}</dd>`;
      h += `<dt>中心點</dt><dd>圖上的黑點（依實際面積算）${A.centerInside ? '' : '<br><b style="color:var(--warn)">中心點落在房子外面</b>：形狀很不規則，各派對中心的取法差很多，建議找老師確認'}</dd></dl>`;
    }
    if (need.length) { box.innerHTML = h + `<p class="muted" style="margin-bottom:0">還差：${need.join('、')}，就能切出八方位。</p>`; return; }
    const R = rotation(p);
    const list = A.items.map(it => {
      const deg = norm(screenBearing(it.xy[0] - A.cx, it.xy[1] - A.cy) + R), s = sector(deg);
      return { ...it, deg, s };
    });
    h += '<h3 style="font-size:16px;margin:14px 0 6px">缺角與凸出</h3>';
    if (!list.length) h += '<p style="margin:0">外形方正，沒有明顯的缺角或凸出。</p>';
    list.forEach(it => {
      const g = GUA[it.s.i], dir = DIR8[it.s.i];
      const edge = it.s.edge ? ' <span class="pill warn">交界</span>' : '';
      const sz = `約 ${it.area.toFixed(1)} 平方公尺（佔 ${(it.area / A.boxArea * 100).toFixed(0)}%）`;
      if (it.kind === 'que') h += `<div class="flitem"><b style="color:var(--bad)">缺 ${dir}（${g.n}）</b>${edge}<div class="muted">${sz}。傳統對應：${GUA_FAMILY[it.s.i]}。民間認為該方缺角對應的家人較不利，常見做法是在缺角附近加強照明、擺植物。</div></div>`;
      else if (it.kind === 'tu') h += `<div class="flitem"><b style="color:var(--good)">凸出 ${dir}（${g.n}）</b>${edge}<div class="muted">${sz}。凸出部分不到該邊的三分之一，傳統上不算缺角，多視為該方位加強（對應${GUA_FAMILY[it.s.i]}）。</div></div>`;
      else h += `<div class="flitem"><b style="color:var(--warn)">中間有空洞（天井或中庭）</b> 在${dir}側<div class="muted">${sz}。各派看法不一，有的視為「中空」不吉，有的認為天井採光通風是好事。</div></div>`;
    });
    h += '<p class="muted" style="margin-bottom:0">判斷法：角落凹進去的地方，若旁邊剩下的實心部分不到那一邊的 1/3，實心那段算「凸出」；否則凹進去的地方算「缺角」。標「交界」的表示剛好壓在兩個方位中間，要實地確認。</p>';
    box.innerHTML = h;
  }

  function renderAll() { renderSel(); renderFace(); renderRes(); draw(); }
  window.floorShow = () => { plans = loadPlans(); if (!cur()) curId = plans[0] ? plans[0].id : null; fitView(); renderAll(); };
  window.floorAnalyze = analyze;      // 測試用
  addEventListener('resize', () => { if (curPage === 'floor') draw(); });
  renderSel();
})();
