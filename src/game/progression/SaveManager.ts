import type { PlayerStatsSnapshot } from "./PlayerStats";

export interface GameSaveData {
  version: 1;
  stats: PlayerStatsSnapshot;
  discoveredLocations: string[];
  foundDiscoveries: string[];
  defeatedEnemies: string[];
  bossDefeated: boolean;
  checkpointId: string;
  shortcutOpened: boolean;
  discoveredCreatures?: string[];
  knownCreatureWeaknesses?: string[];
  lanternRevealedCreatures?: string[];
  updatedAt: number;
}

const SAVE_KEY = "lantern-vale.save.v1";

export class SaveManager {
  private storage: Storage | null;

  constructor(storage: Storage | null = getBrowserStorage()) {
    this.storage = storage;
  }

  load(): GameSaveData | null {
    if (!this.storage) return null;
    try {
      const raw = this.storage.getItem(SAVE_KEY);
      if (!raw) return null;
      const parsed: unknown = JSON.parse(raw);
      if (!isGameSaveData(parsed)) return null;
      return parsed;
    } catch (error) {
      console.warn("Lantern Vale save could not be read; starting with a clean ledger.", error);
      return null;
    }
  }

  save(data: Omit<GameSaveData, "version" | "updatedAt">): boolean {
    if (!this.storage) return false;
    const payload: GameSaveData = {
      ...data,
      version: 1,
      updatedAt: Date.now(),
    };
    try {
      this.storage.setItem(SAVE_KEY, JSON.stringify(payload));
      return true;
    } catch (error) {
      console.warn("Lantern Vale save could not be written.", error);
      return false;
    }
  }

  clear(): void {
    try {
      this.storage?.removeItem(SAVE_KEY);
    } catch (error) {
      console.warn("Lantern Vale save could not be cleared.", error);
    }
  }
}

function getBrowserStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function isGameSaveData(value: unknown): value is GameSaveData {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Partial<GameSaveData>;
  return record.version === 1
    && typeof record.stats === "object"
    && record.stats !== null
    && Array.isArray(record.discoveredLocations)
    && Array.isArray(record.foundDiscoveries)
    && Array.isArray(record.defeatedEnemies)
    && typeof record.bossDefeated === "boolean"
    && typeof record.checkpointId === "string"
    && typeof record.shortcutOpened === "boolean"
    && (record.discoveredCreatures === undefined || Array.isArray(record.discoveredCreatures))
    && (record.knownCreatureWeaknesses === undefined || Array.isArray(record.knownCreatureWeaknesses))
    && (record.lanternRevealedCreatures === undefined || Array.isArray(record.lanternRevealedCreatures));
}
