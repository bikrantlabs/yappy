export const TEMPERATURE_LIMITS = {
  min: 0,
  max: 2,
  step: 0.05,
  default: 0.3,
} as const;

export const NOISE_CLAMP_LIMITS = {
  min: 0,
  max: 2,
  step: 0.05,
  default: 1,
} as const;

export interface GenerationSettings {
  temperature: number;
  noiseClamp: number;
}

export const DEFAULT_GENERATION_SETTINGS: GenerationSettings = {
  temperature: TEMPERATURE_LIMITS.default,
  noiseClamp: NOISE_CLAMP_LIMITS.default,
};
