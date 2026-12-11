// GET /api/status — tells the app whether Claude features are available.
import { claudeAvailable, MODEL } from "../lib/claude.mjs";

export function GET() {
  return Response.json({ claude: claudeAvailable(), model: MODEL });
}
