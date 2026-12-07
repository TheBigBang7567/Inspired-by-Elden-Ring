import { consumeResource, regenerateResource } from "../systems/CombatMath";

export type AttributeName = "vigor" | "endurance" | "attunement";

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
    return 17 + Math.floor(this.strength * 0.42) + this.emberThreads * 2;
  }

  get nextLevelCost(): number {
    return 65 + this.level * 35;
  }

  get isAlive(): boolean {
    return this.health > 0;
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
    this.stamina = regenerateResource(this.stamina, this.maxStamina, rate, deltaSeconds);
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
    if (this.flasks <= 0 || this.health >= this.maxHealth) return false;
    this.flasks -= 1;
    this.restoreHealth(56 + this.vigor);
    return true;
  }

  rest(): void {
    this.health = this.maxHealth;
    this.stamina = this.maxStamina;
    this.lantern = this.maxLantern;
    this.flasks = Math.max(this.flasks, 3);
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
  }
}

function boundedInt(value: unknown, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.floor(value as number))) : fallback;
}

function boundedFloat(value: unknown, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value as number)) : fallback;
}
