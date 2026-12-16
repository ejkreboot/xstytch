/* App wiring: panels, shortcuts, files, persistence. */
window.X = window.X || {};

const $ = (id) => document.getElementById(id);
const STORE_KEY = "xstytch:doc";
const REF_KEY = "xstytch:ref";
const PREFS_KEY = "xstytch:prefs";

/* ---------- Thread popover (shared by the editor and the importer) ---------- */
class ThreadPopover {
  constructor() {
    this.el = $("threadPopover");
    this.color = $("tpColor");
    this.name = $("tpName");
    this.dmc = $("tpDmc");
    this.symbol = $("tpSymbol");
    this.glyphs = $("tpGlyphs");
    this.swatches = $("tpSwatches");
    this.removeBtn = this.el.querySelector('[data-action="remove-thread"]');
    this.selectBtn = this.el.querySelector('[data-action="select-thread"]');
    this.mergeSection = $("tpMergeSection");
    this.mergeBox = $("tpMerge");

    for (const g of X.GLYPHS) {
      const b = document.createElement("button");
      b.className = "glyph";
      b.textContent = g;
      b.addEventListener("click", () => this._set({ symbol: g }));
      this.glyphs.appendChild(b);
    }
    for (const [hex, label] of X.SWATCHES) {
      const b = document.createElement("button");
      b.className = "swatch";
      b.style.background = hex;
      b.dataset.tip = label;
      b.addEventListener("click", () => this._set({ color: hex, name: this.name.value || label }));
      this.swatches.appendChild(b);
    }
    this.dmcHint = $("tpDmcHint");
    $("dmcOptions").innerHTML = Object.entries(X.DMC)
      .map(([code, [name]]) => `<option value="${X.escapeHtml(code)}">${X.escapeHtml(name)}</option>`).join("");
    this.color.addEventListener("input", () => this._set({ color: this.color.value }));
    this.name.addEventListener("input", () => { this.nameTouched = true; this._set({ name: this.name.value }); });
    // Typing a DMC number fills in that thread's color (and its name, unless you've named it yourself).
    this.dmc.addEventListener("input", () => {
      const hit = X.dmc.lookup(this.dmc.value);
      const patch = { dmc: this.dmc.value.trim() };
      if (hit) {
        patch.color = hit.color;
        if (!this.nameTouched) patch.name = hit.name;
      }
      this._set(patch);
      this._showDmc(this.dmc.value, hit);
    });
    this.dmc.addEventListener("change", () => {
      const hit = X.dmc.lookup(this.dmc.value);
      if (hit && hit.code !== this.dmc.value) { this.dmc.value = hit.code; this._set({ dmc: hit.code }); }
    });
    this.symbol.addEventListener("input", () => {
      const ch = [...this.symbol.value.trim()].pop();
      if (ch) this._set({ symbol: ch });
    });
    this.removeBtn.addEventListener("click", () => { const fn = this.onRemove; this.close(); fn && fn(); });
    this.selectBtn.addEventListener("click", () => { const fn = this.onSelect; this.close(); fn && fn(); });
    this.el.querySelector('[data-action="close-popover"]').addEventListener("click", () => this.close());
    document.addEventListener("pointerdown", (e) => {
      if (!this.el.hidden && !this.el.contains(e.target) && e.target !== this.anchor && !this.anchor?.contains(e.target)) this.close();
    }, true);
  }

  get isOpen() { return !this.el.hidden; }

  /**
   * mergeTargets: [{ index, thread }] other threads this one can be merged into;
   * onMerge(index) is called with the chosen one.
   */
  open(anchor, thread, { onChange, onRemove, onSelect, mergeTargets = [], onMerge } = {}) {
    this.anchor = anchor;
    this.onChange = onChange;
    this.onRemove = onRemove;
    this.onSelect = onSelect;
    this.first = true;
    this.el.hidden = false;
    this.removeBtn.hidden = !onRemove;
    this.selectBtn.hidden = !onSelect;
    this.mergeSection.hidden = !(onMerge && mergeTargets.length);
    this.mergeBox.innerHTML = "";
    for (const { index, thread: t } of mergeTargets) {
      const b = document.createElement("button");
      b.className = "chip";
      b.style.background = t.color;
      b.style.color = X.color.contrastInk(t.color);
      b.textContent = t.symbol;
      b.dataset.tip = `Merge into ${t.name || "thread " + (index + 1)}${t.dmc ? " · DMC " + t.dmc : ""}`;
      b.addEventListener("click", () => { this.close(); onMerge(index); });
      this.mergeBox.appendChild(b);
    }
    this._fill(thread);
    const r = anchor.getBoundingClientRect();
    const pw = this.el.offsetWidth, ph = this.el.offsetHeight;
    const left = r.left > pw + 24 ? r.left - pw - 12 : Math.min(window.innerWidth - pw - 10, r.right + 12);
    const top = Math.max(10, Math.min(window.innerHeight - ph - 10, r.top - 30));
    this.el.style.left = left + "px";
    this.el.style.top = top + "px";
  }

  _showDmc(value, hit) {
    if (hit) this.dmcHint.innerHTML = `<span class="dmc-dot" style="background:${hit.color}"></span><b>DMC ${X.escapeHtml(hit.code)}</b> · ${X.escapeHtml(hit.name)}`;
    else this.dmcHint.textContent = String(value || "").trim() ? "Not a DMC number I know — color left as is." : "";
  }

  _fill(t) {
    this.current = { ...t };
    this.nameTouched = false;
    this._showDmc(t.dmc, X.dmc.lookup(t.dmc));
    this.color.value = t.color;
    this.name.value = t.name || "";
    this.dmc.value = t.dmc || "";
    this.symbol.value = t.symbol;
    this.glyphs.querySelectorAll(".glyph").forEach((b) => b.classList.toggle("active", b.textContent === t.symbol));
  }

  _set(patch) {
    if (!this.onChange) return;
    Object.assign(this.current, patch);
    this.onChange(patch, this.first);
    this.first = false;
    if (patch.color) this.color.value = patch.color;
    if (patch.name != null && document.activeElement !== this.name) this.name.value = patch.name;
    if (patch.symbol) {
      if (document.activeElement !== this.symbol) this.symbol.value = patch.symbol;
      this.glyphs.querySelectorAll(".glyph").forEach((b) => b.classList.toggle("active", b.textContent === patch.symbol));
    }
  }

  close() {
    this.el.hidden = true;
    this.onChange = null;
    this.onRemove = null;
    this.onSelect = null;
    this.anchor = null;
    $("tooltip").hidden = true;
  }
}

/* ---------- App ---------- */
class App {
  constructor() {
    this.editor = new X.Editor($("canvas"));
    this.threadPopover = new ThreadPopover();
    this.importer = new X.Importer(this);
    this.refUrl = null;
    this.claude = false;

    this._bindUI();
    this._bindEditor();
    this._buildFabricSwatches();
    this._bindKeys();
    this._bindFiles();
    this._bindTooltips();
    this._loadPrefs();
    this._restore();
    this._checkClaude();
    document.fonts?.ready.then(() => { this.editor.renderer.invalidate(); this.editor.requestDraw(); this.renderThreads(); });
  }

  /* ----- document ----- */
  openPattern(p, refUrl) {
    this.threadPopover.close();
    this.editor.setPattern(p);
    $("projectName").value = p.name;
    this.setReference(refUrl || null);
    if (refUrl) {
      $("refOpacity").value = 0;
      this._applyRefOpacity();
    }
    this._refreshAll();
    this.save();
  }

  setReference(url) {
    this.refUrl = url;
    $("refControl").hidden = !url;
    if (!url) { this.editor.ref = null; this.editor.requestDraw(); return; }
    const img = new Image();
    img.onload = () => {
      this.editor.ref = { img, opacity: Number($("refOpacity").value) / 100 };
      this.editor.requestDraw();
    };
    img.src = url;
  }

  _applyRefOpacity() {
    const v = Number($("refOpacity").value);
    $("refValue").textContent = v + "%";
    if (this.editor.ref) this.editor.ref.opacity = v / 100;
    this.editor.requestDraw();
  }

  newPattern(w, h) {
    const p = X.Pattern.blank(w, h, "Untitled pattern");
    p.palette = [
      { symbol: "●", color: "#b23a3a", name: "Cranberry", dmc: "" },
      { symbol: "○", color: "#2f5d50", name: "Pine", dmc: "" },
      { symbol: "■", color: "#d9a441", name: "Honey", dmc: "" },
    ];
    this.openPattern(p, null);
  }

  /* ----- persistence ----- */
  save() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => {
      const ed = this.editor;
      if (!ed.pattern) return;
      try {
        ed.pattern.name = $("projectName").value.trim() || "Untitled pattern";
        localStorage.setItem(STORE_KEY, JSON.stringify(ed.pattern.toJSON()));
        if (this.refUrl !== this._savedRef) {
          if (this.refUrl) localStorage.setItem(REF_KEY, this.refUrl);
          else localStorage.removeItem(REF_KEY);
          this._savedRef = this.refUrl;
        }
      } catch (err) {
        // The photo can be too big for local storage; the pattern itself still saves.
        localStorage.removeItem(REF_KEY);
        this._savedRef = null;
      }
    }, 400);
  }

  _restore() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      const p = X.Pattern.fromJSON(JSON.parse(raw));
      this._savedRef = localStorage.getItem(REF_KEY);
      this.editor.setPattern(p);
      $("projectName").value = p.name;
      this.setReference(this._savedRef);
      this._refreshAll();
    } catch (err) {
      console.warn("Could not restore the last pattern", err);
    }
  }

  _savePrefs() {
    const e = this.editor;
    localStorage.setItem(PREFS_KEY, JSON.stringify({
      view: e.view, tool: e.tool, grid: e.grid, gridStitch: e.gridStitch, crosshair: e.crosshair, moveBlanks: e.moveBlanks, showDone: e.showDone,
    }));
  }

  _loadPrefs() {
    let prefs = {};
    try { prefs = JSON.parse(localStorage.getItem(PREFS_KEY)) || {}; } catch {}
    const e = this.editor;
    for (const k of ["grid", "gridStitch", "crosshair", "moveBlanks", "showDone"]) if (typeof prefs[k] === "boolean") e[k] = prefs[k];
    $("optCrosshair").checked = e.crosshair;
    $("optShowDone").checked = e.showDone;
    $("optMoveBlanks").checked = e.moveBlanks;
    this.setView(prefs.view || "symbol");
    this.setTool(prefs.tool || "pencil");
  }

  downloadPattern() {
    const ed = this.editor;
    if (!ed.pattern) return;
    ed.commitFloat();
    ed.pattern.name = $("projectName").value.trim() || "Untitled pattern";
    const json = ed.pattern.toJSON();
    if (this.refUrl) json.reference = this.refUrl;
    download(new Blob([JSON.stringify(json)], { type: "application/json" }), slug(ed.pattern.name) + ".xstytch.json");
  }

  exportPng() {
    const ed = this.editor, p = ed.pattern;
    if (!p) return;
    const dpr = 2;
    const cs = Math.max(10, Math.min(28, Math.floor(2800 / Math.max(p.w, p.h))));
    // Size text for print: assume the image is printed about 8 inches wide, so 1 pt = width / 576.
    const pt = (p.w * cs * 1.08) / 576;
    const pad = Math.round(8 * pt);
    const RS = Math.max(1.6, (8 * pt) / 10); // ruler numbers ≈ 8 pt
    const RL = X.RULER_LEFT * RS, RT = X.RULER_TOP * RS;
    const chart = document.createElement("canvas");
    chart.width = (RL + pad * 2 + p.w * cs) * dpr;
    chart.height = (RT + pad * 2 + p.h * cs) * dpr;
    // Symbols view is a black-and-white chart, so its key is too; the other views key by color.
    const mono = ed.view === "symbol";
    const r = new X.Renderer();
    const saved = { stage: X.THEME.stage, ink: X.THEME.ink };
    X.THEME.stage = "#ffffff";
    if (mono) X.THEME.ink = "#000000";
    r.draw(chart.getContext("2d"), {
      pattern: p, view: ed.view, cs: cs * dpr, ox: (RL + pad) * dpr, oy: (RT + pad) * dpr,
      vw: chart.width, vh: chart.height, dpr, grid: ed.view === "stitch" ? ed.gridStitch : true,
      rulers: true, rulerScale: RS, sel: null, hover: null, highlight: -1, ref: null,
    });
    Object.assign(X.THEME, saved);

    const counts = p.counts();
    const used = p.palette.map((t, i) => ({ t, n: counts[i] })).filter((x) => x.n);
    const W = chart.width / dpr;
    const left = RL + pad;
    const F = (n) => Math.round(n * pt); // n points → image px
    const sw = F(18), rowH = F(26);
    const perCol = Math.max(1, Math.min(4, Math.floor((W - left) / F(150))));
    const colW = (W - left - pad) / perCol;
    const headH = F(52);
    const legendH = F(30) + Math.ceil(used.length / perCol) * rowH + F(12);
    const out = document.createElement("canvas");
    out.width = chart.width;
    out.height = chart.height + (headH + legendH) * dpr;
    const g = out.getContext("2d");
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, out.width, out.height);
    g.scale(dpr, dpr);
    g.textBaseline = "middle";
    g.fillStyle = X.THEME.ink;
    g.font = `500 ${F(24)}px Fraunces, Georgia, serif`;
    g.fillText($("projectName").value || "Pattern", left, F(20));
    g.font = `600 ${F(12)}px Nunito, sans-serif`;
    g.fillStyle = "#5f544b";
    g.fillText(`${p.w} × ${p.h} squares · ${p.stitchCount().toLocaleString()} stitches · ${used.length} threads`, left, F(40));
    g.drawImage(chart, 0, headH, W, chart.height / dpr);

    const top = headH + chart.height / dpr + F(4);
    g.fillStyle = X.THEME.ink;
    g.font = `500 ${F(16)}px Fraunces, Georgia, serif`;
    g.fillText("Key", left, top + F(9));
    used.forEach(({ t, n }, i) => {
      const x = left + (i % perCol) * colW, y = top + F(24) + Math.floor(i / perCol) * rowH;
      const bg = mono ? "#ffffff" : t.color;
      g.fillStyle = bg;
      g.fillRect(x, y, sw, sw);
      const lw = Math.max(1.5, pt * 0.75);
      g.lineWidth = lw;
      g.strokeStyle = mono ? "#000000" : "rgba(0,0,0,.25)";
      g.strokeRect(x + lw / 2, y + lw / 2, sw - lw, sw - lw);
      g.drawImage(r.glyphSprite(t.symbol, mono ? "#000000" : X.color.contrastInk(t.color), sw * dpr), x, y, sw, sw);
      const tx = x + sw + F(6);
      g.fillStyle = X.THEME.ink;
      g.font = `700 ${F(12)}px Nunito, sans-serif`;
      g.fillText(fitText(g, `${t.dmc ? "DMC " + t.dmc + " · " : ""}${t.name || "Thread"}`, colW - sw - F(12)), tx, y + F(5));
      g.font = `600 ${F(10)}px Nunito, sans-serif`;
      g.fillStyle = "#5f544b";
      g.fillText(`${n.toLocaleString()} stitches`, tx, y + F(15.5));
    });
    out.toBlob((b) => download(b, slug($("projectName").value || "pattern") + ".png"), "image/png");
  }

  /* ----- UI ----- */
  setTool(t) {
    this.editor.tool = t;
    document.querySelectorAll(".tool[data-tool]").forEach((b) => b.classList.toggle("active", b.dataset.tool === t));
    this.editor.updateCursor();
    this._savePrefs();
  }

  setView(v) {
    this.editor.view = v;
    document.querySelectorAll("#viewSwitch button").forEach((b) => b.classList.toggle("active", b.dataset.view === v));
    this._syncGridSwitch();
    this.editor.requestDraw();
    this._savePrefs();
  }

  /** The grid switch shows and sets the grid for the current view: Stitches keeps its own. */
  gridKey() { return this.editor.view === "stitch" ? "gridStitch" : "grid"; }

  toggleGrid(on = !this.editor[this.gridKey()]) {
    this.editor[this.gridKey()] = on;
    this._syncGridSwitch();
    this.editor.requestDraw();
    this._savePrefs();
  }

  _syncGridSwitch() {
    $("optGrid").checked = this.editor[this.gridKey()];
    $("optGridLabel").textContent = this.editor.view === "stitch" ? "Grid on fabric" : "Grid lines";
  }

  toast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => (t.hidden = true), 2600);
  }

  renderThreads() {
    const ed = this.editor, p = ed.pattern;
    const list = $("threadList");
    list.innerHTML = "";
    if (!p) return;
    if (!p.palette.length) {
      list.innerHTML = `<li class="threads-empty">No threads yet. Add one with +.</li>`;
      return;
    }
    const counts = this.liveCounts();
    p.palette.forEach((t, i) => {
      const li = document.createElement("li");
      li.className = "thread" + (i === ed.active ? " active" : "");
      li.innerHTML = `
        <button class="chip" style="background:${t.color};color:${X.color.contrastInk(t.color)}" data-tip="Edit thread">${X.escapeHtml(t.symbol)}</button>
        <span class="thread-name"><b>${X.escapeHtml(t.name || "Thread " + (i + 1))}</b><small>${t.dmc ? "DMC " + X.escapeHtml(t.dmc) : "&nbsp;"}</small></span>
        <span class="thread-count">${counts[i].toLocaleString()}</span>`;
      li.addEventListener("click", () => { ed.setActive(i); if (!["pencil", "fill"].includes(ed.tool)) this.setTool("pencil"); });
      li.addEventListener("mouseenter", () => { ed.highlight = i; ed.requestDraw(); });
      li.addEventListener("mouseleave", () => { ed.highlight = -1; ed.requestDraw(); });
      li.querySelector(".chip").addEventListener("click", (e) => {
        e.stopPropagation();
        this.threadPopover.open(e.currentTarget, t, {
          onChange: (patch, first) => ed.updateThread(i, patch, { record: first }),
          onRemove: () => ed.removeThread(i),
          onSelect: () => {
            const n = ed.selectThread(i);
            this.toast(n ? `Selected ${n.toLocaleString()} ${t.symbol} stitches` : "No stitches use this thread yet");
          },
          mergeTargets: p.palette.map((thread, index) => ({ index, thread })).filter((x) => x.index !== i),
          onMerge: (to) => {
            const target = p.palette[to];
            const n = ed.mergeThreads(i, to);
            this.toast(`Moved ${n.toLocaleString()} stitches to ${target.symbol} ${target.name || "thread"} · ⌘Z to undo`);
          },
        });
        ed.setActive(i);
      });
      list.appendChild(li);
    });
  }

  /** Thread counts as they will be once any stitches being moved are put down. */
  liveCounts() {
    const ed = this.editor, p = ed.pattern, s = ed.sel;
    const counts = p.counts();
    if (s && s.data)
      for (let r = 0; r < s.h; r++)
        for (let c = 0; c < s.w; c++) {
          const i = r * s.w + c, v = s.data[i];
          if (!s.mask[i] || !p.inBounds(c + s.x, r + s.y) || (v < 0 && !ed.moveBlanks)) continue;
          const under = p.get(c + s.x, r + s.y);
          if (under >= 0) counts[under]--;
          if (v >= 0) counts[v]++;
        }
    return counts;
  }

  /* Common Aida colors. null is the default cream. */
  _buildFabricSwatches() {
    const FABRICS = [
      [null, "Cream (default)"], ["#ffffff", "White"], ["#f7f1e3", "Antique white"], ["#efe4c8", "Ivory"],
      ["#e2d3b4", "Ecru"], ["#cbb896", "Oatmeal"], ["#d9e6ee", "Baby blue"], ["#f4dcdc", "Baby pink"],
      ["#d8e2cc", "Sage"], ["#8a8d91", "Gray"], ["#1f2a44", "Navy"], ["#1c1b1a", "Black"],
    ];
    const box = $("fabricSwatches");
    const pick = (color, record = true) => {
      const ed = this.editor;
      if (!ed.pattern) return;
      ed.setFabric(color, { record });
      if (ed.view !== "stitch") this.setView("stitch"); // fabric only shows in the Stitches view
    };
    for (const [color, name] of FABRICS) {
      const b = document.createElement("button");
      b.className = "swatch";
      b.style.background = color || X.THEME.fabric;
      b.dataset.color = color || "";
      b.dataset.tip = name;
      b.setAttribute("aria-label", `${name} fabric`);
      b.addEventListener("click", () => pick(color));
      box.appendChild(b);
    }
    const custom = document.createElement("label");
    custom.className = "swatch swatch-custom";
    custom.dataset.tip = "Other color…";
    custom.innerHTML = `<span class="ms">add</span><input type="color" aria-label="Custom fabric color">`;
    const input = custom.querySelector("input");
    let first = true;
    input.addEventListener("focus", () => (first = true));
    input.addEventListener("click", () => (first = true));
    input.addEventListener("input", () => { pick(input.value, first); first = false; });
    box.appendChild(custom);
  }

  _refreshFabric() {
    const p = this.editor.pattern;
    const cur = (p && p.fabric) || "";
    let matched = false;
    $("fabricSwatches").querySelectorAll(".swatch").forEach((el) => {
      const on = !el.classList.contains("swatch-custom") && el.dataset.color === cur;
      matched ||= on;
      el.classList.toggle("active", on);
    });
    const custom = $("fabricSwatches").querySelector(".swatch-custom");
    custom.classList.toggle("active", !matched);
    if (!matched && cur) { custom.style.background = cur; custom.querySelector("input").value = cur; }
    else custom.style.background = "";
  }

  _refreshStatus() {
    const ed = this.editor, p = ed.pattern;
    $("emptyState").hidden = Boolean(p);
    $("zoomPill").hidden = !p;
    $("progressPanel").hidden = !p;
    if (!p) return;
    $("patternSize").textContent = `${p.w} × ${p.h} squares`;
    this._refreshProgress();
    this._refreshFabric();
    $("statusStitches").textContent = `${this.liveCounts().reduce((a, b) => a + b, 0).toLocaleString()} stitches`;
    document.querySelector('[data-action="undo"]').disabled = !ed.history.canUndo;
    document.querySelector('[data-action="redo"]').disabled = !ed.history.canRedo;
  }

  _refreshProgress() {
    const p = this.editor.pattern;
    $("progressPanel").hidden = !p;
    if (!p) return;
    const { rows, stitches, total } = p.progress();
    // Percent is by stitches, not rows: a row of background counts for more than a row of sky.
    const pct = total ? Math.round((stitches / total) * 100) : Math.round((rows / p.h) * 100);
    $("progressPct").textContent = pct + "%";
    $("progressFill").style.width = pct + "%";
    $("progressBar").setAttribute("aria-valuenow", pct);
    $("progressText").textContent = rows === p.h
      ? `All ${p.h} rows done. Lovely work!`
      : `${rows} of ${p.h} rows · ${stitches.toLocaleString()} of ${total.toLocaleString()} stitches`;
    document.querySelector('[data-action="next-row"]').disabled = rows === p.h;
    $("clearDoneBtn").disabled = rows === 0;
  }

  _refreshSelection() {
    const s = this.editor.sel;
    $("selectionPanel").hidden = !s;
    if (!s) { $("statusSel").textContent = ""; return; }
    const n = X.region.count(s);
    $("selSize").textContent = `${s.w} × ${s.h}`;
    let text = `Selected ${n.toLocaleString()} square${n === 1 ? "" : "s"}`;
    if (s.data && s.origin) {
      const dx = s.x - s.origin.x, dy = s.y - s.origin.y;
      const parts = [];
      if (dy) parts.push(`${Math.abs(dy)} ${dy > 0 ? "down" : "up"}`);
      if (dx) parts.push(`${Math.abs(dx)} ${dx > 0 ? "right" : "left"}`);
      if (parts.length) text += ` · moved ${parts.join(", ")}`;
    }
    $("statusSel").textContent = text;
  }

  _refreshAll() {
    this.renderThreads();
    this._refreshStatus();
    this._refreshSelection();
    $("zoomLabel").textContent = Math.round((this.editor.cs / 16) * 100) + "%";
  }

  _bindEditor() {
    const ed = this.editor;
    let pending = 0;
    ed.on("change", (what) => {
      if (!pending) pending = requestAnimationFrame(() => { pending = 0; this.renderThreads(); this._refreshStatus(); });
      this.save();
    });
    ed.on("history", () => this._refreshStatus());
    ed.on("selection", () => { this._refreshSelection(); this._refreshStatus(); });
    ed.on("active", (i) => $("threadList").querySelectorAll(".thread").forEach((el, k) => el.classList.toggle("active", k === i)));
    ed.on("toast", (m) => this.toast(m));
    ed.on("zoom", (cs) => ($("zoomLabel").textContent = Math.round((cs / 16) * 100) + "%"));
    ed.on("hover", (h) => {
      const p = ed.pattern;
      if (p && ed.rowHover != null && !(h && p.inBounds(h.c, h.r))) {
        const r = ed.rowHover;
        $("statusCell").textContent = `Row ${r + 1} · ${p.done[r] ? "done · click to unmark" : "click to mark done, drag for more"}`;
        return;
      }
      if (!h || !p || !p.inBounds(h.c, h.r)) { $("statusCell").textContent = "—"; return; }
      const v = ed.floating && X.region.contains(ed.sel, h.c, h.r) ? ed.sel.data[(h.r - ed.sel.y) * ed.sel.w + h.c - ed.sel.x] : p.get(h.c, h.r);
      const t = v >= 0 ? p.palette[v] : null;
      $("statusCell").textContent = `Column ${h.c + 1} · Row ${h.r + 1}${p.done[h.r] ? " (done)" : ""}${t ? ` · ${t.symbol} ${t.name || ""}` : ""}`;
    });
  }

  _bindUI() {
    document.body.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-action]");
      if (!btn || btn.closest("#importer") || btn.closest("#threadPopover")) return;
      this.action(btn.dataset.action);
    });
    document.querySelectorAll(".tool[data-tool]").forEach((b) => b.addEventListener("click", () => this.setTool(b.dataset.tool)));
    document.querySelectorAll("#viewSwitch button").forEach((b) => b.addEventListener("click", () => this.setView(b.dataset.view)));
    const bindToggle = (id, key) => $(id).addEventListener("change", (e) => {
      this.editor[key] = e.target.checked;
      this.editor.requestDraw();
      this._savePrefs();
    });
    $("optGrid").addEventListener("change", (e) => this.toggleGrid(e.target.checked));
    bindToggle("optCrosshair", "crosshair");
    bindToggle("optMoveBlanks", "moveBlanks");
    bindToggle("optShowDone", "showDone");
    $("refOpacity").addEventListener("input", () => this._applyRefOpacity());
    $("projectName").addEventListener("input", () => this.save());
    $("projectName").addEventListener("keydown", (e) => { if (e.key === "Enter") e.target.blur(); });

    // Resize dialog anchor picker.
    const grid = $("anchorGrid");
    for (let i = 0; i < 9; i++) {
      const b = document.createElement("button");
      b.type = "button";
      b.addEventListener("click", () => {
        this.anchor = i;
        grid.querySelectorAll("button").forEach((x, k) => x.classList.toggle("active", k === i));
      });
      grid.appendChild(b);
    }
  }

  action(a) {
    const ed = this.editor;
    switch (a) {
      case "import": this._pick("image/*"); break;
      case "open": this._pick("image/*,.json,.xstytch"); break;
      case "save": this.downloadPattern(); break;
      case "export": this.exportPng(); break;
      case "new": {
        const d = $("newDialog");
        d.returnValue = "";
        d.showModal();
        d.addEventListener("close", () => {
          if (d.returnValue !== "ok") return;
          const w = clampInt($("newW").value, 1, 600), h = clampInt($("newH").value, 1, 600);
          this.newPattern(w, h);
        }, { once: true });
        break;
      }
      case "resize": {
        if (!ed.pattern) return;
        const d = $("resizeDialog");
        $("resW").value = ed.pattern.w;
        $("resH").value = ed.pattern.h;
        this.anchor = 4;
        $("anchorGrid").querySelectorAll("button").forEach((x, k) => x.classList.toggle("active", k === 4));
        d.returnValue = "";
        d.showModal();
        d.addEventListener("close", () => {
          if (d.returnValue !== "ok") return;
          const w = clampInt($("resW").value, 1, 600), h = clampInt($("resH").value, 1, 600);
          if (w === ed.pattern.w && h === ed.pattern.h) return;
          if (this.refUrl) this.setReference(null);
          ed.resizeFabric(w, h, this.anchor % 3, Math.floor(this.anchor / 3));
        }, { once: true });
        break;
      }
      case "undo": ed.undo(); break;
      case "redo": ed.redo(); break;
      case "zoom-in": ed.zoomAt(1.25); break;
      case "zoom-out": ed.zoomAt(0.8); break;
      case "zoom-fit": ed.fit(); break;
      case "flip-h": ed.flip("h"); break;
      case "flip-v": ed.flip("v"); break;
      case "copy": if (ed.copy()) this.toast("Copied"); break;
      case "delete": ed.deleteSelection(); break;
      case "deselect": ed.deselect(); break;
      case "next-row": {
        const r = ed.markNextRow();
        if (r >= 0) this.toast(`Row ${r + 1} done`);
        break;
      }
      case "clear-done": {
        if (!ed.pattern) return;
        const n = ed.pattern.progress().rows;
        ed.clearDone();
        if (n) this.toast(`Unmarked ${n} row${n === 1 ? "" : "s"} · ⌘Z to undo`);
        break;
      }
      case "add-thread": {
        if (!ed.pattern) return;
        const used = new Set(ed.pattern.palette.map((t) => t.symbol));
        const usedColors = new Set(ed.pattern.palette.map((t) => t.color));
        const symbol = X.GLYPHS.find((g) => !used.has(g)) || "?";
        const [color, name] = X.SWATCHES.find(([c]) => !usedColors.has(c)) || X.SWATCHES[0];
        ed.addThread({ symbol, color, name, dmc: "" });
        requestAnimationFrame(() => {
          const chips = $("threadList").querySelectorAll(".chip");
          chips[chips.length - 1]?.click();
        });
        break;
      }
    }
  }

  _bindKeys() {
    const ed = this.editor;
    const tools = { m: "rect", l: "lasso", v: "move", b: "pencil", p: "pencil", e: "eraser", g: "fill", i: "picker", h: "pan", d: "rows" };
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && this.threadPopover.isOpen) { this.threadPopover.close(); return; }
      if (!$("importer").hidden) {
        if (e.key === "Escape") this.importer.close();
        return;
      }
      if (e.target.closest("input, textarea, dialog")) return;
      if (!ed.pattern) return;
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();

      if (e.code === "Space") { ed.spaceDown = true; ed.updateCursor(); e.preventDefault(); return; }
      if (e.key === "Alt") { ed.altDown = true; ed.updateCursor(); }

      if (mod) {
        if (k === "z") { e.shiftKey ? ed.redo() : ed.undo(); e.preventDefault(); }
        else if (k === "y") { ed.redo(); e.preventDefault(); }
        else if (k === "a") { ed.selectAll(); e.preventDefault(); }
        else if (k === "d") { ed.deselect(); e.preventDefault(); }
        else if (k === "c") { if (ed.copy()) e.preventDefault(); }
        else if (k === "x") { if (ed.sel) { ed.cut(); e.preventDefault(); } }
        else if (k === "v") { if (ed.clipboard) { ed.paste(); e.preventDefault(); this._pastedInternally = true; } }
        else if (k === "s") { this.downloadPattern(); e.preventDefault(); }
        else if (k === "0") { ed.fit(); e.preventDefault(); }
        else if (k === "=" || k === "+") { ed.zoomAt(1.25); e.preventDefault(); }
        else if (k === "-") { ed.zoomAt(0.8); e.preventDefault(); }
        return;
      }

      const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (arrows[e.key]) {
        const [dx, dy] = arrows[e.key], n = e.shiftKey ? 10 : 1;
        if (ed.sel) ed.nudge(dx * n, dy * n);
        else { ed.ox -= dx * n * ed.cs; ed.oy -= dy * n * ed.cs; ed.requestDraw(); }
        e.preventDefault();
        return;
      }
      if (e.key === "Escape") ed.deselect();
      else if (e.key === "Enter") ed.commitFloat();
      else if (e.key === "Delete" || e.key === "Backspace") { ed.deleteSelection(); e.preventDefault(); }
      else if (tools[k] && !e.altKey) this.setTool(tools[k]);
      else if (e.key === "#" || (e.shiftKey && e.code === "Digit3")) this.toggleGrid();
      else if (k === "n") this.action("next-row");
      else if (k === "1") this.setView("symbol");
      else if (k === "2") this.setView("color");
      else if (k === "3") this.setView("stitch");
      else if (k === "=" || k === "+") ed.zoomAt(1.25);
      else if (k === "-") ed.zoomAt(0.8);
      else if (k === "0") ed.fit();
      else if (k === "[" || k === "]") {
        const n = ed.pattern.palette.length;
        if (n) ed.setActive((ed.active + (k === "]" ? 1 : n - 1)) % n);
      }
    });
    window.addEventListener("keyup", (e) => {
      if (e.code === "Space") { ed.spaceDown = false; ed.updateCursor(); }
      if (e.key === "Alt") { ed.altDown = false; ed.updateCursor(); }
    });
    window.addEventListener("blur", () => { ed.spaceDown = false; ed.altDown = false; });
  }

  /* ----- files ----- */
  _pick(accept) {
    const input = $("fileInput");
    input.accept = accept;
    input.value = "";
    input.click();
  }

  async openFile(file) {
    if (!file) return;
    if (file.type.startsWith("image/")) {
      const url = await readAs(file, "dataURL");
      this.importer.open(url, file.name);
    } else {
      try {
        const json = JSON.parse(await readAs(file, "text"));
        const p = X.Pattern.fromJSON(json);
        this.openPattern(p, json.reference || null);
        this.toast(`Opened ${p.name}`);
      } catch (err) {
        this.toast("That file isn't a pattern xstytch can open");
      }
    }
  }

  _bindFiles() {
    $("fileInput").addEventListener("change", (e) => this.openFile(e.target.files[0]));
    let depth = 0;
    window.addEventListener("dragenter", (e) => { if (e.dataTransfer?.types.includes("Files")) { depth++; document.body.classList.add("dragging"); } });
    window.addEventListener("dragleave", () => { depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove("dragging"); });
    window.addEventListener("dragover", (e) => e.preventDefault());
    window.addEventListener("drop", (e) => {
      e.preventDefault();
      depth = 0;
      document.body.classList.remove("dragging");
      this.openFile(e.dataTransfer.files[0]);
    });
    window.addEventListener("paste", (e) => {
      if (this._pastedInternally) { this._pastedInternally = false; return; }
      if (e.target.closest?.("input, textarea")) return;
      const file = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith("image/"));
      if (file) { e.preventDefault(); this.openFile(file); }
    });
  }

  async _checkClaude() {
    const note = $("impClaudeNote"), btn = $("impClaudeBtn"), status = $("statusClaude");
    try {
      const res = await fetch("api/status");
      const body = await res.json();
      this.claude = Boolean(body.claude);
    } catch {
      this.claude = false;
    }
    btn.disabled = !this.claude;
    status.textContent = this.claude ? "Claude ready" : "";
    if (!this.claude) note.textContent = location.protocol === "file:"
      ? "To let Claude identify symbols, run the app with npm start."
      : "Claude isn't set up on this server (needs ANTHROPIC_API_KEY).";
  }

  _bindTooltips() {
    const tip = $("tooltip");
    let current = null;
    document.addEventListener("pointerover", (e) => {
      const el = e.target.closest("[data-tip]");
      if (el === current) return;
      current = el;
      if (!el) { tip.hidden = true; return; }
      tip.textContent = el.dataset.tip;
      tip.hidden = false;
      const r = el.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
      let left, top;
      if (el.closest(".toolrail")) { left = r.right + 8; top = r.top + r.height / 2 - th / 2; }
      else { left = r.left + r.width / 2 - tw / 2; top = r.bottom + 6; if (top + th > innerHeight - 4) top = r.top - th - 6; }
      tip.style.left = Math.max(4, Math.min(innerWidth - tw - 4, left)) + "px";
      tip.style.top = top + "px";
    });
    document.addEventListener("pointerdown", () => { tip.hidden = true; current = null; });
  }
}

/* ---------- helpers ---------- */
function clampInt(v, lo, hi) {
  return Math.max(lo, Math.min(hi, parseInt(v, 10) || lo));
}
function slug(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "pattern";
}
/** Shorten text with an ellipsis so it fits in maxW at the context's current font. */
function fitText(g, text, maxW) {
  if (g.measureText(text).width <= maxW) return text;
  while (text.length > 1 && g.measureText(text + "…").width > maxW) text = text.slice(0, -1);
  return text.trimEnd() + "…";
}

function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function readAs(file, kind) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    kind === "text" ? r.readAsText(file) : r.readAsDataURL(file);
  });
}

X.app = new App();
