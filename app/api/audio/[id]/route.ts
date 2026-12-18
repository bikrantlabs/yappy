import { createTtsApi } from "@/lib/tts/api";
import { getTtsService } from "@/lib/tts/service";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return createTtsApi(getTtsService()).getAudio(id, request.headers.get("range"));
}
