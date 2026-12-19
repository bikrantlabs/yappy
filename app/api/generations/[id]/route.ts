import { createTtsApi } from "@/lib/tts/api";
import { getTtsService } from "@/lib/tts/service";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return createTtsApi(getTtsService()).deleteGeneration(id);
}
