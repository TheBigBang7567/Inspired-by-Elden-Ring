import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import type { AssetManager } from "../core/AssetManager";
import { REGION_LOCATIONS } from "../data/Region01";
import { ValeWolf, type WolfAttackEvent } from "./ValeWolf";

export interface EnemyManagerOptions {
  readonly scene: Scene;
  readonly assets: AssetManager;
  readonly shadows: ShadowGenerator;
  readonly terrainHeight: (x: number, z: number) => number;
  readonly onAttack: (event: WolfAttackEvent) => void;
  readonly onDeath: (id: string, position: Vector3) => void;
  readonly onWarning: (message: string) => void;
}

export class EnemyManager {
  readonly enemies: ValeWolf[] = [];

  constructor(private readonly options: EnemyManagerOptions) {}

  async spawnRegion01(defeatedIds: readonly string[] = []): Promise<void> {
    const defeated = new Set(defeatedIds);
    const wicker = REGION_LOCATIONS.find((location) => location.id === "wicker-crossing");
    const orchard = REGION_LOCATIONS.find((location) => location.id === "orison-orchard");
    const belfry = REGION_LOCATIONS.find((location) => location.id === "silted-belfry");
    if (!wicker || !orchard || !belfry) throw new Error("Region 01 enemy camps are missing their anchor locations.");

    const spawns = [
      { id: "wolf-wicker-01", x: wicker.x - 8, z: wicker.z - 7 },
      { id: "wolf-wicker-02", x: wicker.x + 7, z: wicker.z + 8 },
      { id: "wolf-orison-01", x: orchard.x - 10, z: orchard.z + 2 },
      { id: "wolf-belfry-01", x: belfry.x - 11, z: belfry.z - 8 },
    ] as const;

    for (const spawn of spawns) {
      if (defeated.has(spawn.id)) continue;
      const position = new Vector3(spawn.x, this.options.terrainHeight(spawn.x, spawn.z), spawn.z);
      const enemy = await ValeWolf.create({
        id: spawn.id,
        scene: this.options.scene,
        assets: this.options.assets,
        shadows: this.options.shadows,
        position,
        terrainHeight: this.options.terrainHeight,
        onAttack: this.options.onAttack,
        onDeath: this.options.onDeath,
        onWarning: this.options.onWarning,
      });
      this.enemies.push(enemy);
    }
  }

  update(playerPosition: Vector3, deltaSeconds: number): void {
    for (const enemy of this.enemies) {
      if (!enemy.canBeLockedOn) continue;
      const distance = Vector3.DistanceSquared(enemy.position, playerPosition);
      if (distance > 48 * 48 && enemy.state === "idle") continue;
      enemy.update(playerPosition, deltaSeconds);
    }
  }

  findById(id: string): ValeWolf | undefined {
    return this.enemies.find((enemy) => enemy.id === id);
  }

  nearestTarget(position: Vector3, forward: Vector3, maxDistance = 23): ValeWolf | null {
    let nearest: ValeWolf | null = null;
    let nearestDistance = maxDistance;
    for (const enemy of this.enemies) {
      if (!enemy.canBeLockedOn) continue;
      const delta = enemy.targetPosition.subtract(position);
      const distance = delta.length();
      if (distance > nearestDistance || distance < 0.01) continue;
      const direction = delta.normalize();
      if (Vector3.Dot(direction, forward) < -0.28) continue;
      nearest = enemy;
      nearestDistance = distance;
    }
    return nearest;
  }

  cycleTarget(currentId: string | null, position: Vector3, forward: Vector3, direction: -1 | 1): ValeWolf | null {
    const candidates = this.enemies.filter((enemy) => enemy.canBeLockedOn && Vector3.DistanceSquared(enemy.position, position) < 28 * 28);
    if (candidates.length === 0) return null;
    const current = candidates.find((enemy) => enemy.id === currentId);
    if (!current) return this.nearestTarget(position, forward);
    const right = new Vector3(forward.z, 0, -forward.x).scale(direction);
    const sorted = candidates
      .filter((enemy) => enemy.id !== current.id)
      .map((enemy) => ({ enemy, dot: Vector3.Dot(enemy.position.subtract(current.position).normalize(), right) }))
      .filter((entry) => entry.dot > -0.1)
      .sort((a, b) => Vector3.DistanceSquared(a.enemy.position, position) - Vector3.DistanceSquared(b.enemy.position, position));
    return sorted[0]?.enemy ?? candidates.find((enemy) => enemy.id !== current.id) ?? current;
  }

  lanternPulse(position: Vector3, radius: number): number {
    let affected = 0;
    for (const enemy of this.enemies) {
      if (!enemy.canBeLockedOn) continue;
      if (Vector3.DistanceSquared(position, enemy.position) <= radius * radius) {
        enemy.lanternStagger(0.95);
        affected += 1;
      }
    }
    return affected;
  }

  aliveCount(): number {
    return this.enemies.filter((enemy) => enemy.isAlive).length;
  }

  restoreAtCheckpoint(): void {
    for (const enemy of this.enemies) {
      if (enemy.isAlive) enemy.lanternStagger(0.12);
    }
  }

  dispose(): void {
    for (const enemy of this.enemies) enemy.dispose();
    this.enemies.length = 0;
  }
}
