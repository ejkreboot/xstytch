/* The "Read a photo" wizard: frame the grid, then read and group the symbols. */
window.X = window.X || {};

X.Importer = class Importer {
  constructor(app) {
    this.app = app;
    this.root = document.getElementById("importer");
    this.canvas = document.getElementById("impCanvas");
    this.ctx = this.canvas.getContext("2d");
    this.loupe = document.getElementById("impLoupe");
    this.busyEl = document.getElementById("impBusy");
    this.colsIn = document.getElementById("impCols");
    this.rowsIn = document.getElementById("impRows");
    this.sens = document.getElementById("impSens");
    this.kIn = document.getElementById("impK");
    this.list = document.getElementById("impClusters");
    this.claudeBtn = document.getElementById("impClaudeBtn");
    this.claudeNote = document.getElementById("impClaudeNote");
    this.mergeBtn = document.getElementById("impMergeBtn");

    this.step = 1;
    this.view = { s: 1, tx: 0, ty: 0 };
    this.autoCounts = true;
    this.checked = new Set();
    this.focus = null;

    this._bind();
    new ResizeObserver(() => this._resize()).observe(this.canvas.parentElement);
  }

  get dpr() { return window.devicePixelRatio || 1; }

  /* ---------- open / close ---------- */
  async open(dataUrl, name) {
    this.root.hidden = false;
    this.busy("Opening photo…");
    try {
      const img = await X.vision.loadImage(dataUrl);
      this.src = X.vision.prepare(img);
      this.name = (name || "Pattern").replace(/\.[^.]+$/, "");
      const { w, h } = this.src;
      const ix = w * 0.12, iy = h * 0.12;
      this.quad = [[ix, iy], [w - ix, iy], [w - ix, h - iy], [ix, h - iy]];
      this.autoCounts = true;
      this.mesh = null;
      this.clusters = null;
      this.setStep(1);
      this._resize();
      this.fitView();
    } catch (err) {
      this.app.toast(err.message);
      this.close();
    } finally {
      this.busy(null);
    }
  }

  close() {
    this.root.hidden = true;
    this.src = null;
    this.clusters = null;
  }

  setStep(n) {
    this.step = n;
    this.root.querySelectorAll(".imp-pane").forEach((p) => (p.hidden = Number(p.dataset.pane) !== n));
    this.root.querySelectorAll(".step").forEach((s) => {
      const k = Number(s.dataset.step);
      s.classList.toggle("active", k === n);
      s.classList.toggle("done", k < n);
    });
    this.draw();
  }

  busy(text) {
    this.busyEl.hidden = !text;
    if (text) document.getElementById("impBusyText").textContent = text;
  }

  /* ---------- stage view ---------- */
  _resize() {
    const r = this.canvas.parentElement.getBoundingClientRect();
    this.canvas.width = Math.max(1, Math.round(r.width * this.dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * this.dpr));
    this.vw = r.width;
    this.vh = r.height;
    this.draw();
  }

  fitView() {
    if (!this.src) return;
    const pad = 30;
    const s = Math.min((this.vw - pad * 2) / this.src.w, (this.vh - pad * 2) / this.src.h);
    this.view = { s, tx: (this.vw - this.src.w * s) / 2, ty: (this.vh - this.src.h * s) / 2 };
    this.draw();
  }

  toScreen([x, y]) { return [x * this.view.s + this.view.tx, y * this.view.s + this.view.ty]; }
  toImage(sx, sy) { return [(sx - this.view.tx) / this.view.s, (sy - this.view.ty) / this.view.s]; }

  get cols() { return Math.max(1, Math.min(600, parseInt(this.colsIn.value, 10) || 1)); }
  get rows() { return Math.max(1, Math.min(600, parseInt(this.rowsIn.value, 10) || 1)); }

  draw() {
    if (!this.src || this.root.hidden) return;
    const g = this.ctx, d = this.dpr;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = X.THEME.stage;
    g.fillRect(0, 0, this.canvas.width, this.canvas.height);
    g.setTransform(d, 0, 0, d, 0, 0);
    const { s, tx, ty } = this.view;
    g.imageSmoothingQuality = "high";
    g.drawImage(this.src.canvas, tx, ty, this.src.w * s, this.src.h * s);
    if (this.step === 1) this._drawFrame(g);
    else this._drawCells(g);
  }

  _drawFrame(g) {
    const H = X.vision.homography(this.quad);
    const cols = this.cols, rows = this.rows;
    const cellPx = (Math.hypot(this.quad[1][0] - this.quad[0][0], this.quad[1][1] - this.quad[0][1]) / cols) * this.view.s;
    const line = (a, b, major) => {
      const [x0, y0] = this.toScreen(a), [x1, y1] = this.toScreen(b);
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1);
      g.lineWidth = major ? 1.6 : 0.8;
      g.strokeStyle = major ? "rgba(180, 83, 60, 0.95)" : "rgba(180, 83, 60, 0.5)";
      g.stroke();
    };
    for (let j = 0; j <= cols; j++) {
      const major = j % 10 === 0 || j === cols;
      if (!major && cellPx < 4) continue;
      line(H.map(j / cols, 0), H.map(j / cols, 1), major);
    }
    for (let i = 0; i <= rows; i++) {
      const major = i % 10 === 0 || i === rows;
      if (!major && cellPx < 4) continue;
      line(H.map(0, i / rows), H.map(1, i / rows), major);
    }
    this.quad.forEach((p, i) => {
      const [x, y] = this.toScreen(p);
      const active = this.drag && this.drag.pin === i;
      g.beginPath();
      g.arc(x, y, 11, 0, Math.PI * 2);
      g.lineWidth = 5;
      g.strokeStyle = "rgba(255, 250, 243, 0.9)";
      g.stroke();
      g.lineWidth = 2.5;
      g.strokeStyle = active ? "#8f3d29" : X.THEME.accent;
      g.stroke();
      g.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        g.moveTo(x + dx * 7, y + dy * 7);
        g.lineTo(x + dx * 15, y + dy * 15);
      }
      g.lineWidth = 2;
      g.stroke();
    });
  }

  _drawCells(g) {
    if (!this.mesh || !this.labels) return;
    const { cols, rows } = this.mesh;
    const cp = X.vision.cellPoint;
    const focusIdx = this.focus == null ? -1 : this.clusters.findIndex((c) => c.id === this.focus);
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const li = this.labels[r * cols + c];
        if (li < 0) continue;
        const cl = this.clusters[li];
        const [ax, ay] = this.toScreen(cp(this.mesh, c, r, 0.2, 0.2));
        const [bx, by] = this.toScreen(cp(this.mesh, c, r, 0.8, 0.8));
        const dim = focusIdx >= 0 && li !== focusIdx;
        if (cl.blank) {
          g.strokeStyle = dim ? "rgba(120,110,100,0.15)" : "rgba(120,110,100,0.6)";
          g.lineWidth = 1;
          g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.moveTo(bx, ay); g.lineTo(ax, by); g.stroke();
        } else {
          g.globalAlpha = dim ? 0.12 : li === focusIdx ? 0.85 : 0.55;
          g.fillStyle = cl.color;
          g.fillRect(ax, ay, bx - ax, by - ay);
          if (li === focusIdx) {
            g.globalAlpha = 1;
            g.strokeStyle = X.THEME.ink;
            g.lineWidth = 1.2;
            g.strokeRect(ax, ay, bx - ax, by - ay);
          }
          g.globalAlpha = 1;
        }
      }
  }

  _drawLoupe(pin) {
    const L = this.loupe, g = L.getContext("2d");
    const size = L.width, zoom = Math.max(4, 6 * Math.min(1.5, 1 / this.view.s));
    const [px, py] = this.quad[pin];
    const half = size / 2 / zoom;
    g.save();
    g.clearRect(0, 0, size, size);
    g.beginPath(); g.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2); g.clip();
    g.fillStyle = "#fff"; g.fillRect(0, 0, size, size);
    g.imageSmoothingEnabled = false;
    g.drawImage(this.src.canvas, px - half, py - half, half * 2, half * 2, 0, 0, size, size);
    g.strokeStyle = X.THEME.accent;
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(size / 2, 0); g.lineTo(size / 2, size / 2 - 6);
    g.moveTo(size / 2, size / 2 + 6); g.lineTo(size / 2, size);
    g.moveTo(0, size / 2); g.lineTo(size / 2 - 6, size / 2);
    g.moveTo(size / 2 + 6, size / 2); g.lineTo(size, size / 2);
    g.stroke();
    g.restore();
    // Keep the loupe away from the pin being dragged.
    const [sx] = this.toScreen([px, py]);
    L.style.left = sx < 240 ? "auto" : "16px";
    L.style.right = sx < 240 ? "16px" : "auto";
  }

  /* ---------- step 1: counting ---------- */
  autoCount(silent) {
    if (!this.src) return;
    const cols = X.vision.estimateCount(this.src, this.quad, "u");
    const rows = X.vision.estimateCount(this.src, this.quad, "v");
    if (cols) this.colsIn.value = cols;
    if (rows) this.rowsIn.value = rows;
    if (!silent) this.app.toast(cols && rows ? `Counted ${cols} × ${rows} squares` : "Couldn't find a clear grid — set the counts by hand");
    this.draw();
  }

  /* ---------- step 2: reading ---------- */
  async read() {
    this.busy("Finding the grid lines…");
    await tick();
    try {
      const base = X.vision.buildMesh(this.quad, this.cols, this.rows);
      this.mesh = X.vision.refineMesh(this.src, base);
      this.busy("Reading every square…");
      await tick();
      this.features = X.vision.cellFeatures(this.src, this.mesh);
      this.otsu = X.vision.otsu(this.features.peak);
      this.busy("Grouping symbols…");
      await tick();
      this.classify();
      this.setStep(2);
    } catch (err) {
      console.error(err);
      this.app.toast("Reading failed: " + err.message);
    } finally {
      this.busy(null);
    }
  }

  classify() {
    const { feats, peak, D } = this.features;
    const sens = Number(this.sens.value);
    document.getElementById("impSensVal").textContent = sens < 34 ? "only bold marks" : sens > 66 ? "faint marks too" : "balanced";

    // Over-cluster once per sensitivity, then merge groups that are really one symbol.
    if (!this._base || this._baseSens !== sens || this._baseFeatures !== this.features) {
      const thr = this.otsu * (1.7 - 1.4 * (sens / 100));
      const members = [];
      for (let i = 0; i < peak.length; i++) if (peak[i] > thr) members.push(i);
      const { labels, centroids } = X.vision.kmeans(feats, D, Int32Array.from(members), 32, { restarts: 2 });
      const groups = centroids.map((cen) => ({ cen: Float64Array.from(cen), members: [] }));
      members.forEach((m, i) => groups[labels[i]].members.push(m));
      this._base = groups.filter((g) => g.members.length);
      this._baseSens = sens;
      this._baseFeatures = this.features;
    }
    const strict = Number(this.kIn.value);
    const merged = mergeGroups(this._base, feats, D, 2.6 - 1.6 * (strict / 100));
    document.getElementById("impKVal").textContent = `${merged.length} groups`;

    const live = merged.sort((a, b) => b.members.length - a.members.length);
    const glyphs = X.vision.guessGlyphs(live.map((g) => g.cen));
    this.clusters = live.map((g, i) => ({
      id: i + 1,
      members: g.members,
      centroid: g.cen,
      symbol: glyphs[i],
      color: X.AUTO_COLORS[i % X.AUTO_COLORS.length],
      name: "",
      dmc: "",
      blank: false,
    }));
    this.clusters.forEach((cl) => this._pickSamples(cl));
    this.checked.clear();
    this.focus = null;
    this._relabel();
    this.renderClusters();
    this.draw();
  }

  _pickSamples(cl) {
    const { feats, D } = this.features;
    const scored = cl.members.map((m) => {
      let s = 0;
      for (let d = 0; d < D; d++) { const z = feats[m * D + d] - cl.centroid[d]; s += z * z; }
      return [s, m];
    }).sort((a, b) => a[0] - b[0]);
    const pick = scored.slice(0, 5).map((x) => x[1]);
    // A few from further out, so mixed-up groups are easy to spot.
    for (const f of [0.5, 0.8, 0.97]) {
      const m = scored[Math.floor(f * (scored.length - 1))]?.[1];
      if (m != null && !pick.includes(m)) pick.push(m);
    }
    cl.samples = pick;
  }

  _relabel() {
    const n = this.mesh.cols * this.mesh.rows;
    this.labels = new Int16Array(n).fill(-1);
    this.clusters.forEach((cl, i) => cl.members.forEach((m) => (this.labels[m] = i)));
  }

  tile(m, size = 26, pad = 0.12) {
    const c = m % this.mesh.cols, r = Math.floor(m / this.mesh.cols);
    return X.vision.cellTile(this.src, this.mesh, c, r, size * 2, pad);
  }

  renderClusters() {
    this.list.innerHTML = "";
    for (const cl of this.clusters) {
      const li = document.createElement("li");
      li.className = "cluster" + (cl.blank ? " blank" : "") + (this.focus === cl.id ? " focus" : "");
      li.dataset.id = cl.id;
      li.innerHTML = `
        <input type="checkbox" ${this.checked.has(cl.id) ? "checked" : ""} aria-label="Select group ${cl.id}">
        <button class="chip" style="background:${cl.color};color:${X.color.contrastInk(cl.color)}" data-tip="Change symbol & color">${escapeHtml(cl.symbol)}</button>
        <div class="cluster-body">
          <div class="cluster-top">
            <span><b>#${cl.id}</b> · ${cl.members.length} squares${cl.name ? " · " + escapeHtml(cl.name) : ""}</span>
            <span class="cluster-tools">
              <button class="icon-btn ${cl.blank ? "on" : ""}" data-act="blank" data-tip="${cl.blank ? "Count as stitches" : "Not a symbol — leave empty"}"><span class="ms">${cl.blank ? "visibility_off" : "visibility"}</span></button>
            </span>
          </div>
          <div class="cluster-samples"></div>
        </div>`;
      const box = li.querySelector(".cluster-samples");
      cl.samples.slice(0, 7).forEach((m) => box.appendChild(this.tile(m)));
      li.querySelector("input").addEventListener("click", (e) => {
        e.stopPropagation();
        e.target.checked ? this.checked.add(cl.id) : this.checked.delete(cl.id);
        this.mergeBtn.disabled = this.checked.size < 2;
      });
      li.querySelector(".chip").addEventListener("click", (e) => {
        e.stopPropagation();
        this.app.threadPopover.open(e.currentTarget, cl, {
          onChange: (patch) => { Object.assign(cl, patch); this._updateCard(li, cl); this.draw(); },
          mergeTargets: this.clusters.map((thread, index) => ({ index, thread })).filter((x) => x.thread !== cl && !x.thread.blank),
          onMerge: (index) => {
            const target = this.clusters[index];
            target.members.push(...cl.members);
            this.clusters = this.clusters.filter((c) => c !== cl);
            this.checked.delete(cl.id);
            this._relabel();
            this.renderClusters();
            this.draw();
            this.app.toast(`Merged #${cl.id} into #${target.id}`);
          },
        });
      });
      li.querySelector('[data-act="blank"]').addEventListener("click", (e) => {
        e.stopPropagation();
        cl.blank = !cl.blank;
        this.renderClusters();
        this.draw();
      });
      li.addEventListener("click", () => this.setFocus(this.focus === cl.id ? null : cl.id));
      this.list.appendChild(li);
    }
    this.mergeBtn.disabled = this.checked.size < 2;
  }

  _updateCard(li, cl) {
    const chip = li.querySelector(".chip");
    chip.textContent = cl.symbol;
    chip.style.background = cl.color;
    chip.style.color = X.color.contrastInk(cl.color);
    li.querySelector(".cluster-top > span").innerHTML = `<b>#${cl.id}</b> · ${cl.members.length} squares${cl.name ? " · " + escapeHtml(cl.name) : ""}`;
  }

  setFocus(id) {
    this.focus = id;
    this.list.querySelectorAll(".cluster").forEach((el) => el.classList.toggle("focus", Number(el.dataset.id) === id));
    if (id != null) this.list.querySelector(`[data-id="${id}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    this.draw();
  }

  mergeIds(ids) {
    const group = this.clusters.filter((c) => ids.includes(c.id));
    if (group.length < 2) return;
    group.sort((a, b) => b.members.length - a.members.length);
    const [keep, ...rest] = group;
    for (const r of rest) keep.members.push(...r.members);
    this.clusters = this.clusters.filter((c) => !rest.includes(c));
    this._relabel();
  }

  merge() {
    this.mergeIds([...this.checked]);
    this.checked.clear();
    this.renderClusters();
    this.draw();
  }

  /* ---------- Claude ---------- */
  async askClaude() {
    if (!this.clusters?.length) return;
    this.claudeBtn.disabled = true;
    this.busy("Asking Claude to read the symbols…");
    try {
      const sheet = this._contactSheet();
      const k = Math.max(6, Math.min(16, Math.floor(1400 / Math.max(this.mesh.cols, this.mesh.rows))));
      const overview = X.vision.rectify(this.src, this.mesh, k).toDataURL("image/jpeg", 0.82);
      const res = await fetch("api/identify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sheet,
          overview,
          groups: this.clusters.map((c) => ({ id: c.id, count: c.members.length })),
          symbolOptions: X.MATCH_GLYPHS,
          hint: document.getElementById("impHint").value.trim().slice(0, 300),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
      this._applyClaude(body);
    } catch (err) {
      this.app.toast(err.message);
    } finally {
      this.busy(null);
      this.claudeBtn.disabled = false;
    }
  }

  _contactSheet() {
    const T = 48, gap = 4, labelW = 64, per = 8;
    const cv = document.createElement("canvas");
    cv.width = labelW + per * (T + gap);
    cv.height = this.clusters.length * (T + gap) + gap;
    const g = cv.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, cv.width, cv.height);
    g.font = "bold 20px Nunito, sans-serif";
    g.textBaseline = "middle";
    this.clusters.forEach((cl, row) => {
      const y = gap + row * (T + gap);
      g.fillStyle = "#000";
      g.fillText(`#${cl.id}`, 6, y + T / 2);
      const picks = [...cl.samples];
      for (let i = 0; picks.length < per && i < cl.members.length; i += Math.max(1, Math.floor(cl.members.length / per)))
        if (!picks.includes(cl.members[i])) picks.push(cl.members[i]);
      picks.slice(0, per).forEach((m, i) => {
        const c = m % this.mesh.cols, r = Math.floor(m / this.mesh.cols);
        g.drawImage(X.vision.cellTile(this.src, this.mesh, c, r, T, 0.15), labelW + i * (T + gap), y);
      });
    });
    return cv.toDataURL("image/png");
  }

  _applyClaude(result) {
    const byId = new Map(this.clusters.map((c) => [c.id, c]));
    const groups = (result.groups || []).filter((g) => byId.has(g.id));
    for (const g of groups) {
      const cl = byId.get(g.id);
      const sym = [...(g.symbol || "").trim()][0];
      if (sym) cl.symbol = sym;
      cl.blank = Boolean(g.is_blank);
      // A DMC number Claude names is more reliable than its hex guess, so prefer the real thread color.
      const thread = X.dmc.lookup(g.dmc);
      cl.color = thread ? thread.color : X.color.normalize(g.color) || cl.color;
      cl.name = thread ? thread.name : g.color_name || cl.name;
      cl.dmc = thread ? thread.code : "";
    }
    // Merge groups Claude says are the same symbol (follow chains to the root).
    const root = (id, seen = new Set()) => {
      const g = groups.find((x) => x.id === id);
      if (!g || g.same_as < 0 || g.same_as === id || !byId.has(g.same_as) || seen.has(id)) return id;
      seen.add(id);
      return root(g.same_as, seen);
    };
    const sets = new Map();
    for (const c of this.clusters) {
      const r = root(c.id);
      if (!sets.has(r)) sets.set(r, []);
      sets.get(r).push(c.id);
    }
    let merged = 0;
    for (const [r, ids] of sets) {
      if (ids.length < 2) continue;
      const keep = byId.get(r);
      const snapshot = { symbol: keep.symbol, color: keep.color, name: keep.name, dmc: keep.dmc, blank: keep.blank };
      this.mergeIds(ids);
      const survivor = this.clusters.find((c) => ids.includes(c.id));
      Object.assign(survivor, snapshot);
      merged += ids.length - 1;
    }
    this.renderClusters();
    this.draw();
    const blanks = this.clusters.filter((c) => c.blank).length;
    this.claudeNote.textContent = `Claude sees ${result.subject || "a chart"}. ` +
      `${merged ? `Merged ${merged} duplicate group${merged > 1 ? "s" : ""}. ` : ""}` +
      `${blanks ? `${blanks} group${blanks > 1 ? "s" : ""} marked as not a symbol. ` : ""}Colors are suggestions; check them against your key.`;
  }

  /* ---------- finish ---------- */
  finish() {
    const keep = this.clusters.filter((c) => !c.blank);
    if (!keep.length) { this.app.toast("Every group is marked empty — nothing to stitch yet"); return; }
    const { cols, rows } = this.mesh;
    const p = X.Pattern.blank(cols, rows, this.name);
    p.palette = keep.map((c) => ({ symbol: c.symbol, color: c.color, name: c.name || "", dmc: c.dmc || "" }));
    keep.forEach((c, i) => c.members.forEach((m) => (p.cells[m] = i)));
    const k = Math.max(8, Math.min(20, Math.floor(3200 / Math.max(cols, rows))));
    const ref = X.vision.rectify(this.src, this.mesh, k).toDataURL("image/jpeg", 0.8);
    this.close();
    this.app.openPattern(p, ref);
    this.app.toast(`Read ${p.stitchCount().toLocaleString()} stitches in ${p.palette.length} threads`);
  }

  /* ---------- interaction ---------- */
  _bind() {
    const cv = this.canvas;
    const pos = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };

    cv.addEventListener("pointerdown", (e) => {
      if (!this.src) return;
      cv.setPointerCapture(e.pointerId);
      const [sx, sy] = pos(e);
      let pin = -1;
      if (this.step === 1) {
        let bd = 20;
        this.quad.forEach((p, i) => {
          const [x, y] = this.toScreen(p);
          const d = Math.hypot(x - sx, y - sy);
          if (d < bd) { bd = d; pin = i; }
        });
      }
      if (pin >= 0) {
        const [x, y] = this.toScreen(this.quad[pin]);
        this.drag = { pin, dx: x - sx, dy: y - sy };
        this.loupe.hidden = false;
        this._drawLoupe(pin);
      } else {
        this.drag = { pan: true, sx, sy, tx: this.view.tx, ty: this.view.ty, moved: false };
      }
      this.draw();
    });

    cv.addEventListener("pointermove", (e) => {
      const d = this.drag;
      const [sx, sy] = pos(e);
      if (!d) {
        if (this.step === 1 && this.src) {
          const near = this.quad.some((p) => { const [x, y] = this.toScreen(p); return Math.hypot(x - sx, y - sy) < 20; });
          cv.style.cursor = near ? "grab" : "default";
        } else cv.style.cursor = "default";
        return;
      }
      if (d.pin != null) {
        this.quad[d.pin] = this.toImage(sx + d.dx, sy + d.dy);
        this._drawLoupe(d.pin);
        cv.style.cursor = "grabbing";
      } else {
        if (Math.hypot(sx - d.sx, sy - d.sy) > 3) d.moved = true;
        this.view.tx = d.tx + sx - d.sx;
        this.view.ty = d.ty + sy - d.sy;
      }
      this.draw();
    });

    const end = (e) => {
      const d = this.drag;
      this.drag = null;
      this.loupe.hidden = true;
      if (!d) return;
      if (d.pin != null && this.autoCounts) this.autoCount(true);
      if (d.pan && !d.moved && this.step === 2 && this.mesh) {
        const [sx, sy] = pos(e);
        const [x, y] = this.toImage(sx, sy);
        const cell = X.vision.cellAtPoint(this.mesh, this.quad, x, y);
        const li = cell ? this.labels[cell.r * this.mesh.cols + cell.c] : -1;
        this.setFocus(li >= 0 ? this.clusters[li].id : null);
      }
      this.draw();
    };
    cv.addEventListener("pointerup", end);
    cv.addEventListener("pointercancel", end);

    cv.addEventListener("wheel", (e) => {
      if (!this.src) return;
      e.preventDefault();
      const [sx, sy] = pos(e);
      if (e.ctrlKey || e.metaKey) {
        const k = Math.exp(-e.deltaY * 0.01);
        const s = Math.max(0.05, Math.min(20, this.view.s * k));
        const kk = s / this.view.s;
        this.view.tx = sx - (sx - this.view.tx) * kk;
        this.view.ty = sy - (sy - this.view.ty) * kk;
        this.view.s = s;
      } else {
        this.view.tx -= e.deltaX;
        this.view.ty -= e.deltaY;
      }
      this.draw();
    }, { passive: false });

    for (const input of [this.colsIn, this.rowsIn])
      input.addEventListener("input", () => { this.autoCounts = false; this.draw(); });

    let timer = 0;
    const reclassify = () => {
      clearTimeout(timer);
      timer = setTimeout(() => this.features && this.classify(), 120);
    };
    this.sens.addEventListener("input", reclassify);
    this.kIn.addEventListener("input", reclassify);

    this.root.addEventListener("click", (e) => {
      const act = e.target.closest("[data-action]")?.dataset.action;
      if (!act) return;
      if (act === "imp-close") this.close();
      else if (act === "imp-autocount") { this.autoCounts = true; this.autoCount(false); }
      else if (act === "imp-read") this.read();
      else if (act === "imp-back") this.setStep(1);
      else if (act === "imp-merge") this.merge();
      else if (act === "imp-claude") this.askClaude();
      else if (act === "imp-finish") this.finish();
    });
  }
};

/**
 * Centroid-linkage merging: join the two closest groups while their centers are
 * closer than `factor` × the typical within-group spread.
 */
function mergeGroups(base, feats, D, factor) {
  const spread = (g) => {
    let s = 0;
    for (const m of g.members) for (let d = 0; d < D; d++) { const z = feats[m * D + d] - g.cen[d]; s += z * z; }
    return Math.sqrt(s / g.members.length);
  };
  const sig = base.filter((g) => g.members.length >= 8).map(spread).sort((a, b) => a - b);
  const typical = sig.length ? sig[sig.length >> 1] : 1;
  const limit = factor * typical;
  const groups = base.map((g) => ({ cen: Float64Array.from(g.cen), members: g.members.slice() }));
  const dist = (a, b) => { let s = 0; for (let d = 0; d < D; d++) { const z = a.cen[d] - b.cen[d]; s += z * z; } return Math.sqrt(s); };
  for (;;) {
    let bi = -1, bj = -1, bd = Infinity;
    for (let i = 0; i < groups.length; i++)
      for (let j = i + 1; j < groups.length; j++) {
        const d = dist(groups[i], groups[j]);
        if (d < bd) { bd = d; bi = i; bj = j; }
      }
    if (bi < 0 || bd > limit) break;
    const a = groups[bi], b = groups[bj], na = a.members.length, nb = b.members.length;
    for (let d = 0; d < D; d++) a.cen[d] = (a.cen[d] * na + b.cen[d] * nb) / (na + nb);
    a.members.push(...b.members);
    groups.splice(bj, 1);
  }
  return groups;
}

function tick() {
  return new Promise((r) => setTimeout(r, 30));
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
X.escapeHtml = escapeHtml;
