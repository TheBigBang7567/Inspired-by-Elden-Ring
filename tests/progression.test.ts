import test from "node:test";
import assert from "node:assert/strict";
import { PlayerStats } from "../src/game/progression/PlayerStats";
import { SaveManager } from "../src/game/progression/SaveManager";

class MemoryStorage {
  private readonly values = new Map<string, string>();

  get length(): number {
    return this.values.size;
  }

  clear(): void {
    this.values.clear();
  }

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.values.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }

  setItem(key: string, value: string): void {
    this.values.set(key, String(value));
  }
}

test("attribute upgrades spend essence and raise the matching derived resources", () => {
  const stats = new PlayerStats();
  stats.addEssence(stats.nextLevelCost);
  assert.equal(stats.upgrade("vigor"), true);
  assert.equal(stats.level, 2);
  assert.equal(stats.vigor, 13);
  assert.equal(stats.maxHealth, 124);
  assert.equal(stats.health, 124);
  assert.equal(stats.essence, 0);
  assert.equal(stats.upgrade("endurance"), false);
});

test("player stats clamp unsafe persisted values to valid attribute and resource ranges", () => {
  const stats = new PlayerStats();
  stats.load({ vigor: 500, endurance: -4, health: 900, stamina: -20, lantern: 900, essence: 7.8 });
  assert.equal(stats.vigor, 99);
  assert.equal(stats.endurance, 1);
  assert.equal(stats.health, stats.maxHealth);
  assert.equal(stats.stamina, 0);
  assert.equal(stats.lantern, stats.maxLantern);
  assert.equal(stats.essence, 7);
});

test("save manager round-trips a versioned progress snapshot and clears it", () => {
  const storage = new MemoryStorage() as unknown as Storage;
  const saves = new SaveManager(storage);
  const stats = new PlayerStats();
  stats.addEssence(140);
  stats.addLanternSkillPoints(2);
  stats.unlockLanternSkill("ember-edge", 1);
  const saved = saves.save({
    stats: stats.toJSON(),
    discoveredLocations: ["ashen-gate", "wicker-crossing"],
    foundDiscoveries: ["mothglass-cache"],
    defeatedEnemies: ["wolf-wicker-01"],
    bossDefeated: false,
    checkpointId: "ashen-gate",
    shortcutOpened: false,
    discoveredCreatures: ["vale-wolf"],
    knownCreatureWeaknesses: ["vale-wolf"],
    lanternRevealedCreatures: [],
  });
  assert.equal(saved, true);
  const restored = saves.load();
  assert.equal(restored?.version, 1);
  assert.equal(restored?.stats.essence, 140);
  assert.equal(restored?.stats.lanternSkillPoints, 1);
  assert.deepEqual(restored?.stats.unlockedSkills, ["ember-edge"]);
  assert.deepEqual(restored?.foundDiscoveries, ["mothglass-cache"]);
  assert.deepEqual(restored?.discoveredCreatures, ["vale-wolf"]);
  assert.deepEqual(restored?.knownCreatureWeaknesses, ["vale-wolf"]);
  assert.deepEqual(restored?.lanternRevealedCreatures, []);
  saves.clear();
  assert.equal(saves.load(), null);
});

test("equipment state persists and gates weapon attacks and quick-item use", () => {
  const stats = new PlayerStats();
  const equippedAttackPower = stats.attackPower;
  stats.health = Math.max(1, stats.health - 40);
  assert.equal(stats.useFlask(), true);

  stats.setEquipment("mainHand", false);
  stats.setEquipment("offHand", false);
  stats.setEquipment("quickItem", false);
  assert.equal(stats.attackPower, 0);
  assert.equal(stats.useFlask(), false);

  const restored = new PlayerStats();
  restored.load(stats.toJSON());
  assert.equal(restored.mainHandEquipped, false);
  assert.equal(restored.offHandEquipped, false);
  assert.equal(restored.quickItemEquipped, false);
  assert.equal(restored.attackPower, 0);
  assert.equal(restored.useFlask(), false);

  const legacySave = new PlayerStats();
  legacySave.load({ health: 30, flasks: 2 });
  assert.equal(legacySave.mainHandEquipped, true);
  assert.equal(legacySave.offHandEquipped, true);
  assert.equal(legacySave.quickItemEquipped, true);
  assert.equal(legacySave.attackPower, equippedAttackPower, "legacy saves retain the default equipped weapon");
});
