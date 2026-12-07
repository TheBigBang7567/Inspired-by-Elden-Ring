import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { SpotLight } from "@babylonjs/core/Lights/spotLight";
import type { Scene } from "@babylonjs/core/scene";
import type { PlayerController } from "../player/PlayerController";
import type { EnemyManager } from "../enemies/EnemyManager";
import type { MinokawaBoss } from "../enemies/MinokawaBoss";
import type { PlayerStats } from "../progression/PlayerStats";
import type { HUD } from "../ui/HUD";
import type { WorldBuildResult, DiscoverySite } from "../world/WorldBuilder";

export interface LanternSystemOptions {
  readonly scene: Scene;
  readonly player: PlayerController;
  readonly stats: PlayerStats;
  readonly enemies: EnemyManager;
  readonly boss: MinokawaBoss;
  readonly world: WorldBuildResult;
  readonly hud: HUD;
  readonly onDiscovery: (id: string) => void;
  readonly onResourceChange: () => void;
}

export class LanternSystem {
  isLit = false;
  pulseCooldown = 0;
  private readonly beam: SpotLight;
  private pulseMesh: ReturnType<typeof MeshBuilder.CreateTorus> | null = null;
  private pulseMaterial: StandardMaterial | null = null;
  private pulseAnimationTimer = 0;
  private discoveryNoticeCooldown = 0;

  constructor(private readonly options: LanternSystemOptions) {
    const { scene, player } = options;
    this.beam = new SpotLight("Wayfarer's Lantern · focused glow", Vector3.Zero(), new Vector3(0, -0.2, 1), Math.PI * 0.76, 2.2, scene);
    this.beam.parent = player.visualRoot;
    this.beam.position.set(0, 1.22, 0.23);
    this.beam.diffuse = new Color3(1, 0.68, 0.34);
    this.beam.specular = new Color3(1, 0.78, 0.48);
    this.beam.intensity = 1.6;
    this.beam.range = 20;
    this.beam.setEnabled(false);
  }

  update(deltaSeconds: number): void {
    const dt = Math.max(0, Math.min(0.05, deltaSeconds));
    this.pulseCooldown = Math.max(0, this.pulseCooldown - dt);
    this.discoveryNoticeCooldown = Math.max(0, this.discoveryNoticeCooldown - dt);
    if (this.isLit) {
      this.options.stats.lantern = Math.max(0, this.options.stats.lantern - 1.25 * this.options.stats.lanternDrainMultiplier * dt);
      if (this.options.stats.lantern <= 0) {
        this.setLit(false, "THE FLAME IS SPENT");
        this.options.hud.showToast("The lantern gutters out.");
      }
    }
    if (this.pulseAnimationTimer > 0) {
      this.pulseAnimationTimer = Math.max(0, this.pulseAnimationTimer - dt);
      this.updatePulseVisual();
    }

    const playerPosition = this.options.player.feetPosition;
    for (const site of this.options.world.discoveries) {
      if (site.found) continue;
      const distance = Vector3.Distance(playerPosition, site.position);
      if (this.isLit && !site.revealed && distance <= site.data.radius * 1.8 * this.options.stats.discoveryRangeMultiplier) {
        this.options.world.setLanternDiscoveryRevealed(site.data.id, true);
        if (this.discoveryNoticeCooldown <= 0) {
          this.options.hud.showToast(`The lantern reveals ${site.data.name}.`, 2200);
          this.discoveryNoticeCooldown = 2.2;
        }
      }
    }
  }

  toggle(): boolean {
    if (this.isLit) {
      this.setLit(false, "DORMANT");
      return true;
    }
    if (this.options.stats.lantern <= 1) {
      this.options.hud.showToast("The lantern needs a spark. Find a shrine or gather an ember thread.");
      return false;
    }
    this.setLit(true, "KINDLED");
    return true;
  }

  pulse(): boolean {
    if (this.pulseCooldown > 0) {
      this.options.hud.showToast("The lantern is still gathering its breath.", 900);
      return false;
    }
    const pulseCost = Math.ceil(17 * this.options.stats.lanternPulseCostMultiplier);
    if (!this.options.stats.spendLantern(pulseCost)) {
      this.options.hud.showToast("Not enough lantern charge.");
      return false;
    }
    this.pulseCooldown = 2.8;
    this.spawnPulseVisual();
    const position = this.options.player.feetPosition;
    let discovered = false;
    for (const site of this.options.world.discoveries) {
      if (site.found) continue;
      const distance = Vector3.Distance(position, site.position);
      if (distance <= (site.data.radius + 13) * this.options.stats.discoveryRangeMultiplier) {
        this.options.world.setLanternDiscoveryRevealed(site.data.id, true);
        discovered = true;
      }
    }
    const enemyCount = this.options.enemies.lanternPulse(position, 11.5);
    const bossResult = this.options.boss.tryLanternPulse(position.add(new Vector3(0, 1, 0)));
    if (bossResult === "crashed") {
      this.options.hud.showToast("MINOKAWA CRASHES — THE HEART IS BARE", 2600);
      this.options.hud.showCombatFeedback("The lantern finds the seam.");
    } else if (bossResult === "resonance") {
      this.options.hud.showToast("The Drowned Sun recoils from the lantern's pulse.", 1700);
    } else if (discovered) {
      this.options.hud.showToast("A buried thread answers the lantern.");
    } else if (enemyCount > 0) {
      this.options.hud.showToast(`The light unsettles ${enemyCount === 1 ? "a hunter" : "the hunters"}.`);
    } else {
      this.options.hud.showToast("The pulse passes through the mist.", 1300);
    }
    if (!this.isLit) this.options.hud.setLantern(false, "DORMANT");
    this.options.onResourceChange();
    return true;
  }

  findNearbyDiscovery(position: Vector3, radius = 4.2): DiscoverySite | null {
    return this.options.world.findNearbyDiscovery(position, radius * this.options.stats.discoveryRangeMultiplier);
  }

  collect(site: DiscoverySite): boolean {
    const found = this.options.world.markDiscoveryFound(site.data.id);
    if (!found) return false;
    switch (found.data.kind) {
      case "cache":
        this.options.stats.shards += 1;
        this.options.stats.addEssence(45);
        this.options.stats.restoreLantern(12);
        this.options.hud.showToast("MOTHGLASS CACHE — shard and 45 essence received.", 2800);
        break;
      case "echo":
        this.options.stats.emberThreads += 1;
        this.options.stats.addEssence(72);
        this.options.stats.restoreLantern(18);
        this.options.hud.showToast("DROWNED BELL ECHO — ember thread received.", 2800);
        break;
      case "path":
        this.options.stats.addEssence(24);
        this.options.stats.restoreLantern(8);
        this.options.hud.showToast("PALE CAUSEWAY REVEALED — a hidden route opens.", 3200);
        break;
      default:
        break;
    }
    this.options.hud.showCombatFeedback(found.data.reward);
    this.options.onDiscovery(found.data.id);
    this.options.onResourceChange();
    this.discoveryNoticeCooldown = 2.2;
    return true;
  }

  revealAllNearby(position: Vector3, radius: number): number {
    let count = 0;
    for (const site of this.options.world.discoveries) {
      if (site.found) continue;
      if (Vector3.DistanceSquared(position, site.position) <= radius * radius) {
        this.options.world.setLanternDiscoveryRevealed(site.data.id, true);
        count += 1;
      }
    }
    return count;
  }

  addCharge(amount: number): void {
    this.options.stats.restoreLantern(amount);
    this.options.onResourceChange();
  }

  setLit(isLit: boolean, mode?: string): void {
    this.isLit = isLit;
    this.beam.setEnabled(isLit);
    this.options.hud.setLantern(isLit, mode);
  }

  dispose(): void {
    this.beam.dispose();
    this.pulseMesh?.dispose(false, false);
    this.pulseMaterial?.dispose();
  }

  private spawnPulseVisual(): void {
    if (!this.pulseMesh) {
      this.pulseMesh = MeshBuilder.CreateTorus("Lantern pulse · expanding ring", { diameter: 1, thickness: 0.06, tessellation: 40 }, this.options.scene);
      this.pulseMaterial = new StandardMaterial("Lantern pulse · milk-glass light", this.options.scene);
      this.pulseMaterial.diffuseColor = new Color3(0.96, 0.75, 0.42);
      this.pulseMaterial.emissiveColor = new Color3(0.54, 0.3, 0.08);
      this.pulseMaterial.alpha = 0.9;
      this.pulseMaterial.backFaceCulling = false;
      this.pulseMesh.material = this.pulseMaterial;
      this.pulseMesh.rotation.x = Math.PI / 2;
      this.pulseMesh.isPickable = false;
    }
    const feet = this.options.player.feetPosition;
    this.pulseMesh.position.set(feet.x, feet.y + 0.12, feet.z);
    this.pulseMesh.scaling.set(0.1, 0.1, 0.1);
    this.pulseMesh.isVisible = true;
    this.pulseAnimationTimer = 0.62;
    this.updatePulseVisual();
  }

  private updatePulseVisual(): void {
    if (!this.pulseMesh || !this.pulseMaterial) return;
    const progress = 1 - this.pulseAnimationTimer / 0.62;
    const diameter = 1.2 + progress * 22;
    this.pulseMesh.scaling.set(diameter, diameter, diameter);
    this.pulseMaterial.alpha = Math.max(0, 0.9 * (1 - progress));
    if (this.pulseAnimationTimer <= 0) this.pulseMesh.isVisible = false;
  }
}
