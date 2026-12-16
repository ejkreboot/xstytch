# xstytch

A cozy cross-stitch pattern editor that reads charts from photos.

- **Read a photo**: pin the four corners of a chart's grid, let it count the squares, and it reads every square, groups the same-looking symbols, and guesses each one. **Ask Claude** names the symbols, merges duplicate groups, flags pen marks that aren't symbols, and suggests thread colors.
- **Edit**: rectangle and lasso select; drag or arrow-key nudge (⇧ for 10); flip, copy/cut/paste; stitch, unpick, fill and pick tools; unlimited undo.
- **Views**: Symbols, Colors and Stitches (1 / 2 / 3), with a row/column guide, a ruler with 10s, and the original photo as an adjustable overlay so you can check the reading against the page.
- **Track progress**: click a row number in the left ruler to mark that row done, drag for several, ⇧-click for a range (or use the Mark rows tool, D, anywhere on the chart). Finished rows fade out, a sage line marks where you're up to, and the Progress panel shows the share of stitches done. Marks are undoable and saved with the pattern.
- Saves to your browser as you work. **Save** downloads a `.xstytch.json` file, and **Export** makes a PNG chart with a thread legend.

## Run locally

```bash
npm install
npm start          # http://localhost:5173
```

Claude features need `ANTHROPIC_API_KEY` in `.env`. Without it the app still works; only **Ask Claude** is off.

## Deploy (Vercel)

- `public/` is served as static files (`vercel.json` → `outputDirectory`).
- `api/status.js` and `api/identify.js` are Vercel Functions; the shared Claude logic lives in `lib/claude.mjs`.
- Set `ANTHROPIC_API_KEY` in the Vercel project's environment variables.

`npm start` runs the same `api/` handlers locally, so dev and production behave alike.

## Shortcuts

| Key | Action |
|---|---|
| M / L / V | Rectangle select / Lasso / Move |
| B / E / G / I / H | Stitch / Unpick / Fill / Pick thread / Pan |
| D / N | Mark rows done tool / Mark the next row done |
| Space (hold) / ⌥ (hold) | Pan / Pick thread |
| Arrows (⇧ ×10) | Nudge selection, or pan |
| ⌘A ⌘D ⌘C ⌘X ⌘V | Select all, deselect, copy, cut, paste |
| ⌫ / Enter / Esc | Unpick selection / Put down / Done |
| ⌘Z / ⇧⌘Z | Undo / Redo |
| 1 2 3 | Symbols / Colors / Stitches |
| # | Grid on/off (Stitches view keeps its own setting) |
| + − 0, [ ] | Zoom, fit; previous/next thread |
