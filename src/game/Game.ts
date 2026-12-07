import HavokPhysics from "@babylonjs/havok";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Engine } from "@babylonjs/core/Engines/engine";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { Scene } from "@babylonjs/core/scene";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import "@babylonjs/core/Physics/physicsEngineComponent";
import { HavokPlugin } from "@babylonjs/core/Physics/v2/Plugins/havokPlugin";
import { AssetManager, type AssetKey } from "./core/AssetManager";
import { InputManager, type InputFrame } from "./core/InputManager";
import { REGION_LOCATIONS } from "./data/Region01";
import { BESTIARY } from "./data/Bestiary";
import { EnemyManager } from "./enemies/EnemyManager";
import { MinokawaBoss, type BossAttackEvent } from "./enemies/MinokawaBoss";
import type { WolfAttackEvent } from "./enemies/ValeWolf";
import { ThirdPersonCamera, type CameraTarget } from "./camera/ThirdPersonCamera";
import { LanternSystem } from "./lantern/LanternSystem";
import { PlayerController } from "./player/PlayerController";
import { PlayerStats, type EquipmentSlot } from "./progression/PlayerStats";
import { canEquipSkill, skillById, unlockSkill } from "./progression/LanternSkillPaths";
import type { GameSettings } from "./ui/GameSettings";
import { getDesktopBridge } from "./platform/DesktopBridge";
import { SaveManager } from "./progression/SaveManager";
import { isInsideAttackVolume } from "./systems/CombatMath";
import { HUD } from "./ui/HUD";
import { WorldBuilder, type CheckpointSite, type WorldBuildResult } from "./world/WorldBuilder";

const START_LOCATION_ID = "ashen-gate";
const BOSS_TARGET_ID = "minokawa";
const BESTIARY_IDS = new Set(BESTIARY.map((entry) => entry.id));
const WARM_ASSETS: readonly AssetKey[] = [
  "player", "wolf", "sword", "shield",
  "treeA", "treeB", "deadTree", "mossRockA", "mossRockB", "stump",
  "house", "belfry", "well", "bonfire", "barrel", "fence", "entrance",
  "entranceTall", "stoneWall", "stoneFloor", "brokenColumn", "torch",
];

export class LanternValeGame {
  readonly engine: Engine;
  readonly scene: Scene;
  readonly stats = new PlayerStats();

  private readonly input: InputManager;
  private readonly saveManager = new SaveManager();
  private menuCamera: FreeCamera | null = null;
  private initializationPromise: Promise<void> | null = null;
  private readonly shadowGenerator: ShadowGenerator;
  private readonly sunlight: DirectionalLight;
  private assets!: AssetManager;
  private world!: WorldBuildResult;
  private player!: PlayerController;
  private camera!: ThirdPersonCamera;
  private enemies!: EnemyManager;
  private boss!: MinokawaBoss;
  private lantern!: LanternSystem;
  private readonly knownLocations = new Set<string>([START_LOCATION_ID]);
  private readonly foundDiscoveries = new Set<string>();
  private readonly discoveredCreatures = new Set<string>();
  private readonly knownCreatureWeaknesses = new Set<string>();
  private readonly lanternRevealedCreatures = new Set<string>();
  private readonly defeatedEnemies = new Set<string>();
  private currentLocationId = START_LOCATION_ID;
  private currentCheckpointId = START_LOCATION_ID;
  private currentPrompt: string | null = null;
  private lockedTargetId: string | null = null;
  private bossCameraTarget: CameraTarget | null = null;
  private gameStarted = false;
  private paused = false;
  private notesOpen = false;
  private endingModal = false;
  private bossDefeated = false;
  private disposed = false;
  private startedRenderLoop = false;
  private elapsed = 0;
  private hudTimer = 0;
  private saveTimer = 0;
  private deathTimer = 0;
  private deathNoticeShown = false;
  private combatAttentionTimer = 0;
  private abilityCooldownTimer = 0;
  private wardUiTimer = 0;
  private loadingProgress = 0;
  private awaitingPointerCaptureClick = true;
  private readonly onCanvasPointerDownBound = (event: PointerEvent): void => this.handleCanvasPointerDown(event);
  private readonly onPointerLockChangeBound = (): void => {
    this.awaitingPointerCaptureClick = document.pointerLockElement !== this.canvas;
    this.updateMouseCaptureHint();
  };
  private readonly onPointerLockErrorBound = (): void => {
    this.awaitingPointerCaptureClick = true;
    this.updateMouseCaptureHint();
  };

  private get root(): HTMLElement {
    return this.canvas.closest<HTMLElement>("#game-root") ?? this.canvas.parentElement ?? document.body;
  }

  private constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly hud: HUD,
    engine: Engine,
    scene: Scene,
  ) {
    this.engine = engine;
    this.scene = scene;
    this.input = new InputManager(canvas);
    this.input.setUiMode(true);
    this.canvas.addEventListener("pointerdown", this.onCanvasPointerDownBound);
    document.addEventListener("pointerlockchange", this.onPointerLockChangeBound);
    document.addEventListener("pointerlockerror", this.onPointerLockErrorBound);

    this.scene.clearColor = new Color4(0.045, 0.056, 0.054, 1);
    this.menuCamera = new FreeCamera("Vale · menu camera", new Vector3(0, 4, -8), this.scene);
    this.menuCamera.setTarget(Vector3.Zero());
    this.menuCamera.inputs.clear();
    this.scene.activeCamera = this.menuCamera;
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogDensity = 0.0031;
    this.scene.fogColor = new Color3(0.23, 0.29, 0.28);
    this.scene.skipPointerMovePicking = true;

    const skyFill = new HemisphericLight("Vale · cold overcast", Vector3.Up(), this.scene);
    skyFill.intensity = 0.62;
    skyFill.diffuse = new Color3(0.67, 0.75, 0.77);
    skyFill.groundColor = new Color3(0.16, 0.19, 0.18);
    skyFill.specular = new Color3(0.14, 0.16, 0.16);

    this.sunlight = new DirectionalLight("Vale · broken dawn", new Vector3(-0.47, -1, 0.32), this.scene);
    this.sunlight.position.set(42, 72, -34);
    this.sunlight.intensity = 1.35;
    this.sunlight.diffuse = new Color3(0.93, 0.84, 0.68);
    this.sunlight.specular = new Color3(0.8, 0.71, 0.55);

    this.shadowGenerator = new ShadowGenerator(1024, this.sunlight);
    this.shadowGenerator.useBlurExponentialShadowMap = true;
    this.shadowGenerator.blurKernel = 18;
    this.shadowGenerator.bias = 0.00045;
    this.shadowGenerator.normalBias = 0.025;
    this.shadowGenerator.setDarkness(0.34);

    this.hud.onStart = () => this.start();
    this.hud.onResume = () => this.resume();
    this.hud.onNewJourney = () => this.beginNewJourney();
    this.hud.onUseFlask = () => this.useFlask(true);
    this.hud.onToggleNotes = () => this.toggleNotes();
    this.hud.onUnlockSkill = (skillId) => this.unlockLanternSkill(skillId);
    this.hud.onEquipAbility = (skillId) => this.equipLanternAbility(skillId);
    this.hud.onEquipmentChange = (slot, equipped) => this.setEquipment(slot, equipped);
    this.hud.onUseAbility = () => this.useEquippedAbility();
    this.hud.onSettingsChange = (settings, changedKey) => this.applySettings(settings, changedKey ?? null);
    this.hud.onRebind = (action, code) => this.input.setBinding(action, code);
    this.hud.onResetBindings = () => this.input.resetBindings();
    this.hud.onEndingReturn = () => this.returnFromEnding();
  }

  static async create(canvas: HTMLCanvasElement, hud: HUD): Promise<LanternValeGame> {
    const engine = new Engine(canvas, true, {
      preserveDrawingBuffer: false,
      stencil: true,
      antialias: true,
      powerPreference: "high-performance",
    }, true);
    engine.setHardwareScalingLevel(Math.min(1.65, Math.max(1, window.devicePixelRatio / 1.35)));
    const scene = new Scene(engine);
    const game = new LanternValeGame(canvas, hud, engine, scene);
    try {
      hud.setReady(game.saveManager.load() !== null);
      game.input.setEnabled(true);
      game.startRenderLoop();
      return game;
    } catch (error) {
      game.dispose();
      throw error;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.input.dispose();
    this.canvas.removeEventListener("pointerdown", this.onCanvasPointerDownBound);
    document.removeEventListener("pointerlockchange", this.onPointerLockChangeBound);
    document.removeEventListener("pointerlockerror", this.onPointerLockErrorBound);
    this.hud.dispose();
    this.menuCamera?.dispose();
    this.menuCamera = null;
    this.lantern?.dispose();
    this.enemies?.dispose();
    this.boss?.dispose();
    this.player?.dispose();
    this.camera?.dispose();
    this.world?.dispose();
    this.shadowGenerator.dispose();
    this.scene.dispose();
    this.engine.dispose();
  }

  private async initialize(): Promise<void> {
    this.hud.setLoading(3, "Waking the Havok beneath the vale");
    const havok = await HavokPhysics();
    const physics = new HavokPlugin(true, havok);
    if (!this.scene.enablePhysics(new Vector3(0, -22, 0), physics)) {
      throw new Error("The Havok physics engine could not be enabled in this browser.");
    }

    this.assets = new AssetManager(this.scene);
    this.assets.onWarning = (message) => this.hud.showNotice(message);
    this.assets.onProgress = (completed, total, assetName) => {
      if (total <= 0) return;
      const progress = 5 + Math.min(1, completed / total) * 30;
      this.loadingProgress = Math.max(this.loadingProgress, progress);
      this.hud.setLoading(this.loadingProgress, `Unsealing ${assetName.replace(/([A-Z])/g, " $1").toLowerCase()}`);
    };
    this.hud.setLoading(5, "Gathering local models and animation");
    await this.assets.warm(WARM_ASSETS);

    this.hud.setLoading(Math.max(this.loadingProgress, 37), "Raising the old stones");
    const worldBuilder = new WorldBuilder(this.scene, this.assets, this.shadowGenerator, (message) => this.hud.showNotice(message));
    this.world = await worldBuilder.build();
    this.hud.setLoading(63, "Tracing the roads through the mist");

    const saved = this.saveManager.load();
    if (saved) this.stats.load(saved.stats);
    this.currentCheckpointId = saved?.checkpointId ?? START_LOCATION_ID;
    if (!this.world.checkpoints.some((checkpoint) => checkpoint.id === this.currentCheckpointId)) {
      this.currentCheckpointId = START_LOCATION_ID;
    }
    this.knownLocations.clear();
    for (const id of saved?.discoveredLocations ?? [START_LOCATION_ID]) this.knownLocations.add(id);
    this.knownLocations.add(START_LOCATION_ID);
    this.foundDiscoveries.clear();
    for (const id of saved?.foundDiscoveries ?? []) {
      this.foundDiscoveries.add(id);
      this.world.setDiscoveryFound(id);
    }
    if (saved?.shortcutOpened) {
      this.foundDiscoveries.add("pale-causeway");
      this.world.setDiscoveryFound("pale-causeway");
    }
    this.discoveredCreatures.clear();
    for (const id of saved?.discoveredCreatures ?? []) this.discoveredCreatures.add(id);
    this.knownCreatureWeaknesses.clear();
    for (const id of saved?.knownCreatureWeaknesses ?? []) this.knownCreatureWeaknesses.add(id);
    this.lanternRevealedCreatures.clear();
    for (const id of saved?.lanternRevealedCreatures ?? []) this.lanternRevealedCreatures.add(id);
    this.defeatedEnemies.clear();
    for (const id of saved?.defeatedEnemies ?? []) this.defeatedEnemies.add(id);
    this.bossDefeated = saved?.bossDefeated ?? false;
    if (this.defeatedEnemies.size > 0) {
      this.discoveredCreatures.add("vale-wolf");
      this.knownCreatureWeaknesses.add("vale-wolf");
    }
    if (this.bossDefeated) {
      this.discoveredCreatures.add("minokawa");
      this.knownCreatureWeaknesses.add("minokawa");
      this.lanternRevealedCreatures.add("minokawa");
    }

    const spawn = this.spawnPosition(this.currentCheckpointId);
    this.player = await PlayerController.create({
      scene: this.scene,
      assets: this.assets,
      stats: this.stats,
      shadows: this.shadowGenerator,
      startPosition: spawn,
      onWarning: (message) => this.hud.showNotice(message),
      onAction: (message) => this.hud.showToast(message, 1200),
    });
    this.camera = new ThirdPersonCamera(this.scene, this.canvas, this.player.feetPosition);
    this.menuCamera?.dispose();
    this.menuCamera = null;
    this.applySettings(this.hud.settings, null);

    this.boss = new MinokawaBoss({
      scene: this.scene,
      center: this.world.bossCenter,
      terrainHeight: (x, z) => this.world.terrain.heightAt(x, z),
      shadows: this.shadowGenerator,
      onAttack: (event) => this.handleBossAttack(event),
      onSignal: (signal) => this.handleBossSignal(signal),
    });
    const boss = this.boss;
    this.bossCameraTarget = {
      id: BOSS_TARGET_ID,
      get position(): Vector3 { return boss.position; },
    };
    if (this.bossDefeated) {
      this.boss.alive = false;
      this.boss.health = 0;
      this.boss.state = "dead";
      this.boss.root.setEnabled(false);
    }

    this.enemies = new EnemyManager({
      scene: this.scene,
      assets: this.assets,
      shadows: this.shadowGenerator,
      terrainHeight: (x, z) => this.world.terrain.heightAt(x, z),
      onAttack: (event) => this.handleWolfAttack(event),
      onDeath: (id, position) => this.handleEnemyDeath(id, position),
      onWarning: (message) => this.hud.showNotice(message),
    });
    this.lantern = new LanternSystem({
      scene: this.scene,
      player: this.player,
      stats: this.stats,
      enemies: this.enemies,
      boss: this.boss,
      world: this.world,
      hud: this.hud,
      onDiscovery: (id) => {
        this.foundDiscoveries.add(id);
        this.hud.setFoundDiscoveries([...this.foundDiscoveries]);
        this.persistProgress();
      },
      onResourceChange: () => this.refreshHud(),
    });
    await this.enemies.spawnRegion01([...this.defeatedEnemies]);

    this.currentLocationId = this.nearestLocation(this.player.feetPosition)?.id ?? START_LOCATION_ID;
    this.knownLocations.add(this.currentLocationId);
    this.hud.setKnownLocations([...this.knownLocations]);
    this.hud.setFoundDiscoveries([...this.foundDiscoveries]);
    this.hud.setBestiaryProgress([...this.discoveredCreatures], [...this.knownCreatureWeaknesses], [...this.lanternRevealedCreatures]);
    this.hud.setBossDefeated(this.bossDefeated);
    this.hud.setBindings(this.input.getBindings());
    this.hud.setRegion(this.currentLocationId);
    const initialLocation = REGION_LOCATIONS.find((location) => location.id === this.currentLocationId);
    if (initialLocation) this.hud.setObjective(initialLocation.objective);
    this.hud.setLantern(false, "DORMANT");
    this.refreshHud();
    this.hud.setLoading(100, "The road is open");
    this.hud.setReady(Boolean(saved));
    // Input stays live for title-screen keyboard/gamepad focus navigation; gameplay is gated by gameStarted.
    this.input.setEnabled(true);
  }

  private startRenderLoop(): void {
    if (this.startedRenderLoop) return;
    this.startedRenderLoop = true;
    this.engine.runRenderLoop(() => this.renderFrame());
  }

  private renderFrame(): void {
    if (this.disposed) return;
    const dt = Math.min(0.05, Math.max(0, this.engine.getDeltaTime() / 1000));
    if (this.gameStarted) {
      const input = this.input.readFrame();
      this.handleMenuInput(input);
      if (!this.paused && !this.notesOpen && !this.endingModal) this.updateGame(input, dt);
      else if (this.endingModal && this.bossDefeated) this.boss.update(this.player.feetPosition, dt);
    } else {
      const input = this.input.readFrame();
      this.hud.navigateMainMenu(input.targetPreviousPressed, input.targetNextPressed, input.jumpPressed || input.interactPressed);
    }
    this.scene.render();
  }

  private updateGame(input: InputFrame, dt: number): void {
    this.elapsed += dt;
    this.hudTimer += dt;
    this.saveTimer += dt;
    this.abilityCooldownTimer = Math.max(0, this.abilityCooldownTimer - dt);
    this.wardUiTimer = Math.max(0, this.wardUiTimer - dt);

    this.camera.update(this.player.feetPosition, input.mouseDeltaX, input.mouseDeltaY, input.cameraDeltaX, input.cameraDeltaY, dt);
    this.updateTargetInput(input);
    this.player.update(input, this.camera.yaw, dt);
    this.faceLockedTarget();

    if (input.lanternTogglePressed) this.lantern.toggle();
    if (input.lanternPulsePressed) this.pulseLantern();
    if (input.quickHealPressed) this.useFlask();
    if (input.abilityPressed) this.useEquippedAbility();
    if (input.interactPressed) this.interact();

    const playerPosition = this.player.feetPosition;
    this.lantern.update(dt);
    this.enemies.update(playerPosition, dt);
    if (!this.bossDefeated && this.isBossInRange(playerPosition, 32)) this.boss.update(playerPosition, dt);
    this.resolvePlayerAttack();
    this.updateRegion(playerPosition);
    this.updateInteractionPrompt(playerPosition);
    this.refreshLockTarget();

    if (this.enemies.enemies.some((enemy) => enemy.canBeLockedOn && Vector3.DistanceSquared(enemy.position, playerPosition) < 20 * 20)) {
      this.discoverCreature("vale-wolf");
    }
    if (this.boss.alive && this.boss.state !== "dormant") this.discoverCreature("minokawa");
    const threatened = Boolean(this.lockedTargetId)
      || this.player.activeAttack !== null
      || this.enemies.enemies.some((enemy) => enemy.canBeLockedOn && (enemy.state !== "idle" || Vector3.DistanceSquared(enemy.position, playerPosition) < 11 * 11))
      || (this.boss.alive && this.boss.state !== "dormant");
    if (threatened) this.combatAttentionTimer = 5.5;
    else this.combatAttentionTimer = Math.max(0, this.combatAttentionTimer - dt);
    this.hud.setCombatMode(this.combatAttentionTimer > 0);

    if (!this.player.isAlive) this.updateDeath(dt);
    else if (this.deathTimer > 0) {
      this.deathTimer = 0;
      this.deathNoticeShown = false;
    }

    if (this.hudTimer >= 0.11) {
      this.hudTimer = 0;
      this.hud.setAbilityState(this.abilityCooldownTimer);
      this.hud.setWardRemaining(this.wardUiTimer);
      this.refreshHud();
    }
    if (this.saveTimer >= 18) {
      this.saveTimer = 0;
      this.persistProgress();
    }
  }

  private handleMenuInput(input: InputFrame): void {
    if (this.endingModal) return;
    if (this.notesOpen) {
      if (input.pausePressed || input.notesPressed || input.dodgePressed) {
        this.closeNotes();
        return;
      }
      this.hud.navigateLedger(input.targetPreviousPressed, input.targetNextPressed, input.jumpPressed || input.interactPressed, false);
      return;
    }
    if (this.paused) {
      if (input.notesPressed) {
        this.toggleNotes();
        return;
      }
      if (input.pausePressed || input.dodgePressed) {
        this.togglePause();
        return;
      }
      this.hud.navigatePause(input.targetPreviousPressed, input.targetNextPressed, input.jumpPressed || input.interactPressed);
      return;
    }
    if (input.notesPressed) this.toggleNotes();
    if (input.pausePressed) this.togglePause();
  }

  private beginNewJourney(): void {
    this.saveManager.clear();
    this.start();
  }

  private applySettings(settings: Readonly<GameSettings>, changedKey: keyof GameSettings | null = null): void {
    const renderScale = settings.renderScale;
    const hardwareScale = Math.min(1.8, Math.max(1, window.devicePixelRatio / (1.35 * renderScale)));
    this.engine.setHardwareScalingLevel(hardwareScale);
    this.engine.resize();
    this.camera?.setSensitivities(settings.mouseSensitivity, settings.cameraSensitivity);
    this.root.style.setProperty("--ui-scale", String(settings.uiScale));
    const desktop = getDesktopBridge();
    if (desktop) {
      if (changedKey === null || changedKey === "displayResolution") {
        void desktop.setDisplayResolution(settings.displayResolution).catch(() => this.hud.showToast("That display resolution could not be applied; the previous size remains active."));
      }
      if (changedKey === null || changedKey === "displayMode") {
        void desktop.setDisplayMode(settings.displayMode).catch(() => this.hud.showToast("That display mode could not be applied; the window remains in its previous mode."));
      }
    } else if (changedKey === "displayMode" && settings.displayMode === "borderless" && !document.fullscreenElement) {
      void this.root.requestFullscreen().catch(() => {
        this.hud.showToast("Fullscreen is not available in this browser context.");
        this.hud.syncBrowserDisplayMode();
      });
    } else if (changedKey === "displayMode" && settings.displayMode === "windowed" && document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {
        this.hud.showToast("Fullscreen could not be closed from this browser context.");
        this.hud.syncBrowserDisplayMode();
      });
    }
    if (settings.mouseLookMode === "drag") this.releasePointerLock();
    this.updateMouseCaptureHint();
    if (settings.graphicsQuality === "low") {
      this.shadowGenerator.useBlurExponentialShadowMap = false;
      this.shadowGenerator.useExponentialShadowMap = true;
    } else {
      this.shadowGenerator.useBlurExponentialShadowMap = true;
      this.shadowGenerator.blurKernel = settings.graphicsQuality === "high" ? 22 : 14;
    }
  }

  private unlockLanternSkill(skillId: string): void {
    if (!this.gameStarted || this.endingModal) return;
    const skill = skillById(skillId);
    if (!skill || !unlockSkill(this.stats, skillId)) {
      this.hud.showToast("The lantern has not gathered the points or prerequisites for that vow.");
      return;
    }
    this.hud.showToast(`${skill.name} kindled · ${skill.cost} Lantern Skill ${skill.cost === 1 ? "Point" : "Points"}.`, 2200);
    this.refreshHud();
    this.persistProgress();
  }

  private equipLanternAbility(skillId: string | null): void {
    if (skillId !== null && !canEquipSkill(this.stats, skillId)) {
      this.hud.showToast("Only an unlocked active Lantern skill can be attuned.");
      return;
    }
    this.stats.equipAbility(skillId);
    const name = skillId ? skillById(skillId)?.name : null;
    this.hud.showToast(name ? `${name} attuned to the lantern.` : "The lantern ability is no longer attuned.", 1800);
    this.refreshHud();
    this.persistProgress();
  }

  private setEquipment(slot: EquipmentSlot, equipped: boolean): boolean {
    if (!this.stats.setEquipment(slot, equipped)) return false;
    this.player?.syncEquipmentVisuals();
    this.refreshHud();
    this.persistProgress();
    const itemName = slot === "mainHand" ? "Gloam Oathblade" : slot === "offHand" ? "Wayfarer's Buckler" : "Gloam Draught";
    this.hud.showToast(equipped ? `${itemName} equipped.` : `${itemName} removed from its slot.`, 1500);
    return true;
  }

  private useEquippedAbility(): void {
    if (!this.gameStarted || this.paused || this.notesOpen || this.endingModal || !this.player.isAlive) return;
    const skill = skillById(this.stats.equippedAbilityId ?? "");
    if (!skill || skill.kind !== "active") {
      this.hud.showToast("No active Lantern skill is attuned.", 1200);
      return;
    }
    if (this.abilityCooldownTimer > 0) {
      this.hud.showToast(`The lantern is still gathering its breath · ${this.abilityCooldownTimer.toFixed(1)}s.`, 1100);
      return;
    }
    if (skill.id === "cinder-lance") {
      if (!this.stats.mainHandEquipped) {
        this.hud.showToast("Cinder Lance needs the Gloam Oathblade in your main hand.");
        return;
      }
      if (!this.stats.spendLantern(14)) {
        this.hud.showToast("Cinder Lance needs 14 lantern charge.");
        return;
      }
      this.abilityCooldownTimer = 12;
      const position = this.player.feetPosition;
      let struck = 0;
      for (const enemy of this.enemies.enemies) {
        if (!enemy.canBeLockedOn || Vector3.DistanceSquared(position, enemy.position) > 7 * 7) continue;
        const result = enemy.takeDamage(this.stats.attackPower * 1.45, true, this.stats.poiseDamageMultiplier);
        if (result.damage > 0) struck += 1;
      }
      if (this.boss.alive && Vector3.DistanceSquared(position, this.boss.position) <= 8 * 8) {
        const result = this.boss.takeDamage(this.stats.attackPower * 1.45, true, this.stats.poiseDamageMultiplier);
        if (result.hit) struck += 1;
      }
      this.hud.showCombatFeedback(struck > 0 ? `Cinder Lance · ${struck} struck` : "Cinder Lance · the flame crosses empty ground");
      this.combatAttentionTimer = 5.5;
    } else if (skill.id === "bastion-flare") {
      if (!this.stats.spendLantern(12)) {
        this.hud.showToast("Bastion Flare needs 12 lantern charge.");
        return;
      }
      this.stats.activateProtectiveWard(7);
      this.wardUiTimer = 7;
      this.abilityCooldownTimer = 17;
      this.hud.showToast("BASTION FLARE · the lantern takes the next blow.", 2100);
    } else if (skill.id === "truthwake") {
      if (!this.lantern.pulse()) return;
      this.stats.restoreLantern(8);
      this.stats.stamina = Math.min(this.stats.maxStamina, this.stats.stamina + 20);
      this.abilityCooldownTimer = 8;
      this.hud.showToast("TRUTHWAKE · the echo returns 8 lantern charge and 20 stamina.", 2200);
    } else {
      this.hud.showToast("This Lantern skill has no active technique in the current region.");
      return;
    }
    this.hud.setAbilityState(this.abilityCooldownTimer);
    this.refreshHud();
    this.persistProgress();
  }

  private discoverCreature(id: string): void {
    if (this.discoveredCreatures.has(id) || !BESTIARY_IDS.has(id)) return;
    this.discoveredCreatures.add(id);
    this.hud.setBestiaryProgress([...this.discoveredCreatures], [...this.knownCreatureWeaknesses], [...this.lanternRevealedCreatures]);
    const name = id === "minokawa" ? "Minokawa, the Drowned Sun" : "Vale Wolf";
    this.hud.showToast(`BESTIARY REVEALED · ${name}`, 2600);
    this.hud.audio.playUiNote("discover");
    this.persistProgress();
  }

  private recordCreatureKnowledge(id: string, weakness: boolean, lantern: boolean): void {
    if (!BESTIARY_IDS.has(id)) return;
    this.discoverCreature(id);
    let changed = false;
    if (weakness && !this.knownCreatureWeaknesses.has(id)) {
      this.knownCreatureWeaknesses.add(id);
      changed = true;
    }
    if (lantern && !this.lanternRevealedCreatures.has(id)) {
      this.lanternRevealedCreatures.add(id);
      changed = true;
    }
    if (!changed) return;
    this.hud.setBestiaryProgress([...this.discoveredCreatures], [...this.knownCreatureWeaknesses], [...this.lanternRevealedCreatures]);
    const record = weakness && lantern
      ? "BESTIARY UPDATED · WEAKNESS AND LANTERN TRACE RECORDED"
      : weakness ? "BESTIARY UPDATED · WEAKNESS CONFIRMED" : "THE LANTERN RECORDS A HIDDEN CREATURE TRACE.";
    this.hud.showToast(record, 1900);
    this.persistProgress();
  }

  private start(): void {
    if (this.gameStarted || this.initializationPromise || this.disposed) return;
    this.hud.setLoadingActive(true);
    this.input.setUiMode(true);
    this.input.setEnabled(false);
    const initialization = this.initialize();
    this.initializationPromise = initialization;
    void initialization.then(() => {
      this.initializationPromise = null;
      if (!this.disposed) this.enterJourney();
    }).catch((error: unknown) => {
      this.initializationPromise = null;
      this.input.setEnabled(false);
      this.engine.stopRenderLoop();
      const detail = error instanceof Error ? error.message : String(error);
      console.error("Lantern Vale could not be initialized.", error);
      this.hud.showFatal(`The 3D scene could not be initialized. ${detail}`);
    });
  }

  private enterJourney(): void {
    if (this.gameStarted || !this.player) return;
    this.gameStarted = true;
    this.paused = false;
    this.notesOpen = false;
    this.hud.showHud();
    this.hud.hidePause();
    this.hud.closeNotes();
    this.hud.setInteraction(null);
    this.input.setEnabled(true);
    this.input.setUiMode(false);
    this.player.setInputEnabled(true);
    this.canvas.focus({ preventScroll: true });
    this.requestPointerLock();
    this.updateMouseCaptureHint();
    this.hud.showToast("The Vale is open. Follow the old road; the lantern remembers what was lost.", 3200);
    if (this.bossDefeated) {
      this.endingModal = true;
      this.input.setUiMode(true);
      this.releasePointerLock();
      this.hud.showEnding();
    }
  }

  private togglePause(): void {
    if (!this.gameStarted || this.endingModal) return;
    this.paused = !this.paused;
    if (this.paused) {
      this.input.setUiMode(true);
      this.player.setInputEnabled(false);
      this.hud.showPause();
      this.hud.setInteraction(null);
      this.releasePointerLock();
    } else {
      this.input.setUiMode(false);
      this.player.setInputEnabled(true);
      this.hud.hidePause();
      this.canvas.focus({ preventScroll: true });
      this.input.clearMouseDeltas();
      this.requestPointerLock();
    }
    this.updateMouseCaptureHint();
  }

  private resume(): void {
    if (!this.paused) return;
    this.paused = false;
    this.input.setUiMode(this.notesOpen || this.endingModal);
    this.player.setInputEnabled(!this.notesOpen);
    this.hud.hidePause();
    if (!this.notesOpen) {
      this.canvas.focus({ preventScroll: true });
      this.requestPointerLock();
    }
    this.updateMouseCaptureHint();
  }

  private toggleNotes(): void {
    if (!this.gameStarted || this.endingModal) return;
    if (this.notesOpen) {
      this.closeNotes();
      return;
    }
    this.notesOpen = true;
    this.input.setUiMode(true);
    this.player.setInputEnabled(false);
    this.hud.openNotes();
    if (this.paused) this.hud.hidePause();
    this.hud.setInteraction(null);
    this.input.clearMouseDeltas();
    this.releasePointerLock();
  }

  private closeNotes(): void {
    if (!this.notesOpen) return;
    this.notesOpen = false;
    this.hud.closeNotes();
    this.input.setUiMode(this.paused || this.endingModal);
    this.player.setInputEnabled(!this.paused);
    if (this.paused) this.hud.showPause();
    else {
      this.canvas.focus({ preventScroll: true });
      this.requestPointerLock();
    }
    this.input.clearMouseDeltas();
    this.updateMouseCaptureHint();
  }

  private returnFromEnding(): void {
    this.endingModal = false;
    this.hud.hideEnding();
    this.input.setUiMode(this.paused || this.notesOpen);
    this.player.setInputEnabled(!this.paused && !this.notesOpen);
    if (!this.paused && !this.notesOpen) {
      this.canvas.focus({ preventScroll: true });
      this.requestPointerLock();
    }
    this.updateMouseCaptureHint();
    this.hud.showToast("The roost is quiet. The vale remains yours to walk.", 2600);
  }

  private pulseLantern(): void {
    const position = this.player.feetPosition;
    const wolfNear = this.enemies.enemies.some((enemy) => enemy.canBeLockedOn && Vector3.DistanceSquared(position, enemy.position) <= 11.5 * 11.5);
    const minokawaNear = this.boss.alive && Vector3.DistanceSquared(position, this.boss.position) <= 11.5 * 11.5;
    if (!this.lantern.pulse()) return;
    if (wolfNear) this.recordCreatureKnowledge("vale-wolf", false, true);
    if (minokawaNear) this.recordCreatureKnowledge("minokawa", false, true);
  }

  private useFlask(fromMenu = false): void {
    if (!this.gameStarted || this.paused && !fromMenu || this.notesOpen && !fromMenu || this.endingModal) return;
    if (!this.player.isAlive) return;
    if (!this.stats.quickItemEquipped) {
      this.hud.showToast("Equip a Gloam Draught in the quick item slot first.", 1500);
      return;
    }
    if (!this.stats.useFlask()) {
      this.hud.showToast(this.stats.flasks <= 0 ? "No Gloam Draughts remain." : "Your vigor is already whole.", 1500);
      return;
    }
    this.hud.showCombatFeedback("Gloam Draught");
    this.refreshHud();
    this.persistProgress();
  }

  private interact(): void {
    if (!this.player.isAlive || this.paused || this.notesOpen || this.endingModal) return;
    const position = this.player.feetPosition;
    const discovery = this.lantern.findNearbyDiscovery(position, 4.2);
    if (discovery) {
      this.lantern.collect(discovery);
      return;
    }
    const checkpoint = this.world.findNearbyCheckpoint(position, 4.6);
    if (checkpoint) {
      this.restAtCheckpoint(checkpoint);
      return;
    }
    this.hud.showToast("The mist gives no answer.", 1200);
  }

  private restAtCheckpoint(checkpoint: CheckpointSite): void {
    this.currentCheckpointId = checkpoint.id;
    this.player.healAtShrine();
    this.lantern.setLit(false, "DORMANT");
    this.enemies.restoreAtCheckpoint();
    this.hud.showToast(`${checkpoint.name} — the flame holds your place.`, 2500);
    this.refreshHud();
    this.persistProgress();
  }

  private updateTargetInput(input: InputFrame): void {
    if (input.lockOnPressed) {
      if (this.lockedTargetId) this.setLockedTarget(null);
      else this.setLockedTarget(this.findNearestTarget());
    }
    if (input.targetPreviousPressed || input.targetNextPressed) {
      const direction = input.targetPreviousPressed ? -1 : 1;
      const next = this.enemies.cycleTarget(this.lockedTargetId, this.player.feetPosition, this.player.forward, direction);
      if (next) this.setLockedTarget(next.id);
      else if (this.boss.alive && this.isBossInRange(this.player.feetPosition, 24) && this.lockedTargetId !== BOSS_TARGET_ID) this.setLockedTarget(BOSS_TARGET_ID);
      else this.setLockedTarget(null);
    }
  }

  private findNearestTarget(): string | null {
    const position = this.player.feetPosition;
    const wolf = this.enemies.nearestTarget(position, this.player.forward);
    const wolfDistance = wolf ? Vector3.DistanceSquared(position, wolf.position) : Number.POSITIVE_INFINITY;
    const bossDistance = Vector3.DistanceSquared(position, this.boss.position);
    if (this.boss.alive && this.isBossInRange(position, 24) && bossDistance < wolfDistance) return BOSS_TARGET_ID;
    return wolf?.id ?? null;
  }

  private setLockedTarget(id: string | null): void {
    if (!id) {
      this.lockedTargetId = null;
      this.camera.setLockedTarget(null);
      this.hud.showEnemy(null);
      return;
    }
    if (id === BOSS_TARGET_ID && this.bossCameraTarget) {
      this.lockedTargetId = id;
      this.camera.setLockedTarget(this.bossCameraTarget);
      this.hud.showEnemy(null);
      return;
    }
    const enemy = this.enemies.findById(id);
    if (!enemy?.canBeLockedOn) {
      this.setLockedTarget(null);
      return;
    }
    const target: CameraTarget = { id: enemy.id, position: enemy.position };
    this.lockedTargetId = id;
    this.camera.setLockedTarget(target);
  }

  private refreshLockTarget(): void {
    if (!this.lockedTargetId) return;
    if (this.lockedTargetId === BOSS_TARGET_ID) {
      if (!this.boss.alive || !this.isBossInRange(this.player.feetPosition, 32)) this.setLockedTarget(null);
      return;
    }
    const enemy = this.enemies.findById(this.lockedTargetId);
    if (!enemy?.canBeLockedOn || Vector3.DistanceSquared(this.player.feetPosition, enemy.position) > 30 * 30) this.setLockedTarget(null);
  }

  private faceLockedTarget(): void {
    if (!this.lockedTargetId) return;
    const target = this.lockedTargetId === BOSS_TARGET_ID
      ? this.boss.position
      : this.enemies.findById(this.lockedTargetId)?.position;
    if (!target) return;
    const delta = target.subtract(this.player.feetPosition);
    delta.y = 0;
    if (delta.lengthSquared() > 0.001) this.player.setFacingYaw(Math.atan2(delta.x, delta.z));
  }

  private resolvePlayerAttack(): void {
    const attack = this.player.activeAttack;
    if (!attack?.windowOpen) return;
    const origin = this.player.feetPosition;
    const forward = this.player.forward;
    const heavy = attack.kind !== "light" || attack.charged;

    for (const enemy of this.enemies.enemies) {
      if (!enemy.canBeLockedOn || attack.hitIds.has(enemy.id)) continue;
      if (!isInsideAttackVolume(origin, forward, enemy.targetPosition, attack)) continue;
      attack.hitIds.add(enemy.id);
      const result = enemy.takeDamage(attack.damage, heavy, this.stats.poiseDamageMultiplier);
      if (result.died) this.hud.showCombatFeedback("Hunter felled");
      else this.hud.showCombatFeedback(`${Math.round(result.damage)} · ${enemy.name}`, { damageNumber: true });
      if (result.staggered) this.hud.showToast(`${enemy.name} staggers.`, 950);
    }

    if (this.boss.alive && !attack.hitIds.has(BOSS_TARGET_ID)
      && isInsideAttackVolume(origin, forward, this.boss.position, attack)) {
      attack.hitIds.add(BOSS_TARGET_ID);
      const result = this.boss.takeDamage(attack.damage, heavy, this.stats.poiseDamageMultiplier);
      if (result.hit) {
        this.hud.showCombatFeedback(`${result.damage} · MINOKAWA`, { damageNumber: true });
        if (result.defeated) this.onBossDefeated();
      } else {
        this.hud.showCombatFeedback(this.boss.vulnerable ? "The heart turns away" : "Iron feathers ring");
      }
    }

    for (const prop of this.world.dynamicProps) {
      const hitId = `prop:${prop.id}`;
      if (attack.hitIds.has(hitId)) continue;
      const propPosition = prop.root.getAbsolutePosition();
      if (!isInsideAttackVolume(origin, forward, propPosition, attack)) continue;
      attack.hitIds.add(hitId);
      if (this.world.applyWeaponImpulse(origin, forward, heavy ? 5.8 : 3.2)) this.hud.showCombatFeedback("Timber cracks");
    }
  }

  private handleWolfAttack(event: WolfAttackEvent): void {
    if (!this.player?.isAlive) return;
    const volume = { reach: event.reach, radius: 0.45, forwardDot: 0.18, verticalTolerance: 1.8 };
    if (!isInsideAttackVolume(event.position, event.forward, this.player.feetPosition, volume)) return;
    this.combatAttentionTimer = 5.5;
    this.hud.setCombatMode(true);
    const result = this.player.receiveDamage(event.damage);
    if (result.parried) {
      const enemy = this.enemies.findById(event.wolfId);
      enemy?.takeDamage(36 * this.stats.counterattackMultiplier, true, this.stats.poiseDamageMultiplier);
      this.hud.showCombatFeedback("Parry · the hunter breaks");
    } else if (result.blocked) {
      this.hud.showCombatFeedback("Guard holds");
    } else if (result.damage > 0) {
      this.hud.showToast(`Claws find you · ${Math.round(result.damage)} damage`, 1150);
      this.hud.showDamageNumber(result.damage);
    }
  }

  private handleBossAttack(event: BossAttackEvent): void {
    if (!this.player?.isAlive) return;
    const playerPosition = this.player.feetPosition;
    const dx = playerPosition.x - event.position.x;
    const dz = playerPosition.z - event.position.z;
    if (dx * dx + dz * dz > event.radius * event.radius) return;
    this.combatAttentionTimer = 5.5;
    this.hud.setCombatMode(true);
    const result = this.player.receiveDamage(event.damage);
    if (result.parried) {
      const counter = this.boss.takeDamage(42 * this.stats.counterattackMultiplier, true, this.stats.poiseDamageMultiplier);
      this.hud.showCombatFeedback(counter.hit ? "Parry · exposed heart" : "Parry · talons turned");
    } else if (result.blocked) {
      this.hud.showCombatFeedback("Guard holds the impact");
    } else if (result.damage > 0) {
      this.hud.showToast(`${event.type === "swoop" ? "The swoop" : "The talons"} strike · ${Math.round(result.damage)} damage`, 1400);
      this.hud.showDamageNumber(result.damage);
    }
  }

  private handleEnemyDeath(id: string, position: Vector3): void {
    if (this.defeatedEnemies.has(id)) return;
    this.defeatedEnemies.add(id);
    this.recordCreatureKnowledge("vale-wolf", true, false);
    this.stats.addEssence(26);
    this.stats.addLanternSkillPoints(1);
    this.stats.restoreLantern(5);
    this.hud.showToast("A hunter's echo fades · 26 essence · 1 Lantern Skill Point", 2500);
    this.hud.showCombatFeedback("Vale Wolf · fallen");
    this.persistProgress();
    void position;
  }

  private handleBossSignal(signal: "awakening" | "telegraph" | "crash" | "recovery" | "hurt" | "defeated"): void {
    switch (signal) {
      case "awakening":
        this.discoverCreature("minokawa");
        this.combatAttentionTimer = 7;
        this.hud.setCombatMode(true);
        this.hud.showToast("MINOKAWA, THE DROWNED SUN", 3000);
        break;
      case "telegraph":
        this.hud.showToast("A vast shadow gathers its wings.", 1100);
        break;
      case "crash":
        this.recordCreatureKnowledge("minokawa", true, true);
        this.hud.showToast("The sun falls from the sky — strike the exposed heart.", 2200);
        break;
      case "recovery":
        this.hud.showToast("Minokawa rises into the fog.", 1100);
        break;
      case "hurt":
        this.hud.showCombatFeedback("The Drowned Sun bleeds light");
        break;
      case "defeated":
        this.onBossDefeated();
        break;
      default:
        break;
    }
  }

  private onBossDefeated(): void {
    if (this.bossDefeated) return;
    this.bossDefeated = true;
    this.stats.addEssence(240);
    this.stats.addLanternSkillPoints(3);
    this.recordCreatureKnowledge("minokawa", true, true);
    this.hud.setBossDefeated(true);
    this.knownLocations.add("minokawa-roost");
    this.hud.setKnownLocations([...this.knownLocations]);
    this.hud.showBoss({ visible: false, health: 0, maxHealth: this.boss.maxHealth, poise: 0, maxPoise: this.boss.maxPoise, phase: "FALLEN" });
    this.hud.showEnding();
    this.endingModal = true;
    this.input.setUiMode(true);
    this.player.setInputEnabled(false);
    this.releasePointerLock();
    this.hud.showToast("FEATHER OF THE DROWNED SUN · 240 ESSENCE", 3000);
    this.refreshHud();
    this.persistProgress();
  }

  private updateDeath(dt: number): void {
    this.deathTimer += dt;
    if (!this.deathNoticeShown) {
      this.deathNoticeShown = true;
      this.setLockedTarget(null);
      this.hud.setInteraction(null);
      this.hud.showToast("The lantern loses its grip. You will wake at your last refuge.", 1900);
    }
    if (this.deathTimer < 1.8) return;
    const spawn = this.spawnPosition(this.currentCheckpointId);
    this.player.setPosition(spawn);
    this.player.healAtShrine();
    this.player.setFacingYaw(0, true);
    this.enemies.restoreAtCheckpoint();
    this.deathTimer = 0;
    this.deathNoticeShown = false;
    this.hud.showToast("The flame remembers the road.", 2000);
    this.refreshHud();
  }

  private updateRegion(position: Vector3): void {
    const location = this.nearestLocation(position);
    if (!location || location.id === this.currentLocationId) return;
    this.currentLocationId = location.id;
    this.knownLocations.add(location.id);
    this.hud.setRegion(location.id);
    this.hud.setObjective(location.objective);
    this.hud.setKnownLocations([...this.knownLocations]);
    this.persistProgress();
  }

  private nearestLocation(position: Vector3): (typeof REGION_LOCATIONS)[number] | null {
    let nearest: (typeof REGION_LOCATIONS)[number] | null = null;
    let nearestDistance = 13.5;
    for (const location of REGION_LOCATIONS) {
      const distance = Math.hypot(position.x - location.x, position.z - location.z);
      if (distance < nearestDistance) {
        nearest = location;
        nearestDistance = distance;
      }
    }
    return nearest;
  }

  private updateInteractionPrompt(position: Vector3): void {
    let prompt: string | null = null;
    const discovery = this.lantern.findNearbyDiscovery(position, 4.2);
    if (discovery) prompt = `LISTEN TO ${discovery.data.name.toUpperCase()}`;
    else {
      const checkpoint = this.world.findNearbyCheckpoint(position, 4.6);
      if (checkpoint) prompt = `REST AT ${checkpoint.name.toUpperCase()}`;
    }
    if (prompt === this.currentPrompt) return;
    this.currentPrompt = prompt;
    this.hud.setInteraction(prompt);
  }

  private refreshHud(): void {
    if (!this.player) return;
    this.hud.updateStats(this.stats);
    if (this.boss) {
      const visible = this.boss.alive && this.boss.state !== "dormant" && !this.bossDefeated;
      this.hud.showBoss({
        visible,
        health: this.boss.health,
        maxHealth: this.boss.maxHealth,
        poise: this.boss.poise,
        maxPoise: this.boss.maxPoise,
        phase: this.boss.bossPhase,
      });
    }
    let enemyForHud = this.lockedTargetId && this.lockedTargetId !== BOSS_TARGET_ID
      ? this.enemies?.findById(this.lockedTargetId)
      : undefined;
    if (!enemyForHud && this.combatAttentionTimer > 0 && this.player) {
      enemyForHud = this.enemies?.nearestTarget(this.player.feetPosition, this.player.forward, 22) ?? undefined;
    }
    this.hud.showEnemy(enemyForHud?.canBeLockedOn ? { name: enemyForHud.name, health: enemyForHud.health, maxHealth: enemyForHud.maxHealth } : null);
  }

  private persistProgress(): void {
    if (!this.world || !this.stats) return;
    this.saveManager.save({
      stats: this.stats.toJSON(),
      discoveredLocations: [...this.knownLocations],
      foundDiscoveries: [...this.foundDiscoveries],
      defeatedEnemies: [...this.defeatedEnemies],
      bossDefeated: this.bossDefeated,
      checkpointId: this.currentCheckpointId,
      shortcutOpened: this.foundDiscoveries.has("pale-causeway"),
      discoveredCreatures: [...this.discoveredCreatures],
      knownCreatureWeaknesses: [...this.knownCreatureWeaknesses],
      lanternRevealedCreatures: [...this.lanternRevealedCreatures],
    });
  }

  private spawnPosition(checkpointId: string): Vector3 {
    const checkpoint = this.world?.checkpoints.find((item) => item.id === checkpointId);
    let x = checkpoint?.position.x ?? REGION_LOCATIONS[0].x;
    let z = checkpoint?.position.z ?? REGION_LOCATIONS[0].z;
    if (checkpoint) z += checkpoint.id === "unmoored-shrine" ? 2.3 : 2.8;
    else {
      x -= 2.8;
      z += 3.5;
    }
    return new Vector3(x, this.world.terrain.heightAt(x, z), z);
  }

  private requestPointerLock(): void {
    if (this.hud.settings.mouseLookMode !== "pointer-lock"
      || !this.gameStarted || this.paused || this.notesOpen || this.endingModal
      || document.pointerLockElement === this.canvas) return;
    try {
      const lockRequest = this.canvas.requestPointerLock();
      void lockRequest?.catch(() => this.onPointerLockErrorBound());
    } catch {
      this.onPointerLockErrorBound();
    }
  }

  private handleCanvasPointerDown(event: PointerEvent): void {
    if (event.button !== 0 || this.hud.settings.mouseLookMode !== "pointer-lock") return;
    if (document.pointerLockElement !== this.canvas && this.awaitingPointerCaptureClick) {
      this.input.suppressPrimaryClick();
      this.awaitingPointerCaptureClick = false;
    }
    this.requestPointerLock();
  }

  private updateMouseCaptureHint(): void {
    const gameplayActive = this.gameStarted && !this.paused && !this.notesOpen && !this.endingModal;
    const pointerLocked = document.pointerLockElement === this.canvas;
    const root = this.canvas.closest<HTMLElement>("#game-root");
    root?.classList.toggle("is-gameplay", gameplayActive);
    root?.classList.toggle("is-pointer-locked", pointerLocked);
    const shouldShow = gameplayActive && this.hud.settings.mouseLookMode === "pointer-lock" && !pointerLocked;
    this.hud.setMouseCaptureHint(shouldShow);
  }

  private releasePointerLock(): void {
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    this.awaitingPointerCaptureClick = true;
    this.updateMouseCaptureHint();
  }

  private isBossInRange(position: Vector3, distance: number): boolean {
    const dx = position.x - this.world.bossCenter.x;
    const dz = position.z - this.world.bossCenter.z;
    return dx * dx + dz * dz <= distance * distance;
  }
}
