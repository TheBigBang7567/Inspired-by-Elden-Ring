import type { PlayerStats } from "./PlayerStats";

export type LanternPathId = "offense" | "defense" | "utility";
export type LanternSkillKind = "passive" | "active";

export interface LanternSkill {
  readonly id: string;
  readonly name: string;
  readonly kind: LanternSkillKind;
  readonly cost: number;
  readonly requires: readonly string[];
  readonly tier: 1 | 2 | 3 | 4;
  readonly icon: string;
  readonly summary: string;
  readonly effect: string;
}

export interface LanternSkillPath {
  readonly id: LanternPathId;
  readonly title: string;
  readonly epithet: string;
  readonly role: string;
  readonly symbol: string;
  readonly accent: "ember" | "bronze" | "teal";
  readonly description: string;
  readonly skills: readonly LanternSkill[];
}

export const LANTERN_SKILL_PATHS: readonly LanternSkillPath[] = [
  {
    id: "offense",
    title: "OFFENSE",
    epithet: "The Flame of Ruin",
    role: "Aggression · stagger · reprisal",
    symbol: "ᛉ",
    accent: "ember",
    description: "Turn the lantern's hunger outward. Strike harder, break a foe's poise, and answer a parry with a burning counter.",
    skills: [
      { id: "ember-edge", name: "Ember Edge", kind: "passive", cost: 1, requires: [], tier: 1, icon: "╱", summary: "Weapon attacks deal 12% more damage.", effect: "+12% melee damage, including charged attacks and weapon skills." },
      { id: "breaker-song", name: "Breaker Song", kind: "passive", cost: 1, requires: ["ember-edge"], tier: 2, icon: "⌁", summary: "Heavy blows tear through enemy poise.", effect: "+35% poise damage against Vale Wolves and Minokawa." },
      { id: "cinder-lance", name: "Cinder Lance", kind: "active", cost: 2, requires: ["ember-edge"], tier: 2, icon: "✦", summary: "Spend lantern charge to scorch nearby foes.", effect: "Press V to deal a close-range burst of weapon damage. Costs 14 lantern charge; 12-second cooldown." },
      { id: "ash-reprisal", name: "Ash Reprisal", kind: "passive", cost: 2, requires: ["breaker-song", "cinder-lance"], tier: 4, icon: "⟡", summary: "Parried attacks invite a fiercer answer.", effect: "+40% damage to parry counters against wolves and Minokawa." },
    ],
  },
  {
    id: "defense",
    title: "DEFENSE",
    epithet: "The Flame of Resolve",
    role: "Endurance · guard · recovery",
    symbol: "⬡",
    accent: "bronze",
    description: "Keep the wick alive through the blow. Hold a steadier guard, endure punishment, and kindle a brief protective ward.",
    skills: [
      { id: "steadfast-braid", name: "Steadfast Braid", kind: "passive", cost: 1, requires: [], tier: 1, icon: "⬡", summary: "Guarding costs less stamina.", effect: "Guard stamina cost is reduced by 25%." },
      { id: "iron-petals", name: "Iron Petals", kind: "passive", cost: 1, requires: ["steadfast-braid"], tier: 2, icon: "◇", summary: "The lantern turns aside a measure of harm.", effect: "Take 10% less damage from enemy attacks." },
      { id: "bastion-flare", name: "Bastion Flare", kind: "active", cost: 2, requires: ["steadfast-braid"], tier: 2, icon: "✧", summary: "Kindle a ward around the Wayfarer.", effect: "Press V to reduce incoming damage by a further 35% for 7 seconds. Costs 12 lantern charge; 17-second cooldown." },
      { id: "quiet-pulse", name: "Quiet Pulse", kind: "passive", cost: 2, requires: ["iron-petals", "bastion-flare"], tier: 4, icon: "◌", summary: "Recover stamina more readily between blows.", effect: "+18% stamina regeneration while free of attacks." },
    ],
  },
  {
    id: "utility",
    title: "UTILITY",
    epithet: "The Flame of Revelation",
    role: "Discovery · lantern · supplies",
    symbol: "ᚦ",
    accent: "teal",
    description: "Let the light ask better questions. Find secrets at a distance, spend less lantern charge, and reveal a stronger truthwake.",
    skills: [
      { id: "far-sight", name: "Far Sight", kind: "passive", cost: 1, requires: [], tier: 1, icon: "⌖", summary: "The lantern sees farther into the mist.", effect: "+30% range when revealing and collecting lantern traces." },
      { id: "mothlight", name: "Mothlight", kind: "passive", cost: 1, requires: ["far-sight"], tier: 2, icon: "✧", summary: "Lantern pulses spend less charge.", effect: "Lantern pulse cost is reduced by 25%; a lit lantern drains 20% more slowly." },
      { id: "truthwake", name: "Truthwake", kind: "active", cost: 2, requires: ["far-sight"], tier: 2, icon: "◈", summary: "Send a deeper revelation through the vale.", effect: "Press V to pulse the lantern, then recover 8 lantern charge and 20 stamina if the pulse is accepted. Costs the normal pulse amount; 8-second cooldown." },
      { id: "thread-keeper", name: "Thread Keeper", kind: "passive", cost: 2, requires: ["mothlight", "truthwake"], tier: 4, icon: "⟢", summary: "Gloam Draughts mend more of the Wayfarer.", effect: "+25% healing from each Gloam Draught." },
    ],
  },
] as const;

export const LANTERN_SKILLS: readonly LanternSkill[] = LANTERN_SKILL_PATHS.flatMap((path) => path.skills);

export function skillById(id: string): LanternSkill | undefined {
  return LANTERN_SKILLS.find((skill) => skill.id === id);
}

export function pathById(id: LanternPathId): LanternSkillPath | undefined {
  return LANTERN_SKILL_PATHS.find((path) => path.id === id);
}

export function canUnlockSkill(stats: Pick<PlayerStats, "lanternSkillPoints" | "unlockedSkills">, skill: LanternSkill): boolean {
  if (stats.unlockedSkills.includes(skill.id) || stats.lanternSkillPoints < skill.cost) return false;
  return skill.requires.every((requiredId) => stats.unlockedSkills.includes(requiredId));
}

export function unlockSkill(stats: PlayerStats, skillId: string): boolean {
  const skill = skillById(skillId);
  if (!skill || !canUnlockSkill(stats, skill)) return false;
  return stats.unlockLanternSkill(skill.id, skill.cost);
}

export function canEquipSkill(stats: Pick<PlayerStats, "unlockedSkills">, skillId: string): boolean {
  const skill = skillById(skillId);
  return Boolean(skill && skill.kind === "active" && stats.unlockedSkills.includes(skillId));
}
