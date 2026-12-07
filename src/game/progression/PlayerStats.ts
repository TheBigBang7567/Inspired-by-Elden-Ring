import { consumeResource, regenerateResource } from "../systems/CombatMath";
import { LANTERN_SKILLS } from "./LanternSkillPaths";

export type AttributeName = "vigor" | "endurance" | "attunement";
export type EquipmentSlot = "mainHand" | "offHand" | "quickItem";

export interface PlayerStatsSnapshot {
  level: number;
  vigor: number;
  endurance: number;
  attunement: number;
  strength: number;
  health: number;
  stamina: number;
  lantern: number;
  essence: number;
  shards: number;
  emberThreads: number;
  flasks: number;
  lanternSkillPoints: number;
  unlockedSkills: string[];
  equippedAbilityId: string | null;
  mainHandEquipped: boolean;
  offHandEquipped: boolean;
  quickItemEquipped: boolean;
}

export class PlayerStats {
  level = 1;
  vigor = 12;
  endurance = 10;
  attunement = 8;
  strength = 12;
  health = 120;
  stamina = 100;
  lantern = 68;
  essence = 0;
  shards = 0;
  emberThreads = 0;
  flasks = 3;
  lanternSkillPoints = 0;
  unlockedSkills: string[] = [];
  equippedAbilityId: string | null = null;
  mainHandEquipped = true;
  offHandEquipped = true;
  quickItemEquipped = true;
  private protectiveWardSeconds = 0;

  get maxHealth(): number {
    return 72 + this.vigor * 4;
  }

  get maxStamina(): number {
    return 50 + this.endurance * 5;
  }

  get maxLantern(): number {
    return 20 + this.attunement * 6;
  }

  get attackPower(): number {
    if (!this.mainHandEquipped) return 0;
    const base = 17 + Math.floor(this.strength * 0.42) + this.emberThreads * 2;
    return Math.round(base * (this.hasSkill("ember-edge") ? 1.12 : 1));
  }

  get poiseDamageMultiplier(): number {
    return this.hasSkill("breaker-song") ? 1.35 : 1;
  }

  get counterattackMultiplier(): number {
    return this.hasSkill("ash-reprisal") ? 1.4 : 1;
  }

  get guardCostMultiplier(): number {
    return this.hasSkill("steadfast-braid") ? 0.75 : 1;
  }

  get damageReduction(): number {
    return Math.min(0.6, (this.hasSkill("iron-petals") ? 0.1 : 0) + (this.protectiveWardSeconds > 0 ? 0.35 : 0));
  }

  get staminaRegenerationMultiplier(): number {
    return this.hasSkill("quiet-pulse") ? 1.18 : 1;
  }

  get discoveryRangeMultiplier(): number {
    return this.hasSkill("far-sight") ? 1.3 : 1;
  }

  get lanternPulseCostMultiplier(): number {
    return this.hasSkill("mothlight") ? 0.75 : 1;
  }

  get lanternDrainMultiplier(): number {
    return this.hasSkill("mothlight") ? 0.8 : 1;
  }

  get flaskHealingMultiplier(): number {
    return this.hasSkill("thread-keeper") ? 1.25 : 1;
  }

  get isProtectiveWardActive(): boolean {
    return this.protectiveWardSeconds > 0;
  }

  get nextLevelCost(): number {
    return 65 + this.level * 35;
  }

  get isAlive(): boolean {
    return this.health > 0;
  }

  hasSkill(skillId: string): boolean {
    return this.unlockedSkills.includes(skillId);
  }

  addLanternSkillPoints(amount: number): void {
    this.lanternSkillPoints = Math.min(999, this.lanternSkillPoints + Math.max(0, Math.floor(amount)));
  }

  unlockLanternSkill(skillId: string, cost: number): boolean {
    if (this.hasSkill(skillId) || this.lanternSkillPoints < cost || cost < 1) return false;
    this.lanternSkillPoints -= cost;
    this.unlockedSkills = [...this.unlockedSkills, skillId];
    return true;
  }

  equipAbility(skillId: string | null): boolean {
    if (skillId !== null && !this.hasSkill(skillId)) return false;
    this.equippedAbilityId = skillId;
    return true;
  }

  setEquipment(slot: EquipmentSlot, equipped: boolean): boolean {
    if (slot === "mainHand") this.mainHandEquipped = equipped;
    else if (slot === "offHand") this.offHandEquipped = equipped;
    else if (slot === "quickItem") this.quickItemEquipped = equipped;
    else return false;
    return true;
  }

  activateProtectiveWard(durationSeconds: number): void {
    this.protectiveWardSeconds = Math.max(this.protectiveWardSeconds, Math.max(0, durationSeconds));
  }

  update(deltaSeconds: number): void {
    this.protectiveWardSeconds = Math.max(0, this.protectiveWardSeconds - Math.max(0, deltaSeconds));
  }

  takeDamage(amount: number): number {
    const before = this.health;
    this.health = Math.max(0, this.health - Math.max(0, amount));
    return before - this.health;
  }

  restoreHealth(amount: number): number {
    const before = this.health;
    this.health = Math.min(this.maxHealth, this.health + Math.max(0, amount));
    return this.health - before;
  }

  spendStamina(amount: number): boolean {
    const next = consumeResource(this.stamina, amount);
    if (next === null) return false;
    this.stamina = next;
    return true;
  }

  restoreStamina(rate: number, deltaSeconds: number): void {
    this.stamina = regenerateResource(this.stamina, this.maxStamina, rate * this.staminaRegenerationMultiplier, deltaSeconds);
  }

  spendLantern(amount: number): boolean {
    const next = consumeResource(this.lantern, amount);
    if (next === null) return false;
    this.lantern = next;
    return true;
  }

  restoreLantern(amount: number): void {
    this.lantern = Math.min(this.maxLantern, this.lantern + Math.max(0, amount));
  }

  addEssence(amount: number): void {
    this.essence += Math.max(0, Math.floor(amount));
  }

  upgrade(attribute: AttributeName): boolean {
    const cost = this.nextLevelCost;
    if (this.essence < cost) return false;
    this.essence -= cost;
    this.level += 1;
    this[attribute] += 1;
    if (attribute === "vigor") this.health = Math.min(this.maxHealth, this.health + 4);
    if (attribute === "endurance") this.stamina = Math.min(this.maxStamina, this.stamina + 5);
    if (attribute === "attunement") this.lantern = Math.min(this.maxLantern, this.lantern + 6);
    return true;
  }

  useFlask(): boolean {
    if (!this.quickItemEquipped || this.flasks <= 0 || this.health >= this.maxHealth) return false;
    this.flasks -= 1;
    this.restoreHealth((56 + this.vigor) * this.flaskHealingMultiplier);
    return true;
  }

  rest(): void {
    this.health = this.maxHealth;
    this.stamina = this.maxStamina;
    this.lantern = this.maxLantern;
    this.flasks = Math.max(this.flasks, 3);
    this.protectiveWardSeconds = 0;
  }

  toJSON(): PlayerStatsSnapshot {
    return {
      level: this.level,
      vigor: this.vigor,
      endurance: this.endurance,
      attunement: this.attunement,
      strength: this.strength,
      health: this.health,
      stamina: this.stamina,
      lantern: this.lantern,
      essence: this.essence,
      shards: this.shards,
      emberThreads: this.emberThreads,
      flasks: this.flasks,
      lanternSkillPoints: this.lanternSkillPoints,
      unlockedSkills: [...this.unlockedSkills],
      equippedAbilityId: this.equippedAbilityId,
      mainHandEquipped: this.mainHandEquipped,
      offHandEquipped: this.offHandEquipped,
      quickItemEquipped: this.quickItemEquipped,
    };
  }

  load(value: Partial<PlayerStatsSnapshot>): void {
    this.level = boundedInt(value.level, 1, 999, 1);
    this.vigor = boundedInt(value.vigor, 1, 99, 12);
    this.endurance = boundedInt(value.endurance, 1, 99, 10);
    this.attunement = boundedInt(value.attunement, 1, 99, 8);
    this.strength = boundedInt(value.strength, 1, 99, 12);
    this.health = boundedFloat(value.health, 0, this.maxHealth, this.maxHealth);
    this.stamina = boundedFloat(value.stamina, 0, this.maxStamina, this.maxStamina);
    this.lantern = boundedFloat(value.lantern, 0, this.maxLantern, this.maxLantern);
    this.essence = boundedInt(value.essence, 0, 1_000_000, 0);
    this.shards = boundedInt(value.shards, 0, 999, 0);
    this.emberThreads = boundedInt(value.emberThreads, 0, 999, 0);
    this.flasks = boundedInt(value.flasks, 0, 99, 3);
    this.lanternSkillPoints = boundedInt(value.lanternSkillPoints, 0, 999, 0);
    const requested = Array.isArray(value.unlockedSkills) ? value.unlockedSkills : [];
    const unlocked = new Set<string>();
    for (const skillId of requested) {
      if (typeof skillId !== "string" || skillId.length > 64) continue;
      const skill = LANTERN_SKILLS.find((entry) => entry.id === skillId);
      if (skill && skill.requires.every((requiredId) => unlocked.has(requiredId))) unlocked.add(skillId);
    }
    this.unlockedSkills = [...unlocked];
    this.equippedAbilityId = typeof value.equippedAbilityId === "string" && this.unlockedSkills.includes(value.equippedAbilityId)
      ? value.equippedAbilityId
      : null;
    this.mainHandEquipped = value.mainHandEquipped !== false;
    this.offHandEquipped = value.offHandEquipped !== false;
    this.quickItemEquipped = value.quickItemEquipped !== false;
  }
}

function boundedInt(value: unknown, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.floor(value as number))) : fallback;
}

function boundedFloat(value: unknown, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value as number)) : fallback;
}
