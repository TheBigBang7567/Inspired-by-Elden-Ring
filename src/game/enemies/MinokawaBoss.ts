import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import type { Scene } from "@babylonjs/core/scene";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";

export type BossPhase = "DORMANT" | "WINGED OMEN" | "TALON'S REACH" | "DROWNED SUN" | "EXPOSED HEART" | "FALLEN";
export type BossState = "dormant" | "orbit" | "windup" | "dive" | "sweep" | "recover" | "crash" | "vulnerable" | "dead";
export type LanternBossResult = "crashed" | "resonance" | null;

export interface BossAttackEvent {
  readonly position: Vector3;
  readonly radius: number;
  readonly damage: number;
  readonly type: "swoop" | "talon-sweep";
}

export interface MinokawaOptions {
  readonly scene: Scene;
  readonly center: Vector3;
  readonly terrainHeight: (x: number, z: number) => number;
  readonly shadows: ShadowGenerator;
  readonly onAttack: (event: BossAttackEvent) => void;
  readonly onSignal: (signal: "awakening" | "telegraph" | "crash" | "recovery" | "hurt" | "defeated") => void;
}

export class MinokawaBoss {
  readonly root: TransformNode;
  readonly name = "Minokawa, the Drowned Sun";
  readonly maxHealth = 360;
  readonly maxPoise = 100;
  health = this.maxHealth;
  poise = this.maxPoise;
  state: BossState = "dormant";
  position: Vector3;
  vulnerable = false;
  alive = true;

  private readonly bodyRoot: TransformNode;
  private readonly leftWing: TransformNode;
  private readonly rightWing: TransformNode;
  private readonly head: TransformNode;
  private readonly eyeLights: PointLight[] = [];
  private readonly materials: StandardMaterial[] = [];
  private readonly meshes: Mesh[] = [];
  private readonly basePosition: Vector3;
  private readonly bodyMaterials: {
    ink: StandardMaterial;
    slate: StandardMaterial;
    bone: StandardMaterial;
    beak: StandardMaterial;
    flight: StandardMaterial;
    eye: StandardMaterial;
    featherBlue: StandardMaterial;
    featherGold: StandardMaterial;
  };
  private time = 0;
  private stateTime = 0;
  private attackCooldown = 1.4;
  private attackFired = false;
  private vulnerableTimer = 0;
  private deathTimer = 0;
  private orbitAngle = 0;
  private phase = 1;
  private visible = true;

  constructor(private readonly options: MinokawaOptions) {
    const { scene, center } = options;
    this.basePosition = center.clone();
    this.position = center.add(new Vector3(0, 4.8, 0));
    this.root = new TransformNode("Minokawa · creature root", scene);
    this.root.position.copyFrom(this.position);
    this.root.rotationQuaternion = null;
    this.bodyRoot = new TransformNode("Minokawa · body", scene);
    this.bodyRoot.parent = this.root;
    this.leftWing = new TransformNode("Minokawa · left wing hinge", scene);
    this.leftWing.parent = this.bodyRoot;
    this.rightWing = new TransformNode("Minokawa · right wing hinge", scene);
    this.rightWing.parent = this.bodyRoot;
    this.head = new TransformNode("Minokawa · head articulation", scene);
    this.head.parent = this.bodyRoot;

    this.bodyMaterials = {
      ink: this.makeMaterial("Minokawa · deep ink", new Color3(0.095, 0.115, 0.13), new Color3(0.025, 0.034, 0.04)),
      slate: this.makeMaterial("Minokawa · storm slate", new Color3(0.19, 0.225, 0.23), new Color3(0.035, 0.044, 0.044)),
      bone: this.makeMaterial("Minokawa · ash-bone", new Color3(0.39, 0.35, 0.27), new Color3(0.06, 0.043, 0.025)),
      beak: this.makeMaterial("Minokawa · hooked beak", new Color3(0.34, 0.2, 0.11), new Color3(0.09, 0.035, 0.01)),
      flight: this.makeMaterial("Minokawa · underwing", new Color3(0.14, 0.16, 0.16), new Color3(0.02, 0.025, 0.025)),
      eye: this.makeMaterial("Minokawa · burning eye", new Color3(0.9, 0.48, 0.12), new Color3(0.95, 0.3, 0.035)),
      featherBlue: this.makeMaterial("Minokawa · blue-black plumage", new Color3(0.12, 0.18, 0.2), new Color3(0.025, 0.05, 0.055)),
      featherGold: this.makeMaterial("Minokawa · old-gold markings", new Color3(0.44, 0.33, 0.17), new Color3(0.07, 0.04, 0.015)),
    };
    this.createBirdForm();
    this.applyShadowCasting();
  }

  get bossPhase(): BossPhase {
    if (!this.alive) return "FALLEN";
    if (this.vulnerable) return "EXPOSED HEART";
    if (this.phase >= 2) return "DROWNED SUN";
    if (this.state === "windup" || this.state === "dive" || this.state === "sweep") return "TALON'S REACH";
    if (this.state === "dormant") return "DORMANT";
    return "WINGED OMEN";
  }

  update(playerPosition: Vector3, deltaSeconds: number): void {
    if (!this.visible) return;
    const dt = Math.min(0.05, Math.max(0, deltaSeconds));
    this.time += dt;
    this.stateTime += dt;
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    const playerDistanceFromArena = Vector3.Distance(new Vector3(playerPosition.x, this.basePosition.y, playerPosition.z), this.basePosition);

    if (this.state === "dormant") {
      this.animateWings(0.14, 0.9);
      this.bodyRoot.rotation.z = Math.sin(this.time * 1.2) * 0.025;
      if (playerDistanceFromArena < 23) {
        this.state = "orbit";
        this.stateTime = 0;
        this.attackCooldown = 1.25;
        this.options.onSignal("awakening");
      }
      this.updateRootTransform();
      return;
    }

    if (this.state === "dead") {
      this.updateDeath(dt);
      this.updateRootTransform();
      return;
    }

    if (this.state === "orbit") this.updateOrbit(playerPosition, dt);
    else if (this.state === "windup") this.updateWindup(playerPosition);
    else if (this.state === "dive") this.updateDive(playerPosition);
    else if (this.state === "sweep") this.updateSweep();
    else if (this.state === "recover") this.updateRecover(dt);
    else if (this.state === "crash") this.updateCrash(dt);
    else if (this.state === "vulnerable") this.updateVulnerable(dt);

    this.animateWings(this.state === "windup" ? 0.12 : 0.22, this.state === "dive" ? 13 : 5.2);
    this.updateEyeGlow();
    this.updateRootTransform();
  }

  tryLanternPulse(playerPosition: Vector3): LanternBossResult {
    if (!this.alive) return null;
    const distance = Vector3.Distance(playerPosition, this.position);
    if (distance > 17) return null;

    if (this.state === "windup" || this.state === "dive") {
      this.state = "crash";
      this.stateTime = 0;
      this.attackFired = false;
      this.vulnerable = false;
      this.options.onSignal("crash");
      return "crashed";
    }

    if (distance <= 11 && this.state !== "vulnerable" && this.state !== "crash") {
      this.poise = Math.max(0, this.poise - 24);
      if (this.poise <= 0) {
        this.state = "crash";
        this.stateTime = 0;
        this.attackFired = false;
        this.options.onSignal("crash");
        return "crashed";
      }
      return "resonance";
    }
    return null;
  }

  takeDamage(amount: number, heavy: boolean, poiseMultiplier = 1): { hit: boolean; damage: number; defeated: boolean } {
    if (!this.alive) return { hit: false, damage: 0, defeated: false };
    const raw = Math.max(0, amount);
    if (!this.vulnerable) {
      this.poise = Math.max(0, this.poise - raw * (heavy ? 0.45 : 0.22) * Math.max(0.1, poiseMultiplier));
      if (this.poise <= 0 && this.state !== "crash") {
        this.state = "crash";
        this.stateTime = 0;
        this.options.onSignal("crash");
      }
      return { hit: false, damage: 0, defeated: false };
    }

    const damage = Math.round(raw * (heavy ? 1.28 : 1));
    this.health = Math.max(0, this.health - damage);
    this.phase = this.health / this.maxHealth <= 0.52 ? 2 : 1;
    this.poise = Math.max(0, this.poise - (heavy ? 28 : 18) * Math.max(0.1, poiseMultiplier));
    this.options.onSignal("hurt");
    if (this.health <= 0) {
      this.alive = false;
      this.vulnerable = false;
      this.state = "dead";
      this.stateTime = 0;
      this.deathTimer = 0;
      this.options.onSignal("defeated");
      return { hit: true, damage, defeated: true };
    }
    return { hit: true, damage, defeated: false };
  }

  dispose(): void {
    for (const light of this.eyeLights) light.dispose();
    for (const mesh of this.meshes) mesh.dispose(false, false);
    for (const material of this.materials) material.dispose();
    this.root.dispose(false, true);
    this.bodyRoot.dispose(false, true);
    this.leftWing.dispose(false, true);
    this.rightWing.dispose(false, true);
    this.head.dispose(false, true);
  }

  private createBirdForm(): void {
    const scene = this.options.scene;
    this.addEllipsoid("Minokawa · keel", this.bodyRoot, new Vector3(0, 0, -0.1), new Vector3(1.22, 1.05, 2.05), this.bodyMaterials.ink, 9, 6, 0.05);
    this.addEllipsoid("Minokawa · breastplate", this.bodyRoot, new Vector3(0, -0.08, 0.9), new Vector3(0.98, 0.78, 1.21), this.bodyMaterials.slate, 8, 5, 0.035);
    this.addEllipsoid("Minokawa · mantle", this.bodyRoot, new Vector3(0, 0.6, -0.76), new Vector3(0.86, 0.58, 1.12), this.bodyMaterials.featherBlue, 8, 5, 0.06);

    this.head.position.set(0, 0.52, 1.55);
    this.addEllipsoid("Minokawa · skull", this.head, new Vector3(0, 0.18, 0.57), new Vector3(0.63, 0.55, 0.75), this.bodyMaterials.ink, 8, 5, 0.045);
    this.addEllipsoid("Minokawa · brow", this.head, new Vector3(0, 0.47, 0.56), new Vector3(0.59, 0.22, 0.61), this.bodyMaterials.bone, 7, 4, 0.02);
    this.addTaperedTube("Minokawa · hooked bill", this.head, [
      new Vector3(0, 0.02, 0.88), new Vector3(0, -0.1, 1.34), new Vector3(0.01, -0.37, 1.56),
    ], [0.35, 0.2, 0.015], this.bodyMaterials.beak, 7);
    this.addEllipsoid("Minokawa · bill ridge", this.head, new Vector3(0, 0.12, 1.1), new Vector3(0.24, 0.12, 0.42), this.bodyMaterials.featherGold, 6, 3, 0.015);

    for (const side of [-1, 1] as const) {
      const eye = MeshBuilder.CreateSphere(`Minokawa · ember eye ${side}`, { diameter: 0.17, segments: 5 }, scene);
      eye.parent = this.head;
      eye.position.set(side * 0.51, 0.22, 0.75);
      eye.scaling.set(1, 0.78, 0.55);
      eye.material = this.bodyMaterials.eye;
      eye.isPickable = false;
      this.meshes.push(eye);
      const light = new PointLight(`Minokawa · eye-light ${side}`, Vector3.Zero(), scene);
      light.parent = eye;
      light.diffuse = new Color3(1, 0.32, 0.06);
      light.intensity = 0.52;
      light.range = 4.5;
      this.eyeLights.push(light);

      const wing = side < 0 ? this.leftWing : this.rightWing;
      wing.position.set(side * 0.92, 0.12, 0.1);
      this.buildWing(wing, side);
      this.buildLeg(side);
      this.buildTailFeathers(side);
      this.buildCrownFeathers(side);
    }

    const throat = this.addEllipsoid("Minokawa · throat fan", this.bodyRoot, new Vector3(0, -0.42, 1.6), new Vector3(0.55, 0.35, 0.79), this.bodyMaterials.featherGold, 8, 4, 0.03);
    throat.rotation.x = 0.32;
    this.addTaperedTube("Minokawa · neck crest", this.bodyRoot, [
      new Vector3(0, 0.76, 0.38), new Vector3(0, 1.28, 0.7), new Vector3(0, 1.56, 0.95),
    ], [0.28, 0.16, 0.02], this.bodyMaterials.featherGold, 6);
  }

  private buildWing(parent: TransformNode, side: -1 | 1): void {
    const scaleX = side;
    const span = 5.8;
    this.addCustomPolygon(`Minokawa · wing sail ${side}`, parent, [
      new Vector3(0, 0, 0.1),
      new Vector3(scaleX * 2.2, 0.26, 1.15),
      new Vector3(scaleX * 5.4, 0.03, 1.1),
      new Vector3(scaleX * 5.15, -0.16, -1.25),
      new Vector3(scaleX * 2.35, -0.1, -0.84),
      new Vector3(scaleX * 0.12, -0.02, -0.42),
    ], this.bodyMaterials.flight);

    const radial = [1.25, 2.05, 2.9, 3.75, 4.58, 5.3];
    radial.forEach((distance, index) => {
      const x = scaleX * distance;
      const rearZ = -0.6 - index * 0.18;
      const frontZ = 0.9 - index * 0.12;
      this.addFeather(`Minokawa · primary feather ${side}/${index}`, parent,
        new Vector3(x, -0.02, rearZ),
        new Vector3(scaleX * (distance + 0.65), -0.09, -1.7 - index * 0.08),
        0.36, index % 2 === 0 ? this.bodyMaterials.featherBlue : this.bodyMaterials.ink,
      );
      if (index < 4) {
        this.addFeather(`Minokawa · covert feather ${side}/${index}`, parent,
          new Vector3(scaleX * (distance * 0.74), 0.12, frontZ),
          new Vector3(scaleX * (distance + 0.32), 0.03, -0.16 - index * 0.18),
          0.28, index % 2 === 0 ? this.bodyMaterials.slate : this.bodyMaterials.featherGold,
        );
      }
    });
    this.addTaperedTube(`Minokawa · wing spar ${side}`, parent, [
      new Vector3(0, 0.17, 0.18), new Vector3(scaleX * 2.5, 0.26, 0.14), new Vector3(scaleX * span, 0.1, 0.45),
    ], [0.16, 0.11, 0.035], this.bodyMaterials.slate, 7);
  }

  private buildLeg(side: -1 | 1): void {
    const hip = new Vector3(side * 0.48, -0.67, -0.14);
    const knee = new Vector3(side * 0.66, -1.37, 0.18);
    const ankle = new Vector3(side * 0.67, -1.96, 0.38);
    this.addTaperedTube(`Minokawa · shank ${side}`, this.bodyRoot, [hip, knee, ankle], [0.18, 0.13, 0.11], this.bodyMaterials.bone, 6);
    this.addEllipsoid(`Minokawa · knee joint ${side}`, this.bodyRoot, knee, new Vector3(0.17, 0.18, 0.17), this.bodyMaterials.beak, 5, 3, 0.02);
    for (let talon = -1; talon <= 1; talon += 1) {
      const toeBase = ankle.add(new Vector3(talon * 0.2, -0.05, 0.06));
      const toeTip = toeBase.add(new Vector3(talon * 0.16, -0.02, 0.7 - Math.abs(talon) * 0.1));
      const clawTip = toeTip.add(new Vector3(talon * 0.04, -0.2, 0.12));
      this.addTaperedTube(`Minokawa · talon ${side}/${talon}`, this.bodyRoot, [toeBase, toeTip, clawTip], [0.12, 0.08, 0.008], this.bodyMaterials.beak, 5);
    }
  }

  private buildTailFeathers(side: -1 | 1): void {
    const x = side * 0.12;
    const tailRoot = new Vector3(x, 0.24, -1.48);
    this.addFeather(`Minokawa · tail flight feather ${side}`, this.bodyRoot, tailRoot,
      new Vector3(side * 0.62, -0.02, -4.35), 0.34, this.bodyMaterials.featherBlue);
    this.addFeather(`Minokawa · tail edge feather ${side}`, this.bodyRoot, tailRoot.add(new Vector3(side * 0.2, -0.04, -0.12)),
      new Vector3(side * 1.16, -0.1, -3.88), 0.28, this.bodyMaterials.slate);
  }

  private buildCrownFeathers(side: -1 | 1): void {
    for (let index = 0; index < 3; index += 1) {
      const base = new Vector3(side * (0.16 + index * 0.14), 0.56, 0.34);
      const tip = new Vector3(side * (0.34 + index * 0.23), 1.28 + index * 0.08, -0.1 - index * 0.3);
      this.addFeather(`Minokawa · crown pinion ${side}/${index}`, this.head, base, tip,
        0.19, index === 1 ? this.bodyMaterials.featherGold : this.bodyMaterials.featherBlue);
    }
  }

  private updateOrbit(playerPosition: Vector3, dt: number): void {
    this.orbitAngle += dt * (this.phase > 1 ? 0.7 : 0.45);
    const playerDirection = playerPosition.subtract(this.basePosition);
    playerDirection.y = 0;
    if (playerDirection.lengthSquared() > 0.001) playerDirection.normalize();
    const hasPlayer = playerDirection.lengthSquared() > 0.001;
    const facingAngle = hasPlayer ? Math.atan2(playerDirection.x, playerDirection.z) : this.orbitAngle;
    const centerOffset = new Vector3(Math.sin(this.orbitAngle) * 6.7, 5.1 + Math.sin(this.time * 1.75) * 0.62, Math.cos(this.orbitAngle) * 6.7);
    this.position = this.basePosition.add(centerOffset);
    this.root.rotation.y = facingAngle;
    this.bodyRoot.rotation.x = 0.06 + Math.sin(this.time * 2.1) * 0.045;
    this.bodyRoot.rotation.z = Math.sin(this.time * 1.1) * 0.028;
    this.head.rotation.x = Math.sin(this.time * 1.4) * 0.045;

    if (this.attackCooldown <= 0) {
      const distance = Vector3.Distance(this.position, playerPosition);
      this.state = "windup";
      this.stateTime = 0;
      this.attackFired = false;
      this.scheduledAttack = distance < 7.8 ? "talon-sweep" : "swoop";
      this.options.onSignal("telegraph");
    }
  }

  private scheduledAttack: "swoop" | "talon-sweep" = "swoop";

  private updateWindup(playerPosition: Vector3): void {
    this.position.y = this.basePosition.y + 4.45 + Math.sin(this.time * 2.5) * 0.16;
    this.root.rotation.y = this.facingPlayer(playerPosition);
    this.bodyRoot.rotation.x = -0.12;
    this.leftWing.rotation.z = 0.26;
    this.rightWing.rotation.z = -0.26;
    this.head.rotation.x = -0.08;
    if (this.stateTime > 0.88) {
      if (this.scheduledAttack === "talon-sweep") {
        this.state = "sweep";
        this.position.y = this.basePosition.y + 1.12;
      } else {
        this.state = "dive";
        this.diveStart = this.position.clone();
      }
      this.stateTime = 0;
      this.attackFired = false;
    }
  }

  private diveStart = Vector3.Zero();

  private updateDive(playerPosition: Vector3): void {
    const duration = 0.78;
    const t = Math.min(1, this.stateTime / duration);
    const direction = playerPosition.subtract(this.basePosition);
    direction.y = 0;
    if (direction.lengthSquared() > 0.01) direction.normalize();
    const target = new Vector3(
      playerPosition.x - direction.x * 0.9,
      this.options.terrainHeight(playerPosition.x, playerPosition.z) + 1.35,
      playerPosition.z - direction.z * 0.9,
    );
    const eased = easeInOutCubic(t);
    this.position = Vector3.Lerp(this.diveStart, target, eased);
    this.root.rotation.y = this.facingPlayer(playerPosition);
    this.bodyRoot.rotation.x = 0.55 * Math.sin(t * Math.PI);
    this.bodyRoot.rotation.z = direction.x * 0.18;
    this.head.rotation.x = 0.22;
    if (t > 0.64 && !this.attackFired) {
      this.attackFired = true;
      this.options.onAttack({
        position: this.position.clone(),
        radius: this.phase > 1 ? 3.6 : 3.1,
        damage: this.phase > 1 ? 33 : 26,
        type: "swoop",
      });
    }
    if (t >= 1) {
      this.state = "recover";
      this.stateTime = 0;
      this.attackCooldown = this.phase > 1 ? 1.2 : 1.9;
      this.options.onSignal("recovery");
    }
  }

  private updateSweep(): void {
    this.position.y = this.basePosition.y + 1.0;
    this.bodyRoot.rotation.x = 0.1;
    this.head.rotation.x = 0.2;
    if (this.stateTime > 0.38 && !this.attackFired) {
      this.attackFired = true;
      this.options.onAttack({
        position: this.position.clone(),
        radius: 4.25,
        damage: this.phase > 1 ? 29 : 23,
        type: "talon-sweep",
      });
    }
    if (this.stateTime > 0.76) {
      this.state = "recover";
      this.stateTime = 0;
      this.attackCooldown = 2.1;
      this.options.onSignal("recovery");
    }
  }

  private updateRecover(dt: number): void {
    const ground = this.options.terrainHeight(this.position.x, this.position.z);
    this.position.y = Math.min(ground + 4.8, this.position.y + dt * 7.2);
    this.bodyRoot.rotation.x = Math.max(0, this.bodyRoot.rotation.x - dt * 1.1);
    this.head.rotation.x *= Math.max(0, 1 - dt * 1.8);
    if (this.stateTime > 1.0) {
      this.state = "orbit";
      this.stateTime = 0;
      this.position = this.basePosition.add(new Vector3(0, 5.2, 0));
    }
  }

  private updateCrash(dt: number): void {
    const ground = this.options.terrainHeight(this.position.x, this.position.z);
    const landing = new Vector3(this.position.x, ground + 0.76, this.position.z);
    this.position = Vector3.Lerp(this.position, landing, Math.min(1, dt * 5.5));
    this.bodyRoot.rotation.x = -0.24;
    this.bodyRoot.rotation.z = Math.sin(this.time * 21) * 0.035;
    this.leftWing.rotation.z = 0.3;
    this.rightWing.rotation.z = -0.3;
    this.head.rotation.x = 0.24;
    if (this.stateTime > 0.62) {
      this.state = "vulnerable";
      this.stateTime = 0;
      this.vulnerableTimer = 4.25;
      this.vulnerable = true;
      this.poise = this.maxPoise;
      this.options.onSignal("crash");
    }
  }

  private updateVulnerable(dt: number): void {
    this.vulnerableTimer -= dt;
    this.position.y = this.options.terrainHeight(this.position.x, this.position.z) + 0.76;
    this.bodyRoot.rotation.x = -0.22 + Math.sin(this.time * 3.5) * 0.025;
    this.leftWing.rotation.z = 0.36 + Math.sin(this.time * 2) * 0.025;
    this.rightWing.rotation.z = -0.36 - Math.sin(this.time * 2) * 0.025;
    this.head.rotation.x = 0.25;
    if (this.vulnerableTimer <= 0) {
      this.vulnerable = false;
      this.state = "recover";
      this.stateTime = 0;
      this.attackCooldown = 1.2;
      this.options.onSignal("recovery");
    }
  }

  private updateDeath(dt: number): void {
    this.deathTimer += dt;
    const collapse = Math.min(1, this.deathTimer / 2.25);
    const ground = this.options.terrainHeight(this.position.x, this.position.z);
    this.position.y = Math.max(ground + 0.38, this.position.y - dt * (1.4 + collapse * 2.6));
    this.bodyRoot.rotation.x = Math.min(0.7, this.bodyRoot.rotation.x + dt * 0.34);
    this.bodyRoot.rotation.z = Math.sin(this.deathTimer * 2.8) * 0.045 * (1 - collapse);
    this.leftWing.rotation.z = Math.min(0.8, this.leftWing.rotation.z + dt * 0.35);
    this.rightWing.rotation.z = Math.max(-0.8, this.rightWing.rotation.z - dt * 0.35);
    for (const light of this.eyeLights) light.intensity = Math.max(0, light.intensity - dt * 0.9);
    if (this.deathTimer > 3.4 && this.visible) {
      this.visible = false;
      this.root.setEnabled(false);
    }
  }

  private animateWings(amplitude: number, speed: number): void {
    if (this.state === "crash" || this.state === "vulnerable" || this.state === "dead") return;
    const beat = Math.sin(this.time * speed);
    const fold = this.state === "windup" ? 0.24 : 0;
    this.leftWing.rotation.z = beat * amplitude + fold;
    this.rightWing.rotation.z = -beat * amplitude - fold;
    this.leftWing.rotation.x = Math.sin(this.time * speed * 0.5) * 0.035;
    this.rightWing.rotation.x = -Math.sin(this.time * speed * 0.5) * 0.035;
  }

  private updateEyeGlow(): void {
    const glow = this.vulnerable ? 1.65 : this.state === "windup" ? 1.2 : 0.54;
    for (const light of this.eyeLights) light.intensity = glow;
    this.bodyMaterials.eye.emissiveColor = this.vulnerable
      ? new Color3(1, 0.68, 0.25)
      : new Color3(0.95, 0.3, 0.035);
  }

  private facingPlayer(playerPosition: Vector3): number {
    const direction = playerPosition.subtract(this.position);
    return Math.atan2(direction.x, direction.z);
  }

  private updateRootTransform(): void {
    this.root.position.copyFrom(this.position);
    this.root.computeWorldMatrix(true);
  }

  private addEllipsoid(
    name: string,
    parent: TransformNode,
    center: Vector3,
    radii: Vector3,
    material: StandardMaterial,
    longitudeSegments: number,
    latitudeSegments: number,
    roughness: number,
  ): Mesh {
    const positions: number[] = [];
    const indices: number[] = [];
    for (let ring = 0; ring <= latitudeSegments; ring += 1) {
      const v = ring / latitudeSegments;
      const phi = Math.PI * v;
      for (let column = 0; column <= longitudeSegments; column += 1) {
        const u = column / longitudeSegments;
        const theta = 2 * Math.PI * u;
        const distortion = 1 + roughness * (Math.sin(theta * 3 + phi * 2) * 0.45 + Math.cos(theta * 5 - phi * 3) * 0.35);
        positions.push(
          center.x + Math.sin(phi) * Math.cos(theta) * radii.x * distortion,
          center.y + Math.cos(phi) * radii.y * distortion,
          center.z + Math.sin(phi) * Math.sin(theta) * radii.z * distortion,
        );
      }
    }
    for (let ring = 0; ring < latitudeSegments; ring += 1) {
      for (let column = 0; column < longitudeSegments; column += 1) {
        const a = ring * (longitudeSegments + 1) + column;
        const b = a + 1;
        const c = a + longitudeSegments + 1;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }
    return this.createMesh(name, parent, positions, indices, material);
  }

  private addTaperedTube(
    name: string,
    parent: TransformNode,
    points: readonly Vector3[],
    radii: readonly number[],
    material: StandardMaterial,
    sides = 6,
  ): Mesh {
    const positions: number[] = [];
    const indices: number[] = [];
    const axisUp = new Vector3(0, 1, 0);
    for (let segment = 0; segment < points.length; segment += 1) {
      const point = points[segment];
      const tangent = points[Math.min(points.length - 1, segment + 1)].subtract(points[Math.max(0, segment - 1)]).normalize();
      let side = Vector3.Cross(tangent, axisUp);
      if (side.lengthSquared() < 1e-6) side = Vector3.Cross(tangent, new Vector3(0, 0, 1));
      side.normalize();
      const other = Vector3.Cross(tangent, side).normalize();
      for (let vertex = 0; vertex < sides; vertex += 1) {
        const angle = (vertex / sides) * Math.PI * 2;
        const radius = radii[segment] ?? radii[radii.length - 1] ?? 0.1;
        const offset = side.scale(Math.cos(angle) * radius).add(other.scale(Math.sin(angle) * radius));
        positions.push(point.x + offset.x, point.y + offset.y, point.z + offset.z);
      }
    }
    for (let segment = 0; segment < points.length - 1; segment += 1) {
      for (let vertex = 0; vertex < sides; vertex += 1) {
        const next = (vertex + 1) % sides;
        const a = segment * sides + vertex;
        const b = segment * sides + next;
        const c = (segment + 1) * sides + vertex;
        const d = (segment + 1) * sides + next;
        indices.push(a, c, b, b, c, d);
      }
    }
    return this.createMesh(name, parent, positions, indices, material);
  }

  private addFeather(name: string, parent: TransformNode, base: Vector3, tip: Vector3, width: number, material: StandardMaterial): Mesh {
    const direction = tip.subtract(base);
    const side = new Vector3(-direction.z, 0, direction.x).normalize().scale(width * 0.5);
    const middle = Vector3.Lerp(base, tip, 0.52);
    const ridge = middle.add(new Vector3(0, width * 0.24, 0));
    const positions = [
      base.x + side.x, base.y, base.z + side.z,
      base.x - side.x, base.y, base.z - side.z,
      ridge.x, ridge.y, ridge.z,
      tip.x, tip.y, tip.z,
      middle.x + side.x * 0.45, middle.y, middle.z + side.z * 0.45,
      middle.x - side.x * 0.45, middle.y, middle.z - side.z * 0.45,
    ];
    const indices = [0, 4, 2, 4, 3, 2, 2, 3, 5, 5, 3, 1, 1, 3, 0];
    return this.createMesh(name, parent, positions, indices, material);
  }

  private addCustomPolygon(name: string, parent: TransformNode, points: readonly Vector3[], material: StandardMaterial): Mesh {
    const positions = points.flatMap((point) => [point.x, point.y, point.z]);
    const indices: number[] = [];
    for (let index = 1; index < points.length - 1; index += 1) indices.push(0, index, index + 1);
    const mesh = this.createMesh(name, parent, positions, indices, material);
    mesh.material = material;
    return mesh;
  }

  private createMesh(name: string, parent: TransformNode, positions: number[], indices: number[], material: StandardMaterial): Mesh {
    const mesh = new Mesh(name, this.options.scene);
    const normals = new Array<number>(positions.length).fill(0);
    VertexData.ComputeNormals(positions, indices, normals);
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.normals = normals;
    data.applyToMesh(mesh, true);
    mesh.parent = parent;
    mesh.material = material;
    mesh.isPickable = false;
    mesh.receiveShadows = true;
    this.meshes.push(mesh);
    return mesh;
  }

  private makeMaterial(name: string, base: Color3, emissive: Color3): StandardMaterial {
    const material = new StandardMaterial(name, this.options.scene);
    material.diffuseColor = base;
    material.emissiveColor = emissive;
    material.specularColor = new Color3(0.035, 0.04, 0.04);
    material.backFaceCulling = false;
    this.materials.push(material);
    return material;
  }

  private applyShadowCasting(): void {
    for (const mesh of this.meshes) {
      mesh.receiveShadows = true;
      if (mesh.getTotalVertices() > 140) this.options.shadows.addShadowCaster(mesh, true);
    }
  }
}

function easeInOutCubic(value: number): number {
  return value < 0.5 ? 4 * value * value * value : 1 - Math.pow(-2 * value + 2, 3) / 2;
}
