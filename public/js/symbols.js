/* Symbols, thread colors and small color helpers. */
window.X = window.X || {};

X.GLYPHS = [
  "○", "●", "■", "□", "▲", "△", "▼", "▽", "◆", "◇",
  "★", "☆", "×", "+", "♥", "♡", "♣", "♠", "·", "•",
  "◐", "◑", "◒", "◓", "◢", "◣", "◤", "◥", "▣", "◉",
  "◎", "⊕", "⊗", "⊞", "⊠", "✚", "✱", "❖", "✿", "⬟",
  "/", "\\", "|", "−", "=", "#", "%", "@", "&", "§",
  "ℓ", "∍", "ϵ", "λ", "Ω", "Δ", "Σ", "π", "∞", "~",
  "8", "S", "T", "V", "O", "N", "Z", "u", "e", "m",
];

/** The subset used for automatic shape matching and offered to Claude. */
X.MATCH_GLYPHS = [
  "○", "●", "■", "□", "▲", "△", "◆", "◇", "★", "☆", "×", "+", "♥", "·",
  "/", "\\", "−", "|", "=", "#", "%", "8", "S", "§", "ℓ", "∍", "◐", "◤", "◥",
  "◣", "◢", "▣", "◉", "T", "V", "O", "N", "Z", "u", "e", "m", "3",
];

X.SWATCHES = [
  ["#b23a3a", "Cranberry"], ["#d9534f", "Poppy"], ["#e8a0a0", "Rose"], ["#f2cdb8", "Peach"],
  ["#d9a441", "Honey"], ["#efd98a", "Butter"], ["#7f9171", "Sage"], ["#2f5d50", "Pine"],
  ["#4d6b3a", "Moss"], ["#6b8fb3", "Slate blue"], ["#a3bfd6", "Mist"], ["#2e4a6b", "Ink blue"],
  ["#5b4a7a", "Plum"], ["#b9a3c9", "Lavender"], ["#8c5a3c", "Walnut"], ["#c49a6c", "Toffee"],
  ["#e9dcc5", "Oat"], ["#fbf7ef", "Cream"], ["#ffffff", "White"], ["#c4c1ba", "Pebble"],
  ["#8a857e", "Stone"], ["#4a4541", "Charcoal"], ["#1f1b19", "Black"], ["#f0c9a8", "Skin"],
];

/** Colors handed out to new symbol groups, chosen to be easy to tell apart. */
X.AUTO_COLORS = [
  "#b23a3a", "#2f5d50", "#d9a441", "#6b8fb3", "#4a4541", "#e8a0a0", "#7f9171", "#8c5a3c",
  "#5b4a7a", "#efd98a", "#a3bfd6", "#c49a6c", "#4d6b3a", "#f2cdb8", "#2e4a6b", "#b9a3c9",
  "#d9534f", "#c4c1ba", "#e9dcc5", "#8a857e", "#1f1b19", "#f0c9a8", "#fbf7ef", "#ffffff",
];

X.color = {
  parse(hex) {
    const h = hex.replace("#", "");
    const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  },
  hex(r, g, b) {
    const c = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
    return "#" + c(r) + c(g) + c(b);
  },
  /** amount > 0 lightens toward white, < 0 darkens toward black. */
  shade(hex, amount) {
    const [r, g, b] = X.color.parse(hex);
    const t = amount < 0 ? 0 : 255;
    const a = Math.abs(amount);
    return X.color.hex(r + (t - r) * a, g + (t - g) * a, b + (t - b) * a);
  },
  luminance(hex) {
    const [r, g, b] = X.color.parse(hex).map((v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  },
  /** Readable ink for a symbol drawn on top of this color. */
  contrastInk(hex) {
    return X.color.luminance(hex) > 0.4 ? "#2d2724" : "#fffaf3";
  },
  normalize(hex) {
    if (typeof hex !== "string") return null;
    const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(hex.trim());
    return m ? X.color.hex(...X.color.parse(m[1])) : null;
  },
};

X.GLYPH_FONT = '"Noto Sans Symbols 2", "Noto Sans Math", "Nunito", system-ui, sans-serif';
