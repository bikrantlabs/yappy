export interface VoiceRecord {
  id: string;
  name: string;
  sourcePath: string;
  tensorPath: string;
  createdAt: number;
}

export interface GenerationRecord {
  id: string;
  text: string;
  voiceId: string;
  voiceName: string;
  outputPath: string;
  createdAt: number;
}
