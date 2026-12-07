export interface BestiaryEntry {
  readonly id: string;
  readonly name: string;
  readonly epithet: string;
  readonly silhouette: string;
  readonly region: string;
  readonly account: string;
  readonly behavior: string;
  readonly weakness: string;
  readonly lanternLore: string;
}

export const BESTIARY: readonly BestiaryEntry[] = [
  {
    id: "vale-wolf",
    name: "Vale Wolf",
    epithet: "The Ashen Hunter",
    silhouette: "ᛟ",
    region: "Wicker Crossing · Orison Orchard · Silted Belfry",
    account: "A lean, watchful predator with a coat like soot-wet bark. Its pack follows the old roads where the bell's echo thins.",
    behavior: "Wolves circle before committing to a bite. A wind-up leaves a short, readable opening; heavy steel breaks their poise.",
    weakness: "A heavy blow or a timed parry leaves the hunter open. Lantern pulses briefly stagger nearby wolves.",
    lanternLore: "The lantern catches a second shadow moving beneath the wolf's own. The old villagers called it a hunger that learned to wear fur.",
  },
  {
    id: "minokawa",
    name: "Minokawa",
    epithet: "The Drowned Sun",
    silhouette: "☼",
    region: "Minokawa's Roost · Region 01",
    account: "An original avian terror of the Vale: a vast winged silhouette whose passage dims the dawn. It is the roost's guardian, not the end of the world beyond it.",
    behavior: "Telegraphed swoops and talon sweeps punish a fixed position. The lantern can break its descent and expose the heart beneath its iron-dark feathers.",
    weakness: "Pulse the Wayfarer's Lantern as Minokawa bears down. Strike the exposed heart during its crash; ordinary blows ring from closed feathers.",
    lanternLore: "Its shadow crosses the sun like a black sail. The Vigil's oldest warning names the shape Minokawa, the eater of dawn.",
  },
] as const;
