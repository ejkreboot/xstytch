// Claude-backed symbol identification, shared by the Vercel function and the local server.
import Anthropic from "@anthropic-ai/sdk";

export const MODEL = "claude-opus-5-5";

let client = null;
let clientError = null;
try {
  client = new Anthropic();
} catch (err) {
  clientError = err.message;
}

export function claudeAvailable() {
  return Boolean(client);
}

const IDENTIFY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["subject", "groups"],
  properties: {
    subject: { type: "string", description: "What the chart depicts, in a few words." },
    groups: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "symbol", "description", "same_as", "is_blank", "color", "color_name", "dmc"],
        properties: {
          id: { type: "integer" },
          symbol: { type: "string", description: "A single character for the printed symbol." },
          description: { type: "string" },
          same_as: { type: "integer", description: "Id of an earlier group with the same symbol, or -1." },
          is_blank: { type: "boolean" },
          color: { type: "string", description: "Suggested thread color as #rrggbb." },
          color_name: { type: "string" },
          dmc: { type: "string", description: "Likely DMC floss number, or empty string." },
        },
      },
    },
  },
};

function dataUrlToImageBlock(dataUrl) {
  const m = /^data:(image\/(?:png|jpeg|webp|gif));base64,(.+)$/.exec(dataUrl || "");
  if (!m) throw Object.assign(new Error("Expected a base64 image data URL"), { status: 400 });
  return { type: "image", source: { type: "base64", media_type: m[1], data: m[2] } };
}

export async function identify({ sheet, overview, groups, symbolOptions, hint }) {
  const content = [
    dataUrlToImageBlock(sheet),
    ...(overview ? [dataUrlToImageBlock(overview)] : []),
    {
      type: "text",
      text: [
        "Image 1 is a contact sheet made from a photographed, hand-charted cross-stitch pattern.",
        "Each row is one group of chart cells that my software clustered together. The row is labelled #id on the left",
        "and shows up to 8 sample cells cropped from the photo (grid lines may show at the tile edges).",
        overview ? "Image 2 is the whole chart, straightened, for context." : "",
        "",
        `Group ids and cell counts: ${groups.slice(0, 64).map((g) => `#${Number(g.id)} (${Number(g.count)} cells)`).join(", ")}.`,
        "",
        "For every group:",
        "1. Identify the printed chart symbol. Prefer the closest character from this list:",
        `   ${(Array.isArray(symbolOptions) ? symbolOptions : []).slice(0, 120).join(" ")}`,
        "   If none fits, use any single Unicode character that looks like it.",
        "2. If this group shows the same symbol as an earlier group (lower id), set same_as to that group's id; otherwise -1.",
        "3. Set is_blank to true if the cells are really empty squares, grid lines, hand-drawn backstitch/pen lines,",
        "   or stray marks rather than a stitch symbol.",
        hint ? `The stitcher describes the design as: "${String(hint).slice(0, 300)}".` : "",
        "4. Suggest a thread color: work out what the design depicts and which part each symbol fills,",
        "   then give a #rrggbb color, a short friendly color name, and a likely DMC floss number (empty string if unsure).",
        "Return one entry per group id.",
      ].join("\n"),
    },
  ];

  if (!client) throw Object.assign(new Error("No Anthropic credentials. Set ANTHROPIC_API_KEY."), { status: 503 });
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system:
      "You help a stitcher digitize cross-stitch charts photographed from pattern books. Be precise about symbol shapes.",
    output_config: {
      effort: "medium",
      format: { type: "json_schema", schema: IDENTIFY_SCHEMA },
    },
    messages: [{ role: "user", content }],
  });

  if (response.stop_reason === "refusal") {
    throw new Error("Claude declined this request.");
  }
  if (response.stop_reason === "max_tokens") {
    throw new Error("Claude's answer was cut off; try fewer symbol groups.");
  }
  const text = response.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  return JSON.parse(text);
}


/** Turn SDK errors into a friendly message and HTTP status. */
export function describeError(err) {
  if (err.status && !(err instanceof Anthropic.APIError)) return [err.status, err.message];
  if (err instanceof Anthropic.AuthenticationError) return [401, "The Anthropic API key was rejected."];
  if (err instanceof Anthropic.RateLimitError) return [429, "Rate limited by the Anthropic API. Try again in a moment."];
  if (err instanceof Anthropic.APIConnectionError) return [502, "Could not reach the Anthropic API."];
  if (err instanceof Anthropic.APIError) return [502, err.message];
  if (err instanceof SyntaxError) return [400, "Bad request body."];
  return [500, err.message || "Something went wrong"];
}

export { clientError };
