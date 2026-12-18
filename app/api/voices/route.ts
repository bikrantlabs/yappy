import { createTtsApi } from "@/lib/tts/api";
import { getTtsService } from "@/lib/tts/service";

export async function GET() {
  return createTtsApi(getTtsService()).getVoices();
}

export async function POST(request: Request) {
  return createTtsApi(getTtsService()).postVoice(request);
}
