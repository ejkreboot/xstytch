/* Pattern data model, selection regions and undo history. */
window.X = window.X || {};

const EMPTY = -1;
X.EMPTY = EMPTY;

X.Pattern = class Pattern {
  constructor(w, h, cells, palette, name) {
    this.w = w;
    this.h = h;
    this.cells = cells || new Int16Array(w * h).fill(EMPTY);
    this.palette = palette || [];
    this.name = name || "Untitled pattern";
    this.fabric = null; // Aida color for the Stitches view; null = default cream
    this.done = new Uint8Array(h); // 1 = the stitcher has finished this row
  }

  static blank(w, h, name) {
    return new Pattern(w, h, null, [], name);
  }

  inBounds(c, r) {
    return c >= 0 && r >= 0 && c < this.w && r < this.h;
  }
  get(c, r) {
    return this.inBounds(c, r) ? this.cells[r * this.w + c] : EMPTY;
  }
  set(c, r, v) {
    if (this.inBounds(c, r)) this.cells[r * this.w + c] = v;
  }

  counts() {
    const out = new Array(this.palette.length).fill(0);
    for (const v of this.cells) if (v >= 0) out[v]++;
    return out;
  }
  stitchCount() {
    let n = 0;
    for (const v of this.cells) if (v >= 0) n++;
    return n;
  }

  /** Rows marked done, and the stitches in them. */
  progress() {
    let rows = 0, stitches = 0, total = 0;
    for (let r = 0; r < this.h; r++) {
      let n = 0;
      for (let c = 0, k = r * this.w; c < this.w; c++, k++) if (this.cells[k] >= 0) n++;
      total += n;
      if (this.done[r]) { rows++; stitches += n; }
    }
    return { rows, stitches, total };
  }

  /** Remove a thread; its stitches become empty and later indices shift down. */
  removeThread(i) {
    this.palette.splice(i, 1);
    for (let k = 0; k < this.cells.length; k++) {
      const v = this.cells[k];
      if (v === i) this.cells[k] = EMPTY;
      else if (v > i) this.cells[k] = v - 1;
    }
  }

  /** Resize the fabric. ax/ay in {0,1,2} = anchor left/center/right, top/middle/bottom. */
  resize(nw, nh, ax, ay) {
    const dx = Math.round(((nw - this.w) * ax) / 2);
    const dy = Math.round(((nh - this.h) * ay) / 2);
    const next = new Int16Array(nw * nh).fill(EMPTY);
    for (let r = 0; r < this.h; r++) {
      const nr = r + dy;
      if (nr < 0 || nr >= nh) continue;
      for (let c = 0; c < this.w; c++) {
        const nc = c + dx;
        if (nc < 0 || nc >= nw) continue;
        next[nr * nw + nc] = this.cells[r * this.w + c];
      }
    }
    const done = new Uint8Array(nh);
    for (let r = 0; r < this.h; r++) if (r + dy >= 0 && r + dy < nh) done[r + dy] = this.done[r];
    this.w = nw;
    this.h = nh;
    this.cells = next;
    this.done = done;
    return { dx, dy };
  }

  snapshot() {
    return {
      w: this.w,
      h: this.h,
      cells: this.cells.slice(),
      palette: this.palette.map((p) => ({ ...p })),
      fabric: this.fabric,
      done: this.done.slice(),
    };
  }
  restore(s) {
    this.w = s.w;
    this.h = s.h;
    this.cells = s.cells.slice();
    this.palette = s.palette.map((p) => ({ ...p }));
    this.fabric = s.fabric ?? null;
    this.done = s.done ? s.done.slice() : new Uint8Array(s.h);
  }

  toJSON() {
    // Run-length encode cells to keep saved files small.
    const runs = [];
    let prev = this.cells[0], n = 0;
    for (const v of this.cells) {
      if (v === prev) n++;
      else { runs.push(prev, n); prev = v; n = 1; }
    }
    runs.push(prev, n);
    const done = [];
    this.done.forEach((d, r) => d && done.push(r));
    return {
      format: "xstytch", version: 1, name: this.name, w: this.w, h: this.h, palette: this.palette, rle: runs,
      ...(this.fabric ? { fabric: this.fabric } : {}),
      ...(done.length ? { done } : {}), // indices of finished rows
    };
  }

  static fromJSON(o) {
    if (!o || o.format !== "xstytch") throw new Error("Not an xstytch pattern file");
    const cells = new Int16Array(o.w * o.h).fill(EMPTY);
    let k = 0;
    for (let i = 0; i < o.rle.length; i += 2) {
      cells.fill(o.rle[i], k, k + o.rle[i + 1]);
      k += o.rle[i + 1];
    }
    const p = new Pattern(o.w, o.h, cells, o.palette.map((p) => ({ ...p })), o.name);
    p.fabric = X.color.normalize(o.fabric || "") || null;
    for (const r of Array.isArray(o.done) ? o.done : []) if (Number.isInteger(r) && r >= 0 && r < o.h) p.done[r] = 1;
    return p;
  }
};

/* ---------- Selection regions ----------
 * A region is { x, y, w, h, mask: Uint8Array(w*h), data: Int16Array|null }.
 * When data is set, the region is "floating": its stitches have been lifted
 * off the fabric and move with the region until committed.
 */
X.region = {
  fromRect(c0, r0, c1, r1) {
    const x = Math.min(c0, c1), y = Math.min(r0, r1);
    const w = Math.abs(c1 - c0) + 1, h = Math.abs(r1 - r0) + 1;
    return { x, y, w, h, mask: new Uint8Array(w * h).fill(1), data: null };
  },

  /** Crop a full-size mask (W×H) into a tight region; null when empty. */
  fromFullMask(full, W, H) {
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let r = 0; r < H; r++)
      for (let c = 0; c < W; c++)
        if (full[r * W + c]) {
          if (c < x0) x0 = c;
          if (c > x1) x1 = c;
          if (r < y0) y0 = r;
          if (r > y1) y1 = r;
        }
    if (x1 < 0) return null;
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    const mask = new Uint8Array(w * h);
    for (let r = 0; r < h; r++)
      for (let c = 0; c < w; c++) mask[r * w + c] = full[(r + y0) * W + c + x0];
    return { x: x0, y: y0, w, h, mask, data: null };
  },

  toFullMask(reg, W, H) {
    const full = new Uint8Array(W * H);
    if (!reg) return full;
    for (let r = 0; r < reg.h; r++)
      for (let c = 0; c < reg.w; c++) {
        if (!reg.mask[r * reg.w + c]) continue;
        const pc = c + reg.x, pr = r + reg.y;
        if (pc >= 0 && pr >= 0 && pc < W && pr < H) full[pr * W + pc] = 1;
      }
    return full;
  },

  /** mode: "replace" | "add" | "subtract" */
  combine(base, next, mode, W, H) {
    if (mode === "replace" || !base) return mode === "subtract" ? base : next;
    const a = X.region.toFullMask(base, W, H);
    const b = X.region.toFullMask(next, W, H);
    for (let i = 0; i < a.length; i++) a[i] = mode === "add" ? a[i] | b[i] : a[i] & !b[i];
    return X.region.fromFullMask(a, W, H);
  },

  contains(reg, c, r) {
    if (!reg) return false;
    const lc = c - reg.x, lr = r - reg.y;
    return lc >= 0 && lr >= 0 && lc < reg.w && lr < reg.h && reg.mask[lr * reg.w + lc] === 1;
  },

  count(reg) {
    let n = 0;
    if (reg) for (const m of reg.mask) n += m;
    return n;
  },

  /** Cell-edge segments outlining the region, in region-local cell units. */
  outline(reg) {
    const segs = [];
    const { w, h, mask } = reg;
    const at = (c, r) => c >= 0 && r >= 0 && c < w && r < h && mask[r * w + c] === 1;
    // Horizontal edges, merged into runs.
    for (let r = 0; r <= h; r++) {
      let start = -1;
      for (let c = 0; c <= w; c++) {
        const edge = c < w && at(c, r) !== at(c, r - 1);
        if (edge && start < 0) start = c;
        if (!edge && start >= 0) { segs.push([start, r, c, r]); start = -1; }
      }
    }
    for (let c = 0; c <= w; c++) {
      let start = -1;
      for (let r = 0; r <= h; r++) {
        const edge = r < h && at(c, r) !== at(c - 1, r);
        if (edge && start < 0) start = r;
        if (!edge && start >= 0) { segs.push([c, start, c, r]); start = -1; }
      }
    }
    return segs;
  },

  /** Cells whose centers fall inside a polygon given in cell coordinates. */
  fromPolygon(points, W, H) {
    if (points.length < 3) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of points) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    const c0 = Math.max(0, Math.floor(minX)), c1 = Math.min(W - 1, Math.ceil(maxX));
    const r0 = Math.max(0, Math.floor(minY)), r1 = Math.min(H - 1, Math.ceil(maxY));
    const full = new Uint8Array(W * H);
    for (let r = r0; r <= r1; r++) {
      const py = r + 0.5;
      // Scanline: collect crossings for this row's center line.
      const xs = [];
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [xi, yi] = points[i], [xj, yj] = points[j];
        if ((yi > py) !== (yj > py)) xs.push(xi + ((py - yi) * (xj - xi)) / (yj - yi));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const from = Math.max(c0, Math.ceil(xs[k] - 0.5));
        const to = Math.min(c1, Math.floor(xs[k + 1] - 0.5));
        for (let c = from; c <= to; c++) full[r * W + c] = 1;
      }
    }
    return X.region.fromFullMask(full, W, H);
  },

  copy(reg) {
    if (!reg) return null;
    return { ...reg, mask: reg.mask.slice(), data: reg.data ? reg.data.slice() : null };
  },
};

/* ---------- Undo history ---------- */
X.History = class History {
  constructor(limit = 200) {
    this.limit = limit;
    this.undoStack = [];
    this.redoStack = [];
  }
  push(state) {
    this.undoStack.push(state);
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack.length = 0;
  }
  clear() {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
  }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
};
