import test from "node:test";
import assert from "node:assert/strict";
import { canEquipSkill, canUnlockSkill, unlockSkill } from "../src/game/progression/LanternSkillPaths";
import { PlayerStats } from "../src/game/progression/PlayerStats";

test("Lantern Skill Points enforce cost and path prerequisites and affect weapon damage", () => {
  const stats = new PlayerStats();
  const baseAttack = stats.attackPower;
  const ember = { id: "ember-edge", kind: "passive", cost: 1, requires: [], tier: 1, icon: "", name: "", summary: "", effect: "" } as const;
  const breaker = { ...ember, id: "breaker-song", requires: ["ember-edge"] } as const;
  assert.equal(canUnlockSkill(stats, ember), false);
  stats.addLanternSkillPoints(3);
  assert.equal(canUnlockSkill(stats, breaker), false);
  assert.equal(unlockSkill(stats, "ember-edge"), true);
  assert.ok(stats.attackPower > baseAttack);
  assert.equal(unlockSkill(stats, "breaker-song"), true);
  assert.equal(stats.poiseDamageMultiplier, 1.35);
  assert.equal(stats.lanternSkillPoints, 1);
  assert.equal(unlockSkill(stats, "ember-edge"), false);
});

test("active Lantern abilities must be unlocked before they can be attuned", () => {
  const stats = new PlayerStats();
  stats.addLanternSkillPoints(3);
  assert.equal(canEquipSkill(stats, "cinder-lance"), false);
  assert.equal(stats.equipAbility("cinder-lance"), false);
  assert.equal(unlockSkill(stats, "ember-edge"), true);
  assert.equal(unlockSkill(stats, "cinder-lance"), true);
  assert.equal(canEquipSkill(stats, "cinder-lance"), true);
  assert.equal(stats.equipAbility("cinder-lance"), true);
  const restored = new PlayerStats();
  restored.load(stats.toJSON());
  assert.equal(restored.equippedAbilityId, "cinder-lance");
  assert.deepEqual(restored.unlockedSkills, ["ember-edge", "cinder-lance"]);
});

test("Defense and Utility path passives alter guarding, mitigation, pulse cost, and discovery reach", () => {
  const stats = new PlayerStats();
  stats.addLanternSkillPoints(4);
  assert.equal(unlockSkill(stats, "steadfast-braid"), true);
  assert.equal(unlockSkill(stats, "iron-petals"), true);
  assert.equal(unlockSkill(stats, "far-sight"), true);
  assert.equal(unlockSkill(stats, "mothlight"), true);
  assert.equal(stats.guardCostMultiplier, 0.75);
  assert.equal(stats.damageReduction, 0.1);
  assert.equal(stats.discoveryRangeMultiplier, 1.3);
  assert.equal(stats.lanternPulseCostMultiplier, 0.75);
  assert.equal(stats.lanternDrainMultiplier, 0.8);
  stats.activateProtectiveWard(7);
  assert.ok(Math.abs(stats.damageReduction - 0.45) < 1e-9);
  stats.update(7);
  assert.equal(stats.damageReduction, 0.1);
});
