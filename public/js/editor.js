/* The pattern editor: viewport, tools, selection and history. */
window.X = window.X || {};

X.Editor = class Editor {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.renderer = new X.Renderer();
    this.history = new X.History();
    this.listeners = {};

    this.pattern = null;
    this.sel = null;
    this.clipboard = null;
    this.view = "symbol";
    this.tool = "pencil";
    this.active = -1;
    this.cs = 16; // CSS px per cell
    this.ox = 0;
    this.oy = 0;
    this.grid = true;        // Symbols and Colors views
    this.gridStitch = true;  // Stitches view has its own setting
    this.crosshair = true;
    this.moveBlanks = true;
    this.ref = null;
    this.highlight = -1;
    this.hover = null;
    this.rowHover = null;   // row under the pointer in the row ruler (or with the Mark rows tool)
    this.showDone = true;   // fade finished rows
    this.lastRow = null;    // last row marked, for ⇧-click ranges
    this.ants = 0;
    this.spaceDown = false;
    this.altDown = false;
    this.drag = null;
    this._raf = 0;

    this._bindPointer();
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    setInterval(() => {
      if (this.sel) { this.ants = (this.ants + 1) % 18; this.requestDraw(); }
    }, 90);
  }

  /* ---------- events ---------- */
  on(name, fn) { (this.listeners[name] ||= []).push(fn); }
  emit(name, data) { (this.listeners[name] || []).forEach((fn) => fn(data)); }
  changed(what = "cells") {
    this.emit("change", what);
    this.requestDraw();
  }

  /* ---------- viewport ---------- */
  get dpr() { return window.devicePixelRatio || 1; }

  resize() {
    const r = this.canvas.parentElement.getBoundingClientRect();
    this.canvas.width = Math.max(1, Math.round(r.width * this.dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * this.dpr));
    this.vw = r.width;
    this.vh = r.height;
    if (this._needsFit && this.pattern) this.fit();
    this.draw();
  }

  fit() {
    if (!this.pattern) return;
    if (!this.vw) { this._needsFit = true; return; }
    this._needsFit = false;
    const pad = 28;
    const aw = this.vw - X.RULER_LEFT - pad * 2, ah = this.vh - X.RULER_TOP - pad * 2;
    this.cs = Math.max(1.5, Math.min(48, Math.min(aw / this.pattern.w, ah / this.pattern.h)));
    this.ox = X.RULER_LEFT + pad + (aw - this.cs * this.pattern.w) / 2;
    this.oy = X.RULER_TOP + pad + (ah - this.cs * this.pattern.h) / 2;
    this.emit("zoom", this.cs);
    this.requestDraw();
  }

  zoomAt(factor, sx, sy) {
    const next = Math.max(1.5, Math.min(120, this.cs * factor));
    const k = next / this.cs;
    if (sx == null) { sx = this.vw / 2; sy = this.vh / 2; }
    this.ox = sx - (sx - this.ox) * k;
    this.oy = sy - (sy - this.oy) * k;
    this.cs = next;
    this.emit("zoom", this.cs);
    this.requestDraw();
  }

  cellAt(sx, sy) {
    const fx = (sx - this.ox) / this.cs, fy = (sy - this.oy) / this.cs;
    return { c: Math.floor(fx), r: Math.floor(fy), fx, fy };
  }

  requestDraw() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => { this._raf = 0; this.draw(); });
  }

  draw() {
    const d = this.dpr;
    this.renderer.draw(this.ctx, {
      pattern: this.pattern,
      view: this.view,
      cs: this.cs * d,
      ox: this.ox * d,
      oy: this.oy * d,
      vw: this.canvas.width,
      vh: this.canvas.height,
      dpr: d,
      grid: this.view === "stitch" ? this.gridStitch : this.grid,
      crosshair: this.crosshair,
      rulers: true,
      ref: this.ref,
      sel: this.sel,
      moveBlanks: this.moveBlanks,
      highlight: this.highlight,
      hover: this.hover,
      done: this.pattern && this.pattern.done,
      showDone: this.showDone,
      rowHover: this.drag && this.drag.kind === "rows" ? null : this.rowHover,
      preview: this.drag && this.drag.preview,
      ants: this.ants,
    });
  }

  /* ---------- document ---------- */
  setPattern(p) {
    this.pattern = p;
    this.sel = null;
    this.history.clear();
    this.active = p.palette.length ? 0 : -1;
    this.renderer.invalidate();
    this.fit();
    this.emit("selection");
    this.changed("all");
  }

  snapshot() {
    const s = this.pattern.snapshot();
    s.sel = this.sel && !this.sel.data ? X.region.copy(this.sel) : null;
    return s;
  }

  checkpoint() {
    this.history.push(this.snapshot());
    this.emit("history");
  }

  _restore(s) {
    this.pattern.restore(s);
    this.sel = s.sel ? X.region.copy(s.sel) : null;
    if (this.active >= this.pattern.palette.length) this.active = this.pattern.palette.length - 1;
    this.renderer.invalidate();
    this.emit("selection");
    this.emit("history");
    this.changed("all");
  }

  undo() {
    if (!this.pattern || !this.history.canUndo) return;
    this.commitFloat();
    this.history.redoStack.push(this.snapshot());
    this._restore(this.history.undoStack.pop());
  }

  redo() {
    if (!this.pattern || !this.history.canRedo) return;
    this.commitFloat();
    this.history.undoStack.push(this.snapshot());
    this._restore(this.history.redoStack.pop());
  }

  /* ---------- threads ---------- */
  addThread(t) {
    this.commitFloat();
    this.checkpoint();
    this.pattern.palette.push(t);
    this.active = this.pattern.palette.length - 1;
    this.renderer.invalidate();
    this.changed("palette");
  }

  updateThread(i, patch, { record = true } = {}) {
    if (record) this.checkpoint();
    Object.assign(this.pattern.palette[i], patch);
    this.renderer.invalidate();
    this.changed("palette");
  }

  /** Set the Aida color shown in the Stitches view (null = default). */
  setFabric(color, { record = true } = {}) {
    if (!this.pattern) return;
    if (record) this.checkpoint();
    this.pattern.fabric = color;
    this.changed("fabric");
  }

  removeThread(i) {
    this.commitFloat();
    this.checkpoint();
    this.pattern.removeThread(i);
    if (this.active >= this.pattern.palette.length) this.active = this.pattern.palette.length - 1;
    this.highlight = -1;
    this.renderer.invalidate();
    this.changed("palette");
  }

  /** Turn every stitch of thread `from` into thread `to`, then drop `from`. Returns stitches moved. */
  mergeThreads(from, to) {
    const p = this.pattern;
    if (from === to || !p.palette[from] || !p.palette[to]) return 0;
    this.commitFloat();
    this.checkpoint();
    let moved = 0;
    for (let k = 0; k < p.cells.length; k++)
      if (p.cells[k] === from) { p.cells[k] = to; moved++; }
    p.removeThread(from);
    const target = to > from ? to - 1 : to;
    if (this.active === from || this.active === to) this.active = target;
    else if (this.active > from) this.active--;
    this.highlight = -1;
    this.renderer.invalidate();
    this.changed("palette");
    return moved;
  }

  /** Select every stitch of one thread. Returns how many. */
  selectThread(i) {
    this.commitFloat();
    const p = this.pattern;
    const full = new Uint8Array(p.w * p.h);
    let n = 0;
    for (let k = 0; k < p.cells.length; k++) if (p.cells[k] === i) { full[k] = 1; n++; }
    this.setSelection(X.region.fromFullMask(full, p.w, p.h));
    return n;
  }

  setActive(i) {
    this.active = i;
    this.emit("active", i);
  }

  /* ---------- finished rows ---------- */
  /** Mark rows a..b (inclusive, any order) done or not done. */
  setRowsDone(a, b, on, { record = true } = {}) {
    const p = this.pattern;
    if (!p) return;
    if (record) { this.commitFloat(); this.checkpoint(); }
    const lo = Math.max(0, Math.min(a, b)), hi = Math.min(p.h - 1, Math.max(a, b));
    for (let r = lo; r <= hi; r++) p.done[r] = on ? 1 : 0;
    this.changed("progress");
  }

  /** Mark the first unfinished row, top down. Returns its index, or -1 when all are done. */
  markNextRow() {
    const p = this.pattern;
    if (!p) return -1;
    const r = p.done.indexOf(0);
    if (r < 0) return -1;
    this.setRowsDone(r, r, true);
    this.lastRow = r;
    return r;
  }

  clearDone() {
    if (!this.pattern || !this.pattern.done.includes(1)) return;
    this.commitFloat();
    this.checkpoint();
    this.pattern.done.fill(0);
    this.lastRow = null;
    this.changed("progress");
  }

  /** Row under a screen point in the left ruler, or null. */
  _rulerRow(sx, sy) {
    if (!this.pattern || sx >= X.RULER_LEFT || sy <= X.RULER_TOP) return null;
    const r = Math.floor((sy - this.oy) / this.cs);
    return r >= 0 && r < this.pattern.h ? r : null;
  }

  /* ---------- painting ---------- */
  _canPaint(c, r) {
    if (!this.pattern.inBounds(c, r)) return false;
    return !this.sel || X.region.contains(this.sel, c, r);
  }

  _paintLine(c0, r0, c1, r1, v) {
    let dc = Math.abs(c1 - c0), dr = -Math.abs(r1 - r0);
    const sc = c0 < c1 ? 1 : -1, sr = r0 < r1 ? 1 : -1;
    let err = dc + dr;
    for (;;) {
      if (this._canPaint(c0, r0)) this.pattern.set(c0, r0, v);
      if (c0 === c1 && r0 === r1) break;
      const e2 = 2 * err;
      if (e2 >= dr) { err += dr; c0 += sc; }
      if (e2 <= dc) { err += dc; r0 += sr; }
    }
  }

  _flood(c, r, v) {
    const p = this.pattern;
    if (!this._canPaint(c, r)) return;
    const target = p.get(c, r);
    if (target === v) return;
    const stack = [[c, r]];
    while (stack.length) {
      const [x, y] = stack.pop();
      if (!this._canPaint(x, y) || p.get(x, y) !== target) continue;
      p.set(x, y, v);
      stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
  }

  /* ---------- selection ---------- */
  setSelection(reg) {
    this.commitFloat();
    this.sel = reg;
    this.emit("selection");
    this.requestDraw();
  }

  selectAll() {
    if (!this.pattern) return;
    this.setSelection(X.region.fromRect(0, 0, this.pattern.w - 1, this.pattern.h - 1));
  }

  deselect() {
    this.setSelection(null);
  }

  get floating() { return Boolean(this.sel && this.sel.data); }

  /** Lift the selected stitches off the fabric so they can move. */
  lift() {
    const s = this.sel;
    if (!s || s.data) return;
    this.checkpoint();
    s.origin = { x: s.x, y: s.y };
    s.data = new Int16Array(s.w * s.h).fill(X.EMPTY);
    for (let r = 0; r < s.h; r++)
      for (let c = 0; c < s.w; c++) {
        const i = r * s.w + c;
        if (!s.mask[i]) continue;
        s.data[i] = this.pattern.get(c + s.x, r + s.y);
        this.pattern.set(c + s.x, r + s.y, X.EMPTY);
      }
  }

  /** Put floating stitches down where they are now. */
  commitFloat() {
    const s = this.sel;
    if (!s || !s.data) return;
    const p = this.pattern;
    for (let r = 0; r < s.h; r++)
      for (let c = 0; c < s.w; c++) {
        const i = r * s.w + c;
        if (!s.mask[i]) continue;
        const v = s.data[i];
        if (v >= 0 || this.moveBlanks) p.set(c + s.x, r + s.y, v);
      }
    s.data = null;
    const full = X.region.toFullMask(s, p.w, p.h);
    this.sel = X.region.fromFullMask(full, p.w, p.h);
    this.emit("selection");
    this.changed("cells");
  }

  nudge(dc, dr) {
    if (!this.sel) return;
    this.lift();
    this.sel.x += dc;
    this.sel.y += dr;
    this.emit("selection");
    this.changed("cells");
  }

  flip(axis) {
    const s = this.sel;
    if (!s) return;
    this.lift();
    const mask = new Uint8Array(s.mask.length), data = new Int16Array(s.data.length);
    for (let r = 0; r < s.h; r++)
      for (let c = 0; c < s.w; c++) {
        const src = r * s.w + c;
        const dst = axis === "h" ? r * s.w + (s.w - 1 - c) : (s.h - 1 - r) * s.w + c;
        mask[dst] = s.mask[src];
        data[dst] = s.data[src];
      }
    s.mask = mask;
    s.data = data;
    delete s._outline;
    this.changed("cells");
  }

  deleteSelection() {
    if (!this.sel) return;
    this.commitFloat();
    if (!this.sel) return;
    this.checkpoint();
    const s = this.sel;
    for (let r = 0; r < s.h; r++)
      for (let c = 0; c < s.w; c++)
        if (s.mask[r * s.w + c]) this.pattern.set(c + s.x, r + s.y, X.EMPTY);
    this.changed("cells");
  }

  copy() {
    const s = this.sel;
    if (!s) return false;
    const data = s.data ? s.data.slice() : new Int16Array(s.w * s.h).fill(X.EMPTY);
    if (!s.data)
      for (let r = 0; r < s.h; r++)
        for (let c = 0; c < s.w; c++)
          if (s.mask[r * s.w + c]) data[r * s.w + c] = this.pattern.get(c + s.x, r + s.y);
    this.clipboard = { x: s.x, y: s.y, w: s.w, h: s.h, mask: s.mask.slice(), data };
    return true;
  }

  cut() {
    if (this.copy()) this.deleteSelection();
  }

  paste() {
    const clip = this.clipboard;
    if (!clip || !this.pattern) return;
    this.commitFloat();
    this.checkpoint();
    let { x, y } = clip;
    // If the original spot is off screen, drop it in the middle of the view.
    const a = this.cellAt(X.RULER_LEFT, X.RULER_TOP), b = this.cellAt(this.vw, this.vh);
    if (x + clip.w < a.c || x > b.c || y + clip.h < a.r || y > b.r) {
      const m = this.cellAt((X.RULER_LEFT + this.vw) / 2, (X.RULER_TOP + this.vh) / 2);
      x = m.c - (clip.w >> 1);
      y = m.r - (clip.h >> 1);
    }
    this.sel = { x, y, w: clip.w, h: clip.h, mask: clip.mask.slice(), data: clip.data.slice() };
    this.emit("selection");
    this.changed("cells");
  }

  resizeFabric(w, h, ax, ay) {
    this.commitFloat();
    this.checkpoint();
    this.sel = null;
    const { dx, dy } = this.pattern.resize(w, h, ax, ay);
    this.ox -= dx * this.cs;
    this.oy -= dy * this.cs;
    this.emit("selection");
    this.changed("all");
    this.fit();
  }

  /* ---------- pointer ---------- */
  effectiveTool(e) {
    if (this.spaceDown || (e && e.button === 1)) return "pan";
    if ((this.altDown || (e && e.altKey)) && ["pencil", "eraser", "fill"].includes(this.tool)) return "picker";
    return this.tool;
  }

  updateCursor(e) {
    const t = this.effectiveTool(e);
    let cur = "crosshair";
    if (t === "pan") cur = this.drag && this.drag.kind === "pan" ? "grabbing" : "grab";
    else if (this.rowHover != null || (this.drag && this.drag.kind === "rows")) cur = "pointer";
    else if (t === "move") cur = "move";
    else if ((t === "rect" || t === "lasso") && this.hover && X.region.contains(this.sel, this.hover.c, this.hover.r) && !(e && (e.shiftKey || e.altKey)))
      cur = "move";
    else if (t === "picker") cur = "copy";
    this.canvas.style.cursor = cur;
  }

  _bindPointer() {
    const cv = this.canvas;
    const pos = (e) => {
      const r = cv.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };

    cv.addEventListener("pointerdown", (e) => {
      if (!this.pattern) return;
      cv.focus();
      cv.setPointerCapture(e.pointerId);
      const [sx, sy] = pos(e);
      const cell = this.cellAt(sx, sy);
      const tool = this.effectiveTool(e);
      e.preventDefault();

      const rulerRow = tool === "pan" ? null : this._rulerRow(sx, sy);
      const rowsTool = tool === "rows" && cell.r >= 0 && cell.r < this.pattern.h;
      if (rulerRow != null || rowsTool) {
        // Click a row number (or any square with the Mark rows tool) to mark that row
        // done; drag to mark a run of rows. The row clicked decides: done → not done, or
        // the other way. ⇧-click does the same to every row since the last one.
        const r = rulerRow != null ? rulerRow : cell.r;
        const p = this.pattern;
        const anchor = e.shiftKey && this.lastRow != null && this.lastRow < p.h ? this.lastRow : r;
        const on = !p.done[r];
        this.commitFloat();
        this.checkpoint();
        this.drag = { kind: "rows", anchor, on, last: r, before: p.done.slice() };
        this.setRowsDone(anchor, r, on, { record: false });
        this.lastRow = r;
      } else if (tool === "pan") {
        this.drag = { kind: "pan", sx, sy, ox: this.ox, oy: this.oy };
      } else if (tool === "pencil" || tool === "eraser") {
        if (tool === "pencil" && this.active < 0) { this.emit("toast", "Add a thread first"); return; }
        this.commitFloat();
        this.checkpoint();
        const v = tool === "eraser" || e.button === 2 ? X.EMPTY : this.active;
        this._paintLine(cell.c, cell.r, cell.c, cell.r, v);
        this.drag = { kind: "paint", v, last: cell };
        this.changed("cells");
      } else if (tool === "fill") {
        if (this.active < 0) { this.emit("toast", "Add a thread first"); return; }
        this.commitFloat();
        this.checkpoint();
        this._flood(cell.c, cell.r, e.button === 2 ? X.EMPTY : this.active);
        this.changed("cells");
      } else if (tool === "picker") {
        const v = this.floating && X.region.contains(this.sel, cell.c, cell.r)
          ? this.sel.data[(cell.r - this.sel.y) * this.sel.w + cell.c - this.sel.x]
          : this.pattern.get(cell.c, cell.r);
        if (v >= 0) this.setActive(v);
      } else if (tool === "move" || ((tool === "rect" || tool === "lasso") && X.region.contains(this.sel, cell.c, cell.r) && !e.shiftKey && !e.altKey)) {
        if (!this.sel) { this.emit("toast", "Select some stitches first"); return; }
        this.drag = { kind: "move", start: cell, x: this.sel.x, y: this.sel.y };
      } else if (tool === "rect" || tool === "lasso") {
        const mode = e.shiftKey ? "add" : e.altKey ? "subtract" : "replace";
        if (mode === "replace") this.commitFloat();
        this.drag = tool === "rect"
          ? { kind: "rect", mode, start: cell, preview: { type: "rect", c0: cell.c, r0: cell.r, c1: cell.c, r1: cell.r } }
          : { kind: "lasso", mode, start: cell, preview: { type: "lasso", pts: [[cell.fx, cell.fy]] } };
      }
      this.updateCursor(e);
      this.requestDraw();
    });

    cv.addEventListener("pointermove", (e) => {
      if (!this.pattern) return;
      const [sx, sy] = pos(e);
      const cell = this.cellAt(sx, sy);
      const prev = this.hover, prevRow = this.rowHover;
      this.hover = { c: cell.c, r: cell.r };
      const d = this.drag;
      this.rowHover = d && d.kind !== "rows" ? null : this._rulerRow(sx, sy);
      if (this.rowHover == null && this.effectiveTool(e) === "rows" && this.pattern.inBounds(cell.c, cell.r)) this.rowHover = cell.r;
      if (!prev || prev.c !== cell.c || prev.r !== cell.r || prevRow !== this.rowHover) {
        this.emit("hover", this.hover);
        this.requestDraw();
      }
      if (!d) { this.updateCursor(e); return; }
      if (d.kind === "rows") {
        // Rows between the anchor and the pointer take the new state; the rest go back
        // to how they were, so dragging back up undoes the overshoot.
        const p = this.pattern;
        const r = Math.max(0, Math.min(p.h - 1, cell.r));
        if (r !== d.last) {
          d.last = r;
          p.done.set(d.before);
          this.setRowsDone(d.anchor, r, d.on, { record: false });
          this.lastRow = r;
        }
      } else if (d.kind === "pan") {
        this.ox = d.ox + (sx - d.sx);
        this.oy = d.oy + (sy - d.sy);
        this.requestDraw();
      } else if (d.kind === "paint") {
        if (cell.c !== d.last.c || cell.r !== d.last.r) {
          this._paintLine(d.last.c, d.last.r, cell.c, cell.r, d.v);
          d.last = cell;
          this.changed("cells");
        }
      } else if (d.kind === "move") {
        const dc = cell.c - d.start.c, dr = cell.r - d.start.r;
        if (dc || dr || this.sel.data) {
          if (!this.sel.data && (dc || dr)) this.lift();
          if (this.sel.x !== d.x + dc || this.sel.y !== d.y + dr) {
            this.sel.x = d.x + dc;
            this.sel.y = d.y + dr;
            this.emit("selection");
            this.requestDraw();
          }
        }
      } else if (d.kind === "rect") {
        d.preview.c1 = cell.c;
        d.preview.r1 = cell.r;
        d.moved = d.moved || cell.c !== d.start.c || cell.r !== d.start.r;
        this.requestDraw();
      } else if (d.kind === "lasso") {
        const pts = d.preview.pts, last = pts[pts.length - 1];
        if (Math.hypot(cell.fx - last[0], cell.fy - last[1]) * this.cs > 3) {
          pts.push([cell.fx, cell.fy]);
          d.moved = true;
          this.requestDraw();
        }
      }
    });

    const end = (e) => {
      const d = this.drag;
      this.drag = null;
      if (!d || !this.pattern) return;
      const p = this.pattern;
      if (d.kind === "rect" || d.kind === "lasso") {
        let reg = null;
        if (d.moved) {
          if (d.kind === "rect") {
            const cl = (v, m) => Math.max(0, Math.min(m - 1, v));
            const { c0, r0, c1, r1 } = d.preview;
            const out = Math.max(c0, c1) < 0 || Math.min(c0, c1) >= p.w || Math.max(r0, r1) < 0 || Math.min(r0, r1) >= p.h;
            if (!out) reg = X.region.fromRect(cl(c0, p.w), cl(r0, p.h), cl(c1, p.w), cl(r1, p.h));
          } else {
            reg = X.region.fromPolygon(d.preview.pts, p.w, p.h);
          }
          this.commitFloat();
          this.sel = reg || d.mode !== "replace" ? X.region.combine(this.sel, reg, d.mode, p.w, p.h) : null;
        } else if (d.mode === "replace") {
          this.commitFloat();
          this.sel = null;
        }
        this.emit("selection");
      }
      if (d.kind === "paint" || d.kind === "move") this.emit("change", "cells");
      this.updateCursor(e);
      this.requestDraw();
    };
    cv.addEventListener("pointerup", end);
    cv.addEventListener("pointercancel", end);
    cv.addEventListener("contextmenu", (e) => e.preventDefault());

    cv.addEventListener("pointerleave", () => {
      if (this.drag) return;
      this.hover = null;
      this.rowHover = null;
      this.emit("hover", null);
      this.requestDraw();
    });

    cv.addEventListener("wheel", (e) => {
      if (!this.pattern) return;
      e.preventDefault();
      const [sx, sy] = pos(e);
      const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      if (e.ctrlKey || e.metaKey) {
        this.zoomAt(Math.exp(-e.deltaY * scale * 0.01), sx, sy);
      } else {
        this.ox -= e.deltaX * scale;
        this.oy -= e.deltaY * scale;
        this.requestDraw();
      }
    }, { passive: false });
  }
};
