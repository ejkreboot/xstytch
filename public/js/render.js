/* Draws a pattern in symbol, color or stitch view. All units are device pixels. */
window.X = window.X || {};

X.THEME = {
  stage: "#ebe4d8",
  paper: "#fffdf9",
  colorBg: "#fbf8f3",
  fabric: "#f3ede1",
  ink: "#2d2724",
  accent: "#b4533c",
  ruler: "#fbf8f3",
  rulerInk: "#7a6e64",
  rulerLine: "#e3dacb",
  done: "#7f9171",     // sage: rows the stitcher has finished
  doneLine: "#5f7a52",
  doneShade: "#cdc7be", // gray that finished rows fade toward in the Symbols view
};

X.RULER_TOP = 22;
X.RULER_LEFT = 32;

X.Renderer = class Renderer {
  constructor() {
    this.cache = new Map();
    this.cacheSize = 0;
  }

  invalidate() {
    this.cache.clear();
  }

  _canvas(size) {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    return c;
  }

  glyphSprite(glyph, color, size) {
    const key = `g|${glyph}|${color}|${size}`;
    let s = this.cache.get(key);
    if (s) return s;
    s = this._canvas(size);
    const g = s.getContext("2d");
    let fontPx = Math.round(size * 0.74);
    g.font = `${fontPx}px ${X.GLYPH_FONT}`;
    let m = g.measureText(glyph);
    const bw = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
    const bh = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
    const fit = Math.min(1, (size * 0.8) / Math.max(1, bw), (size * 0.8) / Math.max(1, bh));
    if (fit < 1) {
      fontPx = Math.max(4, Math.floor(fontPx * fit));
      g.font = `${fontPx}px ${X.GLYPH_FONT}`;
      m = g.measureText(glyph);
    }
    g.fillStyle = color;
    g.textBaseline = "alphabetic";
    g.textAlign = "left";
    const x = size / 2 - (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2;
    const y = size / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
    g.fillText(glyph, x, y);
    this.cache.set(key, s);
    return s;
  }

  stitchSprite(color, size) {
    const key = `s|${color}|${size}`;
    let s = this.cache.get(key);
    if (s) return s;
    s = this._canvas(size);
    const g = s.getContext("2d");
    const inset = size * 0.15;
    const lw = Math.max(1.2, size * 0.25);
    const a = inset, b = size - inset;
    g.lineCap = "round";
    g.shadowColor = "rgba(70, 45, 25, 0.32)";
    g.shadowBlur = Math.max(1, size * 0.08);
    g.shadowOffsetY = size * 0.03;
    // Under leg: bottom-left to top-right.
    g.strokeStyle = X.color.shade(color, -0.2);
    g.lineWidth = lw;
    g.beginPath(); g.moveTo(a, b); g.lineTo(b, a); g.stroke();
    // Top leg: top-left to bottom-right.
    g.strokeStyle = color;
    g.beginPath(); g.moveTo(a, a); g.lineTo(b, b); g.stroke();
    // A soft sheen along the top leg so it reads as twisted floss.
    g.shadowColor = "transparent";
    const off = lw * 0.2;
    g.strokeStyle = X.color.luminance(color) > 0.6 ? "rgba(255,255,255,0.6)" : "rgba(255,255,255,0.28)";
    g.lineWidth = lw * 0.28;
    g.beginPath();
    g.moveTo(a + size * 0.08 + off, a + size * 0.08 - off);
    g.lineTo(b - size * 0.12 + off, b - size * 0.12 - off);
    g.stroke();
    this.cache.set(key, s);
    return s;
  }

  /**
   * o: {
   *   pattern, view, cs, ox, oy, vw, vh, dpr,
   *   grid, crosshair, rulers,
   *   ref: { img, opacity } | null,
   *   sel, moveBlanks, highlight, hover: {c, r} | null,
 *   done: Uint8Array | null (finished rows), showDone, rowHover: number | null,
   *   preview: { type: "rect", c0, r0, c1, r1 } | { type: "lasso", pts } | null,
   *   ants: number
   * }
   */
  draw(ctx, o) {
    const p = o.pattern;
    const { cs, ox, oy, vw, vh, dpr, view } = o;
    const size = Math.max(2, Math.ceil(cs));
    if (size !== this.cacheSize) {
      this.cache.clear();
      this.cacheSize = size;
    }
    const X0 = (c) => Math.round(ox + c * cs);
    const Y0 = (r) => Math.round(oy + r * cs);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = X.THEME.stage;
    ctx.fillRect(0, 0, vw, vh);
    if (!p) return;

    const fabric = (view === "stitch" && p.fabric) || X.THEME.fabric;
    const bg = view === "symbol" ? X.THEME.paper : view === "color" ? X.THEME.colorBg : fabric;
    // On dark fabric (black or navy Aida) the holes and grid need to be light, not dark.
    const darkFabric = view === "stitch" && X.color.luminance(fabric) < 0.18;
    const lineRgb = darkFabric ? "255, 250, 243" : "58, 50, 45";
    const px0 = X0(0), py0 = Y0(0), px1 = X0(p.w), py1 = Y0(p.h);

    // Fabric / paper with a soft lift.
    ctx.save();
    ctx.shadowColor = "rgba(58, 50, 45, 0.16)";
    ctx.shadowBlur = 18 * dpr;
    ctx.shadowOffsetY = 4 * dpr;
    ctx.fillStyle = bg;
    ctx.fillRect(px0, py0, px1 - px0, py1 - py0);
    ctx.restore();

    const c0 = Math.max(0, Math.floor(-ox / cs)), c1 = Math.min(p.w - 1, Math.ceil((vw - ox) / cs));
    const r0 = Math.max(0, Math.floor(-oy / cs)), r1 = Math.min(p.h - 1, Math.ceil((vh - oy) / cs));

    // Aida holes.
    if (view === "stitch" && cs >= 5) {
      ctx.fillStyle = darkFabric ? "rgba(0, 0, 0, 0.45)" : X.color.shade(fabric, -0.32) + "66";
      const hs = Math.max(1, Math.round(cs * 0.1));
      for (let r = r0; r <= r1 + 1; r++)
        for (let c = c0; c <= c1 + 1; c++) ctx.fillRect(X0(c) - hs / 2, Y0(r) - hs / 2, hs, hs);
    }

    const sel = o.sel;
    const floating = sel && sel.data;

    // Crosshair bands under the stitches.
    if (o.crosshair && o.hover && p.inBounds(o.hover.c, o.hover.r)) {
      ctx.fillStyle = view === "stitch" ? "rgba(180, 83, 60, 0.08)" : "rgba(180, 83, 60, 0.07)";
      ctx.fillRect(px0, Y0(o.hover.r), px1 - px0, Y0(o.hover.r + 1) - Y0(o.hover.r));
      ctx.fillRect(X0(o.hover.c), py0, X0(o.hover.c + 1) - X0(o.hover.c), py1 - py0);
    }

    const drawCell = (v, c, r, coverEmpty) => {
      const x = X0(c), y = Y0(r), w = X0(c + 1) - x, h = Y0(r + 1) - y;
      if (v < 0) {
        if (coverEmpty) { ctx.fillStyle = bg; ctx.fillRect(x, y, w, h); }
        return;
      }
      const t = p.palette[v];
      if (!t) return;
      if (view === "symbol") {
        if (coverEmpty) { ctx.fillStyle = bg; ctx.fillRect(x, y, w, h); }
        ctx.drawImage(this.glyphSprite(t.symbol, X.THEME.ink, size), x, y, w, h);
      } else if (view === "color") {
        ctx.fillStyle = t.color;
        ctx.fillRect(x, y, w, h);
      } else {
        if (coverEmpty) { ctx.fillStyle = bg; ctx.fillRect(x, y, w, h); }
        ctx.drawImage(this.stitchSprite(t.color, size), x, y, w, h);
      }
    };

    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const v = p.cells[r * p.w + c];
        if (v >= 0) drawCell(v, c, r, false);
      }

    if (floating) {
      for (let lr = 0; lr < sel.h; lr++)
        for (let lc = 0; lc < sel.w; lc++) {
          const i = lr * sel.w + lc;
          if (!sel.mask[i]) continue;
          const c = lc + sel.x, r = lr + sel.y;
          if (!p.inBounds(c, r)) continue;
          if (sel.data[i] >= 0 || o.moveBlanks) drawCell(sel.data[i], c, r, true);
        }
    }

    // Dim everything but the highlighted thread.
    if (o.highlight != null && o.highlight >= 0) {
      ctx.fillStyle = view === "stitch" ? fabric + "cc" : "rgba(251, 248, 243, 0.8)";
      for (let r = r0; r <= r1; r++)
        for (let c = c0; c <= c1; c++) {
          let v = p.cells[r * p.w + c];
          if (floating && X.region.contains(sel, c, r)) {
            const i = (r - sel.y) * sel.w + (c - sel.x);
            if (sel.data[i] >= 0 || o.moveBlanks) v = sel.data[i];
          }
          if (v >= 0 && v !== o.highlight) ctx.fillRect(X0(c), Y0(r), X0(c + 1) - X0(c), Y0(r + 1) - Y0(r));
        }
    }

    // Finished rows: wash out the color and fade them into the background so the
    // rows still to stitch stand out. Contiguous rows are drawn as one band.
    const doneRuns = [];
    if (o.done) {
      for (let r = r0; r <= r1; r++) {
        if (!o.done[r]) continue;
        const last = doneRuns[doneRuns.length - 1];
        if (last && last[1] === r) last[1] = r + 1;
        else doneRuns.push([r, r + 1]);
      }
    }
    if (o.showDone && doneRuns.length) {
      ctx.save();
      ctx.globalCompositeOperation = "saturation";
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = "#808080";
      for (const [a, b] of doneRuns) ctx.fillRect(px0, Y0(a), px1 - px0, Y0(b) - Y0(a));
      ctx.globalCompositeOperation = "source-over";
      // On the paper chart, finished rows turn gray, like shading them in on a printout.
      ctx.globalAlpha = view === "stitch" ? 0.55 : 0.62;
      ctx.fillStyle = view === "symbol" ? X.THEME.doneShade : bg;
      for (const [a, b] of doneRuns) ctx.fillRect(px0, Y0(a), px1 - px0, Y0(b) - Y0(a));
      ctx.restore();
    }

    // Original photo, lined up with the grid.
    if (o.ref && o.ref.img && o.ref.opacity > 0) {
      ctx.save();
      ctx.globalAlpha = o.ref.opacity;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(o.ref.img, px0, py0, px1 - px0, py1 - py0);
      ctx.restore();
    }

    // Grid.
    const showGrid = o.grid && (view !== "stitch" || cs >= 6);
    if (showGrid) {
      const thin = Math.max(1, Math.round(dpr * 0.75));
      const thick = Math.max(2, Math.round(dpr * 1.5));
      const minorAlpha = view === "stitch" ? 0.08 : view === "color" ? 0.14 : 0.18;
      const majorAlpha = view === "stitch" ? 0.22 : 0.5;
      if (cs >= 4) {
        ctx.fillStyle = `rgba(${lineRgb}, ${minorAlpha})`;
        for (let c = c0; c <= c1 + 1; c++) if (c % 10) ctx.fillRect(X0(c) - (thin >> 1), py0, thin, py1 - py0);
        for (let r = r0; r <= r1 + 1; r++) if (r % 10) ctx.fillRect(px0, Y0(r) - (thin >> 1), px1 - px0, thin);
      }
      ctx.fillStyle = `rgba(${lineRgb}, ${majorAlpha})`;
      for (let c = Math.ceil(c0 / 10) * 10; c <= c1 + 1; c += 10) ctx.fillRect(X0(c) - (thick >> 1), py0, thick, py1 - py0);
      for (let r = Math.ceil(r0 / 10) * 10; r <= r1 + 1; r += 10) ctx.fillRect(px0, Y0(r) - (thick >> 1), px1 - px0, thick);
    }
    ctx.strokeStyle = "rgba(58, 50, 45, 0.55)";
    ctx.lineWidth = Math.max(1, dpr);
    ctx.strokeRect(px0 + 0.5, py0 + 0.5, px1 - px0 - 1, py1 - py0 - 1);

    // Where finished meets unfinished, a sage line: "you are here".
    if (o.showDone && doneRuns.length) {
      const lw = Math.max(2, Math.round(dpr * 2));
      ctx.fillStyle = darkFabric ? X.color.shade(X.THEME.done, 0.35) : X.THEME.doneLine;
      for (const [a, b] of doneRuns)
        for (const edge of [a, b])
          if (edge > 0 && edge < p.h && !(edge === a ? o.done[edge - 1] : o.done[edge]))
            ctx.fillRect(px0, Y0(edge) - (lw >> 1), px1 - px0, lw);
    }

    // Row about to be marked from the ruler.
    if (o.rowHover != null && o.rowHover >= 0 && o.rowHover < p.h) {
      ctx.fillStyle = "rgba(127, 145, 113, 0.16)";
      ctx.fillRect(px0, Y0(o.rowHover), px1 - px0, Y0(o.rowHover + 1) - Y0(o.rowHover));
    }

    // Selection.
    if (sel) {
      ctx.fillStyle = "rgba(180, 83, 60, 0.12)";
      for (let lr = 0; lr < sel.h; lr++)
        for (let lc = 0; lc < sel.w; lc++)
          if (sel.mask[lr * sel.w + lc]) {
            const c = lc + sel.x, r = lr + sel.y;
            ctx.fillRect(X0(c), Y0(r), X0(c + 1) - X0(c), Y0(r + 1) - Y0(r));
          }
      if (!sel._outline) sel._outline = X.region.outline(sel);
      ctx.beginPath();
      for (const [a, b, c, d] of sel._outline) {
        ctx.moveTo(X0(a + sel.x) + 0.5, Y0(b + sel.y) + 0.5);
        ctx.lineTo(X0(c + sel.x) + 0.5, Y0(d + sel.y) + 0.5);
      }
      ctx.lineWidth = Math.max(1, dpr * 1.25);
      ctx.setLineDash([]);
      ctx.strokeStyle = "#fffaf3";
      ctx.stroke();
      ctx.setLineDash([5 * dpr, 4 * dpr]);
      ctx.lineDashOffset = -(o.ants || 0) * dpr;
      ctx.strokeStyle = X.THEME.ink;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Tool previews.
    const pv = o.preview;
    if (pv) {
      ctx.lineWidth = Math.max(1, dpr * 1.5);
      ctx.strokeStyle = X.THEME.accent;
      ctx.fillStyle = "rgba(180, 83, 60, 0.1)";
      ctx.setLineDash([6 * dpr, 4 * dpr]);
      if (pv.type === "rect") {
        const a = Math.min(pv.c0, pv.c1), b = Math.min(pv.r0, pv.r1);
        const c = Math.max(pv.c0, pv.c1) + 1, d = Math.max(pv.r0, pv.r1) + 1;
        ctx.fillRect(X0(a), Y0(b), X0(c) - X0(a), Y0(d) - Y0(b));
        ctx.strokeRect(X0(a) + 0.5, Y0(b) + 0.5, X0(c) - X0(a), Y0(d) - Y0(b));
      } else if (pv.type === "lasso" && pv.pts.length > 1) {
        ctx.beginPath();
        pv.pts.forEach(([x, y], i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, ox + x * cs, oy + y * cs));
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    // Hovered cell.
    if (o.hover && p.inBounds(o.hover.c, o.hover.r) && cs >= 6) {
      const { c, r } = o.hover;
      ctx.strokeStyle = X.THEME.accent;
      ctx.lineWidth = Math.max(1.5, dpr * 1.5);
      ctx.strokeRect(X0(c) + 0.5, Y0(r) + 0.5, X0(c + 1) - X0(c) - 1, Y0(r + 1) - Y0(r) - 1);
    }

    if (o.rulers) this.drawRulers(ctx, o, X0, Y0, c0, c1, r0, r1);
  }

  drawRulers(ctx, o, X0, Y0, c0, c1, r0, r1) {
    const p = o.pattern, { vw, vh, cs } = o;
    // rulerScale enlarges the rulers, their numbers and ticks (used for print export).
    const k = o.rulerScale || 1, dpr = o.dpr * k;
    const T = X.RULER_TOP * dpr, L = X.RULER_LEFT * dpr;
    ctx.fillStyle = X.THEME.ruler;
    ctx.fillRect(0, 0, vw, T);
    ctx.fillRect(0, 0, L, vh);
    ctx.fillStyle = X.THEME.rulerLine;
    ctx.fillRect(0, T - o.dpr, vw, o.dpr);
    ctx.fillRect(L - o.dpr, 0, o.dpr, vh);

    // Finished rows: a sage band behind the row numbers, with a solid bar down
    // the outer edge so a run of done rows reads like a progress bar.
    if (o.done) {
      const bar = Math.max(3, Math.round(4 * dpr));
      for (let r = r0; r <= r1; r++) {
        if (!o.done[r]) continue;
        const y = Y0(r), h = Y0(r + 1) - y;
        ctx.fillStyle = "rgba(127, 145, 113, 0.26)";
        ctx.fillRect(0, y, L - o.dpr, h);
        ctx.fillStyle = X.THEME.done;
        ctx.fillRect(0, y, bar, h);
      }
    }
    if (o.rowHover != null && o.rowHover >= 0 && o.rowHover < p.h) {
      const y = Y0(o.rowHover), h = Y0(o.rowHover + 1) - y;
      ctx.fillStyle = "rgba(127, 145, 113, 0.32)";
      ctx.fillRect(0, y, L - o.dpr, h);
      // Check mark when there's room, showing what a click will do.
      if (h >= 9 * o.dpr) {
        const s = Math.min(h * 0.55, 11 * o.dpr), cx = L - 10 * o.dpr, cy = y + h / 2;
        ctx.save();
        ctx.strokeStyle = o.done && o.done[o.rowHover] ? X.THEME.rulerInk : X.THEME.doneLine;
        ctx.lineWidth = Math.max(1.5, 1.8 * o.dpr);
        ctx.lineCap = ctx.lineJoin = "round";
        ctx.beginPath();
        if (o.done && o.done[o.rowHover]) {
          // Already done: an × to undo.
          ctx.moveTo(cx - s * 0.35, cy - s * 0.35); ctx.lineTo(cx + s * 0.35, cy + s * 0.35);
          ctx.moveTo(cx + s * 0.35, cy - s * 0.35); ctx.lineTo(cx - s * 0.35, cy + s * 0.35);
        } else {
          ctx.moveTo(cx - s * 0.45, cy); ctx.lineTo(cx - s * 0.1, cy + s * 0.35); ctx.lineTo(cx + s * 0.45, cy - s * 0.35);
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    // Hovered row/column.
    if (o.hover && p.inBounds(o.hover.c, o.hover.r)) {
      ctx.fillStyle = "rgba(180, 83, 60, 0.16)";
      ctx.fillRect(X0(o.hover.c), 0, X0(o.hover.c + 1) - X0(o.hover.c), T - dpr);
      ctx.fillRect(0, Y0(o.hover.r), L - dpr, Y0(o.hover.r + 1) - Y0(o.hover.r));
    }

    let step = 10;
    while (step * cs < 34 * dpr) step *= step === 10 ? 2 : 2.5;
    ctx.font = `600 ${10 * dpr}px Nunito, system-ui, sans-serif`;
    ctx.fillStyle = X.THEME.rulerInk;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    // Ticks.
    ctx.fillStyle = "rgba(122, 110, 100, 0.45)";
    if (cs >= 5 * o.dpr) {
      for (let c = c0; c <= c1 + 1; c++) {
        const h = c % 10 === 0 ? 7 : c % 5 === 0 ? 5 : 3;
        ctx.fillRect(X0(c), T - h * dpr, Math.max(1, o.dpr * 0.75), h * dpr);
      }
      for (let r = r0; r <= r1 + 1; r++) {
        const w = r % 10 === 0 ? 7 : r % 5 === 0 ? 5 : 3;
        ctx.fillRect(L - w * dpr, Y0(r), w * dpr, Math.max(1, o.dpr * 0.75));
      }
    }
    ctx.fillStyle = X.THEME.rulerInk;
    for (let c = Math.ceil(c0 / step) * step; c <= c1 + 1; c += step) {
      if (c === 0) continue;
      const x = X0(c);
      if (x > L + 8 * dpr) ctx.fillText(String(c), x, T / 2 - 1 * dpr);
    }
    ctx.save();
    for (let r = Math.ceil(r0 / step) * step; r <= r1 + 1; r += step) {
      if (r === 0) continue;
      const y = Y0(r);
      if (y > T + 6 * dpr) ctx.fillText(String(r), L / 2 - 2 * dpr, y);
    }
    ctx.restore();

    // Center arrows, like printed charts.
    ctx.fillStyle = X.THEME.accent;
    const cx = (X0(0) + X0(p.w)) / 2, cy = (Y0(0) + Y0(p.h)) / 2, a = 4 * dpr;
    if (cx > L && cx < vw) {
      ctx.beginPath(); ctx.moveTo(cx - a, T - a * 1.6); ctx.lineTo(cx + a, T - a * 1.6); ctx.lineTo(cx, T - dpr); ctx.fill();
    }
    if (cy > T && cy < vh) {
      ctx.beginPath(); ctx.moveTo(L - a * 1.6, cy - a); ctx.lineTo(L - a * 1.6, cy + a); ctx.lineTo(L - dpr, cy); ctx.fill();
    }

    ctx.fillStyle = X.THEME.ruler;
    ctx.fillRect(0, 0, L - dpr, T - dpr);
  }
};
