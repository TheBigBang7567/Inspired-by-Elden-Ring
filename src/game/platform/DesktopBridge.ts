import type { DisplayMode, DisplayResolution } from "../ui/GameSettings";

export interface LanternValeDesktopBridge {
  readonly isDesktop: true;
  readonly exclusiveFullscreenAvailable: false;
  quit(): void;
  setDisplayMode(mode: DisplayMode): Promise<void>;
  setDisplayResolution(resolution: DisplayResolution): Promise<void>;
}

export const getDesktopBridge = (): LanternValeDesktopBridge | null =>
  typeof window === "undefined" ? null : window.lanternValeDesktop ?? null;

declare global {
  interface Window {
    lanternValeDesktop?: LanternValeDesktopBridge;
  }
}

export {};
