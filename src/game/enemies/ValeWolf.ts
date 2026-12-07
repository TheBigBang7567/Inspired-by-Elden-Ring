import { AnimationEvent } from "@babylonjs/core/Animations/animationEvent";
import type { Animation } from "@babylonjs/core/Animations/animation";
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import type { Scene } from "@babylonjs/core/scene";
import { AssetManager, type AssetInstance } from "../core/AssetManager";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";

export type WolfState = "idle" | "chase" | "windup" | "attack" | "recovery" | "staggered" | "dead";

export interface WolfAttackEvent {
  readonly wolfId: string;
  readonly position: Vector3;
  readonly forward: Vector3;
  readonly reach: number;
  readonly damage: number;
}

export interface WolfOptions {
  readonly id: string;
  readonly scene: Scene;
  readonly assets: AssetManager;
  readonly shadows: ShadowGenerator;
  readonly position: Vector3;
  readonly terrainHeight: (x: number, z: number) => number;
  readonly onAttack: (event: WolfAttackEvent) => void;
  readonly onDeath: (id: string, position: Vector3) => void;
  readonly onWarning: (message: string) => void;
}

export interface WolfDamageResult {
  readonly damage: number;
  readonly staggered: boolean;
  readonly died: boolean;
}

export class ValeWolf {
  readonly id: string;
  readonly name = "Vale Wolf";
  readonly maxHealth = 84;
  readonly maxPoise = 58;
  health = this.maxHealth;
  poise = this.maxPoise;
  state: WolfState = "idle";
  readonly root: TransformNode;
  readonly position: Vector3;
  readonly forward = new Vector3(0, 0, 1);

  private readonly instance: AssetInstance | null;
  private readonly groups: AnimationGroup[];
  private readonly fallbackMaterial: StandardMaterial | null;
  private readonly telegraph: ReturnType<typeof MeshBuilder.CreateTorus>;
  private readonly eventRecords: Array<{ track: Animation; frame: number }> = [];
  private time = 0;
  private stateTime = 0;
  private attackCooldown = 0.8;
  private staggerRemaining = 0;
  private fallbackContactTimer = 0;
  private fallbackActionTimer = 0;
  private usingFallbackAnimation = false;
  private alerted = false;
  private hasDeliveredDeath = false;
  private sequence = 0;
  private currentGroup: AnimationGroup | null = null;
  private facingYaw = 0;

  private constructor(private readonly options: WolfOptions, instance: AssetInstance | null, root: TransformNode, groups: AnimationGroup[], fallbackMaterial: StandardMaterial | null) {
    this.id = options.id;
    this.instance = instance;
    this.root = root;
    this.groups = groups;
    this.fallbackMaterial = fallbackMaterial;
    this.position = options.position.clone();
    this.root.position.copyFrom(this.position);
    this.root.rotationQuaternion = null;
    this.telegraph = MeshBuilder.CreateTorus(`${this.id} · bite telegraph`, { diameter: 2.8, thickness: 0.045, tessellation: 28 }, options.scene);
    this.telegraph.rotation.x = Math.PI / 2;
    this.telegraph.position.set(this.position.x, this.position.y + 0.045, this.position.z);
    this.telegraph.material = createTelegraphMaterial(options.scene, `${this.id} · warning red`);
    this.telegraph.isVisible = false;
    this.telegraph.isPickable = false;
    this.playLoop("idle");
  }

  static async create(options: WolfOptions): Promise<ValeWolf> {
    let instance: AssetInstance | null = null;
    let root: TransformNode;
    let groups: AnimationGroup[] = [];
    let fallbackMaterial: StandardMaterial | null = null;
    try {
      instance = await options.assets.instantiate("wolf", {
        position: options.position.clone(),
        scale: 0.9,
        namePrefix: options.id,
        cloneMaterials: true,
      });
      root = instance.root;
      groups = instance.animationGroups;
      for (const mesh of instance.meshes) {
        mesh.isPickable = false;
        mesh.receiveShadows = true;
        if (mesh.getTotalVertices() > 80) options.shadows.addShadowCaster(mesh, true);
      }
      if (groups.length === 0) throw new Error("The local wolf model contains no usable animation groups.");
    } catch (error) {
      options.onWarning("A wolf model could not be loaded; an original, clearly degraded local quadruped is being used.");
      console.warn(`Wolf model ${options.id} failed.`, error);
      instance?.dispose();
      instance = null;
      root = new TransformNode(`${options.id} · visible fallback`, options.scene);
      fallbackMaterial = new StandardMaterial(`${options.id} · fall-back slate hide`, options.scene);
      fallbackMaterial.diffuseColor = new Color3(0.18, 0.22, 0.21);
      fallbackMaterial.emissiveColor = new Color3(0.022, 0.027, 0.026);
      const torso = MeshBuilder.CreatePolyhedron(`${options.id} · fallback torso`, { type: 1, size: 0.9 }, options.scene);
      torso.scaling.set(0.88, 0.66, 1.28);
      torso.position.y = 0.7;
      torso.material = fallbackMaterial;
      torso.parent = root;
      const head = MeshBuilder.CreatePolyhedron(`${options.id} · fallback head`, { type: 1, size: 0.42 }, options.scene);
      head.scaling.set(0.83, 0.78, 1.05);
      head.position.set(0, 0.79, 0.94);
      head.material = fallbackMaterial;
      head.parent = root;
      for (const side of [-1, 1]) {
        for (const z of [-0.62, 0.58]) {
          const leg = MeshBuilder.CreateBox(`${options.id} · fallback leg`, { width: 0.19, height: 0.56, depth: 0.2 }, options.scene);
          leg.position.set(side * 0.42, 0.27, z);
          leg.material = fallbackMaterial;
          leg.parent = root;
        }
      }
      for (const mesh of root.getChildMeshes()) options.shadows.addShadowCaster(mesh, true);
    }
    return new ValeWolf(options, instance, root, groups, fallbackMaterial);
  }

  get isAlive(): boolean {
    return this.health > 0 && this.state !== "dead";
  }

  get canBeLockedOn(): boolean {
    return this.isAlive && this.root.isEnabled();
  }

  get targetPosition(): Vector3 {
    return this.position.add(new Vector3(0, 0.75, 0));
  }

  update(playerPosition: Vector3, deltaSeconds: number): void {
    const dt = Math.min(0.05, Math.max(0, deltaSeconds));
    this.time += dt;
    this.stateTime += dt;
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    this.fallbackContactTimer = Math.max(0, this.fallbackContactTimer - dt);
    this.fallbackActionTimer = Math.max(0, this.fallbackActionTimer - dt);

    if (this.state === "dead") {
      this.updateDeath(dt);
      return;
    }

    const playerDelta = playerPosition.subtract(this.position);
    const distance = playerDelta.length();
    if (this.state === "idle") {
      this.playLoop("idle");
      this.face(playerDelta);
      if (distance <= 14 || this.alerted) {
        this.alerted = true;
        this.state = "chase";
        this.stateTime = 0;
      }
      return;
    }

    if (this.state === "staggered") {
      this.staggerRemaining = Math.max(0, this.staggerRemaining - dt);
      this.telegraph.isVisible = false;
      if (this.staggerRemaining <= 0) {
        this.state = "recovery";
        this.stateTime = 0;
        this.attackCooldown = Math.max(this.attackCooldown, 0.85);
        this.playLoop("idle");
      }
      return;
    }

    if (this.state === "chase") {
      if (distance > 22 && this.time > 5) {
        this.state = "idle";
        this.alerted = false;
        this.playLoop("idle");
        return;
      }
      this.face(playerDelta);
      if (distance > 2.05) {
        const direction = this.navigationDirection(playerPosition, playerDelta);
        const speed = distance > 7 ? 3.9 : 2.7;
        this.position.x += direction.x * speed * dt;
        this.position.z += direction.z * speed * dt;
        this.position.y = this.options.terrainHeight(this.position.x, this.position.z);
        this.playLoop(distance > 5 ? "gallop" : "walk", distance > 5 ? 1.05 : 0.94);
      } else if (this.attackCooldown <= 0) {
        this.state = "windup";
        this.stateTime = 0;
        this.telegraph.isVisible = true;
        this.playLoop("idle_low");
      } else {
        this.playLoop("idle_low");
      }
      this.syncRoot();
      return;
    }

    if (this.state === "windup") {
      this.face(playerDelta);
      this.telegraph.position.set(this.position.x, this.position.y + 0.045, this.position.z);
      const pulse = 0.92 + Math.sin(this.stateTime * 18) * 0.08;
      this.telegraph.scaling.set(pulse, pulse, pulse);
      if (this.stateTime >= 0.66) {
        this.state = "attack";
        this.stateTime = 0;
        this.telegraph.isVisible = false;
        this.playAction("attack", 1.08, () => this.sendAttack());
      }
      return;
    }

    if (this.state === "attack") {
      if (this.usingFallbackAnimation && this.fallbackContactTimer <= 0 && this.fallbackActionTimer > 0 && !this.attackDelivered) this.sendAttack();
      if (this.fallbackActionTimer <= 0) this.enterRecovery();
      return;
    }

    if (this.state === "recovery") {
      if (this.stateTime > 0.58) {
        this.state = this.alerted ? "chase" : "idle";
        this.stateTime = 0;
        this.attackCooldown = 1.2 + Math.random() * 0.35;
      }
      return;
    }

    this.syncRoot();
  }

  takeDamage(amount: number, heavy: boolean, poiseMultiplier = 1): WolfDamageResult {
    if (!this.isAlive) return { damage: 0, staggered: false, died: false };
    this.alerted = true;
    const damage = Math.max(0, Math.round(amount));
    this.health = Math.max(0, this.health - damage);
    this.poise = Math.max(0, this.poise - (heavy ? 34 : 22) * Math.max(0.1, poiseMultiplier));
    if (this.health <= 0) {
      this.state = "dead";
      this.stateTime = 0;
      this.health = 0;
      this.telegraph.isVisible = false;
      this.playAction("death", 0.92, undefined, () => {
        this.root.setEnabled(false);
      });
      if (!this.hasDeliveredDeath) {
        this.hasDeliveredDeath = true;
        this.options.onDeath(this.id, this.position.clone());
      }
      return { damage, staggered: false, died: true };
    }
    const staggered = this.poise <= 0 || heavy;
    if (staggered) {
      this.state = "staggered";
      this.stateTime = 0;
      this.staggerRemaining = heavy ? 0.92 : 0.6;
      this.attackDelivered = false;
      this.playAction(heavy ? "hit_left" : "hit_right", 1.08, undefined, () => this.playLoop("idle_low"));
    }
    return { damage, staggered, died: false };
  }

  lanternStagger(duration = 0.9): void {
    if (!this.isAlive) return;
    this.alerted = true;
    this.state = "staggered";
    this.stateTime = 0;
    this.staggerRemaining = Math.max(this.staggerRemaining, duration);
    this.telegraph.isVisible = false;
    this.attackDelivered = false;
    this.playAction("hit_left", 1.2, undefined, () => this.playLoop("idle_low"));
  }

  dispose(): void {
    this.stopCurrent();
    this.telegraph.dispose(false, true);
    if (this.instance) this.instance.dispose();
    else this.root.dispose(false, true);
    this.fallbackMaterial?.dispose();
  }

  private attackDelivered = false;

  private sendAttack(): void {
    if (this.attackDelivered || !this.isAlive) return;
    this.attackDelivered = true;
    this.options.onAttack({
      wolfId: this.id,
      position: this.position.clone(),
      forward: this.forward.clone(),
      reach: 2.25,
      damage: 16,
    });
  }

  private enterRecovery(): void {
    this.state = "recovery";
    this.stateTime = 0;
    this.attackCooldown = 1.55;
    this.telegraph.isVisible = false;
    this.usingFallbackAnimation = false;
    this.playLoop("idle_low");
  }

  private updateDeath(dt: number): void {
    this.position.y = Math.max(this.options.terrainHeight(this.position.x, this.position.z) - 0.2, this.position.y - dt * 1.6);
    this.syncRoot();
    if (this.stateTime > 2.1) this.root.setEnabled(false);
  }

  private navigationDirection(playerPosition: Vector3, rawDirection: Vector3): Vector3 {
    let direction = rawDirection.clone();
    direction.y = 0;
    if (direction.lengthSquared() <= 0.001) return this.forward.clone();
    direction.normalize();
    const from = this.position.add(new Vector3(0, 0.75, 0));
    const to = from.add(direction.scale(1.5));
    const obstruction = this.options.scene.getPhysicsEngine()?.raycast(from, to);
    if (obstruction?.hasHit) {
      const sign = Math.sin(this.time * 1.8 + this.id.length) >= 0 ? 1 : -1;
      const steer = new Vector3(direction.z * sign, 0, -direction.x * sign).normalize();
      direction = direction.add(steer.scale(0.72)).normalize();
    }
    if (Vector3.DistanceSquared(this.position, playerPosition) < 1e-5) return this.forward.clone();
    return direction;
  }

  private face(direction: Vector3): void {
    const flat = direction.clone();
    flat.y = 0;
    if (flat.lengthSquared() <= 0.001) return;
    flat.normalize();
    this.forward.copyFrom(flat);
    this.facingYaw = Math.atan2(flat.x, flat.z);
  }

  private syncRoot(): void {
    this.root.position.copyFrom(this.position);
    this.root.rotationQuaternion = null;
    this.root.rotation.y = this.facingYaw;
  }

  private playLoop(name: string, speed = 1): void {
    const group = this.findGroup(name);
    if (!group) return;
    if (this.currentGroup === group && group.isPlaying) {
      group.speedRatio = speed;
      return;
    }
    this.stopCurrent();
    this.currentGroup = group;
    group.start(true, speed, group.from, group.to);
  }

  private playAction(name: string, speed: number, onContact?: () => void, onEnd?: () => void): void {
    const group = this.findGroup(name);
    if (!group) {
      this.usingFallbackAnimation = true;
      this.fallbackContactTimer = 0.34;
      this.fallbackActionTimer = 0.82;
      this.attackDelivered = false;
      return;
    }
    this.stopCurrent();
    const id = ++this.sequence;
    this.attackDelivered = false;
    const track = group.targetedAnimations[0]?.animation;
    const frame = group.from + (group.to - group.from) * 0.53;
    this.usingFallbackAnimation = Boolean(onContact && !track);
    if (track && onContact) {
      track.addEvent(new AnimationEvent(frame, () => {
        if (id === this.sequence) onContact();
      }, true));
      this.eventRecords.push({ track, frame });
    } else if (onContact) {
      this.fallbackContactTimer = 0.34;
    }
    this.currentGroup = group;
    group.onAnimationGroupEndObservable.addOnce(() => {
      if (id !== this.sequence) return;
      this.clearEvents();
      this.currentGroup = null;
      onEnd?.();
      if (this.state === "attack") this.enterRecovery();
    });
    const length = Math.max(0.25, group.getLength(group.from, group.to) / Math.max(0.1, speed));
    this.fallbackActionTimer = length;
    group.start(false, speed, group.from, group.to);
  }

  private findGroup(name: string): AnimationGroup | null {
    const key = normalize(name);
    const aliases: Record<string, readonly string[]> = {
      idle_low: ["idle2headlow", "idle2"],
      hit_left: ["idlehitreactleft"],
      hit_right: ["idlehitreactright"],
    };
    const keys = [key, ...(aliases[name] ?? [])];
    return this.groups.find((group) => keys.some((candidate) => normalize(group.name).endsWith(candidate))) ?? null;
  }

  private stopCurrent(): void {
    this.sequence += 1;
    this.clearEvents();
    if (this.currentGroup?.isPlaying) this.currentGroup.stop();
    this.currentGroup = null;
  }

  private clearEvents(): void {
    for (const event of this.eventRecords) event.track.removeEvents(event.frame);
    this.eventRecords.length = 0;
  }
}

function createTelegraphMaterial(scene: Scene, name: string): StandardMaterial {
  const material = new StandardMaterial(name, scene);
  material.diffuseColor = new Color3(0.48, 0.16, 0.12);
  material.emissiveColor = new Color3(0.28, 0.045, 0.025);
  material.alpha = 0.72;
  material.backFaceCulling = false;
  return material;
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}
