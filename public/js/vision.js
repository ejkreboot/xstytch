/* Image processing for reading a photographed chart: ink map, grid fitting,
 * per-cell features, clustering and symbol matching. */
window.X = window.X || {};

X.vision = (() => {
  const F = 12; // feature grid per cell (F×F)
  const MARGIN = 0.16; // inset inside each cell, to skip the grid lines

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Could not read that image"));
      img.src = src;
    });
  }

  /** Scale the photo into a canvas and keep its pixels and grayscale. */
  function prepare(img, maxDim = 2600) {
    const k = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const rgba = ctx.getImageData(0, 0, w, h).data;
    const gray = new Float32Array(w * h);
    for (let i = 0, j = 0; i < gray.length; i++, j += 4)
      gray[i] = (0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2]) / 255;
    return { w, h, canvas, rgba, gray, inkCache: new Map() };
  }

  /** Ink darkness 0..1, normalized against the local paper brightness (evens out shadows). */
  function inkMap(src, block) {
    block = Math.max(6, Math.round(block));
    if (src.inkCache.has(block)) return src.inkCache.get(block);
    const { w, h, gray } = src;
    const gw = Math.ceil(w / block), gh = Math.ceil(h / block);
    let grid = new Float32Array(gw * gh);
    for (let y = 0; y < h; y++) {
      const gy = (y / block) | 0;
      for (let x = 0; x < w; x++) {
        const gi = gy * gw + ((x / block) | 0);
        const v = gray[y * w + x];
        if (v > grid[gi]) grid[gi] = v;
      }
    }
    // Dilate (so every cell sees some paper) then soften.
    const pass = (fn) => {
      const out = new Float32Array(gw * gh);
      for (let y = 0; y < gh; y++)
        for (let x = 0; x < gw; x++) {
          let acc = fn === "max" ? 0 : 0, n = 0;
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              const xx = x + dx, yy = y + dy;
              if (xx < 0 || yy < 0 || xx >= gw || yy >= gh) continue;
              const v = grid[yy * gw + xx];
              if (fn === "max") acc = Math.max(acc, v);
              else { acc += v; n++; }
            }
          out[y * gw + x] = fn === "max" ? acc : acc / n;
        }
      grid = out;
    };
    pass("max");
    pass("blur");
    pass("blur");
    const ink = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const fy = Math.max(0, Math.min(gh - 1.001, y / block - 0.5));
      const y0 = fy | 0, ty = fy - y0;
      for (let x = 0; x < w; x++) {
        const fx = Math.max(0, Math.min(gw - 1.001, x / block - 0.5));
        const x0 = fx | 0, tx = fx - x0;
        const i0 = y0 * gw + x0;
        const y1 = Math.min(gh - 1, y0 + 1) * gw, x1 = Math.min(gw - 1, x0 + 1);
        const bg =
          (grid[i0] * (1 - tx) + grid[y0 * gw + x1] * tx) * (1 - ty) +
          (grid[y1 + x0] * (1 - tx) + grid[y1 + x1] * tx) * ty;
        const r = (bg - gray[y * w + x]) / Math.max(0.08, bg);
        ink[y * w + x] = Math.max(0, Math.min(1, (r - 0.07) / 0.45));
      }
    }
    src.inkCache.set(block, ink);
    return ink;
  }

  function sample(arr, w, h, x, y) {
    if (x < 0 || y < 0 || x > w - 1 || y > h - 1) return 0;
    const x0 = x | 0, y0 = y | 0, tx = x - x0, ty = y - y0;
    const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
    const a = arr[y0 * w + x0], b = arr[y0 * w + x1], c = arr[y1 * w + x0], d = arr[y1 * w + x1];
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  }

  /** Projective map from the unit square to quad [TL, TR, BR, BL]. */
  function homography(q) {
    const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
    const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
    const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
    let a, b, c, d, e, f, g, hh;
    if (Math.abs(dx3) < 1e-9 && Math.abs(dy3) < 1e-9) {
      a = x1 - x0; b = x3 - x0; c = x0; d = y1 - y0; e = y3 - y0; f = y0; g = 0; hh = 0;
    } else {
      const den = dx1 * dy2 - dx2 * dy1;
      g = (dx3 * dy2 - dx2 * dy3) / den;
      hh = (dx1 * dy3 - dx3 * dy1) / den;
      a = x1 - x0 + g * x1; b = x3 - x0 + hh * x3; c = x0;
      d = y1 - y0 + g * y1; e = y3 - y0 + hh * y3; f = y0;
    }
    const map = (u, v) => {
      const z = g * u + hh * v + 1;
      return [(a * u + b * v + c) / z, (d * u + e * v + f) / z];
    };
    // Inverse via the adjugate of [[a b c][d e f][g h 1]].
    const A = e - f * hh, B = c * hh - b, C = b * f - c * e;
    const D = f * g - d, E = a - c * g, Fh = c * d - a * f;
    const G = d * hh - e * g, H = b * g - a * hh, I = a * e - b * d;
    const unmap = (x, y) => {
      const z = G * x + H * y + I;
      return [(A * x + B * y + C) / z, (D * x + E * y + Fh) / z];
    };
    return { map, unmap };
  }

  /** Estimate how many squares lie across (axis "u") or down (axis "v") the quad. */
  function estimateCount(src, quad, axis) {
    const H = homography(quad);
    const [tl, tr, br, bl] = quad;
    const len = axis === "u"
      ? (Math.hypot(tr[0] - tl[0], tr[1] - tl[1]) + Math.hypot(br[0] - bl[0], br[1] - bl[1])) / 2
      : (Math.hypot(bl[0] - tl[0], bl[1] - tl[1]) + Math.hypot(br[0] - tr[0], br[1] - tr[1])) / 2;
    const ink = inkMap(src, Math.max(8, len / 60));
    const N = Math.max(64, Math.ceil(len * 2));
    const M = 180;
    const prof = new Float32Array(N);
    for (let k = 0; k < N; k++) {
      const a = k / (N - 1);
      let s = 0;
      for (let m = 0; m < M; m++) {
        const b = 0.01 + (0.98 * m) / (M - 1);
        const [x, y] = axis === "u" ? H.map(a, b) : H.map(b, a);
        s += sample(ink, src.w, src.h, x, y);
      }
      prof[k] = s / M;
    }
    const sm = new Float32Array(N);
    for (let k = 0; k < N; k++) sm[k] = (prof[Math.max(0, k - 1)] + 2 * prof[k] + prof[Math.min(N - 1, k + 1)]) / 4;
    let mean = 0;
    for (const v of sm) mean += v;
    mean /= N;
    const z = sm.map((v) => v - mean);
    const ac = (L) => { let s = 0; for (let k = 0; k + L < N; k++) s += z[k] * z[k + L]; return s / (N - L); };
    const a0 = ac(0) || 1;
    const minL = 6, maxL = Math.floor(N / 3);
    const vals = new Float32Array(maxL + 2);
    for (let L = minL - 1; L <= maxL + 1; L++) vals[L] = ac(L) / a0;
    const peaks = [];
    for (let L = minL; L <= maxL; L++) if (vals[L] > vals[L - 1] && vals[L] >= vals[L + 1] && vals[L] > 0.05) peaks.push(L);
    if (!peaks.length) return null;
    const best = Math.max(...peaks.map((L) => vals[L]));
    let lag = peaks.find((L) => vals[L] >= 0.6 * best);
    const y0 = vals[lag - 1], y1 = vals[lag], y2 = vals[lag + 1];
    const den = y0 - 2 * y1 + y2;
    if (den < 0) lag += (0.5 * (y0 - y2)) / den;
    const n0 = (N - 1) / lag;
    // Comb fit: the right count puts every grid line on a dark peak.
    const at = (pos) => {
      const i = Math.round(pos);
      return Math.max(sm[Math.max(0, i - 1)], sm[Math.min(N - 1, i)], sm[Math.min(N - 1, i + 1)]);
    };
    let bestN = Math.round(n0), bestScore = -Infinity;
    for (let n = Math.max(1, Math.floor(n0 * 0.88)); n <= Math.ceil(n0 * 1.12); n++) {
      let s = 0;
      for (let j = 0; j <= n; j++) s += at((j * (N - 1)) / n);
      s /= n + 1;
      if (s > bestScore) { bestScore = s; bestN = n; }
    }
    return bestN;
  }

  /* ---------- mesh of grid intersections ---------- */
  function buildMesh(quad, cols, rows) {
    const H = homography(quad);
    const pts = new Float64Array((rows + 1) * (cols + 1) * 2);
    for (let i = 0; i <= rows; i++)
      for (let j = 0; j <= cols; j++) {
        const [x, y] = H.map(j / cols, i / rows);
        const k = (i * (cols + 1) + j) * 2;
        pts[k] = x;
        pts[k + 1] = y;
      }
    return { pts, cols, rows };
  }

  /** Nudge the mesh onto the printed lines, which can bow a little in a photo. */
  function refineMesh(src, mesh) {
    const { cols, rows } = mesh;
    const P = mesh.pts;
    const at = (i, j) => { const k = (i * (cols + 1) + j) * 2; return [P[k], P[k + 1]]; };
    const cellW = Math.hypot(...sub(at(0, cols), at(0, 0))) / cols;
    const ink = inkMap(src, Math.max(8, cellW * 1.5));
    const { w, h } = src;
    const BAND = 5;

    // offsets[line][band] along the perpendicular direction.
    const solve = (nLines, nAlong, getSeg) => {
      const nb = Math.ceil(nAlong / BAND);
      const off = Array.from({ length: nLines }, () => new Float32Array(nb));
      for (let b = 0; b < nb; b++) {
        let prev = 0;
        for (let l = 0; l < nLines; l++) {
          const a0 = b * BAND, a1 = Math.min(nAlong, a0 + BAND);
          const { A, B, n, size } = getSeg(l, a0, a1);
          const len = Math.hypot(B[0] - A[0], B[1] - A[1]);
          const ns = Math.max(8, Math.ceil(len));
          const range = size * 0.32, step = Math.max(0.25, size / 60);
          let best = prev, bestS = -Infinity;
          for (let d = prev - range; d <= prev + range; d += step) {
            let s = 0;
            for (let t = 0; t < ns; t++) {
              const f = (t + 0.5) / ns;
              s += sample(ink, w, h, A[0] + (B[0] - A[0]) * f + n[0] * d, A[1] + (B[1] - A[1]) * f + n[1] * d);
            }
            s = s / ns - (0.12 * Math.abs(d - prev)) / size;
            if (s > bestS) { bestS = s; best = d; }
          }
          off[l][b] = best;
          prev = best * 0.85;
        }
      }
      // Smooth across bands and lines.
      return off.map((arr, l) =>
        arr.map((v, b) => {
          const vals = [v, arr[b - 1] ?? v, arr[b + 1] ?? v, off[l - 1]?.[b] ?? v, off[l + 1]?.[b] ?? v].sort((x, y) => x - y);
          return vals[2];
        })
      );
    };

    const dirAcross = (i, j) => {
      const a = at(i, Math.max(0, j - 1)), b = at(i, Math.min(cols, j + 1));
      const v = sub(b, a), L = Math.hypot(...v) || 1;
      return [[v[0] / L, v[1] / L], L / (Math.min(cols, j + 1) - Math.max(0, j - 1))];
    };
    const dirDown = (i, j) => {
      const a = at(Math.max(0, i - 1), j), b = at(Math.min(rows, i + 1), j);
      const v = sub(b, a), L = Math.hypot(...v) || 1;
      return [[v[0] / L, v[1] / L], L / (Math.min(rows, i + 1) - Math.max(0, i - 1))];
    };

    const offV = solve(cols + 1, rows, (j, i0, i1) => {
      const [n, size] = dirAcross(Math.round((i0 + i1) / 2), j);
      return { A: at(i0, j), B: at(i1, j), n, size };
    });
    const offH = solve(rows + 1, cols, (i, j0, j1) => {
      const [n, size] = dirDown(i, Math.round((j0 + j1) / 2));
      return { A: at(i, j0), B: at(i, j1), n, size };
    });

    const interp = (arr, pos, nAlong) => {
      const nb = arr.length;
      const f = Math.max(0, Math.min(nb - 1, (pos - BAND / 2) / BAND));
      const b0 = Math.floor(f), b1 = Math.min(nb - 1, b0 + 1), t = f - b0;
      // The last band can be short; good enough for a smooth correction.
      return arr[b0] * (1 - t) + arr[b1] * t;
    };

    const out = new Float64Array(P.length);
    for (let i = 0; i <= rows; i++)
      for (let j = 0; j <= cols; j++) {
        const k = (i * (cols + 1) + j) * 2;
        const [ex] = dirAcross(i, j), [ey] = dirDown(i, j);
        const dv = interp(offV[j], i, rows), dh = interp(offH[i], j, cols);
        out[k] = P[k] + ex[0] * dv + ey[0] * dh;
        out[k + 1] = P[k + 1] + ex[1] * dv + ey[1] * dh;
      }
    return { pts: out, cols, rows };
  }

  function sub(a, b) { return [a[0] - b[0], a[1] - b[1]]; }

  /** Point inside cell (c, r) at fractional (s, t), bilinear over the mesh quad. */
  function cellPoint(mesh, c, r, s, t) {
    const P = mesh.pts, W = mesh.cols + 1;
    const k00 = (r * W + c) * 2, k10 = k00 + 2, k01 = ((r + 1) * W + c) * 2, k11 = k01 + 2;
    const x = (P[k00] * (1 - s) + P[k10] * s) * (1 - t) + (P[k01] * (1 - s) + P[k11] * s) * t;
    const y = (P[k00 + 1] * (1 - s) + P[k10 + 1] * s) * (1 - t) + (P[k01 + 1] * (1 - s) + P[k11 + 1] * s) * t;
    return [x, y];
  }

  function blur3(v, n) {
    const out = new Float32Array(n * n);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        let s = 0, c = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx, yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= n || yy >= n) continue;
            const wgt = dx === 0 && dy === 0 ? 2 : 1;
            s += v[yy * n + xx] * wgt;
            c += wgt;
          }
        out[y * n + x] = s / c;
      }
    return out;
  }

  /** Per-cell ink features plus a "how much ink" score used to spot empty squares. */
  function cellFeatures(src, mesh) {
    const { cols, rows } = mesh;
    const P = mesh.pts;
    const cellW = Math.hypot(P[cols * 2] - P[0], P[cols * 2 + 1] - P[1]) / cols;
    const ink = inkMap(src, Math.max(8, cellW * 1.5));
    const n = cols * rows, D = F * F;
    const feats = new Float32Array(n * D);
    const peak = new Float32Array(n);
    const raw = new Float32Array(D);
    const G = 14, MAXSHIFT = 0.08, half = 0.5 - MARGIN;
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        // Find the symbol's center of ink so small grid misfits don't change its features.
        let wx = 0, wy = 0, wt = 0;
        for (let a = 0; a < G; a++)
          for (let b = 0; b < G; b++) {
            const s = MARGIN + ((b + 0.5) / G) * (1 - 2 * MARGIN);
            const t = MARGIN + ((a + 0.5) / G) * (1 - 2 * MARGIN);
            const [x, y] = cellPoint(mesh, c, r, s, t);
            const v = sample(ink, src.w, src.h, x, y);
            const q = v * v;
            wx += s * q; wy += t * q; wt += q;
          }
        const clampShift = (v) => Math.max(0.5 - MAXSHIFT, Math.min(0.5 + MAXSHIFT, v));
        const cx = wt > 0.5 ? clampShift(wx / wt) : 0.5, cy = wt > 0.5 ? clampShift(wy / wt) : 0.5;
        for (let a = 0; a < F; a++)
          for (let b = 0; b < F; b++) {
            const s = cx - half + ((b + 0.5) / F) * half * 2;
            const t = cy - half + ((a + 0.5) / F) * half * 2;
            const [x, y] = cellPoint(mesh, c, r, s, t);
            raw[a * F + b] = sample(ink, src.w, src.h, x, y);
          }
        const bl = blur3(raw, F);
        let pk = 0, sum = 0;
        for (let d = 0; d < D; d++) { pk = Math.max(pk, bl[d]); sum += bl[d]; }
        peak[idx] = pk * 0.7 + (sum / D) * 1.2;
        // Normalize contrast: shape matters, how dark the print came out doesn't.
        // Unblurred, so small details (the hole in a bold ○) survive.
        const norm = 1 / Math.max(0.25, pk);
        for (let d = 0; d < D; d++) raw[d] = Math.min(1, raw[d] * norm);
        feats.set(raw, idx * D);
      }
    return { feats, peak, D, cols, rows };
  }

  function otsu(values) {
    const bins = 128, hist = new Float64Array(bins);
    let max = 0;
    for (const v of values) max = Math.max(max, v);
    if (!max) return 0.5;
    for (const v of values) hist[Math.min(bins - 1, Math.floor((v / max) * bins))]++;
    const total = values.length;
    let sumAll = 0;
    for (let i = 0; i < bins; i++) sumAll += i * hist[i];
    let wB = 0, sumB = 0, best = 0, thr = 0;
    for (let i = 0; i < bins; i++) {
      wB += hist[i];
      if (!wB) continue;
      const wF = total - wB;
      if (!wF) break;
      sumB += i * hist[i];
      const mB = sumB / wB, mF = (sumAll - sumB) / wF;
      const between = wB * wF * (mB - mF) ** 2;
      if (between > best) { best = between; thr = i; }
    }
    return ((thr + 0.5) / bins) * max;
  }

  function rng(seed) {
    return () => {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** k-means++ over the rows of `feats` listed in `members`. */
  function kmeans(feats, D, members, k, { restarts = 3, iters = 30 } = {}) {
    const n = members.length;
    k = Math.min(k, n);
    if (!k) return { labels: new Int32Array(0), centroids: [] };
    const dist = (i, cen) => {
      let s = 0;
      const o = members[i] * D;
      for (let d = 0; d < D; d++) { const z = feats[o + d] - cen[d]; s += z * z; }
      return s;
    };
    let best = null;
    for (let rs = 0; rs < restarts; rs++) {
      const rand = rng(1234 + rs * 77);
      const first = members[(rand() * n) | 0];
      const cents = [Float32Array.from(feats.subarray(first * D, first * D + D))];
      const dmin = new Float64Array(n).fill(Infinity);
      while (cents.length < k) {
        let total = 0;
        const last = cents[cents.length - 1];
        for (let i = 0; i < n; i++) { dmin[i] = Math.min(dmin[i], dist(i, last)); total += dmin[i]; }
        let pick = rand() * total, chosen = n - 1;
        for (let i = 0; i < n; i++) { pick -= dmin[i]; if (pick <= 0) { chosen = i; break; } }
        cents.push(Float32Array.from(feats.subarray(members[chosen] * D, members[chosen] * D + D)));
      }
      const labels = new Int32Array(n);
      let inertia = 0;
      for (let it = 0; it < iters; it++) {
        let moved = 0;
        inertia = 0;
        for (let i = 0; i < n; i++) {
          let bl = 0, bd = Infinity;
          for (let c = 0; c < k; c++) { const dd = dist(i, cents[c]); if (dd < bd) { bd = dd; bl = c; } }
          if (labels[i] !== bl) { labels[i] = bl; moved++; }
          inertia += bd;
        }
        const sums = Array.from({ length: k }, () => new Float64Array(D));
        const counts = new Int32Array(k);
        for (let i = 0; i < n; i++) {
          const o = members[i] * D, s = sums[labels[i]];
          for (let d = 0; d < D; d++) s[d] += feats[o + d];
          counts[labels[i]]++;
        }
        for (let c = 0; c < k; c++) {
          if (counts[c]) cents[c] = Float32Array.from(sums[c], (v) => v / counts[c]);
          else {
            // Re-seed an empty cluster at the worst-fitting point.
            let wi = 0, wd = -1;
            for (let i = 0; i < n; i++) { const dd = dist(i, cents[labels[i]]); if (dd > wd) { wd = dd; wi = i; } }
            cents[c] = Float32Array.from(feats.subarray(members[wi] * D, members[wi] * D + D));
          }
        }
        if (it > 0 && moved === 0) break;
      }
      if (!best || inertia < best.inertia) best = { labels, centroids: cents, inertia };
    }
    return best;
  }

  /* ---------- symbol templates ---------- */
  let templateCache = null;
  function templates() {
    if (templateCache) return templateCache;
    const S = 80;
    const cv = document.createElement("canvas");
    cv.width = cv.height = S;
    const g = cv.getContext("2d", { willReadFrequently: true });
    const sprite = new X.Renderer();
    templateCache = X.MATCH_GLYPHS.map((glyph) => {
      g.clearRect(0, 0, S, S);
      g.drawImage(sprite.glyphSprite(glyph, "#000", S), 0, 0);
      const px = g.getImageData(0, 0, S, S).data;
      const raw = new Float32Array(F * F);
      for (let a = 0; a < F; a++)
        for (let b = 0; b < F; b++) {
          const x0 = Math.floor((MARGIN + (b / F) * (1 - 2 * MARGIN)) * S), x1 = Math.ceil((MARGIN + ((b + 1) / F) * (1 - 2 * MARGIN)) * S);
          const y0 = Math.floor((MARGIN + (a / F) * (1 - 2 * MARGIN)) * S), y1 = Math.ceil((MARGIN + ((a + 1) / F) * (1 - 2 * MARGIN)) * S);
          let s = 0, n = 0;
          for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { s += px[(y * S + x) * 4 + 3] / 255; n++; }
          raw[a * F + b] = s / n;
        }
      return { glyph, vec: blur3(raw, F) };
    });
    return templateCache;
  }

  function similarity(a, t) {
    // Best cosine similarity allowing a one-sample shift.
    let best = -1;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        let ab = 0, aa = 0, bb = 0;
        for (let y = 0; y < F; y++)
          for (let x = 0; x < F; x++) {
            const xs = x + dx, ys = y + dy;
            const tv = xs >= 0 && ys >= 0 && xs < F && ys < F ? t[ys * F + xs] : 0;
            const av = a[y * F + x];
            ab += av * tv; aa += av * av; bb += tv * tv;
          }
        const s = ab / (Math.sqrt(aa * bb) || 1);
        if (s > best) best = s;
      }
    return best;
  }

  /** Give each centroid a distinct best-guess glyph. */
  function guessGlyphs(centroids) {
    const T = templates();
    const pairs = [];
    centroids.forEach((c, ci) => T.forEach((t, ti) => pairs.push([similarity(c, t.vec), ci, ti])));
    pairs.sort((a, b) => b[0] - a[0]);
    const out = new Array(centroids.length).fill(null);
    const usedT = new Set();
    for (const [, ci, ti] of pairs) {
      if (out[ci] !== null || usedT.has(ti)) continue;
      out[ci] = T[ti].glyph;
      usedT.add(ti);
    }
    const spare = X.GLYPHS.filter((g) => !usedT.has(T.findIndex((t) => t.glyph === g)) && !out.includes(g));
    return out.map((g) => g || spare.shift() || "?");
  }

  /* ---------- pictures ---------- */
  function sampleRGB(src, x, y) {
    const { w, h, rgba } = src;
    x = Math.max(0, Math.min(w - 1.001, x));
    y = Math.max(0, Math.min(h - 1.001, y));
    const x0 = x | 0, y0 = y | 0, tx = x - x0, ty = y - y0;
    const i00 = (y0 * w + x0) * 4, i10 = i00 + 4, i01 = i00 + w * 4, i11 = i01 + 4;
    const out = [0, 0, 0];
    for (let ch = 0; ch < 3; ch++)
      out[ch] = (rgba[i00 + ch] * (1 - tx) + rgba[i10 + ch] * tx) * (1 - ty) + (rgba[i01 + ch] * (1 - tx) + rgba[i11 + ch] * tx) * ty;
    return out;
  }

  /** A small picture of one cell straight from the photo. */
  function cellTile(src, mesh, c, r, size = 28, pad = 0.12) {
    const cv = document.createElement("canvas");
    cv.width = cv.height = size;
    const g = cv.getContext("2d");
    const img = g.createImageData(size, size);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const s = -pad + ((x + 0.5) / size) * (1 + 2 * pad), t = -pad + ((y + 0.5) / size) * (1 + 2 * pad);
        const [px, py] = cellPoint(mesh, c, r, s, t);
        const [R, G, B] = sampleRGB(src, px, py);
        const k = (y * size + x) * 4;
        img.data[k] = R; img.data[k + 1] = G; img.data[k + 2] = B; img.data[k + 3] = 255;
      }
    g.putImageData(img, 0, 0);
    return cv;
  }

  /** The chart straightened so each square is k×k pixels. */
  function rectify(src, mesh, k) {
    const { cols, rows } = mesh;
    const cv = document.createElement("canvas");
    cv.width = cols * k;
    cv.height = rows * k;
    const g = cv.getContext("2d");
    const img = g.createImageData(cv.width, cv.height);
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++)
        for (let y = 0; y < k; y++)
          for (let x = 0; x < k; x++) {
            const [px, py] = cellPoint(mesh, c, r, (x + 0.5) / k, (y + 0.5) / k);
            const [R, G, B] = sampleRGB(src, px, py);
            const o = ((r * k + y) * cv.width + c * k + x) * 4;
            img.data[o] = R; img.data[o + 1] = G; img.data[o + 2] = B; img.data[o + 3] = 255;
          }
    g.putImageData(img, 0, 0);
    return cv;
  }

  /** Which cell of the mesh contains image point (x, y)? */
  function cellAtPoint(mesh, quad, x, y) {
    const [u, v] = homography(quad).unmap(x, y);
    let c = Math.floor(u * mesh.cols), r = Math.floor(v * mesh.rows);
    if (c < 0 || r < 0 || c >= mesh.cols || r >= mesh.rows) return null;
    // Polish against the refined mesh by checking neighbours.
    let best = [c, r], bd = Infinity;
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++) {
        const cc = c + dc, rr = r + dr;
        if (cc < 0 || rr < 0 || cc >= mesh.cols || rr >= mesh.rows) continue;
        const [cx, cy] = cellPoint(mesh, cc, rr, 0.5, 0.5);
        const d = (cx - x) ** 2 + (cy - y) ** 2;
        if (d < bd) { bd = d; best = [cc, rr]; }
      }
    return { c: best[0], r: best[1] };
  }

  return {
    F, loadImage, prepare, inkMap, homography, estimateCount, buildMesh, refineMesh,
    cellPoint, cellFeatures, otsu, kmeans, guessGlyphs, cellTile, rectify, cellAtPoint, similarity,
  };
})();
