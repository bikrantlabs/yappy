export interface Voice {
  id: string;
  name: string;
  createdAt: number;
}

export type PresetVoice = Pick<Voice, "id" | "name">;

export interface Generation {
  id: string;
  text: string;
  voiceId: string;
  voiceName: string;
  createdAt: number;
  audioUrl: string;
  audioPath?: string;
}
