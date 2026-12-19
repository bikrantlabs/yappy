import { ArrowCounterClockwise, CaretDown, SlidersHorizontal } from "@phosphor-icons/react";
import { NOISE_CLAMP_LIMITS, TEMPERATURE_LIMITS } from "@/lib/tts/settings";

interface AdvancedControlsProps {
  temperature: string;
  noiseClamp: string;
  onTemperatureChange: (value: string) => void;
  onNoiseClampChange: (value: string) => void;
}

function isDefaultValue(value: string, defaultValue: number) {
  return value.trim() !== "" && Number(value) === defaultValue;
}

const RESET_BUTTON_CLASS =
  "flex items-center gap-1 rounded-[9px] px-1.5 py-0.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted-foreground";

const INPUT_CLASS =
  "h-10 w-full rounded-[12px] border-2 border-border bg-background px-3 font-mono text-[14px] text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus-visible:ring-2 focus-visible:ring-primary/15";

export function AdvancedControls({
  temperature,
  noiseClamp,
  onTemperatureChange,
  onNoiseClampChange,
}: AdvancedControlsProps) {
  return (
    <details className="group mt-4 rounded-[20px] border-2 border-border bg-card px-4 py-3.5 shadow-[0_5px_0_0_var(--sticker-shadow)] sm:px-5">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-[14px] font-bold text-foreground select-none [&::-webkit-details-marker]:hidden">
        <SlidersHorizontal size={16} weight="bold" className="text-primary" aria-hidden="true" />
        Advanced controls
        <CaretDown size={15} weight="bold" className="ml-auto text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="mt-3.5 grid gap-4 border-t-2 border-dashed border-border pt-3.5 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="temperature-input" className="text-[13px] font-semibold text-foreground">Temperature</label>
            <button
              type="button"
              onClick={() => onTemperatureChange(String(TEMPERATURE_LIMITS.default))}
              disabled={isDefaultValue(temperature, TEMPERATURE_LIMITS.default)}
              className={RESET_BUTTON_CLASS}
              aria-label={`Reset temperature to ${TEMPERATURE_LIMITS.default}`}
            >
              <ArrowCounterClockwise size={12} weight="bold" aria-hidden="true" />
              Reset
            </button>
          </div>
          <input
            id="temperature-input"
            type="number"
            inputMode="decimal"
            min={TEMPERATURE_LIMITS.min}
            max={TEMPERATURE_LIMITS.max}
            step={TEMPERATURE_LIMITS.step}
            required
            value={temperature}
            onChange={(event) => onTemperatureChange(event.currentTarget.value)}
            className={INPUT_CLASS}
          />
          <span className="text-[12px] font-normal leading-4 text-muted-foreground">
            Lower is steadier, higher is more expressive ({TEMPERATURE_LIMITS.min}–{TEMPERATURE_LIMITS.max}).
          </span>
        </div>
        <div className="grid gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="noise-clamp-input" className="text-[13px] font-semibold text-foreground">Noise clamp</label>
            <button
              type="button"
              onClick={() => onNoiseClampChange(String(NOISE_CLAMP_LIMITS.default))}
              disabled={isDefaultValue(noiseClamp, NOISE_CLAMP_LIMITS.default)}
              className={RESET_BUTTON_CLASS}
              aria-label={`Reset noise clamp to ${NOISE_CLAMP_LIMITS.default}`}
            >
              <ArrowCounterClockwise size={12} weight="bold" aria-hidden="true" />
              Reset
            </button>
          </div>
          <input
            id="noise-clamp-input"
            type="number"
            inputMode="decimal"
            min={NOISE_CLAMP_LIMITS.min}
            max={NOISE_CLAMP_LIMITS.max}
            step={NOISE_CLAMP_LIMITS.step}
            required
            value={noiseClamp}
            onChange={(event) => onNoiseClampChange(event.currentTarget.value)}
            className={INPUT_CLASS}
          />
          <span className="text-[12px] font-normal leading-4 text-muted-foreground">
            Limits generation noise ({NOISE_CLAMP_LIMITS.min}–{NOISE_CLAMP_LIMITS.max}).
          </span>
        </div>
      </div>
    </details>
  );
}
