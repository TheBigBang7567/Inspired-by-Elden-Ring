export interface RegionLocation {
  readonly id: string;
  readonly name: string;
  readonly shortName: string;
  readonly x: number;
  readonly z: number;
  readonly description: string;
  readonly objective: string;
}

export interface RouteLink {
  readonly from: string;
  readonly to: string;
  readonly secret?: boolean;
}

export interface LanternDiscovery {
  readonly id: string;
  readonly name: string;
  readonly kind: "cache" | "echo" | "path";
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly reward: string;
  readonly lore: string;
}

export const REGION_LOCATIONS: readonly RegionLocation[] = [
  {
    id: "ashen-gate",
    name: "Ashen Gate",
    shortName: "ASHEN GATE",
    x: -58,
    z: 42,
    description: "The old palisade still stands. Its watchfires have forgotten how to burn.",
    objective: "Follow the old road to Wicker Crossing.",
  },
  {
    id: "wicker-crossing",
    name: "Wicker Crossing",
    shortName: "WICKER CROSSING",
    x: -7,
    z: 39,
    description: "A bridge of woven roots crosses the drowned stream. Something hunts beneath it.",
    objective: "Clear the hunting ground and read the lantern marks.",
  },
  {
    id: "orison-orchard",
    name: "Orison Orchard",
    shortName: "ORISON ORCHARD",
    x: 47,
    z: 28,
    description: "The fruit hangs black and glassy. A mothglass reliquary sleeps beneath the roots.",
    objective: "Wake the mothglass cache with a lantern pulse.",
  },
  {
    id: "silted-belfry",
    name: "Silted Belfry",
    shortName: "SILTED BELFRY",
    x: 58,
    z: -24,
    description: "The drowned bell rings only in the lantern's light.",
    objective: "Find the echo beneath the sunken bell tower.",
  },
  {
    id: "veiled-hollow",
    name: "Veiled Hollow",
    shortName: "VEILED HOLLOW",
    x: 12,
    z: -58,
    description: "Mist closes over a stairway cut into the black stone. The road is not as it seems.",
    objective: "Reveal the pale causeway and follow it toward the shrine.",
  },
  {
    id: "unmoored-shrine",
    name: "Unmoored Shrine",
    shortName: "UNMOORED SHRINE",
    x: -45,
    z: -47,
    description: "A refuge where the faithful tied their names to the wind.",
    objective: "Rest, kindle the shrine, then seek the roost beyond the ridge.",
  },
  {
    id: "minokawa-roost",
    name: "Minokawa's Roost",
    shortName: "MINOKAWA'S ROOST",
    x: -67,
    z: -4,
    description: "A bowl of shattered slate under a circling shadow. The Drowned Sun waits above.",
    objective: "Unmake the shadow that swallowed the valley's last dawn.",
  },
] as const;

export const REGION_ROUTES: readonly RouteLink[] = [
  { from: "ashen-gate", to: "wicker-crossing" },
  { from: "wicker-crossing", to: "orison-orchard" },
  { from: "orison-orchard", to: "silted-belfry" },
  { from: "silted-belfry", to: "veiled-hollow" },
  { from: "veiled-hollow", to: "unmoored-shrine" },
  { from: "unmoored-shrine", to: "minokawa-roost" },
  { from: "minokawa-roost", to: "ashen-gate" },
  { from: "wicker-crossing", to: "unmoored-shrine", secret: true },
] as const;

export const LANTERN_DISCOVERIES: readonly LanternDiscovery[] = [
  {
    id: "mothglass-cache",
    name: "Mothglass Cache",
    kind: "cache",
    x: 35,
    z: 23,
    radius: 6.5,
    reward: "Mothglass Shard",
    lore: "A shard of mothglass. It holds a warmth no flame could give.",
  },
  {
    id: "drowned-bell-echo",
    name: "Drowned Bell Echo",
    kind: "echo",
    x: 63,
    z: -18,
    radius: 8,
    reward: "Ember Thread",
    lore: "The drowned bell remembers the hand that rang it. The hand is yours, now.",
  },
  {
    id: "pale-causeway",
    name: "Pale Causeway",
    kind: "path",
    x: -13,
    z: -51,
    radius: 7,
    reward: "A hidden road",
    lore: "A road of cold light surfaces beneath your feet. It joins the hollow to the shrine.",
  },
] as const;

export function locationById(id: string): RegionLocation | undefined {
  return REGION_LOCATIONS.find((location) => location.id === id);
}
