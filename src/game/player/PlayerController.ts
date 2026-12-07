import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { PhysicsCharacterController, CharacterSupportedState } from "@babylonjs/core/Physics/v2/characterController";
import type { Scene } from "@babylonjs/core/scene";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import type { Bone } from "@babylonjs/core/Bones/bone";
import { AssetManager, type AssetInstance } from "../core/AssetManager";
import type { InputFrame } from "../core/InputManager";
import { PlayerStats } from "../progression/PlayerStats";
import { canAffordAction, resolveIncomingDamage, type DamageResult } from "../systems/CombatMath";
import { PlayerAnimation, type Locomotion } from "./PlayerAnimation";

export type PlayerAttackKind = "light" | "heavy" | "jump";
export type PlayerActionState = "free" | "attacking" | "charging" | "dodging" | "guarding" | "parrying" | "staggered" | "dead";

export interface PlayerAttackState {
  readonly id: number;
  readonly kind: PlayerAttackKind;
  readonly charged: boolean;
  readonly damage: number;
  readonly reach: number;
  readonly radius: number;
  readonly forwardDot: number;
  readonly verticalTolerance: number;
  windowOpen: boolean;
  readonly hitIds: Set<string>;
}

export interface PlayerControllerOptions {
  readonly scene: Scene;
  readonly assets: AssetManager;
  readonly stats: PlayerStats;
  readonly shadows: ShadowGenerator;
  readonly startPosition: Vector3;
  readonly onWarning: (message: string) => void;
  readonly onAction: (message: string) => void;
}

const UP = new Vector3(0, 1, 0);
const GRAVITY = new Vector3(0, -22, 0);
const CAPSULE_HEIGHT = 1.7;
const CAPSULE_RADIUS = 0.31;
const FOOT_OFFSET = CAPSULE_HEIGHT * 0.5;

export class PlayerController {
  readonly stats: PlayerStats;
  readonly physics: PhysicsCharacterController;
  readonly visualRoot: TransformNode;
  readonly forward = new Vector3(0, 0, 1);
  swordRoot: TransformNode | null;
  shieldRoot: TransformNode | null;
  readonly animation: PlayerAnimation;
  readonly isRigged: boolean;

  actionState: PlayerActionState = "free";
  activeAttack: PlayerAttackState | null = null;
  guarding = false;
  parryWindow = 0;
  staggerTimer = 0;
  invulnerableTimer = 0;
  chargeTime = 0;
  canUseCombat = true;

  private readonly instance: AssetInstance | null;
  private facingYaw = 0;
  private attackSequence = 0;
  private dodgeTimer = 0;
  private dodgeDirection = new Vector3(0, 0, 1);
  private grounded = false;
  private timeSinceGrounded = 0;
  private actionFallbackTimer = 0;
  private usingFallbackAttackTiming = false;
  private jumpAnimationLock = 0;
  private actionWindowFallbackStart = 0;
  private actionWindowFallbackEnd = 0;
  private readonly colliderGroundDirection = new Vector3(0, -1, 0);
  private disposed = false;

  private constructor(
    private readonly options: PlayerControllerOptions,
    instance: AssetInstance | null,
    root: TransformNode,
    animations: PlayerAnimation,
    isRigged: boolean,
    swordRoot: TransformNode | null,
    shieldRoot: TransformNode | null,
  ) {
    this.stats = options.stats;
    this.instance = instance;
    this.visualRoot = root;
    this.animation = animations;
    this.isRigged = isRigged;
    this.swordRoot = swordRoot;
    this.shieldRoot = shieldRoot;
    this.syncEquipmentVisuals();
    const center = options.startPosition.add(new Vector3(0, FOOT_OFFSET + 0.04, 0));
    this.physics = new PhysicsCharacterController(center, {
      capsuleHeight: CAPSULE_HEIGHT,
      capsuleRadius: CAPSULE_RADIUS,
    }, options.scene);
    this.physics.up.copyFrom(UP);
    this.physics.maxSlopeCosine = Math.cos(48 * Math.PI / 180);
    this.physics.maxStepHeight = 0.36;
    this.physics.footOffset = FOOT_OFFSET;
    this.physics.keepDistance = 0.045;
    this.physics.keepContactTolerance = 0.12;
    this.physics.acceleration = 0.8;
    this.physics.maxAcceleration = 36;
    this.physics.maxCharacterSpeedForSolver = 12;
    this.physics.staticFriction = 0.3;
    this.physics.dynamicFriction = 0.85;
  }

  static async create(options: PlayerControllerOptions): Promise<PlayerController> {
    let instance: AssetInstance | null = null;
    let root: TransformNode;
    let animations: PlayerAnimation;
    let isRigged = false;
    let swordRoot: TransformNode | null = null;
    let shieldRoot: TransformNode | null = null;
    const fallbackMeshes: Mesh[] = [];

    try {
      instance = await options.assets.instantiate("player", {
        position: options.startPosition.clone(),
        namePrefix: "Wayfarer",
        cloneMaterials: true,
      });
      root = instance.root;
      for (const mesh of instance.meshes) {
        mesh.receiveShadows = true;
        mesh.isPickable = false;
        if (mesh.getTotalVertices() > 80) options.shadows.addShadowCaster(mesh, true);
      }
      isRigged = instance.skeletons.length > 0 && instance.animationGroups.length > 0;
      animations = new PlayerAnimation(instance.animationGroups, options.onWarning);
      const rightHand = instance.skeletons[0]?.bones.find((bone: Bone) => bone.name.toLowerCase() === "palm.r")?.getTransformNode();
      const leftHand = instance.skeletons[0]?.bones.find((bone: Bone) => bone.name.toLowerCase() === "palm.l")?.getTransformNode();
      if (rightHand) {
        const weapon = await options.assets.instantiate("sword", {
          parent: rightHand,
          position: new Vector3(0, -0.12, 0.06),
          scale: 0.25,
          rotationY: Math.PI * 0.5,
          namePrefix: "Wayfarer_Oathblade",
        });
        swordRoot = weapon.root;
      }
      if (leftHand) {
        const shield = await options.assets.instantiate("shield", {
          parent: leftHand,
          position: new Vector3(0, 0, 0),
          scale: 0.42,
          rotationY: Math.PI,
          namePrefix: "Wayfarer_Buckler",
        });
        shieldRoot = shield.root;
      }
      if (!isRigged) options.onWarning("The knight model loaded without a usable skeleton and clips; a local action fallback is active.");
    } catch (error) {
      options.onWarning("The local knight asset could not be loaded. A clearly marked, original low-poly fallback is active.");
      console.warn("Lantern Vale player asset failed to load; constructing visible fallback.", error);
      root = new TransformNode("Wayfarer · visibly degraded fallback", options.scene);
      animations = new PlayerAnimation([], options.onWarning);
      fallbackMeshes.push(...buildFallbackCharacter(options.scene, root));
      for (const mesh of fallbackMeshes) options.shadows.addShadowCaster(mesh, true);
      instance?.dispose();
      instance = null;
      swordRoot = null;
      shieldRoot = null;
    }

    return new PlayerController(options, instance, root, animations, isRigged, swordRoot, shieldRoot);
  }

  get position(): Vector3 {
    return this.physics.getPosition();
  }

  get feetPosition(): Vector3 {
    return this.physics.getPosition().subtract(UP.scale(FOOT_OFFSET));
  }

  get velocity(): Vector3 {
    return this.physics.getVelocity();
  }

  get isGrounded(): boolean {
    return this.grounded;
  }

  get isInvulnerable(): boolean {
    return this.invulnerableTimer > 0;
  }

  get isAlive(): boolean {
    return this.stats.isAlive;
  }

  get currentClipNames(): readonly string[] {
    return this.animation.availableClips;
  }

  update(input: InputFrame, cameraYaw: number, deltaSeconds: number): void {
    if (this.disposed) return;
    const dt = Math.min(0.05, Math.max(0, deltaSeconds));
    this.stats.update(dt);
    this.invulnerableTimer = Math.max(0, this.invulnerableTimer - dt);
    this.parryWindow = Math.max(0, this.parryWindow - dt);
    this.staggerTimer = Math.max(0, this.staggerTimer - dt);
    this.dodgeTimer = Math.max(0, this.dodgeTimer - dt);
    this.timeSinceGrounded += dt;
    this.actionFallbackTimer = Math.max(0, this.actionFallbackTimer - dt);
    this.jumpAnimationLock = Math.max(0, this.jumpAnimationLock - dt);
    this.actionWindowFallbackStart = Math.max(0, this.actionWindowFallbackStart - dt);
    this.actionWindowFallbackEnd = Math.max(0, this.actionWindowFallbackEnd - dt);

    const support = this.physics.checkSupport(dt, this.colliderGroundDirection);
    this.grounded = support.supportedState === CharacterSupportedState.SUPPORTED;
    if (this.grounded) this.timeSinceGrounded = 0;

    if (!this.stats.isAlive) {
      this.actionState = "dead";
      this.guarding = false;
      this.physics.setVelocity(new Vector3(0, Math.min(this.physics.getVelocity().y, 0), 0));
      this.physics.integrate(dt, support, GRAVITY);
      this.syncVisualFromPhysics();
      return;
    }

    if (this.staggerTimer > 0) {
      this.actionState = "staggered";
      this.guarding = false;
      this.integrateMotion(dt, support, Vector3.Zero());
      this.syncVisualFromPhysics();
      return;
    }

    if (this.actionState === "staggered" && this.staggerTimer <= 0) this.actionState = "free";
    if (this.actionState === "dodging") {
      this.updateDodge(dt, support);
      this.syncVisualFromPhysics();
      return;
    }
    if (this.actionState === "attacking") {
      if (this.usingFallbackAttackTiming) {
        if (this.actionWindowFallbackStart <= 0 && this.actionWindowFallbackEnd > 0 && this.activeAttack && !this.activeAttack.windowOpen) this.setAttackWindow(true);
        if (this.actionWindowFallbackEnd <= 0 && this.activeAttack?.windowOpen) this.setAttackWindow(false);
      }
      if (this.actionFallbackTimer <= 0 && this.activeAttack) this.finishAttack(this.activeAttack.id);
      this.guarding = false;
      this.integrateMotion(dt, support, this.desiredVelocity(input, cameraYaw, 0.28));
      this.syncVisualFromPhysics();
      return;
    }

    this.updateCharging(input, dt);
    if (this.actionState === "charging") {
      this.guarding = false;
      this.integrateMotion(dt, support, this.desiredVelocity(input, cameraYaw, 0.36));
      this.setFacingFromInput(input, cameraYaw, false);
      this.animation.playLocomotion("guard", 0.9);
      this.syncVisualFromPhysics();
      return;
    }

    if (input.dodgePressed && this.startDodge(input, cameraYaw)) {
      this.updateDodge(dt, support);
      this.syncVisualFromPhysics();
      return;
    }

    if (input.jumpPressed && this.tryJump(support)) {
      this.jumpAnimationLock = 0.38;
      this.animation.playAction("jump", { speed: 1.12, onEnd: () => { this.jumpAnimationLock = 0; } });
    }

    let startedAttack = false;
    if (input.heavyReleased && this.actionState === "free") {
      startedAttack = this.tryStartAttack("heavy", this.chargeTime >= 0.72, input, cameraYaw);
      this.chargeTime = 0;
    } else if (input.lightPressed && this.actionState === "free") {
      const attackKind: PlayerAttackKind = !this.grounded && this.timeSinceGrounded < 0.85 ? "jump" : "light";
      startedAttack = this.tryStartAttack(attackKind, false, input, cameraYaw);
    }

    if (startedAttack) {
      this.syncVisualFromPhysics();
      return;
    }

    if (input.parryPressed && this.actionState === "free" && this.stats.offHandEquipped) this.tryParry();
    if (this.parryWindow > 0) this.actionState = "parrying";
    else if (this.actionState === "parrying") this.actionState = "free";

    this.guarding = this.stats.offHandEquipped && input.guard && this.actionState === "free" && this.stats.stamina > 0;
    if (this.guarding) {
      this.stats.stamina = Math.max(0, this.stats.stamina - 10.5 * this.stats.guardCostMultiplier * dt);
      if (this.stats.stamina <= 0) {
        this.guarding = false;
        this.staggerTimer = 0.75;
        this.actionState = "staggered";
        this.options.onAction("Guard broken");
      }
    }

    const hasMoveInput = this.movementDirection(input, cameraYaw).lengthSquared() > 0.01;
    const sprinting = input.sprint && !this.guarding && hasMoveInput && this.actionState === "free" && this.stats.stamina > 0;
    const movementInput = sprinting ? input : { ...input, sprint: false };
    const wish = this.desiredVelocity(movementInput, cameraYaw, 1);
    if (sprinting) this.stats.stamina = Math.max(0, this.stats.stamina - 8 * dt);
    else if (!this.guarding && this.actionState === "free" && this.parryWindow <= 0) this.stats.restoreStamina(24, dt);
    this.integrateMotion(dt, support, wish);

    if (this.parryWindow > 0) this.animation.playLocomotion("guard", 1.12);
    else if (this.guarding) this.animation.playLocomotion("guard", 0.86);
    else if (this.jumpAnimationLock <= 0) this.updateLocomotionAnimation(wish, sprinting);
    this.setFacingFromInput(input, cameraYaw, wish.lengthSquared() > 0.03);
    this.syncVisualFromPhysics();
  }

  setFacingYaw(yaw: number, snap = false): void {
    this.facingYaw = yaw;
    this.forward.set(Math.sin(yaw), 0, Math.cos(yaw)).normalize();
    if (snap) this.visualRoot.rotation.y = yaw;
  }

  setPosition(position: Vector3): void {
    const center = position.add(new Vector3(0, FOOT_OFFSET + 0.04, 0));
    this.physics.setPosition(center);
    this.physics.setVelocity(Vector3.Zero());
    this.visualRoot.position.copyFrom(position);
    this.grounded = false;
    this.timeSinceGrounded = 0;
    this.activeAttack = null;
    this.actionState = "free";
    this.animation.cancelAction();
  }

  setInputEnabled(enabled: boolean): void {
    this.canUseCombat = enabled;
    if (!enabled) {
      this.guarding = false;
      this.chargeTime = 0;
      if (this.actionState === "charging") this.actionState = "free";
    }
  }

  syncEquipmentVisuals(): void {
    this.swordRoot?.setEnabled(this.stats.mainHandEquipped);
    this.shieldRoot?.setEnabled(this.stats.offHandEquipped);
    if (!this.stats.mainHandEquipped && this.activeAttack) {
      this.activeAttack.windowOpen = false;
      this.activeAttack = null;
      this.actionState = this.stats.isAlive ? "free" : "dead";
      this.actionFallbackTimer = 0;
      this.actionWindowFallbackStart = 0;
      this.actionWindowFallbackEnd = 0;
      this.usingFallbackAttackTiming = false;
      this.animation.cancelAction();
    }
    if (!this.stats.offHandEquipped) {
      this.guarding = false;
      this.parryWindow = 0;
      if (this.actionState === "parrying") this.actionState = "free";
    }
  }

  healAtShrine(): void {
    this.stats.rest();
    this.activeAttack = null;
    this.actionState = "free";
    this.animation.cancelAction();
    this.physics.setVelocity(Vector3.Zero());
  }

  receiveDamage(rawDamage: number): DamageResult {
    if (this.isInvulnerable || !this.stats.isAlive) {
      return { damage: 0, remainingGuardStamina: this.stats.stamina, blocked: false, parried: false, guardBroken: false };
    }
    const result = resolveIncomingDamage({
      rawDamage: rawDamage * (1 - this.stats.damageReduction),
      guarding: this.guarding,
      guardStamina: this.stats.stamina,
      guardCost: 13 * this.stats.guardCostMultiplier,
      parryWindow: this.parryWindow > 0,
    });
    this.stats.stamina = result.remainingGuardStamina;
    if (result.damage > 0) {
      this.stats.takeDamage(result.damage);
      if (result.guardBroken) {
        this.guarding = false;
        this.staggerTimer = 1.05;
        this.actionState = "staggered";
        this.activeAttack = null;
        this.animation.cancelAction();
      } else if (!result.blocked) {
        this.staggerTimer = 0.22;
        this.actionState = "staggered";
        this.activeAttack = null;
        this.animation.cancelAction();
      }
    }
    return result;
  }

  applyStagger(duration: number): void {
    if (!this.stats.isAlive) return;
    this.staggerTimer = Math.max(this.staggerTimer, duration);
    this.actionState = "staggered";
    this.guarding = false;
    this.activeAttack = null;
    this.animation.cancelAction();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.animation.stop();
    this.physics.dispose();
    if (this.instance) this.instance.dispose();
    else this.visualRoot.dispose(false, true);
  }

  private updateCharging(input: InputFrame, _dt: number): void {
    if (input.heavyHeld && (this.actionState === "free" || this.actionState === "charging")) {
      this.chargeTime = Math.min(1.45, this.chargeTime + _dt);
      this.actionState = "charging";
    }
    if (input.heavyReleased && this.actionState === "charging") this.actionState = "free";
  }

  private tryStartAttack(kind: PlayerAttackKind, charged: boolean, input: InputFrame, cameraYaw: number): boolean {
    if (!this.canUseCombat || this.actionState !== "free" || !this.stats.isAlive) return false;
    if (!this.stats.mainHandEquipped) {
      this.options.onAction("Equip a weapon before attacking");
      return false;
    }
    const staminaCost = kind === "light" ? 13 : kind === "jump" ? 17 : charged ? 31 : 25;
    if (!canAffordAction(this.stats.stamina, staminaCost) || !this.stats.spendStamina(staminaCost)) {
      this.options.onAction("Not enough stamina");
      return false;
    }

    this.guarding = false;
    this.setFacingFromInput(input, cameraYaw, Math.hypot(input.moveX, input.moveZ) > 0.08);
    this.actionState = "attacking";
    this.attackSequence += 1;
    const reach = kind === "light" ? 2.2 : kind === "jump" ? 2.5 : 2.35;
    const damage = this.stats.attackPower * (kind === "light" ? 1 : kind === "jump" ? 1.35 : charged ? 1.7 : 1.32);
    const attack: PlayerAttackState = {
      id: this.attackSequence,
      kind,
      charged,
      damage,
      reach,
      radius: kind === "light" ? 0.42 : 0.55,
      forwardDot: kind === "light" ? 0.08 : -0.02,
      verticalTolerance: kind === "jump" ? 2.2 : 1.5,
      windowOpen: false,
      hitIds: new Set<string>(),
    };
    this.activeAttack = attack;
    const animationName = kind === "light" ? "attack" : "heavy";
    const animationSpeed = kind === "light" ? 1.15 : charged ? 0.83 : 0.96;
    const activeStart = kind === "light" ? 0.36 : 0.44;
    const activeEnd = kind === "light" ? 0.6 : 0.68;
    const action = this.animation.playAction(animationName, {
      speed: animationSpeed,
      activeStart,
      activeEnd,
      onActiveStart: () => this.setAttackWindow(true),
      onActiveEnd: () => this.setAttackWindow(false),
      onEnd: () => this.finishAttack(attack.id),
    });

    if (action) {
      this.usingFallbackAttackTiming = false;
      this.actionFallbackTimer = action.duration;
    } else {
      this.usingFallbackAttackTiming = true;
      this.actionFallbackTimer = kind === "light" ? 0.58 : 0.88;
      this.actionWindowFallbackStart = kind === "light" ? 0.18 : 0.34;
      this.actionWindowFallbackEnd = kind === "light" ? 0.33 : 0.5;
    }
    return true;
  }

  private startDodge(input: InputFrame, cameraYaw: number): boolean {
    if (!this.canUseCombat || this.actionState !== "free" || !this.stats.spendStamina(22)) {
      if (this.stats.stamina < 22) this.options.onAction("Not enough stamina to roll");
      return false;
    }
    const wish = this.movementDirection(input, cameraYaw);
    this.dodgeDirection = wish.lengthSquared() > 0.01 ? wish.normalize() : this.forward.clone();
    this.facingYaw = Math.atan2(this.dodgeDirection.x, this.dodgeDirection.z);
    this.forward.copyFrom(this.dodgeDirection);
    this.actionState = "dodging";
    this.dodgeTimer = 0.56;
    this.invulnerableTimer = 0.31;
    this.activeAttack = null;
    this.animation.playAction("dodge", { speed: 1.2, onEnd: () => { if (this.actionState === "dodging") this.actionState = "free"; } });
    return true;
  }

  private updateDodge(dt: number, support: ReturnType<PhysicsCharacterController["checkSupport"]>): void {
    const speedCurve = this.dodgeTimer > 0.31 ? 1 : Math.max(0.18, this.dodgeTimer / 0.31);
    const desired = this.dodgeDirection.scale(9.5 * speedCurve);
    const current = this.physics.getVelocity();
    current.x = desired.x;
    current.z = desired.z;
    if (this.grounded && current.y < 0) current.y = 0;
    this.physics.setVelocity(current);
    this.physics.integrate(dt, support, GRAVITY);
    if (this.dodgeTimer <= 0) {
      this.actionState = "free";
      this.invulnerableTimer = 0;
    }
  }

  private tryJump(support: ReturnType<PhysicsCharacterController["checkSupport"]>): boolean {
    if (support.supportedState !== CharacterSupportedState.SUPPORTED && this.timeSinceGrounded > 0.14) return false;
    if (!this.stats.spendStamina(7)) return false;
    const velocity = this.physics.getVelocity();
    velocity.y = 7.4;
    this.physics.setVelocity(velocity);
    this.grounded = false;
    this.timeSinceGrounded = 0.15;
    return true;
  }

  private tryParry(): void {
    if (!this.canUseCombat || !this.stats.offHandEquipped || this.actionState !== "free" || !this.stats.spendStamina(7)) return;
    this.parryWindow = 0.24;
    this.actionState = "parrying";
    this.options.onAction("Parry ready");
  }

  private integrateMotion(
    dt: number,
    support: ReturnType<PhysicsCharacterController["checkSupport"]>,
    desired: Vector3,
  ): void {
    const current = this.physics.getVelocity();
    const target = desired;
    if (support.supportedState === CharacterSupportedState.SUPPORTED || support.isSurfaceDynamic) {
      if (current.y < 0) current.y = 0;
      const surfaceNormal = support.averageSurfaceNormal.lengthSquared() > 0.2 ? support.averageSurfaceNormal : UP;
      const result = this.physics.calculateMovement(
        dt,
        this.forward,
        surfaceNormal,
        current,
        support.averageSurfaceVelocity,
        target,
        UP,
      );
      if (this.grounded && result.y < 0) result.y = 0;
      this.physics.setVelocity(result);
    } else {
      const horizontalAcceleration = 1 - Math.exp(-dt * 7.2);
      current.x += (target.x - current.x) * horizontalAcceleration;
      current.z += (target.z - current.z) * horizontalAcceleration;
      this.physics.setVelocity(current);
    }
    this.physics.integrate(dt, support, GRAVITY);
  }

  private desiredVelocity(input: InputFrame, cameraYaw: number, speedScale: number): Vector3 {
    const direction = this.movementDirection(input, cameraYaw);
    if (direction.lengthSquared() <= 0.001) return Vector3.Zero();
    const speed = this.guarding ? 1.85 : input.sprint && this.actionState === "free" ? 6.35 : 3.95;
    return direction.scale(speed * speedScale);
  }

  private movementDirection(input: InputFrame, cameraYaw: number): Vector3 {
    const forward = new Vector3(Math.sin(cameraYaw), 0, Math.cos(cameraYaw));
    const right = new Vector3(forward.z, 0, -forward.x);
    const direction = forward.scale(input.moveZ).add(right.scale(input.moveX));
    return direction.lengthSquared() > 1 ? direction.normalize() : direction;
  }

  private updateLocomotionAnimation(wish: Vector3, sprinting: boolean): void {
    const speed = Math.hypot(this.physics.getVelocity().x, this.physics.getVelocity().z);
    let state: Locomotion = "idle";
    if (wish.lengthSquared() > 0.04) state = sprinting ? "run" : "walk";
    this.animation.playLocomotion(state, state === "run" ? Math.max(0.84, speed / 4.5) : state === "walk" ? Math.max(0.8, speed / 3.2) : 1);
  }

  private setFacingFromInput(input: InputFrame, cameraYaw: number, allowMoveFacing: boolean): void {
    const direction = allowMoveFacing ? this.movementDirection(input, cameraYaw) : Vector3.Zero();
    if (direction.lengthSquared() > 0.03 && this.actionState !== "attacking" && this.actionState !== "dodging") {
      this.facingYaw = Math.atan2(direction.x, direction.z);
      this.forward.set(direction.x, 0, direction.z).normalize();
    }
  }

  private syncVisualFromPhysics(): void {
    const position = this.physics.getPosition();
    this.visualRoot.position.set(position.x, position.y - FOOT_OFFSET - 0.04, position.z);
    this.visualRoot.rotationQuaternion = null;
    this.visualRoot.rotation.y = this.facingYaw;
    this.visualRoot.computeWorldMatrix(true);
    if (position.y < -18) {
      this.options.onWarning("The wayfarer slipped below the terrain and was returned to the nearest ledge.");
      this.setPosition(this.options.startPosition.clone());
    }
  }

  private setAttackWindow(open: boolean): void {
    if (this.activeAttack) this.activeAttack.windowOpen = open;
  }

  private finishAttack(id: number): void {
    if (this.activeAttack?.id !== id) return;
    this.setAttackWindow(false);
    this.activeAttack = null;
    this.actionState = this.stats.isAlive ? "free" : "dead";
    this.actionFallbackTimer = 0;
    this.usingFallbackAttackTiming = false;
  }
}

function buildFallbackCharacter(scene: Scene, root: TransformNode): Mesh[] {
  const pieces: Mesh[] = [];
  const armor = new StandardMaterial("Fallback Wayfarer · iron", scene);
  armor.diffuseColor = new Color3(0.22, 0.28, 0.28);
  armor.emissiveColor = new Color3(0.02, 0.03, 0.03);
  const cloth = new StandardMaterial("Fallback Wayfarer · weathered cloth", scene);
  cloth.diffuseColor = new Color3(0.31, 0.21, 0.14);
  const brass = new StandardMaterial("Fallback Wayfarer · brass", scene);
  brass.diffuseColor = new Color3(0.57, 0.39, 0.16);
  const head = MeshBuilder.CreatePolyhedron("Fallback Wayfarer · hooded head", { type: 1, size: 0.34 }, scene);
  head.position.y = 1.44;
  head.material = cloth;
  const chest = MeshBuilder.CreatePolyhedron("Fallback Wayfarer · breastplate", { type: 1, size: 0.55 }, scene);
  chest.position.y = 0.97;
  chest.scaling.set(0.83, 1.14, 0.64);
  chest.material = armor;
  const cloak = MeshBuilder.CreatePolyhedron("Fallback Wayfarer · mantle", { type: 0, size: 0.58 }, scene);
  cloak.position.set(0, 0.82, -0.26);
  cloak.scaling.set(0.85, 1.1, 0.34);
  cloak.material = cloth;
  const rightArm = MeshBuilder.CreateBox("Fallback Wayfarer · right vambrace", { width: 0.2, height: 0.64, depth: 0.24 }, scene);
  rightArm.position.set(0.43, 0.95, 0.03);
  rightArm.rotation.z = -0.18;
  rightArm.material = armor;
  const leftArm = rightArm.clone("Fallback Wayfarer · left vambrace");
  leftArm.position.x = -0.43;
  leftArm.material = armor;
  const sword = MeshBuilder.CreatePolyhedron("Fallback Wayfarer · blade", { type: 1, size: 0.12 }, scene);
  sword.position.set(0.56, 0.9, 0.2);
  sword.scaling.set(0.45, 3.8, 0.46);
  sword.rotation.z = -0.2;
  sword.material = brass;
  for (const mesh of [head, chest, cloak, rightArm, leftArm, sword]) {
    mesh.parent = root;
    mesh.isPickable = false;
    pieces.push(mesh);
  }
  return pieces;
}
