export type GraphicsQuality = "low" | "balanced" | "high";

export interface GameSettings {
  graphicsQuality: GraphicsQuality;
  renderScale: number;
  masterVolume: number;
  ambienceVolume: number;
  effectsVolume: number;
  cameraSensitivity: number;
  hudVisible: boolean;
  subtitles: boolean;
  reducedMotion: boolean;
  highContrast: boolean;
}

const SETTINGS_KEY = "lantern-vale.settings.v1";

export const DEFAULT_GAME_SETTINGS: Readonly<GameSettings> = {
  graphicsQuality: "balanced",
  renderScale: 1,
  masterVolume: 0.72,
  ambienceVolume: 0.22,
  effectsVolume: 0.62,
  cameraSensitivity: 1,
  hudVisible: true,
  subtitles: true,
  reducedMotion: false,
  highContrast: false,
};

export class GameSettingsStore {
  private value: GameSettings;

  constructor(private readonly storage: Storage | null = browserStorage()) {
    this.value = this.read();
  }

  get current(): Readonly<GameSettings> {
    return this.value;
  }

  update(patch: Partial<GameSettings>): GameSettings {
    this.value = sanitizeSettings({ ...this.value, ...patch });
    try {
      this.storage?.setItem(SETTINGS_KEY, JSON.stringify(this.value));
    } catch (error) {
      console.warn("Lantern Vale settings could not be stored.", error);
    }
    return this.value;
  }

  private read(): GameSettings {
    try {
      const raw = this.storage?.getItem(SETTINGS_KEY);
      if (!raw) return { ...DEFAULT_GAME_SETTINGS };
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== "object" || parsed === null) return { ...DEFAULT_GAME_SETTINGS };
      return sanitizeSettings({ ...DEFAULT_GAME_SETTINGS, ...(parsed as Partial<GameSettings>) });
    } catch {
      return { ...DEFAULT_GAME_SETTINGS };
    }
  }
}

export function sanitizeSettings(value: Partial<GameSettings>): GameSettings {
  const quality = value.graphicsQuality === "low" || value.graphicsQuality === "high" ? value.graphicsQuality : "balanced";
  return {
    graphicsQuality: quality,
    renderScale: clampNumber(value.renderScale, 0.65, 1.35, 1),
    masterVolume: clampNumber(value.masterVolume, 0, 1, DEFAULT_GAME_SETTINGS.masterVolume),
    ambienceVolume: clampNumber(value.ambienceVolume, 0, 1, DEFAULT_GAME_SETTINGS.ambienceVolume),
    effectsVolume: clampNumber(value.effectsVolume, 0, 1, DEFAULT_GAME_SETTINGS.effectsVolume),
    cameraSensitivity: clampNumber(value.cameraSensitivity, 0.35, 2.4, 1),
    hudVisible: value.hudVisible !== false,
    subtitles: value.subtitles !== false,
    reducedMotion: value.reducedMotion === true,
    highContrast: value.highContrast === true,
  };
}

function clampNumber(value: unknown, minimum: number, maximum: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(maximum, Math.max(minimum, value));
}

function browserStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
