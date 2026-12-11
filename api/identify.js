// POST /api/identify — asks Claude to name the chart symbols in each cluster.
import { identify, describeError } from "../lib/claude.mjs";

export const maxDuration = 120;

export async function POST(request) {
  try {
    const result = await identify(await request.json());
    return Response.json(result);
  } catch (err) {
    const [status, message] = describeError(err);
    console.error("[identify]", message);
    return Response.json({ error: message }, { status });
  }
}
