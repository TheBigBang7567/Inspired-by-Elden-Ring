import test from "node:test";
import assert from "node:assert/strict";
import { GameSettingsStore, sanitizeSettings } from "../src/game/ui/GameSettings";

class MemoryStorage {
  private readonly values = new Map<string, string>();
  getItem(key: string): string | null { return this.values.get(key) ?? null; }
  setItem(key: string, value: string): void { this.values.set(key, value); }
  removeItem(key: string): void { this.values.delete(key); }
}

test("settings clamp unsafe values and persist across store instances", () => {
  const storage = new MemoryStorage() as unknown as Storage;
  const store = new GameSettingsStore(storage);
  const next = store.update({ graphicsQuality: "high", renderScale: 9, cameraSensitivity: 0.2, masterVolume: 0.4, highContrast: true });
  assert.equal(next.graphicsQuality, "high");
  assert.equal(next.renderScale, 1.35);
  assert.equal(next.cameraSensitivity, 0.35);
  assert.equal(next.masterVolume, 0.4);
  assert.equal(next.highContrast, true);
  const restored = new GameSettingsStore(storage);
  assert.deepEqual(restored.current, next);
});

test("settings sanitizer falls back safely for invalid preferences", () => {
  const result = sanitizeSettings({ graphicsQuality: "ultra" as "balanced", masterVolume: Number.NaN, renderScale: -5, hudVisible: false });
  assert.equal(result.graphicsQuality, "balanced");
  assert.equal(result.masterVolume, 0.72);
  assert.equal(result.renderScale, 0.65);
  assert.equal(result.hudVisible, false);
});
