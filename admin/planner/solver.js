/*
 * Планувальник розкладу: двигун оптимізації (імітація відпалу).
 *
 * Використання:
 *   у браузері як Web Worker:  new Worker("solver.js") → postMessage({ cmd: "solve", problem, init, timeLimit, seed })
 *   у браузері як бібліотека:  <script src="solver.js"> → PlannerSolver.Engine (ручні правки, оцінка розкладу)
 *   у Node:                    const { Engine, solve } = require("./solver.js")
 *
 * Задача (problem) готує planner/model.js → compile(). Коротко:
 *   D днів × P уроків = S слотів (слот s = день * P + урок, усе з нуля);
 *   W = 1 або 2 — тижнів у циклі (2, якщо є уроки «через тиждень»);
 *   res[]   — ресурси: класи (kind 0, ідуть першими), вчителі (1), кабінети (2);
 *   acts[]  — дисципліни (предмет у класі / блок груп), для правил «не двічі на день» і «спарені»;
 *   units[] — уроки, які треба поставити: parts[w] = { a: дисципліна, res: [ресурси] } або null (цього тижня уроку немає).
 *
 * Жорсткі обмеження (рахуються в hard, мають бути 0): накладки класів/вчителів/кабінетів,
 * вікна й пізній початок у класів, понад максимум уроків класу на день, заборонений для вчителя час,
 * урок поза заброньованим часом предмета (units[u].allow).
 * М'які (soft, мінімізуються): вікна вчителів (довге вікно набагато дорожче), методичний день,
 * рівномірність днів класу, той самий предмет двічі на день, складні предмети першим/останніми уроками,
 * один урок за день у вчителя, небажаний час, понад бажаний максимум уроків вчителя, розірвані спарені уроки.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PlannerSolver = api;
  if (typeof WorkerGlobalScope !== "undefined" && root instanceof WorkerGlobalScope) api.attachWorker(root);
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const CLASS = 0, TEACHER = 1, ROOM = 2;

  // Ваги м'яких правил за замовчуванням (у задачі їх можна перевизначити: problem.weights).
  const DEFAULT_WEIGHTS = {
    gap: 6,         // вікно у вчителя: 1 вільний урок = 1×, 2 поспіль = 3×, 3 = 6×, 4 = 10× …
    method: 40,     // вчитель без методичного дня
    methodStep: 4,  // + за кожен урок у день, який мав би бути вільним
    bal: 4,         // нерівномірність днів класу (квадрат відхилення від середнього)
    rep: 60,        // предмет двічі на день (коли годин не більше, ніж днів)
    hardSubj: 1.5,  // складний предмет першим чи пізніми уроками
    shape: 3,       // найбільше навантаження класу — у вівторок і середу (санітарний регламент, додаток 7)
    single: 4,      // у вчителя лише один урок за день
    undes: 8,       // небажаний для вчителя час
    tmax: 10,       // понад бажаний максимум уроків вчителя на день (за кожен урок)
    dbl: 12,        // спарений урок розірвано
  };
  // Наскільки поганий складний предмет на кожному уроці (з нуля): 5–11 класи — 2–4-й урок добре, далі гірше;
  // 1–4 класи — 2–3-й урок (санітарний регламент, додаток 7).
  const POS_HARD = [1, 0, 0, 0, 0.3, 0.7, 1.2, 2, 3, 4, 5, 6, 7, 8];
  const POS_HARD_PRIMARY = [1, 0, 0, 0.4, 0.8, 1.2, 2, 3, 4, 5, 6, 7, 8, 9];
  const posHard = (h, p) => ((h === 2 ? POS_HARD_PRIMARY : POS_HARD)[p] || 0);
  const H_HI = 1000;   // вага жорсткого порушення наприкінці пошуку
  const H_LO = 40;     // на початку: дозволяє тимчасово «проходити крізь» накладки
  const CLOSURE_LIMIT = 10;

  function rng(seed) {
    let a = (seed >>> 0) || 0x9e3779b9;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Таблиці для бітових масок дня (біт p = є урок p).
  function buildTables(P) {
    const N = 1 << P;
    const pop = new Uint8Array(N), cgap = new Uint8Array(N), tgap = new Float64Array(N), holes = new Uint8Array(N), run = new Uint8Array(N), top = new Int8Array(N);
    for (let m = 0; m < N; m++) {
      let c = 0, first = -1, last = -1;
      for (let p = 0; p < P; p++) if ((m >> p) & 1) { c++; if (first < 0) first = p; last = p; }
      pop[m] = c; top[m] = last;
      if (!c) continue;
      cgap[m] = last + 1 - c; // порожні уроки до останнього (клас починає з першого уроку)
      let r = 0, cost = 0, h = 0, mr = 0;
      for (let p = first; p <= last; p++) {
        if ((m >> p) & 1) { if (r) { cost += (r * (r + 1)) / 2; h += r; if (r > mr) mr = r; r = 0; } }
        else r++;
      }
      tgap[m] = cost; holes[m] = h; run[m] = mr;
    }
    return { pop, cgap, tgap, holes, run, top };
  }

  function Engine(prob) {
    const D = prob.D, P = prob.P, S = D * P, W = prob.W === 2 ? 2 : 1;
    if (P > 14) throw new Error("Забагато уроків на день (максимум 14)");
    this.prob = prob; this.D = D; this.P = P; this.S = S; this.W = W;
    const R = prob.res.length, A = prob.acts.length, U = prob.units.length;
    this.R = R; this.A = A; this.U = U;
    const wt = Object.assign({}, DEFAULT_WEIGHTS, prob.weights || {});
    this.wt = wt;
    this.invW = 1 / W;
    this.tab = buildTables(P);
    this.Hw = H_HI;

    // ресурси
    this.kind = new Uint8Array(R); this.cap = new Int16Array(R); this.maxDay = new Int16Array(R);
    this.start = new Uint8Array(R); this.method = new Int8Array(R); this.prefMax = new Int16Array(R);
    let C = 0;
    for (let r = 0; r < R; r++) {
      const x = prob.res[r];
      this.kind[r] = x.kind; this.cap[r] = x.cap > 0 ? x.cap : 1;
      this.maxDay[r] = x.maxDay > 0 ? x.maxDay : P;
      this.start[r] = x.start > 0 ? x.start : 0;
      this.method[r] = x.method == null ? -2 : x.method;
      this.prefMax[r] = x.prefMax > 0 ? x.prefMax : P;
      if (x.kind === CLASS) C = r + 1;
    }
    this.C = C;

    // дисципліни
    this.aMax = new Int16Array(A); this.aDbl = new Uint8Array(A); this.aHard = new Uint8Array(A);
    for (let a = 0; a < A; a++) {
      const x = prob.acts[a];
      this.aMax[a] = x.maxDay > 0 ? x.maxDay : 1; this.aDbl[a] = x.double ? 1 : 0; this.aHard[a] = x.hard ? (x.primary ? 2 : 1) : 0;
    }

    // уроки
    this.parts = new Array(U); this.ucls = new Array(U); this.fixed = new Int32Array(U).fill(-1);
    this.aUnits = new Array(A * W); for (let i = 0; i < A * W; i++) this.aUnits[i] = [];
    this.classUnits = new Array(C); for (let c = 0; c < C; c++) this.classUnits[c] = [];
    for (let u = 0; u < U; u++) {
      const x = prob.units[u];
      const ps = new Array(W), cls = new Set();
      for (let w = 0; w < W; w++) {
        const pt = x.parts[w] === undefined ? x.parts[0] : x.parts[w];
        ps[w] = pt ? { a: pt.a, res: pt.res.slice() } : null;
        if (pt) {
          this.aUnits[pt.a * W + w].push(u);
          for (const r of pt.res) if (this.kind[r] === CLASS) cls.add(r);
        }
      }
      this.parts[u] = ps;
      this.ucls[u] = [...cls].sort((a, b) => a - b);
      for (const c of this.ucls[u]) this.classUnits[c].push(u);
      if (x.fixed != null && x.fixed >= 0 && x.fixed < S) this.fixed[u] = x.fixed;
    }
    this.movable = Int32Array.from([...Array(U).keys()].filter((u) => this.fixed[u] < 0));

    // стала вартість уроку в кожному слоті
    this.uH = new Float64Array(U * S); this.uS = new Float64Array(U * S);
    const avail = new Array(R);
    for (let r = 0; r < R; r++) {
      const av = prob.res[r].avail;
      avail[r] = av && av.length >= S ? av : null;
    }
    for (let u = 0; u < U; u++) {
      const allow = prob.units[u].allow; // необов'язково: рядок/масив S з 0 там, де не можна
      for (let s = 0; s < S; s++) {
        const p = s % P;
        let h = 0, sc = 0;
        if (allow && !Number(allow[s])) h++;
        for (let w = 0; w < W; w++) {
          const pt = this.parts[u][w];
          if (!pt) continue;
          for (const r of pt.res) {
            const k = this.kind[r];
            if (k === CLASS) { if (p < this.start[r]) h++; }
            else if (avail[r]) {
              const v = Number(avail[r][s]);
              if (v === 2) h++; else if (v === 1) sc += wt.undes * this.invW;
            }
          }
          if (this.aHard[pt.a]) sc += wt.hardSubj * posHard(this.aHard[pt.a], p) * this.invW;
        }
        this.uH[u * S + s] = h; this.uS[u * S + s] = sc;
      }
    }

    // стан
    this.slot = new Int32Array(U).fill(-1);
    this.cnt = new Int16Array(R * W * S);
    this.dayN = new Int16Array(R * W * D);
    this.dayH = new Int16Array(R * W * D); // складні уроки за день (для навантаження класу за днями)
    this.aCnt = new Int16Array(A * W * D);
    this.at = new Array(C * S); for (let i = 0; i < C * S; i++) this.at[i] = [];
    // кеш вартостей
    this.c1H = new Float64Array(R * W * D); this.c1S = new Float64Array(R * W * D);
    this.c2H = new Float64Array(R); this.c2S = new Float64Array(R);
    this.c3S = new Float64Array(A * W * D);
    this.totH = 0; this.totS = 0;
    // службове
    this.st1 = new Int32Array(R * W * D); this.st2 = new Int32Array(R); this.st3 = new Int32Array(A * W * D);
    this.k1 = new Int32Array(R * W * D); this.k2 = new Int32Array(R); this.k3 = new Int32Array(A * W * D);
    this.stampK = 0;
    this.stC = new Int32Array(Math.max(1, C)); this.stU = new Int32Array(U); this.stampC = 0;
    this.tmpC = new Int32Array(Math.max(1, C));
    this.mvU = new Int32Array(Math.max(1, U)); this.mvS = new Int32Array(Math.max(1, U));
    this.logU = []; this.logK = [];
    this.tmpP = new Int32Array(64);
  }

  const E = Engine.prototype;

  // ---------- розміщення ----------
  E.unplace = function (u) {
    const s = this.slot[u];
    if (s < 0) return;
    const W = this.W, S = this.S, D = this.D, P = this.P, d = (s / P) | 0, parts = this.parts[u];
    for (let w = 0; w < W; w++) {
      const pt = parts[w];
      if (!pt) continue;
      const res = pt.res;
      for (let j = 0; j < res.length; j++) {
        const rw = res[j] * W + w;
        this.cnt[rw * S + s]--; this.dayN[rw * D + d]--;
        if (this.aHard[pt.a]) this.dayH[rw * D + d]--;
      }
      this.aCnt[(pt.a * W + w) * D + d]--;
    }
    const cls = this.ucls[u];
    for (let j = 0; j < cls.length; j++) {
      const L = this.at[cls[j] * S + s], i = L.indexOf(u);
      if (i >= 0) { L[i] = L[L.length - 1]; L.pop(); }
    }
    this.slot[u] = -1;
  };

  E.put = function (u, s) {
    this.unplace(u);
    if (s < 0) return;
    const W = this.W, S = this.S, D = this.D, P = this.P, d = (s / P) | 0, parts = this.parts[u];
    for (let w = 0; w < W; w++) {
      const pt = parts[w];
      if (!pt) continue;
      const res = pt.res;
      for (let j = 0; j < res.length; j++) {
        const rw = res[j] * W + w;
        this.cnt[rw * S + s]++; this.dayN[rw * D + d]++;
        if (this.aHard[pt.a]) this.dayH[rw * D + d]++;
      }
      this.aCnt[(pt.a * W + w) * D + d]++;
    }
    const cls = this.ucls[u];
    for (let j = 0; j < cls.length; j++) this.at[cls[j] * S + s].push(u);
    this.slot[u] = s;
  };

  // ---------- вартості ----------
  // ресурс r, тиждень w, день d
  E.evalRWD = function (k) {
    const W = this.W, D = this.D, P = this.P, S = this.S;
    const r = (k / (W * D)) | 0, rem = k - r * W * D, w = (rem / D) | 0, d = rem - w * D;
    const base = (r * W + w) * S + d * P, cap = this.cap[r];
    let mask = 0, over = 0;
    for (let p = 0; p < P; p++) {
      const c = this.cnt[base + p];
      if (c > 0) { mask |= 1 << p; if (c > cap) over += c - cap; }
    }
    let h = over, s = 0;
    const kind = this.kind[r], T = this.tab;
    if (kind === CLASS) {
      h += T.cgap[mask >>> this.start[r]];
      const n = T.pop[mask];
      if (n > this.maxDay[r]) h += n - this.maxDay[r];
    } else if (kind === TEACHER && mask) {
      const wt = this.wt, n = T.pop[mask];
      s += T.tgap[mask] * wt.gap;
      if (n > this.prefMax[r]) s += (n - this.prefMax[r]) * wt.tmax;
      if (n === 1) s += wt.single;
      s *= this.invW;
    }
    this.c1H[k] = h; this.c1S[k] = s;
  };

  // ресурс r: тижневі правила (рівномірність класу, методичний день вчителя)
  E.evalRes = function (r) {
    const W = this.W, D = this.D, kind = this.kind[r], wt = this.wt;
    let s = 0;
    if (kind === CLASS && wt.bal) {
      for (let w = 0; w < W; w++) {
        const b = (r * W + w) * D;
        let tot = 0;
        for (let d = 0; d < D; d++) tot += this.dayN[b + d];
        const mean = tot / D;
        for (let d = 0; d < D; d++) { const x = this.dayN[b + d] - mean; s += x * x; }
      }
      s *= wt.bal * this.invW;
    }
    if (kind === CLASS && wt.shape) s += this.shapeOf(r) * wt.shape * this.invW;
    if (kind === TEACHER) {
      const m = this.method[r];
      if (m !== -2 && wt.method) {
        let minL = 1e9, load = 0;
        for (let d = 0; d < D; d++) {
          let l = 0;
          for (let w = 0; w < W; w++) { const x = this.dayN[(r * W + w) * D + d]; if (x > l) l = x; }
          if (m === -1) { if (l < minL) minL = l; } else if (d === m) load = l;
        }
        if (m === -1) { if (minL > 0 && minL < 1e9) s += wt.method + wt.methodStep * minL; }
        else if (load > 0) s += wt.method + wt.methodStep * load;
      }
    }
    this.c2H[r] = 0; this.c2S[r] = s;
  };

  // навантаження класу за днями (урок — 1, складний — 2): найбільше має бути у вівторок і середу, у понеділок
  // і п'ятницю — не більше, ніж у ці дні, у четвер — не більше за найважчий з них (санітарний регламент, додаток 7)
  E.dayLoad = function (r, w, d) { const k = (r * this.W + w) * this.D + d; return this.dayN[k] + this.dayH[k]; };
  E.shapeOf = function (r) {
    if (this.D < 5) return 0;
    let s = 0;
    for (let w = 0; w < this.W; w++) {
      const L = (d) => this.dayLoad(r, w, d), tue = L(1), wed = L(2), lo = Math.min(tue, wed), hi = Math.max(tue, wed);
      s += Math.max(0, L(0) - lo) + Math.max(0, L(4) - lo) + Math.max(0, L(3) - hi);
      if (this.D > 5) s += Math.max(0, L(5) - lo);
    }
    return s;
  };

  // дисципліна a, тиждень w, день d: не частіше, ніж треба; спарені — поруч
  E.evalAct = function (k) {
    const W = this.W, D = this.D, P = this.P;
    const a = (k / (W * D)) | 0, rem = k - a * W * D, w = (rem / D) | 0, d = rem - w * D;
    const n = this.aCnt[k], wt = this.wt;
    let s = 0;
    if (n > this.aMax[a]) s += (n - this.aMax[a]) * wt.rep;
    if (this.aDbl[a] && n > 0) {
      const L = this.aUnits[a * W + w], ps = this.tmpP;
      let m = 0;
      for (let i = 0; i < L.length; i++) {
        const sl = this.slot[L[i]];
        if (sl >= 0 && ((sl / P) | 0) === d && m < 64) ps[m++] = sl - d * P;
      }
      let single = 0;
      for (let i = 0; i < m; i++) {
        let ok = false;
        for (let j = 0; j < m; j++) if (i !== j && (ps[j] === ps[i] - 1 || ps[j] === ps[i] + 1)) { ok = true; break; }
        if (!ok) single++;
      }
      s += single * wt.dbl;
    }
    this.c3S[k] = s * this.invW;
  };

  E.evalAll = function () {
    const R = this.R, A = this.A, W = this.W, D = this.D, S = this.S;
    let h = 0, s = 0;
    for (let k = 0; k < R * W * D; k++) { this.evalRWD(k); h += this.c1H[k]; s += this.c1S[k]; }
    for (let r = 0; r < R; r++) { this.evalRes(r); h += this.c2H[r]; s += this.c2S[r]; }
    for (let k = 0; k < A * W * D; k++) { this.evalAct(k); s += this.c3S[k]; }
    for (let u = 0; u < this.U; u++) { const sl = this.slot[u]; if (sl >= 0) { h += this.uH[u * S + sl]; s += this.uS[u * S + sl]; } }
    this.totH = h; this.totS = s;
    return { hard: h, soft: s };
  };

  // ---------- ходи ----------
  // Застосовує переміщення mvU[i] → mvS[i] (i < n), оновлює вартість і записує журнал для відкату.
  E.applyMoves = function (n) {
    const S = this.S, P = this.P, W = this.W, D = this.D;
    const st = ++this.stampK;
    const k1 = this.k1, k2 = this.k2, k3 = this.k3, st1 = this.st1, st2 = this.st2, st3 = this.st3;
    let n1 = 0, n2 = 0, n3 = 0, dH = 0, dS = 0;
    for (let i = 0; i < n; i++) {
      const u = this.mvU[i], s1 = this.mvS[i], s0 = this.slot[u], b = u * S;
      if (s0 >= 0) { dH -= this.uH[b + s0]; dS -= this.uS[b + s0]; }
      if (s1 >= 0) { dH += this.uH[b + s1]; dS += this.uS[b + s1]; }
      const d0 = s0 >= 0 ? (s0 / P) | 0 : -1, d1 = s1 >= 0 ? (s1 / P) | 0 : -1;
      const parts = this.parts[u];
      for (let w = 0; w < W; w++) {
        const pt = parts[w];
        if (!pt) continue;
        const res = pt.res;
        for (let j = 0; j < res.length; j++) {
          const r = res[j], base = (r * W + w) * D;
          if (d0 >= 0 && st1[base + d0] !== st) { st1[base + d0] = st; k1[n1++] = base + d0; }
          if (d1 >= 0 && st1[base + d1] !== st) { st1[base + d1] = st; k1[n1++] = base + d1; }
          if (st2[r] !== st) { st2[r] = st; k2[n2++] = r; }
        }
        const ab = (pt.a * W + w) * D;
        if (d0 >= 0 && st3[ab + d0] !== st) { st3[ab + d0] = st; k3[n3++] = ab + d0; }
        if (d1 >= 0 && st3[ab + d1] !== st) { st3[ab + d1] = st; k3[n3++] = ab + d1; }
      }
    }
    const L = this.logK;
    for (let i = 0; i < n1; i++) { const k = k1[i]; dH -= this.c1H[k]; dS -= this.c1S[k]; L.push(1, k, this.c1H[k], this.c1S[k]); }
    for (let i = 0; i < n2; i++) { const k = k2[i]; dH -= this.c2H[k]; dS -= this.c2S[k]; L.push(2, k, this.c2H[k], this.c2S[k]); }
    for (let i = 0; i < n3; i++) { const k = k3[i]; dS -= this.c3S[k]; L.push(3, k, 0, this.c3S[k]); }
    const LU = this.logU;
    for (let i = 0; i < n; i++) { const u = this.mvU[i]; LU.push(u, this.slot[u]); this.put(u, this.mvS[i]); }
    for (let i = 0; i < n1; i++) { const k = k1[i]; this.evalRWD(k); dH += this.c1H[k]; dS += this.c1S[k]; }
    for (let i = 0; i < n2; i++) { const k = k2[i]; this.evalRes(k); dH += this.c2H[k]; dS += this.c2S[k]; }
    for (let i = 0; i < n3; i++) { const k = k3[i]; this.evalAct(k); dS += this.c3S[k]; }
    this.totH += dH; this.totS += dS;
  };

  E.undo = function () {
    const LU = this.logU, L = this.logK, S = this.S;
    while (LU.length) {
      const s = LU.pop(), u = LU.pop(), cur = this.slot[u], b = u * S;
      if (cur >= 0) { this.totH -= this.uH[b + cur]; this.totS -= this.uS[b + cur]; }
      if (s >= 0) { this.totH += this.uH[b + s]; this.totS += this.uS[b + s]; }
      this.put(u, s);
    }
    while (L.length) {
      const oS = L.pop(), oH = L.pop(), k = L.pop(), t = L.pop();
      if (t === 1) { this.totH += oH - this.c1H[k]; this.totS += oS - this.c1S[k]; this.c1H[k] = oH; this.c1S[k] = oS; }
      else if (t === 2) { this.totH += oH - this.c2H[k]; this.totS += oS - this.c2S[k]; this.c2H[k] = oH; this.c2S[k] = oS; }
      else { this.totS += oS - this.c3S[k]; this.c3S[k] = oS; }
    }
  };

  E.commit = function () { this.logU.length = 0; this.logK.length = 0; };

  // Обмін вмісту слотів x і y для класів seed (і всіх класів, пов'язаних із ними спільними уроками).
  // Повертає кількість переміщень у mvU/mvS або -1, якщо зачеплено закріплений урок.
  E.exchange = function (x, y, seed) {
    if (x === y || x < 0 || y < 0) return -1;
    const S = this.S, sc = ++this.stampC, stC = this.stC, stU = this.stU, cl = this.tmpC;
    let nc = 0, nu = 0;
    for (let i = 0; i < seed.length; i++) { const c = seed[i]; if (stC[c] !== sc) { stC[c] = sc; cl[nc++] = c; } }
    for (let i = 0; i < nc; i++) {
      const c = cl[i];
      for (let side = 0; side < 2; side++) {
        const from = side ? y : x, to = side ? x : y, Lst = this.at[c * S + from];
        for (let j = 0; j < Lst.length; j++) {
          const u = Lst[j];
          if (stU[u] === sc) continue;
          stU[u] = sc;
          if (this.fixed[u] >= 0) return -1;
          this.mvU[nu] = u; this.mvS[nu] = to; nu++;
          const uc = this.ucls[u];
          for (let q = 0; q < uc.length; q++) {
            const c2 = uc[q];
            if (stC[c2] !== sc) { if (nc >= CLOSURE_LIMIT) return -1; stC[c2] = sc; cl[nc++] = c2; }
          }
        }
      }
    }
    return nu;
  };

  // Довжина дня класу (номер останнього уроку + 1) за обидва тижні.
  E.dayLen = function (c, d) {
    const W = this.W, S = this.S, P = this.P;
    for (let p = P - 1; p >= 0; p--) for (let w = 0; w < W; w++) if (this.cnt[(c * W + w) * S + d * P + p] > 0) return p + 1;
    return 0;
  };

  // Поставити всі нерозміщені уроки жадібно: кожен у найдешевший слот.
  E.construct = function (rand) {
    const U = this.U, S = this.S;
    const load = new Float64Array(this.R);
    for (let u = 0; u < U; u++) for (const pt of this.parts[u]) if (pt) for (const r of pt.res) load[r] += 1;
    const order = [];
    for (let u = 0; u < U; u++) if (this.slot[u] < 0) order.push(u);
    const key = new Float64Array(U);
    for (const u of order) {
      let k = this.ucls[u].length * 1000 + rand() * 10;
      for (const pt of this.parts[u]) if (pt) for (const r of pt.res) if (this.kind[r] !== CLASS) k += load[r];
      key[u] = k;
    }
    order.sort((a, b) => key[b] - key[a]);
    for (const u of order) {
      const f = this.fixed[u];
      if (f >= 0) { this.mvU[0] = u; this.mvS[0] = f; this.applyMoves(1); this.commit(); continue; }
      let best = Infinity, bestS = 0;
      const off = (rand() * S) | 0;
      for (let i = 0; i < S; i++) {
        const s = (i + off) % S;
        const h0 = this.totH, s0 = this.totS;
        this.mvU[0] = u; this.mvS[0] = s; this.applyMoves(1);
        const c = (this.totH - h0) * H_HI + (this.totS - s0);
        this.undo();
        if (c < best) { best = c; bestS = s; }
      }
      this.mvU[0] = u; this.mvS[0] = bestS; this.applyMoves(1); this.commit();
    }
  };

  // Розставляє початкові слоти: init[u] (або -1) і закріплені; решту — жадібно.
  E.init = function (init, seed) {
    const rand = rng(seed || 1);
    this.evalAll();
    for (let u = 0; u < this.U; u++) {
      const s = this.fixed[u] >= 0 ? this.fixed[u] : init && init[u] != null ? init[u] : -1;
      if (s >= 0 && s < this.S) { this.mvU[0] = u; this.mvS[0] = s; this.applyMoves(1); this.commit(); }
    }
    this.construct(rand);
    this.evalAll();
  };

  // Списки «проблемних» уроків, щоб ходи частіше чіпали саме їх.
  E.collectBad = function () {
    const U = this.U, W = this.W, S = this.S, D = this.D, P = this.P, T = this.tab;
    const hard = [], soft = [];
    for (let u = 0; u < U; u++) {
      if (this.fixed[u] >= 0) continue;
      const s = this.slot[u];
      if (s < 0) continue;
      const d = (s / P) | 0;
      let bad = this.uH[u * S + s] > 0, sb = false;
      const parts = this.parts[u];
      for (let w = 0; w < W && !bad; w++) {
        const pt = parts[w];
        if (!pt) continue;
        for (const r of pt.res) {
          const rw = r * W + w;
          if (this.cnt[rw * S + s] > this.cap[r]) { bad = true; break; }
          const k = rw * D + d;
          if (this.c1H[k] > 0) { bad = true; break; }
          if (this.c1S[k] > 0 || this.c2S[r] > 0) sb = true;
        }
        if (this.c3S[(pt.a * W + w) * D + d] > 0) sb = true;
      }
      if (bad) hard.push(u); else if (sb) soft.push(u);
    }
    this.badHard = hard; this.badSoft = soft;
  };

  // Один крок пошуку. Повертає true, якщо хід прийнято.
  E.step = function (rand, T) {
    const P = this.P, D = this.D, S = this.S;
    let u, fromBad = false;
    const r0 = rand();
    if (this.badHard.length && r0 < 0.45) { u = this.badHard[(rand() * this.badHard.length) | 0]; fromBad = true; }
    else if (this.badSoft.length && r0 < 0.75) u = this.badSoft[(rand() * this.badSoft.length) | 0];
    else u = this.movable[(rand() * this.movable.length) | 0];
    if (u === undefined || this.fixed[u] >= 0) return false;
    const x = this.slot[u], d0 = (x / P) | 0, cls = this.ucls[u];
    const h0 = this.totH, s0 = this.totS;
    const mt = rand();
    let n;
    if (cls.length && (fromBad ? mt < 0.5 : mt < 0.04)) {
      // перенести лише цей урок (без «ланцюжка»): так розходяться два уроки, що стоять в одному слоті
      const c = cls[(rand() * cls.length) | 0];
      if (rand() < 0.5) {
        const d1 = (rand() * D) | 0, len1 = this.dayLen(c, d1);
        const y = d1 * P + (d1 === d0 && len1 > 0 ? len1 - 1 : len1);
        if (len1 >= P || y === x) return false;
        this.mvU[0] = u; this.mvS[0] = y; this.applyMoves(1);
      } else {
        const L = this.classUnits[c], v = L[(rand() * L.length) | 0], y = this.slot[v];
        if (v === u || y === x || this.fixed[v] >= 0) return false;
        this.mvU[0] = u; this.mvS[0] = y; this.mvU[1] = v; this.mvS[1] = x; this.applyMoves(2);
      }
    } else if (!cls.length) {
      const y = (rand() * S) | 0;
      if (y === x) return false;
      this.mvU[0] = u; this.mvS[0] = y; this.applyMoves(1);
    } else {
      const c = cls[(rand() * cls.length) | 0];
      if (mt < 0.45) {
        // обмін з іншим уроком цього класу
        const L = this.classUnits[c], v = L[(rand() * L.length) | 0], y = this.slot[v];
        n = this.exchange(x, y, cls);
        if (n <= 0) return false;
        this.applyMoves(n);
      } else if (mt < 0.65) {
        // інше місце в тому самому дні
        const y = d0 * P + ((rand() * P) | 0);
        n = this.exchange(x, y, cls);
        if (n <= 0) return false;
        this.applyMoves(n);
      } else if (mt < 0.92) {
        // перенести в кінець іншого дня, а «дірку» закрити останнім уроком цього дня
        let d1 = (rand() * (D - 1)) | 0; if (d1 >= d0) d1++;
        const len1 = this.dayLen(c, d1);
        if (len1 >= P) return false;
        n = this.exchange(x, d1 * P + len1, cls);
        if (n <= 0) return false;
        this.applyMoves(n);
        const len0 = this.dayLen(c, d0);
        const z = d0 * P + len0 - 1;
        if (len0 > 0 && z > x) {
          const n2 = this.exchange(z, x, [c]);
          if (n2 > 0) this.applyMoves(n2);
        }
      } else {
        const y = (rand() * S) | 0;
        n = this.exchange(x, y, cls);
        if (n <= 0) return false;
        this.applyMoves(n);
      }
    }
    const delta = (this.totH - h0) * this.Hw + (this.totS - s0);
    if (delta <= 0 || rand() < Math.exp(-delta / T)) { this.commit(); return true; }
    this.undo();
    return false;
  };

  // Пошук із відпалом. opts: timeLimit (мс), seed, iterLimit, onProgress(info), now() — годинник.
  // Повертає «генератор кроків» для роботи порціями (у воркері) або виконується одразу через runSync.
  E.search = function (opts) {
    const self = this;
    const now = opts.now || (() => Date.now());
    const rand = rng((opts.seed || 1) * 2654435761);
    const limit = Math.max(200, opts.timeLimit || 20000);
    const T0 = opts.T0 || 25, T1 = opts.T1 || 0.08;
    const t0 = now();
    const best = Int32Array.from(this.slot);
    let bestH = this.totH, bestS = this.totS, iter = 0, lastImp = 0, accepted = 0;
    this.collectBad();
    const state = {
      done: false,
      best, get bestH() { return bestH; }, get bestS() { return bestS; },
      get iter() { return iter; },
      run(chunk) {
        if (state.done) return;
        const t = now() - t0;
        const f = Math.min(1, t / limit);
        const T = T0 * Math.pow(T1 / T0, f);
        self.Hw = H_LO * Math.pow(H_HI / H_LO, Math.min(1, f / 0.55));
        for (let i = 0; i < chunk; i++) {
          if (self.step(rand, T)) accepted++;
          iter++;
          if ((iter & 2047) === 0) self.collectBad();
          const h = self.totH, s = self.totS;
          if (h < bestH - 1e-9 || (h < bestH + 1e-9 && s < bestS - 1e-9)) {
            bestH = h; bestS = s; best.set(self.slot); lastImp = iter;
          }
        }
        // повернутися до найкращого, якщо давно не було покращень (на холодній фазі)
        if (f > 0.5 && iter - lastImp > 400000 && (self.totH > bestH || self.totS > bestS + 1e-9)) {
          self.load(best); lastImp = iter;
        }
        if ((iter & 0x3ffff) < chunk) {
          // періодично перерахувати все з нуля, щоб не накопичувалась похибка
          self.evalAll();
        }
        const t2 = now() - t0;
        if (t2 >= limit || (opts.iterLimit && iter >= opts.iterLimit)) state.done = true;
        if (opts.onProgress) opts.onProgress({ elapsed: t2, limit, iter, T, hard: self.totH, soft: self.totS, bestH, bestS, accepted });
      },
    };
    return state;
  };

  E.load = function (slots) {
    for (let u = 0; u < this.U; u++) this.unplace(u);
    for (let u = 0; u < this.U; u++) if (slots[u] >= 0) this.put(u, slots[u]);
    this.evalAll();
    this.commit();
  };

  // Синхронний запуск (Node, тести).
  E.runSync = function (opts) {
    const st = this.search(opts);
    while (!st.done) st.run(5000);
    this.load(st.best);
    return st;
  };

  // ---------- звіт ----------
  E.report = function () {
    const R = this.R, W = this.W, D = this.D, P = this.P, S = this.S, T = this.tab, wt = this.wt;
    this.evalAll();
    const out = {
      hard: this.totH, soft: this.totS,
      conflicts: { class: 0, teacher: 0, room: 0 }, classGaps: 0, classOver: 0, forbidden: 0, offBooked: 0,
      parts: { gaps: 0, method: 0, balance: 0, shape: 0, repeat: 0, hardSubj: 0, single: 0, undesirable: 0, teacherMax: 0, double: 0 },
      windows: 0, teachersWithWindows: 0, maxWindow: 0, methodWanted: 0, methodOk: 0,
      repeats: 0, hardSubjBad: 0, brokenDoubles: 0, shapeBad: 0,
      teachers: [], classes: [],
    };
    const mask = (r, w, d) => {
      let m = 0;
      const b = (r * W + w) * S + d * P;
      for (let p = 0; p < P; p++) if (this.cnt[b + p] > 0) m |= 1 << p;
      return m;
    };
    for (let r = 0; r < R; r++) {
      const kind = this.kind[r];
      for (let w = 0; w < W; w++) for (let d = 0; d < D; d++) {
        const b = (r * W + w) * S + d * P;
        for (let p = 0; p < P; p++) {
          const c = this.cnt[b + p];
          if (c > this.cap[r]) out.conflicts[kind === CLASS ? "class" : kind === TEACHER ? "teacher" : "room"] += c - this.cap[r];
        }
      }
      if (kind === CLASS) {
        const days = [];
        let gaps = 0;
        for (let d = 0; d < D; d++) {
          const row = [];
          for (let w = 0; w < W; w++) {
            const m = mask(r, w, d);
            row.push(T.pop[m]);
            const g = T.cgap[m >>> this.start[r]];
            gaps += g; out.classGaps += g;
            if (T.pop[m] > this.maxDay[r]) out.classOver += T.pop[m] - this.maxDay[r];
          }
          days.push(W === 1 ? row[0] : row);
        }
        this.evalRes(r);
        const shape = this.shapeOf(r) * wt.shape * this.invW;
        out.parts.shape += shape;
        out.parts.balance += this.c2S[r] - shape;
        // навантаження за днями (урок — 1, складний — 2) і чи найбільше воно у вівторок і середу
        const load = [];
        for (let d = 0; d < D; d++) { let l = 0; for (let w = 0; w < W; w++) l += this.dayLoad(r, w, d); load.push(l / W); }
        const off = this.shapeOf(r) / W;
        if (off > 0) out.shapeBad++;
        out.classes.push({ r, days, gaps, load, shapeOff: off });
      } else if (kind === TEACHER) {
        const days = [], win = [];
        let windows = 0, maxRun = 0, single = 0, overMax = 0, total = 0;
        for (let d = 0; d < D; d++) {
          let l = 0, wsum = 0;
          for (let w = 0; w < W; w++) {
            const m = mask(r, w, d), n = T.pop[m];
            if (n > l) l = n;
            wsum += T.holes[m];
            if (T.run[m] > maxRun) maxRun = T.run[m];
            if (n === 1) single++;
            if (n > this.prefMax[r]) overMax += n - this.prefMax[r];
            out.parts.gaps += T.tgap[m] * wt.gap * this.invW;
            out.parts.single += n === 1 ? wt.single * this.invW : 0;
            out.parts.teacherMax += n > this.prefMax[r] ? (n - this.prefMax[r]) * wt.tmax * this.invW : 0;
            total += n;
          }
          days.push(l);
          win.push(wsum / W);
          windows += wsum / W;
        }
        if (!total) continue;
        const m = this.method[r];
        let free = -1;
        if (m >= 0) free = days[m] === 0 ? m : -1;
        else for (let d = 0; d < D; d++) if (days[d] === 0) { free = d; break; }
        const wanted = m !== -2;
        if (wanted) { out.methodWanted++; if (free >= 0) out.methodOk++; }
        this.evalRes(r);
        out.parts.method += this.c2S[r];
        out.windows += windows; if (windows > 0) out.teachersWithWindows++;
        if (maxRun > out.maxWindow) out.maxWindow = maxRun;
        out.teachers.push({ r, days, windowsByDay: win, windows, maxWindow: maxRun, freeDay: free, methodWanted: wanted, methodPref: m, single: single / W, overMax: overMax / W, lessons: total / W });
      }
    }
    for (let k = 0; k < this.A * W * D; k++) {
      const a = (k / (W * D)) | 0, n = this.aCnt[k];
      if (n > this.aMax[a]) out.repeats += (n - this.aMax[a]) / W;
      this.evalAct(k);
      const rep = n > this.aMax[a] ? (n - this.aMax[a]) * wt.rep * this.invW : 0;
      out.parts.repeat += rep; out.parts.double += this.c3S[k] - rep;
      if (this.aDbl[a] && this.c3S[k] - rep > 1e-9) out.brokenDoubles += (this.c3S[k] - rep) / (wt.dbl * this.invW || 1);
    }
    for (let u = 0; u < this.U; u++) {
      const s = this.slot[u];
      if (s < 0) continue;
      out.forbidden += this.uH[u * S + s];
      const al = this.prob.units[u].allow;
      if (al && !Number(al[s])) out.offBooked++;
      const p = s % P;
      for (let w = 0; w < W; w++) {
        const pt = this.parts[u][w];
        if (!pt) continue;
        if (this.aHard[pt.a] && posHard(this.aHard[pt.a], p) >= 1) out.hardSubjBad += 1 / W;
        out.parts.hardSubj += this.aHard[pt.a] ? wt.hardSubj * posHard(this.aHard[pt.a], p) * this.invW : 0;
      }
      // небажаний час = стала вартість мінус складність
    }
    let uS = 0;
    for (let u = 0; u < this.U; u++) { const s = this.slot[u]; if (s >= 0) uS += this.uS[u * S + s]; }
    out.parts.undesirable = Math.max(0, uS - out.parts.hardSubj);
    return out;
  };

  // Оцінити обмін двох слотів для класу (ручне редагування): повертає зміну вартості, нічого не змінюючи.
  E.tryExchange = function (x, y, seed) {
    const n = this.exchange(x, y, seed);
    if (n <= 0) return null;
    const h0 = this.totH, s0 = this.totS;
    this.applyMoves(n);
    const res = { dHard: this.totH - h0, dSoft: this.totS - s0, moved: n };
    this.undo();
    return res;
  };

  E.doExchange = function (x, y, seed) {
    const n = this.exchange(x, y, seed);
    if (n <= 0) return false;
    this.applyMoves(n);
    this.commit();
    return true;
  };

  // ---------- воркер ----------
  function attachWorker(scope) {
    let job = null;
    scope.onmessage = (e) => {
      const m = e.data || {};
      if (m.cmd === "stop") { if (job) job.stop = true; return; }
      if (m.cmd !== "solve") return;
      if (job) job.stop = true;
      const my = (job = { stop: false });
      let eng;
      try {
        eng = new Engine(m.problem);
        eng.init(m.init, m.seed);
      } catch (err) {
        scope.postMessage({ type: "error", id: m.id, message: String((err && err.message) || err) });
        return;
      }
      const st = eng.search({ timeLimit: m.timeLimit, seed: m.seed });
      let lastPost = 0, lastBestPost = 0;
      const tick = () => {
        if (my.stop) st.done = true;
        else st.run(4000);
        const t = Date.now();
        if (st.done || t - lastPost > 200) {
          lastPost = t;
          const info = { type: "progress", id: m.id, iter: st.iter, bestH: st.bestH, bestS: st.bestS, hard: eng.totH, soft: eng.totS };
          if (t - lastBestPost > 1500 || st.done) { info.best = Array.from(st.best); lastBestPost = t; }
          scope.postMessage(info);
        }
        if (!st.done) setTimeout(tick, 0);
        else {
          eng.load(st.best);
          scope.postMessage({ type: "done", id: m.id, slots: Array.from(eng.slot), report: eng.report(), iter: st.iter, stopped: my.stop });
          if (job === my) job = null;
        }
      };
      scope.postMessage({ type: "start", id: m.id, hard: eng.totH, soft: eng.totS });
      setTimeout(tick, 0);
    };
  }

  // Зручна обгортка: повний розв'язок синхронно.
  function solve(problem, opts) {
    opts = opts || {};
    const eng = new Engine(problem);
    eng.init(opts.init, opts.seed || 1);
    eng.runSync(opts);
    return { slots: Array.from(eng.slot), report: eng.report(), engine: eng };
  }

  return { Engine, solve, attachWorker, rng, DEFAULT_WEIGHTS, KIND: { CLASS, TEACHER, ROOM } };
});
