import { createTtsApi } from "@/lib/tts/api";
import { getTtsService } from "@/lib/tts/service";

export async function GET() {
  return createTtsApi(getTtsService()).getGenerations();
}

export async function POST(request: Request) {
  return createTtsApi(getTtsService()).postGeneration(request);
}
