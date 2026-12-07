import test from "node:test";
import assert from "node:assert/strict";
import {
  canAffordAction,
  consumeResource,
  distanceToSegment2D,
  isInsideAttackVolume,
  regenerateResource,
  resolveAttackDamage,
  resolveIncomingDamage,
} from "../src/game/systems/CombatMath";

const facingNorth = { x: 0, z: 1 };
const shortSword = { reach: 2.1, radius: 0.38, forwardDot: 0.05, verticalTolerance: 1.25 };

test("stamina costs are bounded and cannot dip below zero", () => {
  assert.equal(canAffordAction(20, 20), true);
  assert.equal(canAffordAction(19.99, 20), false);
  assert.equal(consumeResource(20, 18), 2);
  assert.equal(consumeResource(20, 21), null);
  assert.equal(consumeResource(20, -5), 20);
});

test("front-arc hit detection accepts reachable targets and rejects targets behind the player", () => {
  assert.equal(isInsideAttackVolume({ x: 0, z: 0 }, facingNorth, { x: 0.2, z: 1.7 }, shortSword), true);
  assert.equal(isInsideAttackVolume({ x: 0, z: 0 }, facingNorth, { x: 0, z: -1.1 }, shortSword), false);
  assert.equal(isInsideAttackVolume({ x: 0, z: 0 }, facingNorth, { x: 0, z: 3.4 }, shortSword), false);
});

test("attack volumes do not hit through large vertical separation", () => {
  assert.equal(isInsideAttackVolume({ x: 0, z: 0, y: 1 }, facingNorth, { x: 0, z: 1.5, y: 4 }, shortSword), false);
});

test("swept weapon checks measure the nearest point on the swing segment", () => {
  assert.ok(distanceToSegment2D({ x: 0, z: 1 }, { x: -1, z: 0 }, { x: 1, z: 0 }) === 1);
  assert.ok(distanceToSegment2D({ x: 3, z: 0 }, { x: -1, z: 0 }, { x: 1, z: 0 }) === 2);
});

test("a timed parry negates damage without spending guard stamina", () => {
  assert.deepEqual(resolveIncomingDamage({ rawDamage: 28, guarding: true, guardStamina: 40, guardCost: 10, parryWindow: true }), {
    damage: 0,
    remainingGuardStamina: 40,
    blocked: true,
    parried: true,
    guardBroken: false,
  });
});

test("guarding reduces damage and consumes stamina", () => {
  const result = resolveIncomingDamage({ rawDamage: 30, guarding: true, guardStamina: 16, guardCost: 10, parryWindow: false });
  assert.equal(result.damage, 5.3999999999999995);
  assert.equal(result.remainingGuardStamina, 6);
  assert.equal(result.blocked, true);
  assert.equal(result.guardBroken, false);
});

test("empty guard stamina breaks guard and leaves a readable punish window", () => {
  const result = resolveIncomingDamage({ rawDamage: 20, guarding: true, guardStamina: 2, guardCost: 8, parryWindow: false });
  assert.equal(result.damage, 22);
  assert.equal(result.remainingGuardStamina, 0);
  assert.equal(result.guardBroken, true);
});

test("weapon scaling and resource regeneration are deterministic", () => {
  assert.equal(resolveAttackDamage(20, 4, 0.02, 1.55), 33);
  assert.equal(regenerateResource(45, 100, 18, 2), 81);
  assert.equal(regenerateResource(95, 100, 18, 1), 100);
});
