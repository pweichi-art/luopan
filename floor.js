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
  <div class="card fllen" id="flLen">
    <div class="formrow" style="margin-top:0"><label for="flLenV">輸入牆長</label><input id="flLenV" type="number" inputmode="decimal" step="0.1" min="0.1" max="100" placeholder="例如 4.5"><span class="muted">公尺，再按方向</span></div>
    <div class="flarrows"><span></span><button data-d="0,-1" aria-label="往上">↑</button><span></span><button data-d="-1,0" aria-label="往左">←</button><button data-d="0,1" aria-label="往下">↓</button><button data-d="1,0" aria-label="往右">→</button></div>
    <p class="muted" style="margin:6px 0 0">上下左右是指「圖上」的方向，不用管真實方位，對準方位交給後面的座向。</p>
  </div>
  <div class="row"><button class="btn" id="flUndo">上一步</button><button class="btn" id="flDone">完成外框</button><button class="btn" id="flClear">清除</button></div>
  <h2>座向</h2>
  <div class="card" id="flFace"></div>
  <h2>分析</h2>
  <div class="card" id="flRes"></div>
  <p class="muted">方位以磁北（傳統羅盤）計算，「三分之一」判斷法參考常見的家相說法；各派算法不同，參考就好。格局只存在這支手機，會一起放進紀錄頁的備份。</p>`;

  const svg = document.getElementById('flSvg');
  let mode = 'main', draft = [];            // draft：陽台畫到一半的點
  let view = { cx: 3.5, cy: 3.5, size: 9 };  // 畫面看的範圍（公尺）；9 公尺寬時每格約手指一半寬

  function fitView() {
    const p = cur(), pts = p ? p.main.concat(...p.balc, draft) : [];
    if (pts.length < 2) { view = pts.length ? { cx: pts[0][0], cy: pts[0][1], size: 9 } : { cx: 3.5, cy: 3.5, size: 9 }; return; }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    pts.forEach(([x, y]) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); });
    view = { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, size: Math.max(6, Math.max(x1 - x0, y1 - y0) * 1.5 + 3) };
  }
  const vb = () => [view.cx - view.size / 2, view.cy - view.size / 2, view.size, view.size];
  const F = v => +v.toFixed(3);

  function hint() {
    const p = cur(); let t;
    if (!p) t = '先量好外牆每一段的長度（大概到 0.5 公尺就好），在下方輸入長度再按方向鍵，或用手指按住方格開始畫。';
    else if (mode === 'main' && !p.mainDone) {
      if (!p.main.length) t = '兩種畫法任選：① 在下方輸入牆長再按方向鍵，一段一段繞一圈（最準）；② 手指按住方格，瞄準點會出現在手指上方，放開才加點。兩指可移動、縮放畫面。';
      else {
        const a = p.main[0], b = p.main[p.main.length - 1], gap = Math.hypot(a[0] - b[0], a[1] - b[1]);
        t = `繼續下一段（每格 0.5 公尺）。回到起點（紅點）會自動完成。` + (p.main.length >= 3 && gap > 0.05 ? `目前離起點還差 ${+gap.toFixed(1)} 公尺。` : '');
      }
    }
    else if (mode === 'main') t = '外框完成。可以拖曳轉角微調；有陽台到「② 陽台」，接著到「③ 大門」點大門那面牆。';
    else if (mode === 'balc') t = draft.length ? '繼續畫陽台的下一段（可輸入長度），回到第一點完成。' : '先用手指在外牆上點陽台的起點，再用方向鍵或手指沿陽台外緣畫一圈。沒有陽台可以跳過。';
    else t = p.mainDone ? '手指按住、把瞄準點移到大門的位置，放開就設定好。' : '要先完成外框。';
    document.getElementById('flHint').textContent = t;
    document.getElementById('flDone').disabled = !(p && ((mode === 'main' && !p.mainDone && p.main.length >= 3) || (mode === 'balc' && draft.length >= 3)));
    document.getElementById('flDone').textContent = mode === 'balc' ? '完成陽台' : '完成外框';
    document.getElementById('flLen').style.display = (mode === 'main' && (!p || !p.mainDone)) || (p && mode === 'balc') ? '' : 'none';
  }

  function draw() {
    const p = cur(), [vx, vy, vs] = vb();
    svg.setAttribute('viewBox', `${vx} ${vy} ${vs} ${vs}`);
    const px = vs / (svg.clientWidth || 360);                 // 1 個螢幕像素 = 多少公尺
    let h = '';
    // 方格：細線 0.5m、粗線 1m 不畫太多，每 5m 再加深
    // 方格多畫一圈（3 倍範圍），拖曳畫面時不用重畫也不會露白
    const gx0 = Math.floor((vx - vs) / SNAP) * SNAP, gy0 = Math.floor((vy - vs) / SNAP) * SNAP, ge = vs * 3, step = vs > 30 ? 1 : SNAP;
    const cls = v => Math.abs(v / 5 - Math.round(v / 5)) < 1e-6 ? 'g5' : Math.abs(v - Math.round(v)) < 1e-6 ? 'g1' : 'g0';
    for (let x = gx0; x <= gx0 + ge; x += step) h += `<line x1="${F(x)}" y1="${F(gy0)}" x2="${F(x)}" y2="${F(gy0 + ge)}" class="${cls(x)}" style="stroke-width:${F(px * (cls(x) === 'g0' ? 0.6 : 1))}"/>`;
    for (let y = gy0; y <= gy0 + ge; y += step) h += `<line x1="${F(gx0)}" y1="${F(y)}" x2="${F(gx0 + ge)}" y2="${F(y)}" class="${cls(y)}" style="stroke-width:${F(px * (cls(y) === 'g0' ? 0.6 : 1))}"/>`;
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
    svg.innerHTML = h + '<g id="flAim"></g>';
    hint();
  }

  // ---------- 觸控 ----------
  // 一指：按住出現瞄準點（在手指上方，不會被擋住），移動微調，放開才加點。
  // 兩指：移動畫面＋縮放。拖曳中只動「鏡頭」，放開才整張重畫，手機上比較順。
  const AIM_OFF = 60;                         // 瞄準點在手指上方幾個像素
  const ptrs = new Map();
  let gesture = null, vbRaf = 0;
  const pxPerM = () => (svg.clientWidth || 360) / view.size;
  function clientToWorld(x, y) {
    const r = svg.getBoundingClientRect(), [vx, vy, vs] = vb();
    return [vx + (x - r.left) / r.width * vs, vy + (y - r.top) / r.height * vs];
  }
  const toWorld = e => clientToWorld(e.clientX, e.clientY);
  const snap = v => Math.round(v / SNAP) * SNAP;
  function setVB() {
    if (vbRaf) return;
    vbRaf = requestAnimationFrame(() => { vbRaf = 0; const [vx, vy, vs] = vb(); svg.setAttribute('viewBox', `${vx} ${vy} ${vs} ${vs}`); });
  }
  function canDraw() {
    const p = cur();
    return mode === 'balc' || (mode === 'main' && (!p || !p.mainDone)) || (mode === 'door' && p && p.mainDone);
  }
  const aimLayer = () => document.getElementById('flAim');
  function clearAim() { const g = aimLayer(); if (g) g.innerHTML = ''; }
  // 大門：找最靠近的牆上一點
  function nearestWall(p, w) {
    let best = null;
    const n = p.main.length;
    for (let i = 0; i < n; i++) {
      const a = p.main[i], b = p.main[(i + 1) % n], ex = b[0] - a[0], ey = b[1] - a[1], L2 = ex * ex + ey * ey;
      if (!L2) continue;
      const t = Math.min(1, Math.max(0, ((w[0] - a[0]) * ex + (w[1] - a[1]) * ey) / L2));
      const x = a[0] + ex * t, y = a[1] + ey * t, d = Math.hypot(x - w[0], y - w[1]);
      if (!best || d < best.d) best = { e: i, t, d, x, y };
    }
    return best;
  }
  const ARROW = (dx, dy) => dx === 0 && dy === 0 ? '' : Math.abs(dx) < 1e-6 ? (dy > 0 ? '↓' : '↑') : Math.abs(dy) < 1e-6 ? (dx > 0 ? '→' : '←') : (dy > 0 ? (dx > 0 ? '↘' : '↙') : (dx > 0 ? '↗' : '↖'));
  function updateAim(e) {
    const p = cur(), g = aimLayer();
    const w = clientToWorld(e.clientX, e.clientY - AIM_OFF), px = 1 / pxPerM(), [vx, vy, vs] = vb();
    const fw = toWorld(e);
    let h = `<line x1="${F(fw[0])}" y1="${F(fw[1])}" x2="${F(w[0])}" y2="${F(w[1])}" class="fl-aimstem" style="stroke-width:${F(px)}"/>`;
    if (mode === 'door') {
      const b = p && nearestWall(p, w);
      gesture.w = w;
      if (b && b.d < 1.5) h += `<circle cx="${F(b.x)}" cy="${F(b.y)}" r="${F(px * 12)}" class="fl-aim"/><circle cx="${F(b.x)}" cy="${F(b.y)}" r="${F(px * 4)}" fill="var(--accent)"/><text x="${F(b.x)}" y="${F(b.y - px * 26)}" class="fl-tip" style="font-size:${F(px * 14)}px">放開設為大門</text>`;
      else h += `<circle cx="${F(w[0])}" cy="${F(w[1])}" r="${F(px * 12)}" class="fl-aim off"/><text x="${F(w[0])}" y="${F(w[1] - px * 26)}" class="fl-tip" style="font-size:${F(px * 14)}px">移到牆上</text>`;
    } else {
      const q = [snap(w[0]), snap(w[1])], pts = mode === 'balc' ? draft : (p ? p.main : []);
      gesture.q = q;
      const last = pts[pts.length - 1], first = pts[0];
      const closing = pts.length >= 3 && Math.hypot(q[0] - first[0], q[1] - first[1]) < 0.01;
      // 十字線幫忙對齊
      h += `<line x1="${F(vx - vs)}" y1="${F(q[1])}" x2="${F(vx + 2 * vs)}" y2="${F(q[1])}" class="fl-cross" style="stroke-width:${F(px)}"/><line x1="${F(q[0])}" y1="${F(vy - vs)}" x2="${F(q[0])}" y2="${F(vy + 2 * vs)}" class="fl-cross" style="stroke-width:${F(px)}"/>`;
      let tip = '放開加起點';
      if (last) {
        const dx = q[0] - last[0], dy = q[1] - last[1], L = Math.hypot(dx, dy);
        h += `<line x1="${F(last[0])}" y1="${F(last[1])}" x2="${F(q[0])}" y2="${F(q[1])}" class="fl-rubber" style="stroke-width:${F(px * 3)}"/>`;
        tip = closing ? (mode === 'balc' ? '放開完成陽台' : '放開完成外框') : L < 0.01 ? '同一點' : `${ARROW(dx, dy)} ${+L.toFixed(1)}m`;
      }
      h += `<circle cx="${F(q[0])}" cy="${F(q[1])}" r="${F(px * 12)}" class="fl-aim${closing ? ' close' : ''}"/><circle cx="${F(q[0])}" cy="${F(q[1])}" r="${F(px * 3)}" fill="var(--accent)"/>`;
      h += `<text x="${F(q[0])}" y="${F(q[1] - px * 28)}" class="fl-tip" style="font-size:${F(px * 15)}px">${tip}</text>`;
    }
    g.innerHTML = h;
  }
  svg.addEventListener('pointerdown', e => {
    e.preventDefault();
    try { svg.setPointerCapture(e.pointerId); } catch (err) {}
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 2) {                       // 第二根手指放下：改成移動／縮放，取消瞄準
      clearAim();
      const [a, b] = [...ptrs.values()], r = svg.getBoundingClientRect();
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      gesture = { type: 'two', d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, size0: view.size, anchor: clientToWorld(mx, my), rcx: r.left + r.width / 2, rcy: r.top + r.height / 2, W: r.width };
      return;
    }
    if (ptrs.size > 2) return;
    const p = cur(), w = toWorld(e), tol = 22 / pxPerM();
    let vi = -1;
    if (p && p.mainDone && mode === 'main') vi = p.main.findIndex(q => Math.hypot(q[0] - w[0], q[1] - w[1]) < tol);
    if (vi >= 0) gesture = { type: 'vertex', vi, moved: false };
    else if (canDraw()) { gesture = { type: 'aim' }; updateAim(e); }
    else gesture = { type: 'pan', sx: e.clientX, sy: e.clientY, cx: view.cx, cy: view.cy };
  });
  svg.addEventListener('pointermove', e => {
    if (!ptrs.has(e.pointerId) || !gesture) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gesture.type === 'two') {
      if (ptrs.size < 2) return;
      const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      view.size = Math.min(60, Math.max(3, gesture.size0 * gesture.d0 / d));
      // 讓兩指中間那一點一直停在手指中間
      view.cx = gesture.anchor[0] - (mx - gesture.rcx) / gesture.W * view.size;
      view.cy = gesture.anchor[1] - (my - gesture.rcy) / gesture.W * view.size;
      setVB();
    } else if (gesture.type === 'aim') updateAim(e);
    else if (gesture.type === 'pan') {
      const s = view.size / (svg.clientWidth || 360);
      view.cx = gesture.cx - (e.clientX - gesture.sx) * s; view.cy = gesture.cy - (e.clientY - gesture.sy) * s; setVB();
    } else if (gesture.type === 'vertex') {
      const p = cur(), w = toWorld(e), q = [snap(w[0]), snap(w[1])], old = p.main[gesture.vi];
      if (q[0] !== old[0] || q[1] !== old[1]) { p.main[gesture.vi] = q; gesture.moved = true; draw(); }
    }
  });
  function endPtr(e) {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.delete(e.pointerId);
    if (!gesture) return;
    if (gesture.type === 'two') { if (!ptrs.size) { gesture = null; draw(); } return; }   // 兩指都放開才結束，避免剩一指時誤加點
    const g = gesture; gesture = null;
    if (g.type === 'aim') {
      clearAim();
      if (e.type !== 'pointerup') return;
      if (mode === 'door') setDoor(g.w); else if (g.q) addPoint(g.q);
    } else if (g.type === 'pan') draw();
    else if (g.type === 'vertex' && g.moved) { persist(); renderAll(); }
  }
  svg.addEventListener('pointerup', endPtr);
  svg.addEventListener('pointercancel', endPtr);
  let wheelT = 0;
  svg.addEventListener('wheel', e => {
    e.preventDefault();
    view.size = Math.min(60, Math.max(3, view.size * (e.deltaY > 0 ? 1.15 : 1 / 1.15))); setVB();
    clearTimeout(wheelT); wheelT = setTimeout(draw, 150);
  }, { passive: false });

  // 加一個轉角（手指或輸入長度共用）
  function addPoint(q, fit) {
    let p = cur();
    if (!p) { p = newPlan('我家'); renderSel(); }
    q = [+q[0].toFixed(3), +q[1].toFixed(3)];
    if (mode === 'main') {
      if (p.mainDone) return;
      if (p.main.length >= 3 && Math.hypot(q[0] - p.main[0][0], q[1] - p.main[0][1]) < 0.05) { finishMain(); return; }
      const last = p.main[p.main.length - 1];
      if (last && Math.hypot(last[0] - q[0], last[1] - q[1]) < 0.01) return;
      p.main.push(q); persist();
    } else if (mode === 'balc') {
      if (draft.length >= 3 && Math.hypot(q[0] - draft[0][0], q[1] - draft[0][1]) < 0.05) { finishBalc(); return; }
      const last = draft[draft.length - 1];
      if (last && Math.hypot(last[0] - q[0], last[1] - q[1]) < 0.01) return;
      draft.push(q);
    }
    if (navigator.vibrate) navigator.vibrate(10);
    if (fit) fitView(); else keepInView(q);
    draw();
  }
  // 新的點跑出畫面外就把鏡頭移過去
  function keepInView(q) {
    const [vx, vy, vs] = vb(), m = vs * 0.12;
    if (q[0] < vx + m || q[0] > vx + vs - m || q[1] < vy + m || q[1] > vy + vs - m) { view.cx = q[0]; view.cy = q[1]; }
  }
  function setDoor(w) {
    const p = cur(); if (!p || !p.mainDone || !w) return;
    const b = nearestWall(p, w);
    if (b && b.d < 1.5) { p.door = { e: b.e, t: +b.t.toFixed(3) }; persist(); renderAll(); if (navigator.vibrate) navigator.vibrate(20); }
    else toast('把瞄準點移到牆上再放開', 2000);
  }
  // 輸入長度＋方向鍵
  document.querySelectorAll('#flLen .flarrows button').forEach(btn => btn.onclick = () => {
    const inp = document.getElementById('flLenV'), L = parseFloat(inp.value);
    if (!Number.isFinite(L) || L <= 0 || L > 100) { toast('先輸入這段牆的長度（公尺）', 2500); inp.focus(); return; }
    let p = cur();
    if (!p) { p = newPlan('我家'); renderSel(); }
    const pts = mode === 'balc' ? draft : p.main;
    if (!pts.length) {
      if (mode === 'balc') { toast('先用手指在外牆上點陽台的起點', 3000); return; }
      p.main.push([0, 0]);
    }
    const [dx, dy] = btn.dataset.d.split(',').map(Number), last = pts[pts.length - 1];
    addPoint([last[0] + dx * L, last[1] + dy * L], true);
    inp.value = '';
  });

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
