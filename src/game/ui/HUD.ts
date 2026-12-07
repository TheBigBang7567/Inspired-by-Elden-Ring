import { BESTIARY } from "../data/Bestiary";
import { LANTERN_DISCOVERIES, REGION_LOCATIONS, REGION_ROUTES } from "../data/Region01";
import { DEFAULT_INPUT_BINDINGS, type InputAction, type InputBindings } from "../core/InputManager";
import { canUnlockSkill, LANTERN_SKILL_PATHS, skillById, type LanternPathId } from "../progression/LanternSkillPaths";
import type { EquipmentSlot, PlayerStats } from "../progression/PlayerStats";
import { GameSettingsStore, type GameSettings } from "./GameSettings";
import { LanternAudio } from "./LanternAudio";
import { getDesktopBridge } from "../platform/DesktopBridge";

export interface EnemyHudState {
  name: string;
  health: number;
  maxHealth: number;
}

export interface BossHudState {
  visible: boolean;
  health: number;
  maxHealth: number;
  poise: number;
  maxPoise: number;
  phase: string;
}

type MenuTab = "inventory" | "equipment" | "skills" | "map" | "bestiary" | "character" | "settings";
type SettingsGroup = "graphics" | "audio" | "controls" | "gameplay" | "accessibility";
type InventoryItem = {
  id: string;
  name: string;
  category: string;
  symbol: string;
  quantity: number;
  description: string;
  stats: string[];
  equipped?: boolean;
  usable?: boolean;
};

const MENU_TABS: readonly MenuTab[] = ["inventory", "equipment", "skills", "map", "bestiary", "character", "settings"];
const SETTINGS_GROUPS: readonly SettingsGroup[] = ["graphics", "audio", "controls", "gameplay", "accessibility"];
const CONTROL_LABELS: readonly [InputAction, string][] = [
  ["moveForward", "Move forward"], ["moveBack", "Move back"], ["moveLeft", "Move left"], ["moveRight", "Move right"],
  ["sprint", "Sprint"], ["dodge", "Dodge roll"], ["jump", "Jump"], ["light", "Light attack"],
  ["heavy", "Heavy attack"], ["guard", "Guard"], ["parry", "Timed parry"], ["interact", "Interact"],
  ["lanternToggle", "Kindle lantern"], ["lanternPulse", "Lantern pulse"], ["ability", "Equipped ability"],
  ["quickHeal", "Gloam Draught"], ["lockOn", "Lock target"], ["targetPrevious", "Previous target"],
  ["targetNext", "Next target"], ["notes", "Open ledger"], ["pause", "Pause / resume"],
];

export class HUD {
  onStart: (() => void) | null = null;
  onNewJourney: (() => void) | null = null;
  onResume: (() => void) | null = null;
  onUseFlask: (() => void) | null = null;
  onToggleNotes: (() => void) | null = null;
  onEndingReturn: (() => void) | null = null;
  onUnlockSkill: ((skillId: string) => void) | null = null;
  onEquipAbility: ((skillId: string | null) => void) | null = null;
  onEquipmentChange: ((slot: EquipmentSlot, equipped: boolean) => boolean) | null = null;
  onUseAbility: (() => void) | null = null;
  onSettingsChange: ((settings: Readonly<GameSettings>, changedKey?: keyof GameSettings) => void) | null = null;
  onRebind: ((action: InputAction, code: string) => boolean) | null = null;
  onResetBindings: (() => void) | null = null;
  onQuit: (() => void) | null = null;

  readonly audio = new LanternAudio();
  private readonly settingsStore = new GameSettingsStore();
  private toastTimer = 0;
  private feedbackTimer = 0;
  private noticeTimer = 0;
  private tooltipTimer = 0;
  private tooltipX = 0;
  private tooltipY = 0;
  private tooltipSource: HTMLElement | null = null;
  private contextItemId: string | null = null;
  private contextEquipmentSlot: EquipmentSlot | null = null;
  private contextReturnFocus: HTMLElement | null = null;
  private knownLocations = new Set<string>();
  private discoveredCreatures = new Set<string>();
  private knownCreatureWeaknesses = new Set<string>();
  private lanternRevealedCreatures = new Set<string>();
  private foundDiscoveries = new Set<string>();
  private currentLocation = "ashen-gate";
  private hasSave = false;
  private combatState = false;
  private menuFromTitle = false;
  private activeSettingsGroup: SettingsGroup = "graphics";
  private activeSkillPath: LanternPathId = "offense";
  private selectedSkillId = "ember-edge";
  private selectedItemId = "oathblade";
  private selectedCreatureId: string | null = null;
  private selectedMapLocationId: string | null = null;
  private mapZoom = 1;
  private stats: PlayerStats | null = null;
  private bossDefeated = false;
  private abilityCooldown = 0;
  private wardRemaining = 0;
  private bindings: Readonly<InputBindings> = { ...DEFAULT_INPUT_BINDINGS };
  private pendingRebind: InputAction | null = null;
  private pendingRebindButton: HTMLButtonElement | null = null;
  private confirmationTrigger: HTMLElement | null = null;
  private readonly onCaptureKeyBound = (event: KeyboardEvent): void => this.captureBinding(event);
  private readonly onRootKeyDownBound = (event: KeyboardEvent): void => this.handleUiKeyDown(event);
  private readonly onFullscreenChangeBound = (): void => this.syncBrowserDisplayMode();
  private readonly onTooltipPointerOverBound = (event: PointerEvent): void => this.handleTooltipPointerOver(event);
  private readonly onTooltipPointerMoveBound = (event: PointerEvent): void => this.handleTooltipPointerMove(event);
  private readonly onTooltipPointerOutBound = (event: PointerEvent): void => this.handleTooltipPointerOut(event);
  private readonly onTooltipFocusInBound = (event: FocusEvent): void => this.handleTooltipFocusIn(event);
  private readonly onTooltipFocusOutBound = (event: FocusEvent): void => this.handleTooltipFocusOut(event);
  private readonly onContextMenuBound = (event: MouseEvent): void => this.handleContextMenu(event);
  private readonly onDocumentPointerDownBound = (event: PointerEvent): void => this.dismissContextMenuOutside(event);
  private readonly onMapWheelBound = (event: WheelEvent): void => this.handleMapWheel(event);

  constructor(private readonly root: HTMLElement = document.body) {
    this.applySettingsVisuals(this.settingsStore.current);
    this.renderSettings();
    this.bindControls();
    document.addEventListener("keydown", this.onRootKeyDownBound);
    document.addEventListener("fullscreenchange", this.onFullscreenChangeBound);
    this.root.addEventListener("pointerover", this.onTooltipPointerOverBound);
    this.root.addEventListener("pointermove", this.onTooltipPointerMoveBound);
    this.root.addEventListener("pointerout", this.onTooltipPointerOutBound);
    this.root.addEventListener("focusin", this.onTooltipFocusInBound);
    this.root.addEventListener("focusout", this.onTooltipFocusOutBound);
    this.root.addEventListener("contextmenu", this.onContextMenuBound);
    document.addEventListener("pointerdown", this.onDocumentPointerDownBound, true);
  }

  get settings(): Readonly<GameSettings> {
    return this.settingsStore.current;
  }

  setLoading(progress: number, caption: string): void {
    this.element<HTMLElement>("loading-bar").style.width = `${Math.max(0, Math.min(100, progress))}%`;
    this.element<HTMLElement>("loading-caption").textContent = caption;
  }

  setMouseCaptureHint(visible: boolean): void {
    this.element<HTMLElement>("mouse-capture-hint").hidden = !visible;
  }

  setLoadingActive(active: boolean): void {
    this.root.classList.toggle("is-loading", active);
    this.element<HTMLElement>("loading-block").hidden = !active;
    if (active) {
      this.element<HTMLElement>("start-label").textContent = "Preparing the vale…";
      this.root.querySelectorAll<HTMLButtonElement>("#main-menu-actions button").forEach((button) => { button.disabled = true; });
      this.setLoading(0, "Gathering the mist");
    } else {
      this.setReady(this.hasSave);
    }
  }

  setReady(hasSave = false): void {
    this.hasSave = hasSave;
    const continueButton = this.element<HTMLButtonElement>("start-button");
    const loadButton = this.element<HTMLButtonElement>("load-journey-button");
    const newButton = this.element<HTMLButtonElement>("new-journey-button");
    const settingsButton = this.element<HTMLButtonElement>("title-settings-button");
    const quitButton = this.element<HTMLButtonElement>("quit-button");
    for (const button of [continueButton, loadButton, newButton, settingsButton, quitButton]) button.disabled = false;
    loadButton.disabled = !hasSave;
    this.element<HTMLElement>("start-label").textContent = hasSave ? "Continue Journey" : "Begin Journey";
    this.element<HTMLElement>("save-slot-label").textContent = hasSave ? "REGION 01 · HELD LOCALLY" : "NO HELD JOURNEY";
    this.root.classList.remove("is-loading");
    this.element<HTMLElement>("loading-block").hidden = true;
    this.setLoading(100, "The road is open");
  }

  showHud(): void {
    this.element<HTMLElement>("boot-screen").hidden = true;
    this.element<HTMLElement>("pause-screen").hidden = true;
    this.element<HTMLElement>("ending-screen").hidden = true;
    this.element<HTMLElement>("hud").classList.add("is-visible", this.combatState ? "is-combat" : "is-exploration");
    this.applySettingsVisuals(this.settings);
  }

  hideHud(): void {
    this.element<HTMLElement>("hud").classList.remove("is-visible");
  }

  showPause(): void {
    this.element<HTMLElement>("pause-screen").hidden = false;
    this.element<HTMLButtonElement>("resume-button").focus({ preventScroll: true });
  }

  hidePause(): void {
    this.element<HTMLElement>("pause-screen").hidden = true;
  }

  openNotes(tab: MenuTab = "inventory"): void {
    this.menuFromTitle = false;
    this.element<HTMLElement>("inventory-screen").hidden = false;
    this.root.querySelectorAll<HTMLButtonElement>("[data-menu-tab]").forEach((button) => { button.disabled = false; });
    this.setMenuTab(tab);
    this.root.querySelector<HTMLButtonElement>(`[data-menu-tab="${tab}"]`)?.focus({ preventScroll: true });
  }

  closeNotes(): void {
    this.cancelRebind();
    this.element<HTMLElement>("inventory-screen").hidden = true;
  }

  isNotesOpen(): boolean {
    return !this.element<HTMLElement>("inventory-screen").hidden;
  }

  isPauseOpen(): boolean {
    return !this.element<HTMLElement>("pause-screen").hidden;
  }

  openSettingsFromTitle(): void {
    this.menuFromTitle = true;
    this.element<HTMLElement>("inventory-screen").hidden = false;
    this.root.querySelectorAll<HTMLButtonElement>("[data-menu-tab]").forEach((button) => {
      button.disabled = button.dataset.menuTab !== "settings";
    });
    this.setMenuTab("settings");
    this.root.querySelector<HTMLButtonElement>("[data-settings-group]")?.focus({ preventScroll: true });
  }

  closeMenuFromButton(): void {
    if (this.menuFromTitle) {
      this.menuFromTitle = false;
      this.element<HTMLElement>("inventory-screen").hidden = true;
      this.root.querySelectorAll<HTMLButtonElement>("[data-menu-tab]").forEach((button) => { button.disabled = false; });
      this.element<HTMLButtonElement>("title-settings-button").focus({ preventScroll: true });
      return;
    }
    this.onToggleNotes?.();
  }

  updateStats(stats: PlayerStats): void {
    this.stats = stats;
    this.setBar("health-fill", stats.health, stats.maxHealth, stats.maxHealth);
    this.setBar("stamina-fill", stats.stamina, stats.maxStamina, stats.maxStamina);
    this.setBar("lantern-fill", stats.lantern, stats.maxLantern, stats.maxLantern);
    this.element<HTMLElement>("health-label").textContent = `${Math.ceil(stats.health)} / ${stats.maxHealth}`;
    this.element<HTMLElement>("stamina-label").textContent = `${Math.ceil(stats.stamina)} / ${stats.maxStamina}`;
    this.element<HTMLElement>("lantern-label").textContent = `${Math.floor(stats.lantern)} / ${stats.maxLantern}`;
    this.element<HTMLElement>("essence-label").textContent = String(stats.essence);
    this.element<HTMLElement>("shard-label").textContent = String(stats.shards);
    this.element<HTMLElement>("flask-count").textContent = String(stats.flasks);
    this.element<HTMLElement>("menu-resource-summary").textContent = `${stats.essence} ESSENCE · ${stats.shards} SHARDS`;
    this.element<HTMLElement>("character-level").textContent = `WAYFARER LEVEL ${String(stats.level).padStart(2, "0")}`;
    this.element<HTMLElement>("skill-point-count").textContent = String(stats.lanternSkillPoints);
    this.element<HTMLElement>("ward-time").textContent = `${Math.ceil(this.wardRemaining)}s`;
    this.element<HTMLElement>("ward-buff").hidden = this.wardRemaining <= 0;
    this.renderQuickItemSlot();
    if (this.isNotesOpen()) {
      this.renderInventory();
      this.renderEquipment();
      this.renderSkillMenu();
      this.renderCharacter();
    }
    this.renderAbilitySlot();
  }

  setAbilityState(cooldownSeconds: number): void {
    this.abilityCooldown = Math.max(0, cooldownSeconds);
    this.renderAbilitySlot();
  }

  setWardRemaining(seconds: number): void {
    this.wardRemaining = Math.max(0, seconds);
    this.element<HTMLElement>("ward-buff").hidden = this.wardRemaining <= 0;
    this.element<HTMLElement>("ward-time").textContent = `${Math.ceil(this.wardRemaining)}s`;
  }

  setCombatMode(active: boolean): void {
    if (this.combatState === active) return;
    this.combatState = active;
    const hud = this.element<HTMLElement>("hud");
    hud.classList.toggle("is-combat", active);
    hud.classList.toggle("is-exploration", !active);
  }

  setRegion(locationId: string): void {
    const location = REGION_LOCATIONS.find((item) => item.id === locationId);
    if (!location) return;
    const changed = this.currentLocation !== locationId;
    this.currentLocation = locationId;
    this.knownLocations.add(locationId);
    this.element<HTMLElement>("location-title").textContent = location.shortName;
    this.element<HTMLElement>("objective-text").textContent = location.objective;
    this.updateMap();
    if (changed) this.showToast(location.name, 2100);
  }

  setKnownLocations(ids: readonly string[]): void {
    this.knownLocations = new Set(ids);
    this.knownLocations.add(this.currentLocation);
    this.updateMap();
  }

  setFoundDiscoveries(ids: readonly string[]): void {
    this.foundDiscoveries = new Set(ids);
    this.updateDiscoveryList();
    this.updateMap();
  }

  setDiscoveredCreatures(ids: readonly string[]): void {
    this.discoveredCreatures = new Set(ids);
    this.renderBestiary();
  }

  setBestiaryProgress(discovered: readonly string[], weaknesses: readonly string[], lanternRevealed: readonly string[]): void {
    this.discoveredCreatures = new Set(discovered);
    this.knownCreatureWeaknesses = new Set(weaknesses);
    this.lanternRevealedCreatures = new Set(lanternRevealed);
    this.renderBestiary();
  }

  setBossDefeated(defeated: boolean): void {
    this.bossDefeated = defeated;
    if (this.stats) this.renderInventory();
  }

  setObjective(text: string): void {
    this.element<HTMLElement>("objective-text").textContent = text;
  }

  setLantern(isLit: boolean, mode?: string): void {
    const status = this.element<HTMLElement>("lantern-status");
    status.classList.toggle("is-lit", isLit);
    this.root.classList.toggle("is-lantern-lit", isLit);
    this.element<HTMLElement>("lantern-mode").textContent = mode ?? (isLit ? "KINDLED" : "DORMANT");
    this.audio.playUiNote(isLit ? "confirm" : "select");
  }

  setInteraction(text: string | null): void {
    const prompt = this.element<HTMLElement>("interaction-prompt");
    prompt.hidden = !text;
    if (text) this.element<HTMLElement>("interaction-text").textContent = text;
  }

  showBoss(state: BossHudState): void {
    const bar = this.element<HTMLElement>("boss-hud");
    bar.hidden = !state.visible;
    this.root.classList.toggle("is-boss-engaged", state.visible);
    if (!state.visible) return;
    this.setBar("boss-health-fill", state.health, state.maxHealth, state.maxHealth);
    this.setBar("boss-poise-fill", state.poise, state.maxPoise, state.maxPoise);
    this.element<HTMLElement>("boss-phase").textContent = state.phase;
  }

  showEnemy(enemy: EnemyHudState | null): void {
    const lock = this.element<HTMLElement>("enemy-lock");
    lock.hidden = !enemy;
    this.element<HTMLElement>("crosshair").classList.toggle("is-locked", Boolean(enemy));
    if (!enemy) return;
    this.element<HTMLElement>("enemy-lock-name").textContent = enemy.name.toUpperCase();
    this.setBar("enemy-health-fill", enemy.health, enemy.maxHealth);
  }

  showToast(message: string, durationMs = 2400): void {
    if (!this.settings.subtitles && !isCriticalMessage(message)) return;
    const toast = this.element<HTMLElement>("toast");
    toast.textContent = message;
    toast.classList.add("is-visible");
    this.root.classList.add("is-toast-active");
    if (/reveals|revealed|discovery|bestiary|causeway/i.test(message)) this.audio.playUiNote("discover");
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      toast.classList.remove("is-visible");
      this.root.classList.remove("is-toast-active");
    }, durationMs);
  }

  showCombatFeedback(message: string, options: { damageNumber?: boolean } = {}): void {
    if (options.damageNumber ? !this.settings.damageNumbers : !this.settings.combatIndicators) return;
    const text = this.element<HTMLElement>("combat-feedback");
    text.textContent = message;
    text.classList.toggle("is-damage-number", Boolean(options.damageNumber));
    text.classList.add("is-visible");
    window.clearTimeout(this.feedbackTimer);
    this.feedbackTimer = window.setTimeout(() => {
      text.classList.remove("is-visible", "is-damage-number");
    }, 650);
    this.audio.playUiNote("select");
  }

  showDamageNumber(amount: number, label = "VIGOR"): void {
    if (amount <= 0) return;
    this.showCombatFeedback(`−${Math.round(amount)} ${label}`, { damageNumber: true });
  }

  showEnding(): void {
    this.element<HTMLElement>("ending-screen").hidden = false;
    this.root.classList.add("is-judgement");
    this.element<HTMLButtonElement>("ending-return").focus({ preventScroll: true });
    this.audio.playUiNote("discover");
  }

  hideEnding(): void {
    this.element<HTMLElement>("ending-screen").hidden = true;
    this.root.classList.remove("is-judgement");
  }

  showNotice(message: string): void {
    const notice = this.element<HTMLElement>("notice-ribbon");
    notice.textContent = message;
    notice.hidden = false;
    window.clearTimeout(this.noticeTimer);
    this.noticeTimer = window.setTimeout(() => { notice.hidden = true; }, 5000);
  }

  showFatal(message: string): void {
    this.root.classList.remove("is-loading");
    this.element<HTMLElement>("loading-block").hidden = true;
    this.root.querySelectorAll<HTMLButtonElement>("#main-menu-actions button").forEach((button) => { button.disabled = true; });
    this.hideHud();
    this.element<HTMLElement>("fatal-message").textContent = message;
    this.element<HTMLElement>("fatal-error").hidden = false;
    this.element<HTMLButtonElement>("retry-button").focus({ preventScroll: true });
  }

  getStartButton(): HTMLButtonElement {
    return this.element<HTMLButtonElement>("start-button");
  }

  navigateMainMenu(previous: boolean, next: boolean, activate: boolean): void {
    if (this.menuFromTitle) {
      this.navigateLedger(previous, next, activate, false);
      return;
    }
    const dialog = this.element<HTMLElement>("confirm-dialog");
    if (!dialog.hidden) {
      this.navigate(dialog.querySelectorAll<HTMLElement>("button:not(:disabled)"), previous, next, activate);
      return;
    }
    this.navigate(this.root.querySelectorAll<HTMLElement>("#main-menu-actions button:not(:disabled)"), previous, next, activate);
  }

  navigatePause(previous: boolean, next: boolean, activate: boolean): void {
    this.navigate(this.root.querySelectorAll<HTMLElement>("#pause-screen button:not(:disabled)"), previous, next, activate);
  }

  navigateLedger(previous: boolean, next: boolean, activate: boolean, back: boolean): void {
    if (back) {
      this.closeMenuFromButton();
      return;
    }
    const candidates = [...this.root.querySelectorAll<HTMLElement>("#inventory-screen button:not(:disabled), #inventory-screen input:not(:disabled), #inventory-screen select:not(:disabled)")]
      .filter((element) => !element.closest("[hidden]") && getComputedStyle(element).display !== "none");
    this.navigate(candidates, previous, next, activate);
  }

  setBindings(bindings: Readonly<InputBindings>): void {
    this.bindings = { ...bindings };
    this.root.querySelectorAll<HTMLElement>("[data-binding]").forEach((element) => {
      const action = element.dataset.binding as InputAction | undefined;
      if (action && action in this.bindings) element.textContent = bindingLabel(this.bindings[action]);
    });
    this.element<HTMLButtonElement>("map-button").title = `Wayfarer's ledger · ${bindingLabel(this.bindings.notes)}`;
    this.renderQuickItemSlot();
    this.renderAbilitySlot();
    this.renderControlBindings();
  }

  dispose(): void {
    this.cancelRebind();
    window.clearTimeout(this.toastTimer);
    window.clearTimeout(this.feedbackTimer);
    window.clearTimeout(this.noticeTimer);
    window.clearTimeout(this.tooltipTimer);
    document.removeEventListener("keydown", this.onRootKeyDownBound);
    document.removeEventListener("fullscreenchange", this.onFullscreenChangeBound);
    this.root.removeEventListener("pointerover", this.onTooltipPointerOverBound);
    this.root.removeEventListener("pointermove", this.onTooltipPointerMoveBound);
    this.root.removeEventListener("pointerout", this.onTooltipPointerOutBound);
    this.root.removeEventListener("focusin", this.onTooltipFocusInBound);
    this.root.removeEventListener("focusout", this.onTooltipFocusOutBound);
    this.root.removeEventListener("contextmenu", this.onContextMenuBound);
    document.removeEventListener("pointerdown", this.onDocumentPointerDownBound, true);
    this.element<HTMLElement>("world-map").removeEventListener("wheel", this.onMapWheelBound);
    this.hideContextMenu();
    this.hideTooltip();
    this.audio.dispose();
  }

  private bindControls(): void {
    this.element<HTMLButtonElement>("start-button").addEventListener("click", () => {
      this.audio.start(this.settings);
      this.onStart?.();
    });
    this.element<HTMLButtonElement>("load-journey-button").addEventListener("click", () => {
      if (!this.hasSave) return;
      this.audio.start(this.settings);
      this.onStart?.();
    });
    this.element<HTMLButtonElement>("new-journey-button").addEventListener("click", () => {
      const beginNewJourney = (): void => {
        this.audio.start(this.settings);
        this.onNewJourney?.();
      };
      if (!this.hasSave) {
        beginNewJourney();
        return;
      }
      this.openConfirmation(
        "Begin a new journey?",
        "The held journey on this device will be replaced. This cannot be undone.",
        beginNewJourney,
      );
    });
    this.element<HTMLButtonElement>("title-settings-button").addEventListener("click", () => this.openSettingsFromTitle());
    this.element<HTMLButtonElement>("quit-button").addEventListener("click", () => {
      this.onQuit?.();
      if (!this.onQuit) this.showToast("Close this browser tab to leave the Vale.", 2500);
    });
    this.element<HTMLButtonElement>("resume-button").addEventListener("click", () => this.onResume?.());
    this.element<HTMLButtonElement>("quick-heal").addEventListener("click", () => {
      this.onUseFlask?.();
      this.focusGameplayCanvas();
    });
    this.element<HTMLButtonElement>("ability-use-button").addEventListener("click", () => {
      this.onUseAbility?.();
      this.focusGameplayCanvas();
    });
    this.element<HTMLButtonElement>("map-button").addEventListener("click", () => {
      this.onToggleNotes?.();
      this.setMenuTab("map");
    });
    this.element<HTMLButtonElement>("notes-from-pause").addEventListener("click", () => {
      this.onToggleNotes?.();
      this.setMenuTab("inventory");
    });
    this.element<HTMLButtonElement>("settings-from-pause").addEventListener("click", () => {
      this.onToggleNotes?.();
      this.setMenuTab("settings");
    });
    this.element<HTMLButtonElement>("ending-return").addEventListener("click", () => this.onEndingReturn?.());
    this.element<HTMLButtonElement>("menu-close").addEventListener("click", () => this.closeMenuFromButton());
    this.element<HTMLButtonElement>("confirm-cancel").addEventListener("click", () => this.closeConfirmation());
    this.element<HTMLButtonElement>("confirm-accept").addEventListener("click", () => this.acceptConfirmation());
    this.element<HTMLButtonElement>("retry-button").addEventListener("click", () => window.location.reload());

    this.root.querySelectorAll<HTMLButtonElement>("[data-menu-tab]").forEach((button) => {
      button.addEventListener("click", () => this.setMenuTab(button.dataset.menuTab as MenuTab));
    });
    this.root.querySelectorAll<HTMLButtonElement>("[data-settings-group]").forEach((button) => {
      button.addEventListener("click", () => this.setSettingsGroup(button.dataset.settingsGroup as SettingsGroup));
    });
    this.root.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-setting]").forEach((input) => {
      const eventName = input instanceof HTMLInputElement && input.type === "range" ? "input" : "change";
      input.addEventListener(eventName, () => this.updateSetting(input));
    });
    this.element<HTMLButtonElement>("fullscreen-toggle").addEventListener("click", () => { void this.toggleFullscreen(); });
    this.element<HTMLButtonElement>("reset-bindings-button").addEventListener("click", () => {
      this.cancelRebind();
      this.onResetBindings?.();
      this.setBindings(DEFAULT_INPUT_BINDINGS);
      this.element<HTMLElement>("rebind-status").textContent = "Default keyboard bindings restored.";
    });

    this.element<HTMLElement>("skill-path-picker").addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-skill-path]");
      const pathId = button?.dataset.skillPath as LanternPathId | undefined;
      if (!pathId) return;
      this.activeSkillPath = pathId;
      const path = LANTERN_SKILL_PATHS.find((entry) => entry.id === pathId);
      this.selectedSkillId = path?.skills[0]?.id ?? "ember-edge";
      this.renderSkillMenu();
      this.focusSkillPath(pathId);
    });
    this.element<HTMLElement>("skill-tree").addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-skill-id]");
      const skillId = button?.dataset.skillId;
      if (!skillId) return;
      this.selectedSkillId = skillId;
      this.renderSkillMenu();
      this.focusSkillNode(skillId);
    });
    this.element<HTMLButtonElement>("skill-unlock-button").addEventListener("click", () => {
      const skillId = this.selectedSkillId;
      const skill = skillById(skillId);
      if (!this.stats || !skill || !canUnlockSkill(this.stats, skill)) return;
      this.openConfirmation(
        `Kindle ${skill.name}?`,
        `Spend ${skill.cost} Lantern Skill ${skill.cost === 1 ? "Point" : "Points"} to unlock this skill. ${skill.effect}`,
        () => {
          this.onUnlockSkill?.(skillId);
          if (this.stats) this.renderSkillMenu();
          this.focusSkillNode(skillId);
        },
        `KINDLE · ${skill.cost} ${skill.cost === 1 ? "POINT" : "POINTS"}`,
        "KEEP POINTS",
      );
    });
    this.element<HTMLButtonElement>("skill-equip-button").addEventListener("click", () => {
      const skillId = this.selectedSkillId;
      if (!this.stats || !skillId) return;
      const next = this.stats.equippedAbilityId === skillId ? null : skillId;
      this.onEquipAbility?.(next);
      if (this.stats) this.renderSkillMenu();
      this.focusSkillNode(skillId);
    });
    const inventoryList = this.element<HTMLElement>("inventory-list");
    inventoryList.addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-item-id]");
      if (!button) return;
      this.selectedItemId = button.dataset.itemId ?? this.selectedItemId;
      this.renderInventory();
      this.focusInventoryItem(this.selectedItemId);
    });
    inventoryList.addEventListener("dragstart", (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-item-id]");
      const itemId = button?.dataset.itemId;
      if (!button || !itemId || !this.equipmentSlotForItem(itemId)) return;
      event.dataTransfer?.setData("text/plain", itemId);
      if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
    });
    const equipmentSlots = this.element<HTMLElement>("equipment-slots");
    equipmentSlots.addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-equipment-slot]");
      const slot = button?.dataset.equipmentSlot as EquipmentSlot | undefined;
      if (slot) this.requestEquipmentToggle(slot);
    });
    equipmentSlots.addEventListener("dragover", (event) => {
      if ((event.target as HTMLElement).closest("[data-equipment-slot]")) event.preventDefault();
    });
    equipmentSlots.addEventListener("drop", (event) => {
      const target = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-equipment-slot]");
      const slot = target?.dataset.equipmentSlot as EquipmentSlot | undefined;
      const itemId = event.dataTransfer?.getData("text/plain");
      if (!slot || !itemId) return;
      event.preventDefault();
      if (this.equipmentSlotForItem(itemId) !== slot) {
        this.showToast("That item does not fit this slot.", 1400);
        return;
      }
      if (!this.isEquipmentEquipped(slot)) this.applyEquipmentChange(slot, true);
    });
    this.element<HTMLElement>("inventory-item-detail").addEventListener("click",  (event) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      const use = target?.closest<HTMLButtonElement>("[data-use-flask]");
      if (use) {
        this.confirmFlaskUse();
        return;
      }
      const equipmentAction = target?.closest<HTMLButtonElement>("[data-equipment-action]");
      const slot = equipmentAction?.dataset.equipmentAction as EquipmentSlot | undefined;
      if (slot) this.requestEquipmentToggle(slot);
    });
    this.element<HTMLElement>("bestiary-list").addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-creature-id]");
      const creatureId = button?.dataset.creatureId;
      if (!creatureId) return;
      this.selectedCreatureId = creatureId;
      this.renderBestiary();
      this.focusBestiaryEntry(creatureId);
    });
    const worldMap = this.element<HTMLElement>("world-map");
    worldMap.addEventListener("click", (event) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      const zoomButton = target?.closest<HTMLButtonElement>("[data-map-zoom]");
      if (zoomButton) {
        if (zoomButton.dataset.mapZoom === "in") this.setMapZoom(this.mapZoom + 0.12);
        else if (zoomButton.dataset.mapZoom === "out") this.setMapZoom(this.mapZoom - 0.12);
        else this.setMapZoom(1);
        return;
      }
      const button = target?.closest<HTMLButtonElement>("[data-map-location]");
      const locationId = button?.dataset.mapLocation;
      if (!locationId) return;
      this.selectedMapLocationId = locationId;
      this.updateMap();
      this.focusMapMarker(locationId);
    });
    worldMap.addEventListener("wheel", this.onMapWheelBound, { passive: false });
    this.element<HTMLElement>("key-binding-list").addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-rebind]");
      if (button) this.beginRebind(button.dataset.rebind as InputAction, button);
    });

  }

  private handleUiKeyDown(event: KeyboardEvent): void {
    const dialog = this.element<HTMLElement>("confirm-dialog");
    if (!dialog.hidden) {
      event.stopPropagation();
      if (event.key === "Escape") {
        this.closeConfirmation();
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (event.key === "Tab") this.trapConfirmationFocus(event, dialog);
      this.navigateFocusWithKeyboard(event);
      return;
    }

    const contextMenu = this.element<HTMLElement>("inventory-context-menu");
    if (event.key === "Escape" && !contextMenu.hidden) {
      this.hideContextMenu(true);
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (!contextMenu.hidden) {
      event.stopPropagation();
      if (event.key === "Tab") this.trapFocusWithin(event, contextMenu);
      this.navigateFocusWithKeyboard(event);
      return;
    }

    const activeModal = ["inventory-screen", "pause-screen", "ending-screen", "fatal-error"]
      .map((id) => this.element<HTMLElement>(id))
      .find((element) => !element.hidden);
    if (activeModal && event.key === "Tab") this.trapFocusWithin(event, activeModal);
    const endingScreen = this.element<HTMLElement>("ending-screen");
    if (!endingScreen.hidden && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      this.element<HTMLButtonElement>("ending-return").focus({ preventScroll: true });
      return;
    }

    const target = event.target instanceof HTMLElement ? event.target : null;
    if (event.key === "Enter" && !this.element<HTMLElement>("boot-screen").hidden
      && this.element<HTMLElement>("inventory-screen").hidden
      && !target?.closest("button, input, select, textarea, [contenteditable='true']")) {
      const startButton = this.root.querySelector<HTMLButtonElement>("#main-menu-actions button:not(:disabled)");
      if (startButton) {
        event.preventDefault();
        startButton.click();
        return;
      }
    }

    const notesShortcut = event.code === this.bindings.notes;
    const pauseShortcut = event.code === this.bindings.pause;
    if (this.isNotesOpen() && (notesShortcut || pauseShortcut)) {
      this.closeMenuFromButton();
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (this.isPauseOpen() && (pauseShortcut || event.code === this.bindings.dodge)) {
      this.onResume?.();
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.key === "Escape") {
      if (this.isNotesOpen()) {
        this.closeMenuFromButton();
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (this.isPauseOpen()) {
        this.onResume?.();
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (this.root.classList.contains("is-gameplay")) {
        this.root.querySelector<HTMLCanvasElement>("#game-canvas")?.focus({ preventScroll: true });
        event.preventDefault();
      }
    }
    this.navigateFocusWithKeyboard(event);
  }

  private trapConfirmationFocus(event: KeyboardEvent, dialog: HTMLElement): void {
    this.trapFocusWithin(event, dialog);
  }

  private trapFocusWithin(event: KeyboardEvent, container: HTMLElement): void {
    const focusable = [...container.querySelectorAll<HTMLElement>("button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])")]
      .filter((element) => !element.closest("[hidden]") && getComputedStyle(element).display !== "none");
    if (focusable.length === 0) return;
    const current = focusable.indexOf(document.activeElement as HTMLElement);
    const nextIndex = event.shiftKey
      ? current <= 0 ? focusable.length - 1 : current - 1
      : current === focusable.length - 1 ? 0 : current < 0 ? 0 : current + 1;
    if (current < 0 || (event.shiftKey && current === 0) || (!event.shiftKey && current === focusable.length - 1)) {
      event.preventDefault();
      focusable[nextIndex]?.focus({ preventScroll: true });
    }
  }

  private navigateFocusWithKeyboard(event: KeyboardEvent): void {
    const target = event.target instanceof HTMLElement ? event.target : null;
    let group = target?.closest<HTMLElement>("[data-keyboard-nav]") ?? null;
    if (!group && !this.element<HTMLElement>("boot-screen").hidden
      && this.element<HTMLElement>("inventory-screen").hidden
      && this.element<HTMLElement>("confirm-dialog").hidden) {
      group = this.element<HTMLElement>("main-menu-actions");
    }
    if (!group) return;

    const orientation = group.dataset.keyboardNav;
    const direction = event.key === "ArrowDown" && (orientation === "vertical" || orientation === "grid") ? 1
      : event.key === "ArrowUp" && (orientation === "vertical" || orientation === "grid") ? -1
        : event.key === "ArrowRight" && (orientation === "horizontal" || orientation === "grid") ? 1
          : event.key === "ArrowLeft" && (orientation === "horizontal" || orientation === "grid") ? -1
            : 0;
    const goFirst = event.key === "Home";
    const goLast = event.key === "End";
    if (!direction && !goFirst && !goLast) return;

    const candidates = [...group.querySelectorAll<HTMLElement>("button:not(:disabled), [role='button']:not([aria-disabled='true'])")]
      .filter((element) => !element.closest("[hidden]") && getComputedStyle(element).display !== "none");
    if (candidates.length === 0) return;
    event.preventDefault();
    const current = candidates.indexOf(target?.closest<HTMLElement>("button, [role='button']") ?? document.activeElement as HTMLElement);
    const index = goFirst ? 0 : goLast ? candidates.length - 1
      : current < 0 ? (direction > 0 ? 0 : candidates.length - 1)
        : (current + direction + candidates.length) % candidates.length;
    const next = candidates[index];
    next?.focus({ preventScroll: true });
    next?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }

  private navigate(elements: Iterable<HTMLElement>, previous: boolean, next: boolean, activate: boolean): void {
    const candidates = [...elements].filter((element) => !element.closest("[hidden]") && !element.hasAttribute("disabled"));
    if (candidates.length === 0) return;
    const current = candidates.indexOf(document.activeElement as HTMLElement);
    if (previous || next) {
      const direction = previous ? -1 : 1;
      const index = current < 0 ? (direction > 0 ? 0 : candidates.length - 1) : (current + direction + candidates.length) % candidates.length;
      candidates[index]?.focus({ preventScroll: true });
      return;
    }
    if (activate) {
      const target = current < 0 ? candidates[0] : candidates[current];
      target?.click();
    }
  }

  private updateSetting(input: HTMLInputElement | HTMLSelectElement): void {
    const key = input.dataset.setting as keyof GameSettings | undefined;
    if (!key) return;
    let value: string | number | boolean;
    if (input instanceof HTMLInputElement && input.type === "checkbox") value = input.checked;
    else if (input instanceof HTMLInputElement && input.type === "range") value = Number(input.value);
    else value = input.value;
    const patch: Partial<GameSettings> = { [key]: value } as Partial<GameSettings>;
    if (key === "graphicsQuality") {
      const scale = value === "high" ? 1.2 : value === "low" ? 0.78 : 1;
      patch.renderScale = scale;
    }
    const settings = this.settingsStore.update(patch);
    this.renderSettings();
    this.applySettingsVisuals(settings);
    this.audio.applyVolumes(settings);
    this.onSettingsChange?.(settings, key);
  }

  private renderSettings(): void {
    const settings = this.settingsStore.current;
    this.root.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-setting]").forEach((input) => {
      const key = input.dataset.setting as keyof GameSettings | undefined;
      if (!key) return;
      const value = settings[key];
      if (input instanceof HTMLInputElement && input.type === "checkbox") input.checked = Boolean(value);
      else input.value = String(value);
    });
    const fullscreen = this.element<HTMLButtonElement>("fullscreen-toggle");
    const fullscreenActive = getDesktopBridge()
      ? settings.displayMode === "borderless"
      : Boolean(document.fullscreenElement);
    fullscreen.textContent = fullscreenActive ? "EXIT FULLSCREEN" : "ENTER FULLSCREEN";
    this.element<HTMLSelectElement>("setting-resolution").disabled = !getDesktopBridge();
    this.setSettingsGroup(this.activeSettingsGroup);
  }

  private applySettingsVisuals(settings: Readonly<GameSettings>): void {
    this.root.style.setProperty("--ui-scale", String(settings.uiScale));
    this.root.classList.toggle("is-reduced-motion", settings.reducedMotion);
    this.root.classList.toggle("is-high-contrast", settings.highContrast);
    this.root.classList.toggle("hud-settings-hidden", !settings.hudVisible);
  }

  syncBrowserDisplayMode(): void {
    if (getDesktopBridge()) return;
    const displayMode = document.fullscreenElement ? "borderless" : "windowed";
    const settings = this.settingsStore.current.displayMode === displayMode
      ? this.settingsStore.current
      : this.settingsStore.update({ displayMode });
    this.renderSettings();
    this.applySettingsVisuals(settings);
  }

  private toggleFullscreen(): void {
    const desktop = getDesktopBridge();
    const nextMode = desktop
      ? this.settings.displayMode === "borderless" ? "windowed" : "borderless"
      : document.fullscreenElement ? "windowed" : "borderless";
    const settings = this.settingsStore.update({ displayMode: nextMode });
    this.renderSettings();
    this.applySettingsVisuals(settings);
    this.onSettingsChange?.(settings, "displayMode");
  }

  private setMenuTab(tab: MenuTab | undefined): void {
    if (!tab || !MENU_TABS.includes(tab) || (this.menuFromTitle && tab !== "settings")) return;
    this.root.querySelectorAll<HTMLButtonElement>("[data-menu-tab]").forEach((button) => {
      const active = button.dataset.menuTab === tab;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    this.root.querySelectorAll<HTMLElement>("[data-menu-pane]").forEach((pane) => {
      const active = pane.dataset.menuPane === tab;
      pane.classList.toggle("is-active", active);
      pane.hidden = !active;
    });
    if (tab === "skills") this.renderSkillMenu();
    else if (tab === "map") this.updateMap();
    else if (tab === "bestiary") this.renderBestiary();
    else if (tab === "settings") this.renderSettings();
    else if (tab === "inventory") this.renderInventory();
    else if (tab === "equipment") this.renderEquipment();
    else if (tab === "character") this.renderCharacter();
  }

  private setSettingsGroup(group: SettingsGroup | undefined): void {
    if (!group || !SETTINGS_GROUPS.includes(group)) return;
    this.activeSettingsGroup = group;
    this.root.querySelectorAll<HTMLButtonElement>("[data-settings-group]").forEach((button) => {
      const active = button.dataset.settingsGroup === group;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    this.root.querySelectorAll<HTMLElement>("[data-settings-pane]").forEach((pane) => {
      const active = pane.dataset.settingsPane === group;
      pane.classList.toggle("is-active", active);
      pane.hidden = !active;
    });
  }

  private renderInventory(): void {
    const stats = this.stats;
    if (!stats) return;
    const items = this.inventoryItems(stats);
    if (!items.some((item) => item.id === this.selectedItemId)) this.selectedItemId = items[0]?.id ?? "oathblade";
    const list = this.element<HTMLElement>("inventory-list");
    list.replaceChildren();
    for (const item of items) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `inventory-item${item.id === this.selectedItemId ? " is-selected" : ""}`;
      button.dataset.itemId = item.id;
      button.dataset.tooltip = this.itemTooltip(item);
      button.setAttribute("aria-describedby", "hover-tooltip");
      button.setAttribute("role", "option");
      button.setAttribute("aria-selected", String(item.id === this.selectedItemId));
      button.draggable = this.equipmentSlotForItem(item.id) !== null;
      const glyph = document.createElement("span");
      glyph.className = "item-glyph";
      glyph.textContent = item.symbol;
      const label = document.createElement("span");
      label.innerHTML = `<strong></strong><small></small>`;
      label.querySelector("strong")!.textContent = item.name;
      label.querySelector("small")!.textContent = item.equipped ? `${item.category} · EQUIPPED` : item.category;
      const quantity = document.createElement("span");
      quantity.className = "item-quantity";
      quantity.textContent = item.quantity > 1 || item.category === "CONSUMABLE" || item.category === "MATERIAL" ? `×${item.quantity}` : "";
      button.append(glyph, label, quantity);
      list.append(button);
    }
    const selected = items.find((item) => item.id === this.selectedItemId) ?? items[0];
    const detail = this.element<HTMLElement>("inventory-item-detail");
    detail.replaceChildren();
    if (!selected) {
      detail.textContent = "Nothing is carried yet.";
      return;
    }
    detail.append(this.textElement("span", "detail-category", selected.equipped ? `${selected.category} · EQUIPPED` : selected.category));
    detail.append(this.textElement("h4", "", selected.name));
    detail.append(this.textElement("p", "", selected.description));
    const statList = document.createElement("div");
    statList.className = "detail-stats";
    for (const stat of selected.stats) statList.append(this.textElement("span", "detail-stat", stat));
    detail.append(statList);
    const equipmentSlot = this.equipmentSlotForItem(selected.id);
    if (equipmentSlot) {
      const equipped = this.isEquipmentEquipped(equipmentSlot);
      const action = document.createElement("button");
      action.type = "button";
      action.className = "secondary-button settings-button";
      action.dataset.equipmentAction = equipmentSlot;
      action.textContent = equipped ? `UNEQUIP FROM ${this.equipmentSlotLabel(equipmentSlot)}` : `EQUIP TO ${this.equipmentSlotLabel(equipmentSlot)}`;
      detail.append(action);
    }
    if (selected.usable) {
      const use = document.createElement("button");
      use.type = "button";
      use.className = "secondary-button settings-button";
      use.dataset.useFlask = "true";
      use.textContent = "DRINK GLOAM DRAUGHT";
      use.disabled = selected.quantity <= 0 || stats.health >= stats.maxHealth || !stats.quickItemEquipped;
      use.dataset.tooltip = stats.quickItemEquipped ? "Drink one Gloam Draught. You will be asked to confirm before consuming it." : "Equip a Gloam Draught in the quick item slot before using it.";
      detail.append(use);
    }
    const summary = this.element<HTMLElement>("inventory-summary");
    summary.replaceChildren(
      this.textElement("span", "", `GLOAM DRAUGHTS  ${stats.flasks}`),
      this.textElement("span", "", `MOTHGLASS  ${stats.shards}`),
      this.textElement("span", "", `EMBER THREADS  ${stats.emberThreads}`),
      this.textElement("span", "", `ESSENCE  ${stats.essence}`),
    );
  }

  private inventoryItems(stats: PlayerStats): InventoryItem[] {
    const items: InventoryItem[] = [
      { id: "oathblade", name: "Gloam Oathblade", category: "MAIN HAND", symbol: "╱", quantity: 1, equipped: stats.mainHandEquipped, description: "The Wayfarer's broad blade, drawn from the last watchfire at Ashen Gate. Its edge carries the weight of the road, not a vow of class or blood.", stats: [stats.mainHandEquipped ? `${stats.attackPower} BASE ATTACK` : "MELEE ATTACKS DISABLED WHILE UNEQUIPPED", "HEAVY · POISE BREAK"] },
      { id: "buckler", name: "Wayfarer's Buckler", category: "OFF-HAND", symbol: "⬡", quantity: 1, equipped: stats.offHandEquipped, description: "A weathered heater shield of oak and iron. Raise the guard to blunt a strike, or turn the instant into a timed parry.", stats: [stats.offHandEquipped ? `${Math.round((1 - stats.guardCostMultiplier) * 100)}% GUARD EFFICIENCY` : "GUARD AND PARRY DISABLED WHILE UNEQUIPPED", "PARRY WINDOW · 0.24 S"] },
      { id: "gloam-draught", name: "Gloam Draught", category: "QUICK ITEM", symbol: "◍", quantity: stats.flasks, equipped: stats.quickItemEquipped, description: "A dark, ember-flecked cordial. Restores the Wayfarer's vigor; the Thread Keeper skill improves its healing.", stats: [stats.quickItemEquipped ? `${Math.round((56 + stats.vigor) * stats.flaskHealingMultiplier)} VIGOR RESTORED` : "EQUIP IN QUICK ITEM SLOT TO USE", `QUICK ITEM · ${bindingLabel(this.bindings.quickHeal)}`], usable: true },
    ];
    if (stats.shards > 0) items.push({ id: "mothglass", name: "Mothglass Shard", category: "MATERIAL", symbol: "✧", quantity: stats.shards, description: "A shard of pale glass that holds warmth without a flame. Found in a cache revealed by the Wayfarer's Lantern.", stats: ["MATERIAL · REGION 01"] });
    if (stats.emberThreads > 0) items.push({ id: "ember-thread", name: "Ember Thread", category: "MATERIAL", symbol: "⟢", quantity: stats.emberThreads, description: "A strand of the drowned bell's memory. Its warmth remains after the sound is gone.", stats: ["MATERIAL · REGION 01"] });
    if (this.foundDiscoveries.has("pale-causeway")) items.push({ id: "causeway-trace", name: "Pale Causeway Trace", category: "KEY ITEM", symbol: "⌖", quantity: 1, description: "A remembered line of cold light, enough to make the hidden road legible on the Vale map.", stats: ["WORLD PATH REVEALED"] });
    if (this.bossDefeated) items.push({ id: "drowned-sun-feather", name: "Feather of the Drowned Sun", category: "KEY ITEM", symbol: "☼", quantity: 1, description: "A feather from Minokawa's final shadow. The wing folded, but the road beyond the roost remains open.", stats: ["REGION 01 REWARD", "+240 ESSENCE RECEIVED"] });
    return items;
  }

  private renderEquipment(): void {
    const stats = this.stats;
    if (!stats) return;
    const slots = this.element<HTMLElement>("equipment-slots");
    slots.replaceChildren();
    const definitions: Array<{
      category: string;
      name: string;
      symbol: string;
      description: string;
      slot?: EquipmentSlot;
      itemId?: string;
      equipped?: boolean;
      tooltip?: string;
    }> = [
      { category: "MAIN HAND", name: stats.mainHandEquipped ? "Gloam Oathblade" : "Empty · Main Hand", symbol: "╱", description: stats.mainHandEquipped ? `${stats.attackPower} attack · heavy strikes break poise` : "Melee attacks are unavailable until a weapon is equipped.", slot: "mainHand", itemId: "oathblade", equipped: stats.mainHandEquipped, tooltip: this.equipmentTooltip("mainHand") },
      { category: "OFF-HAND", name: stats.offHandEquipped ? "Wayfarer's Buckler" : "Empty · Off-hand", symbol: "⬡", description: stats.offHandEquipped ? `${Math.round((1 - stats.guardCostMultiplier) * 100)}% guard efficiency · timed parry` : "Guarding and timed parries are unavailable until a shield is equipped.", slot: "offHand", itemId: "buckler", equipped: stats.offHandEquipped, tooltip: this.equipmentTooltip("offHand") },
      { category: "RELIC", name: "Wayfarer's Lantern", symbol: "◈", description: `${Math.floor(stats.lantern)} / ${stats.maxLantern} charge · reveal and pulse`, tooltip: "The Wayfarer's Lantern is required for this region's discoveries and cannot be unequipped." },
      { category: "QUICK ITEM", name: stats.quickItemEquipped ? "Gloam Draught" : "Empty · Quick Item", symbol: "◍", description: stats.quickItemEquipped ? `${stats.flasks} carried · restores ${Math.round((56 + stats.vigor) * stats.flaskHealingMultiplier)} vigor` : `${stats.flasks} Gloam Draughts carried · equip one to use the quick-item binding.`, slot: "quickItem", itemId: "gloam-draught", equipped: stats.quickItemEquipped, tooltip: this.equipmentTooltip("quickItem") },
    ];
    for (const definition of definitions) {
      const card = document.createElement(definition.slot ? "button" : "article");
      if (definition.slot) {
        const button = card as HTMLButtonElement;
        button.type = "button";
        button.dataset.equipmentSlot = definition.slot;
        if (definition.itemId) button.dataset.itemId = definition.itemId;
        button.setAttribute("aria-pressed", String(definition.equipped));
        button.setAttribute("aria-label", `${definition.category}: ${definition.name}. Click to ${definition.equipped ? "unequip" : "equip"}.`);
      }
      card.className = `equipment-slot${definition.slot && !definition.equipped ? " is-empty" : ""}`;
      if (definition.tooltip) {
        card.dataset.tooltip = definition.tooltip;
        card.setAttribute("aria-describedby", "hover-tooltip");
      }
      card.append(
        this.textElement("span", "equipment-symbol", definition.symbol),
        this.textElement("span", "slot-category", definition.category),
        this.textElement("strong", "", definition.name),
        this.textElement("small", "", definition.description),
      );
      if (definition.slot) card.append(this.textElement("span", "equipment-status", definition.equipped ? "EQUIPPED · CLICK TO REMOVE" : "EMPTY · CLICK TO EQUIP"));
      slots.append(card);
    }
    const derived = this.element<HTMLElement>("equipment-stat-list");
    derived.replaceChildren();
    for (const [label, value] of [
      ["ATTACK POWER", String(stats.attackPower)],
      ["HEALTH", `${Math.ceil(stats.health)} / ${stats.maxHealth}`],
      ["STAMINA", `${Math.ceil(stats.stamina)} / ${stats.maxStamina}`],
      ["LANTERN", `${Math.floor(stats.lantern)} / ${stats.maxLantern}`],
      ["DAMAGE REDUCTION", `${Math.round(stats.damageReduction * 100)}%`],
      ["EQUIPMENT LOAD", `${Number(stats.mainHandEquipped) + Number(stats.offHandEquipped)} · ${stats.quickItemEquipped ? "QUICK ITEM READY" : "NO QUICK ITEM"}`],
    ]) derived.append(this.derivedRow(label, value));
  }

  private renderSkillMenu(): void {
    const stats = this.stats;
    this.element<HTMLElement>("skill-point-count").textContent = String(stats?.lanternSkillPoints ?? 0);
    const pathPicker = this.element<HTMLElement>("skill-path-picker");
    pathPicker.replaceChildren();
    for (const path of LANTERN_SKILL_PATHS) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `skill-path-card${path.id === this.activeSkillPath ? " is-selected" : ""}`;
      button.dataset.skillPath = path.id;
      button.dataset.tooltip = `${path.title} · ${path.epithet}\n${path.description}\nSkills can be mixed with other paths.`;
      button.setAttribute("aria-describedby", "hover-tooltip");
      button.setAttribute("role", "tab");
      button.setAttribute("aria-selected", String(path.id === this.activeSkillPath));
      button.dataset.path = path.id;
      button.append(this.textElement("span", "path-symbol", path.symbol));
      const label = document.createElement("span");
      label.append(this.textElement("strong", "", path.title), this.textElement("small", "", path.epithet));
      button.append(label);
      pathPicker.append(button);
    }
    const path = LANTERN_SKILL_PATHS.find((entry) => entry.id === this.activeSkillPath) ?? LANTERN_SKILL_PATHS[0];
    const tree = this.element<HTMLElement>("skill-tree");
    tree.dataset.path = path.id;
    tree.replaceChildren();
    for (const skill of path.skills) {
      const unlocked = stats?.hasSkill(skill.id) ?? false;
      const canUnlock = Boolean(stats && canUnlockSkill(stats, skill));
      const equipped = stats?.equippedAbilityId === skill.id;
      const button = document.createElement("button");
      button.type = "button";
      button.className = `skill-node${unlocked ? " is-unlocked" : " is-locked"}${canUnlock ? " is-available" : ""}${equipped ? " is-equipped" : ""}${skill.id === this.selectedSkillId ? " is-selected" : ""}`;
      button.dataset.skillId = skill.id;
      button.setAttribute("role", "treeitem");
      button.setAttribute("aria-selected", String(skill.id === this.selectedSkillId));
      button.setAttribute("aria-label", `${skill.name}, ${unlocked ? "unlocked" : canUnlock ? "available" : "locked"}`);
      const missingRequirements = skill.requires.filter((requiredId) => !stats?.hasSkill(requiredId)).map((id) => skillById(id)?.name ?? id);
      const requirementText = missingRequirements.length ? `Requires ${missingRequirements.join(" and ")}.` : `Cost: ${skill.cost} Lantern Skill ${skill.cost === 1 ? "Point" : "Points"}.`;
      button.dataset.tooltip = `${skill.name} · ${unlocked ? "KINDLED" : canUnlock ? "AVAILABLE" : "SEALED"}\n${skill.summary}\nEffect: ${skill.effect}\n${requirementText}`;
      button.setAttribute("aria-describedby", "hover-tooltip");
      button.append(this.textElement("span", "skill-node-icon", skill.icon));
      const label = document.createElement("span");
      label.append(this.textElement("strong", "", skill.name), this.textElement("small", "", `${skill.kind.toUpperCase()} · TIER ${skill.tier} · ${skill.cost} ${skill.cost === 1 ? "POINT" : "POINTS"}`));
      button.append(label, this.textElement("span", "skill-state", equipped ? "ATTUNED" : unlocked ? "KINDLED" : canUnlock ? "AVAILABLE" : "SEALED"));
      tree.append(button);
    }
    this.renderSkillDetail();
    const unlockedCount = stats?.unlockedSkills.length ?? 0;
    this.element<HTMLElement>("skill-build-summary").innerHTML = `KINDLED ABILITIES · <strong>${unlockedCount} / ${LANTERN_SKILL_PATHS.reduce((sum, entry) => sum + entry.skills.length, 0)}</strong> · ATTUNED · <strong>${this.equippedAbilityName()}</strong>`;
  }

  private renderSkillDetail(): void {
    const skill = skillById(this.selectedSkillId);
    const stats = this.stats;
    const icon = this.element<HTMLElement>("skill-detail-icon");
    const state = this.element<HTMLElement>("skill-detail-state");
    const title = this.element<HTMLElement>("skill-detail-title");
    const description = this.element<HTMLElement>("skill-detail-description");
    const effect = this.element<HTMLElement>("skill-detail-effect");
    const requirements = this.element<HTMLElement>("skill-detail-requirements");
    const unlock = this.element<HTMLButtonElement>("skill-unlock-button");
    const equip = this.element<HTMLButtonElement>("skill-equip-button");
    if (!skill) return;
    const unlocked = stats?.hasSkill(skill.id) ?? false;
    const canUnlock = Boolean(stats && canUnlockSkill(stats, skill));
    icon.textContent = skill.icon;
    state.textContent = unlocked ? skill.kind === "active" && stats?.equippedAbilityId === skill.id ? "ATTUNED ACTIVE ABILITY" : "KINDLED SKILL" : canUnlock ? "AVAILABLE TO KINDLE" : "SEALED · REQUIREMENTS REMAIN";
    title.textContent = skill.name;
    description.textContent = skill.summary;
    effect.textContent = skill.effect;
    const missing = skill.requires.filter((requiredId) => !stats?.hasSkill(requiredId)).map((id) => skillById(id)?.name ?? id);
    requirements.textContent = missing.length ? `Requires ${missing.join(" and ")}.` : unlocked ? "This skill's gameplay effect is active." : `Cost · ${skill.cost} Lantern Skill ${skill.cost === 1 ? "Point" : "Points"}.`;
    unlock.hidden = unlocked;
    unlock.disabled = !canUnlock;
    unlock.textContent = `KINDLE · ${skill.cost} ${skill.cost === 1 ? "POINT" : "POINTS"}`;
    equip.hidden = skill.kind !== "active" || !unlocked;
    equip.textContent = stats?.equippedAbilityId === skill.id ? "UNATTUNE ABILITY" : "ATTUNE ABILITY";
  }

  private renderQuickItemSlot(): void {
    const button = this.element<HTMLButtonElement>("quick-heal");
    const stats = this.stats;
    const binding = bindingLabel(this.bindings.quickHeal);
    if (!stats) {
      button.disabled = true;
      button.title = `Gloam Draught · ${binding}`;
      button.setAttribute("aria-label", `Gloam Draught, keyboard ${binding}`);
      return;
    }
    button.disabled = !stats.quickItemEquipped || stats.flasks <= 0 || stats.health >= stats.maxHealth;
    const status = !stats.quickItemEquipped ? "Equip a Gloam Draught in the quick item slot first"
      : stats.flasks <= 0 ? "No Gloam Draughts remain"
        : stats.health >= stats.maxHealth ? "Vigor is already whole"
          : "Drink a Gloam Draught";
    button.title = `${status} · ${binding}`;
    button.setAttribute("aria-label", `${status}. Keyboard shortcut ${binding}.`);
  }

  private renderAbilitySlot(): void {
    const button = this.element<HTMLButtonElement>("ability-use-button");
    const name = this.element<HTMLElement>("ability-slot-name");
    const state = this.element<HTMLElement>("ability-slot-state");
    const icon = this.element<HTMLElement>("ability-slot-icon");
    const skill = this.stats?.equippedAbilityId ? skillById(this.stats.equippedAbilityId) : undefined;
    const usable = Boolean(skill && skill.kind === "active");
    const needsWeapon = skill?.id === "cinder-lance" && !this.stats?.mainHandEquipped;
    button.disabled = !usable || this.abilityCooldown > 0 || needsWeapon;
    icon.textContent = skill?.icon ?? "✧";
    name.textContent = skill?.name.toUpperCase() ?? "NO ABILITY";
    state.textContent = this.abilityCooldown > 0 ? `RECOVERING · ${this.abilityCooldown.toFixed(1)}s`
      : needsWeapon ? "EQUIP A MAIN-HAND WEAPON"
        : usable ? "ACTIVE SKILL · READY" : "UNLOCK AN ACTIVE SKILL";
    button.title = needsWeapon ? "Cinder Lance requires the Gloam Oathblade in the main hand"
      : usable ? `${skill?.name} · ${bindingLabel(this.bindings.ability)}` : "Unlock and attune an active Lantern skill";
    button.dataset.tooltip = needsWeapon ? `Cinder Lance\nEquip the Gloam Oathblade in the main hand to use this skill.\nKeyboard: ${bindingLabel(this.bindings.ability)}.`
      : usable ? `${skill?.name}\n${skill?.summary ?? ""}\n${skill?.effect ?? ""}\nKeyboard: ${bindingLabel(this.bindings.ability)}.`
        : "Unlock and attune an active Lantern skill to use it.";
  }

  private renderCharacter(): void {
    const stats = this.stats;
    if (!stats) return;
    const statList = this.element<HTMLElement>("character-stat-list");
    statList.replaceChildren();
    for (const [label, value] of [
      ["VIGOR", `${Math.ceil(stats.health)} / ${stats.maxHealth}`],
      ["STAMINA", `${Math.ceil(stats.stamina)} / ${stats.maxStamina}`],
      ["ATTACK", String(stats.attackPower)],
      ["LANTERN CHARGE", `${Math.floor(stats.lantern)} / ${stats.maxLantern}`],
      ["ESSENCE", String(stats.essence)],
      ["LANTERN SKILL POINTS", String(stats.lanternSkillPoints)],
    ]) {
      const card = document.createElement("div");
      card.className = "character-stat";
      card.append(this.textElement("span", "", label), this.textElement("strong", "", value));
      statList.append(card);
    }
    this.element<HTMLElement>("character-build-name").textContent = this.buildName();
    const ability = skillById(stats.equippedAbilityId ?? "");
    this.element<HTMLElement>("character-ability-name").textContent = ability?.name ?? "None attuned";
    this.element<HTMLElement>("character-ability-description").textContent = ability?.effect ?? "Unlock an active Lantern skill and attune it in the Lantern Skills path.";
    const summary = this.element<HTMLElement>("character-path-summary");
    summary.replaceChildren();
    for (const path of LANTERN_SKILL_PATHS) {
      const count = path.skills.filter((skill) => stats.hasSkill(skill.id)).length;
      if (count > 0) summary.append(this.textElement("span", "path-summary-chip", `${path.title} · ${count}`));
    }
    if (summary.childElementCount === 0) summary.append(this.textElement("span", "path-summary-chip", "NO PATH KINDLED"));
  }

  private buildName(): string {
    const stats = this.stats;
    if (!stats) return "Unbound flame";
    const path = LANTERN_SKILL_PATHS.map((entry) => ({ path: entry, count: entry.skills.filter((skill) => stats.hasSkill(skill.id)).length }))
      .sort((a, b) => b.count - a.count)[0];
    return path && path.count > 0 ? `${path.path.title} · ${path.path.epithet}` : "Unbound flame";
  }

  private equippedAbilityName(): string {
    return skillById(this.stats?.equippedAbilityId ?? "")?.name ?? "none";
  }

  private renderBestiary(): void {
    const list = this.element<HTMLElement>("bestiary-list");
    list.replaceChildren();
    for (const creature of BESTIARY) {
      const discovered = this.discoveredCreatures.has(creature.id);
      if (!discovered) {
        const veil = document.createElement("div");
        veil.className = "bestiary-entry is-veiled";
        veil.append(this.textElement("span", "bestiary-glyph", "?"), this.textElement("span", "", "Unrecorded presence"), this.textElement("small", "", "VEILED"));
        list.append(veil);
        continue;
      }
      const button = document.createElement("button");
      button.type = "button";
      button.className = `bestiary-entry${this.selectedCreatureId === creature.id ? " is-selected" : ""}`;
      button.dataset.creatureId = creature.id;
      button.append(this.textElement("span", "bestiary-glyph", creature.silhouette));
      const label = document.createElement("span");
      label.append(this.textElement("strong", "", creature.name), this.textElement("small", "", creature.epithet.toUpperCase()));
      button.append(label, this.textElement("small", "", "KNOWN"));
      list.append(button);
    }
    const detail = this.element<HTMLElement>("bestiary-detail");
    detail.replaceChildren();
    const selected = BESTIARY.find((creature) => creature.id === this.selectedCreatureId && this.discoveredCreatures.has(creature.id));
    if (!selected) {
      detail.classList.add("is-veiled");
      detail.append(this.textElement("span", "bestiary-seal", "?"), this.textElement("span", "section-kicker", "THE LANTERN HAS NOT YET FOUND ITS SHAPE"), this.textElement("p", "", "Encounter a creature or bring the lantern near its spoor to name it. Weaknesses and hidden lantern traces must still be earned."));
      return;
    }
    detail.classList.remove("is-veiled");
    detail.append(this.createBestiaryPortrait(selected.id), this.textElement("span", "bestiary-seal", selected.silhouette), this.textElement("span", "section-kicker", `KNOWN · ${selected.region.toUpperCase()}`), this.textElement("h4", "", selected.name), this.textElement("p", "creature-epithet", selected.epithet));
    detail.append(this.bestiaryRecord("FIELD ACCOUNT", selected.account), this.bestiaryRecord("BEHAVIOR", selected.behavior));
    detail.append(this.knownCreatureWeaknesses.has(selected.id)
      ? this.bestiaryRecord("KNOWN WEAKNESS", selected.weakness)
      : this.bestiaryRecord("WEAKNESS · UNPROVEN", "Observe its attacks, break its poise, or test the lantern before trusting a weakness."));
    detail.append(this.lanternRevealedCreatures.has(selected.id)
      ? this.bestiaryRecord("LANTERN REVELATION", selected.lanternLore)
      : this.bestiaryRecord("LANTERN RECORD · VEILED", "Pulse the lantern near this creature to uncover its spectral trace."));
  }

  private createBestiaryPortrait(creatureId: string): SVGSVGElement {
    const namespace = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(namespace, "svg");
    svg.setAttribute("viewBox", "0 0 240 140");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", creatureId === "minokawa" ? "Original avian shadow with outstretched wings" : "Soot-coated wolf silhouette in profile");
    svg.classList.add("bestiary-portrait");
    const appendPath = (data: string, className: string): void => {
      const path = document.createElementNS(namespace, "path");
      path.setAttribute("d", data);
      path.classList.add(className);
      svg.append(path);
    };
    if (creatureId === "minokawa") {
      appendPath("M119 70 C95 58 70 38 22 24 C42 43 50 58 63 73 C41 66 23 62 8 61 C31 78 52 89 78 92 L102 83 L116 120 L123 120 L128 83 L154 92 C181 88 205 77 232 59 C208 61 188 66 169 74 C184 57 197 41 215 19 C174 35 147 57 122 70 Z", "portrait-wing");
      appendPath("M112 82 L105 108 L115 101 L120 121 L126 101 L137 108 L128 82 Z", "portrait-body");
      appendPath("M115 117 L108 130 M125 117 L132 130 M105 129 L111 129 M129 129 L135 129", "portrait-detail");
      const eye = document.createElementNS(namespace, "circle");
      eye.setAttribute("cx", "122"); eye.setAttribute("cy", "76"); eye.setAttribute("r", "2.2"); eye.classList.add("portrait-eye"); svg.append(eye);
    } else {
      appendPath("M17 91 L37 82 L52 66 L72 49 L104 47 L123 41 L143 45 L157 34 L169 46 L189 48 L220 59 L208 68 L181 66 L169 77 L163 105 L151 105 L151 80 L119 82 L103 106 L92 106 L98 82 L69 80 L55 105 L43 105 L49 79 L31 92 Z", "portrait-wolf");
      appendPath("M149 45 L157 24 L169 44 M134 45 L128 28 L143 45 M206 60 L225 55 L215 66", "portrait-detail");
      const eye = document.createElementNS(namespace, "circle");
      eye.setAttribute("cx", "185"); eye.setAttribute("cy", "56"); eye.setAttribute("r", "2.2"); eye.classList.add("portrait-eye"); svg.append(eye);
    }
    return svg;
  }

  private bestiaryRecord(label: string, text: string): HTMLElement {
    const section = document.createElement("section");
    section.className = "bestiary-record";
    section.append(this.textElement("strong", "", label), this.textElement("p", "", text));
    return section;
  }

  private updateDiscoveryList(): void {
    const list = this.element<HTMLElement>("discovery-list");
    list.replaceChildren();
    for (const discovery of LANTERN_DISCOVERIES) {
      const found = this.foundDiscoveries.has(discovery.id);
      const chip = document.createElement("span");
      chip.className = `discovery-chip${found ? " is-found" : ""}`;
      chip.textContent = found ? `✧ ${discovery.name}` : "? · Unseen lantern trace";
      list.append(chip);
    }
  }

  private handleMapWheel(event: WheelEvent): void {
    const direction = Math.sign(event.deltaY);
    if (!direction) return;
    event.preventDefault();
    this.setMapZoom(this.mapZoom - direction * 0.12);
  }

  private setMapZoom(value: number): void {
    this.mapZoom = Math.round(Math.max(0.8, Math.min(2.4, value)) * 100) / 100;
    const map = this.element<HTMLElement>("world-map");
    const mapContents = map.querySelector<HTMLElement>(".map-contents");
    if (mapContents) mapContents.style.transform = `scale(${this.mapZoom})`;
    const resetButton = map.querySelector<HTMLButtonElement>('[data-map-zoom="reset"]');
    if (resetButton) resetButton.textContent = `${Math.round(this.mapZoom * 100)}%`;
    map.setAttribute("aria-label", this.mapAriaLabel());
  }

  private mapAriaLabel(): string {
    return `Parchment map of discovered Region 01 locations · ${Math.round(this.mapZoom * 100)} percent. Scroll or use zoom buttons.`;
  }

  private updateMap(): void {
    const map = this.element<HTMLElement>("world-map");
    if (!map) return;
    map.replaceChildren();
    map.setAttribute("aria-label", this.mapAriaLabel());
    const mapContents = document.createElement("div");
    mapContents.className = "map-contents";
    mapContents.style.transform = `scale(${this.mapZoom})`;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 100 100");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.classList.add("map-routes");
    const point = (id: string): { x: number; y: number } | null => {
      const location = REGION_LOCATIONS.find((entry) => entry.id === id);
      if (!location) return null;
      return { x: 9 + (location.x + 72) / 150 * 82, y: 12 + (55 - location.z) / 120 * 76 };
    };
    const causewayFound = this.foundDiscoveries.has("pale-causeway");
    for (const route of REGION_ROUTES) {
      if (route.secret && !causewayFound) continue;
      const from = point(route.from);
      const to = point(route.to);
      if (!from || !to) continue;
      const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
      line.setAttribute("x1", String(from.x));
      line.setAttribute("y1", String(from.y));
      line.setAttribute("x2", String(to.x));
      line.setAttribute("y2", String(to.y));
      line.classList.add("map-route");
      if (route.secret) line.classList.add("is-secret");
      svg.append(line);
    }
    mapContents.append(svg);
    for (const location of REGION_LOCATIONS) {
      const known = this.knownLocations.has(location.id);
      const marker = document.createElement("button");
      marker.type = "button";
      marker.className = `map-marker${known ? " is-known" : " is-unknown"}${location.id === this.currentLocation ? " is-current" : ""}${location.id === this.selectedMapLocationId ? " is-selected" : ""}`;
      marker.dataset.mapLocation = location.id;
      const coords = point(location.id)!;
      marker.style.left = `${coords.x}%`;
      marker.style.top = `${coords.y}%`;
      marker.setAttribute("aria-label", known ? `${location.name}${location.id === this.currentLocation ? ", current location" : ""}` : "Uncharted location");
      marker.dataset.tooltip = known ? `${location.name}\n${location.description}` : "Uncharted ground · carry the lantern and record what it reveals.";
      marker.setAttribute("aria-describedby", "hover-tooltip");
      marker.append(this.textElement("span", "marker-stone", known ? location.id === this.currentLocation ? "✦" : "•" : "?"));
      marker.append(this.textElement("span", "marker-label", known ? location.shortName : "Uncharted"));
      mapContents.append(marker);
    }
    map.append(mapContents);
    const zoomControls = document.createElement("div");
    zoomControls.className = "map-zoom-controls";
    zoomControls.setAttribute("aria-label", "Map zoom controls");
    for (const control of [
      { action: "out", label: "−", name: "Zoom map out" },
      { action: "reset", label: `${Math.round(this.mapZoom * 100)}%`, name: "Reset map zoom" },
      { action: "in", label: "+", name: "Zoom map in" },
    ]) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.mapZoom = control.action;
      button.textContent = control.label;
      button.title = control.name;
      button.setAttribute("aria-label", control.name);
      zoomControls.append(button);
    }
    map.append(zoomControls);
    this.renderMapDetail();
  }

  private renderMapDetail(): void {
    if (this.selectedMapLocationId && !this.knownLocations.has(this.selectedMapLocationId)) {
      this.element<HTMLElement>("map-location-name").textContent = "Uncharted ground";
      this.element<HTMLElement>("map-location-description").textContent = "No road has been recorded here. Carry the lantern and mark what it reveals.";
      return;
    }
    const id = this.selectedMapLocationId ?? this.currentLocation;
    const location = REGION_LOCATIONS.find((entry) => entry.id === id);
    this.element<HTMLElement>("map-location-name").textContent = location?.name ?? "Uncharted ground";
    this.element<HTMLElement>("map-location-description").textContent = location?.description ?? "No road has been recorded here. Carry the lantern and mark what it reveals.";
  }

  private itemTooltip(item: InventoryItem): string {
    const equipped = item.equipped ? "Equipped" : "Not equipped";
    return `${item.name} · ${item.category}\n${equipped} · Quantity ${item.quantity}\n${item.description}\n${item.stats.join(" · ")}`;
  }

  private focusInventoryItem(itemId: string): void {
    const button = [...this.element<HTMLElement>("inventory-list").querySelectorAll<HTMLButtonElement>("[data-item-id]")]
      .find((candidate) => candidate.dataset.itemId === itemId);
    button?.focus({ preventScroll: true });
    button?.scrollIntoView?.({ block: "nearest" });
  }

  private focusBestiaryEntry(creatureId: string): void {
    const button = [...this.element<HTMLElement>("bestiary-list").querySelectorAll<HTMLButtonElement>("[data-creature-id]")]
      .find((candidate) => candidate.dataset.creatureId === creatureId);
    button?.focus({ preventScroll: true });
    button?.scrollIntoView?.({ block: "nearest" });
  }

  private focusMapMarker(locationId: string): void {
    const button = [...this.element<HTMLElement>("world-map").querySelectorAll<HTMLButtonElement>("[data-map-location]")]
      .find((candidate) => candidate.dataset.mapLocation === locationId);
    button?.focus({ preventScroll: true });
  }

  private focusSkillNode(skillId: string): void {
    const button = [...this.element<HTMLElement>("skill-tree").querySelectorAll<HTMLButtonElement>("[data-skill-id]")]
      .find((candidate) => candidate.dataset.skillId === skillId);
    button?.focus({ preventScroll: true });
    button?.scrollIntoView?.({ block: "nearest" });
  }

  private focusSkillPath(pathId: LanternPathId): void {
    const button = [...this.element<HTMLElement>("skill-path-picker").querySelectorAll<HTMLButtonElement>("[data-skill-path]")]
      .find((candidate) => candidate.dataset.skillPath === pathId);
    button?.focus({ preventScroll: true });
  }

  private focusEquipmentSlot(slot: EquipmentSlot): void {
    const button = [...this.element<HTMLElement>("equipment-slots").querySelectorAll<HTMLButtonElement>("[data-equipment-slot]")]
      .find((candidate) => candidate.dataset.equipmentSlot === slot);
    button?.focus({ preventScroll: true });
    button?.scrollIntoView?.({ block: "nearest" });
  }

  private itemIdForEquipmentSlot(slot: EquipmentSlot): string {
    if (slot === "mainHand") return "oathblade";
    if (slot === "offHand") return "buckler";
    return "gloam-draught";
  }

  private focusEquipmentSlotOrItem(slot: EquipmentSlot): void {
    const equipmentPane = this.root.querySelector<HTMLElement>("[data-menu-pane='equipment']");
    if (equipmentPane && !equipmentPane.hidden) this.focusEquipmentSlot(slot);
    else this.focusInventoryItem(this.itemIdForEquipmentSlot(slot));
  }

  private equipmentSlotForItem(itemId: string): EquipmentSlot | null {
    if (itemId === "oathblade") return "mainHand";
    if (itemId === "buckler") return "offHand";
    if (itemId === "gloam-draught") return "quickItem";
    return null;
  }

  private equipmentSlotLabel(slot: EquipmentSlot): string {
    if (slot === "mainHand") return "MAIN HAND";
    if (slot === "offHand") return "OFF-HAND";
    return "QUICK ITEM";
  }

  private isEquipmentEquipped(slot: EquipmentSlot): boolean {
    if (!this.stats) return false;
    if (slot === "mainHand") return this.stats.mainHandEquipped;
    if (slot === "offHand") return this.stats.offHandEquipped;
    return this.stats.quickItemEquipped;
  }

  private equipmentTooltip(slot: EquipmentSlot): string {
    const stats = this.stats;
    if (!stats) return this.equipmentSlotLabel(slot);
    if (slot === "mainHand") return `${this.equipmentSlotLabel(slot)} · ${stats.mainHandEquipped ? "EQUIPPED" : "EMPTY"}\nGloam Oathblade · ${stats.mainHandEquipped ? `${stats.attackPower} base attack` : "melee attacks are disabled while empty"}.\nNo alternate weapons are carried in Region 01.`;
    if (slot === "offHand") return `${this.equipmentSlotLabel(slot)} · ${stats.offHandEquipped ? "EQUIPPED" : "EMPTY"}\nWayfarer's Buckler · guard and timed parry${stats.offHandEquipped ? ` · ${Math.round((1 - stats.guardCostMultiplier) * 100)}% guard efficiency` : " unavailable while empty"}.\nNo alternate shields or armor are carried in Region 01.`;
    return `${this.equipmentSlotLabel(slot)} · ${stats.quickItemEquipped ? "EQUIPPED" : "EMPTY"}\nGloam Draughts · ${stats.flasks} carried · ${Math.round((56 + stats.vigor) * stats.flaskHealingMultiplier)} vigor restored.\nKeyboard shortcut: ${bindingLabel(this.bindings.quickHeal)}.`;
  }

  private requestEquipmentToggle(slot: EquipmentSlot): void {
    const equipped = this.isEquipmentEquipped(slot);
    if (equipped) {
      const itemName = slot === "mainHand" ? "Gloam Oathblade" : slot === "offHand" ? "Wayfarer's Buckler" : "Gloam Draught";
      const consequence = slot === "mainHand" ? "Melee attacks and Cinder Lance will be unavailable until a weapon is re-equipped."
        : slot === "offHand" ? "Guarding and timed parries will be unavailable until a shield is re-equipped."
          : "The quick-item key and HUD slot will no longer use Gloam Draughts.";
      this.openConfirmation(
        `Unequip ${itemName}?`,
        `${consequence} You can equip it again from Inventory or Equipment.`,
        () => this.applyEquipmentChange(slot, false),
        "UNEQUIP",
        "KEEP EQUIPPED",
      );
      return;
    }
    this.applyEquipmentChange(slot, true);
  }

  private applyEquipmentChange(slot: EquipmentSlot, equipped: boolean): void {
    const changed = this.onEquipmentChange
      ? this.onEquipmentChange(slot, equipped)
      : Boolean(this.stats?.setEquipment(slot, equipped));
    if (!changed) {
      this.showToast("That item could not be equipped in this slot.", 1600);
      return;
    }
    if (!this.onEquipmentChange && this.stats) {
      this.renderInventory();
      this.renderEquipment();
      this.renderCharacter();
      this.renderAbilitySlot();
    }
    this.hideContextMenu();
    this.focusEquipmentSlotOrItem(slot);
  }

  private handleTooltipPointerOver(event: PointerEvent): void {
    if (event.pointerType === "touch") return;
    const source = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>("[data-tooltip]") : null;
    if (!source || !source.dataset.tooltip) return;
    this.queueTooltip(source, event.clientX, event.clientY);
  }

  private handleTooltipPointerMove(event: PointerEvent): void {
    if (!this.tooltipSource || this.element<HTMLElement>("hover-tooltip").hidden) return;
    this.tooltipX = event.clientX;
    this.tooltipY = event.clientY;
    this.positionTooltip();
  }

  private handleTooltipPointerOut(event: PointerEvent): void {
    if (!this.tooltipSource) return;
    const related = event.relatedTarget;
    if (related instanceof Node && this.tooltipSource.contains(related)) return;
    const next = related instanceof HTMLElement ? related.closest<HTMLElement>("[data-tooltip]") : null;
    if (next?.dataset.tooltip) {
      this.queueTooltip(next, event.clientX, event.clientY);
      return;
    }
    this.hideTooltip();
  }

  private handleTooltipFocusIn(event: FocusEvent): void {
    const source = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>("[data-tooltip]") : null;
    if (!source?.dataset.tooltip) return;
    const bounds = source.getBoundingClientRect();
    this.queueTooltip(source, bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
  }

  private handleTooltipFocusOut(event: FocusEvent): void {
    const related = event.relatedTarget;
    if (related instanceof Node && this.tooltipSource?.contains(related)) return;
    this.hideTooltip();
  }

  private queueTooltip(source: HTMLElement, x: number, y: number): void {
    window.clearTimeout(this.tooltipTimer);
    this.tooltipSource = source;
    this.tooltipX = x;
    this.tooltipY = y;
    const tooltip = this.element<HTMLElement>("hover-tooltip");
    tooltip.hidden = true;
    this.tooltipTimer = window.setTimeout(() => {
      if (this.tooltipSource !== source || !source.isConnected) return;
      tooltip.textContent = source.dataset.tooltip ?? "";
      tooltip.hidden = !tooltip.textContent;
      this.positionTooltip();
    }, 380);
  }

  private positionTooltip(): void {
    const tooltip = this.element<HTMLElement>("hover-tooltip");
    if (tooltip.hidden) return;
    const bounds = tooltip.getBoundingClientRect();
    const width = bounds.width || 300;
    const height = bounds.height || 90;
    const left = Math.max(8, Math.min(this.tooltipX + 15, window.innerWidth - width - 8));
    const below = this.tooltipY + 19;
    const top = below + height <= window.innerHeight - 8 ? below : Math.max(8, this.tooltipY - height - 12);
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  }

  private hideTooltip(): void {
    window.clearTimeout(this.tooltipTimer);
    this.tooltipSource = null;
    const tooltip = this.root.querySelector<HTMLElement>("#hover-tooltip");
    if (tooltip) tooltip.hidden = true;
  }

  private handleContextMenu(event: MouseEvent): void {
    const target = event.target instanceof HTMLElement ? event.target : null;
    const equipmentButton = target?.closest<HTMLElement>("[data-equipment-slot]");
    const itemButton = equipmentButton ? null : target?.closest<HTMLElement>("[data-item-id]");
    const skillButton = target?.closest<HTMLElement>("[data-skill-id]");
    if (!itemButton && !equipmentButton && !skillButton) {
      this.hideContextMenu();
      return;
    }
    event.preventDefault();
    const actions: Array<{ label: string; run: () => void }> = [];
    let focusTarget: HTMLElement | null = null;
    this.contextItemId = itemButton?.dataset.itemId ?? null;
    this.contextEquipmentSlot = (equipmentButton?.dataset.equipmentSlot ?? (this.contextItemId ? this.equipmentSlotForItem(this.contextItemId) : null)) as EquipmentSlot | null;

    if (this.contextItemId) {
      this.selectedItemId = this.contextItemId;
      this.renderInventory();
      focusTarget = [...this.element<HTMLElement>("inventory-list").querySelectorAll<HTMLElement>("[data-item-id]")]
        .find((button) => button.dataset.itemId === this.contextItemId) ?? null;
      const inspectedItemId = this.contextItemId;
      actions.push({ label: "Inspect item", run: () => {
        this.selectedItemId = inspectedItemId ?? this.selectedItemId;
        this.renderInventory();
        this.focusInventoryItem(this.selectedItemId);
      } });
    } else if (equipmentButton) {
      focusTarget = equipmentButton;
      const slot = this.contextEquipmentSlot;
      actions.push({ label: "Inspect equipment", run: () => {
        this.setMenuTab("equipment");
        if (slot) this.focusEquipmentSlot(slot);
      } });
    } else if (skillButton) {
      const skillId = skillButton.dataset.skillId;
      focusTarget = skillButton;
      actions.push({ label: "Inspect skill", run: () => {
        if (skillId) {
          this.selectedSkillId = skillId;
          this.renderSkillMenu();
          this.focusSkillNode(skillId);
        }
      } });
    }

    const slot = this.contextEquipmentSlot;
    if (slot) {
      const equipped = this.isEquipmentEquipped(slot);
      actions.push({ label: equipped ? `Unequip from ${this.equipmentSlotLabel(slot)}` : `Equip to ${this.equipmentSlotLabel(slot)}`, run: () => this.requestEquipmentToggle(slot) });
    }
    if (this.contextItemId === "gloam-draught") {
      actions.push({ label: "Drink Gloam Draught…", run: () => this.confirmFlaskUse() });
    }
    this.openContextMenu(actions, event.clientX, event.clientY, focusTarget);
  }

  private confirmFlaskUse(): void {
    const stats = this.stats;
    if (!stats?.quickItemEquipped || stats.flasks <= 0 || stats.health >= stats.maxHealth) {
      this.showToast("A Gloam Draught cannot be used right now.", 1500);
      return;
    }
    this.openConfirmation(
      "Drink a Gloam Draught?",
      "One draught will be consumed to restore vigor. This cannot be undone.",
      () => {
        this.onUseFlask?.();
        this.focusInventoryItem(this.selectedItemId);
      },
      "DRINK DRAUGHT",
      "KEEP IT",
    );
  }

  private openContextMenu(actions: Array<{ label: string; run: () => void }>, x: number, y: number, focusTarget: HTMLElement | null): void {
    const menu = this.element<HTMLElement>("inventory-context-menu");
    menu.replaceChildren();
    this.contextReturnFocus = focusTarget;
    for (const action of actions) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "context-menu-action";
      button.setAttribute("role", "menuitem");
      button.textContent = action.label;
      button.addEventListener("click", () => {
        this.hideContextMenu(true);
        action.run();
      });
      menu.append(button);
    }
    if (actions.length === 0) return;
    menu.hidden = false;
    const scale = this.settings.uiScale;
    const width = (menu.offsetWidth || 180) * scale;
    const height = (menu.offsetHeight || actions.length * 38) * scale;
    menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - height - 8))}px`;
    menu.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
  }

  private hideContextMenu(restoreFocus = false): void {
    const menu = this.root.querySelector<HTMLElement>("#inventory-context-menu");
    if (menu) {
      menu.hidden = true;
      menu.replaceChildren();
    }
    const focusTarget = this.contextReturnFocus;
    this.contextReturnFocus = null;
    this.contextItemId = null;
    this.contextEquipmentSlot = null;
    if (restoreFocus && focusTarget?.isConnected) focusTarget.focus({ preventScroll: true });
  }

  private dismissContextMenuOutside(event: PointerEvent): void {
    const menu = this.root.querySelector<HTMLElement>("#inventory-context-menu");
    if (menu && !menu.hidden && event.target instanceof Node && !menu.contains(event.target)) this.hideContextMenu();
  }

  private setBar(id: string, current: number, maximum: number, ariaMaximum = maximum): void {
    const bar = this.element<HTMLElement>(id);
    const percent = maximum <= 0 ? 0 : Math.min(100, Math.max(0, current / maximum * 100));
    bar.style.width = `${percent}%`;
    const track = bar.parentElement;
    track?.setAttribute("aria-valuenow", String(Math.round(current)));
    track?.setAttribute("aria-valuemax", String(Math.round(ariaMaximum)));
  }

  private renderControlBindings(): void {
    const list = this.element<HTMLElement>("key-binding-list");
    list.replaceChildren();
    for (const [action, label] of CONTROL_LABELS) {
      const row = document.createElement("div");
      row.className = "key-binding-row";
      row.append(this.textElement("span", "", label));
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.rebind = action;
      button.textContent = bindingLabel(this.bindings[action]);
      row.append(button);
      list.append(row);
    }
  }

  private beginRebind(action: InputAction, button: HTMLButtonElement): void {
    this.cancelRebind();
    this.pendingRebind = action;
    this.pendingRebindButton = button;
    button.textContent = "PRESS KEY…";
    this.element<HTMLElement>("rebind-status").textContent = `Press a key for ${CONTROL_LABELS.find(([id]) => id === action)?.[1] ?? action}. Escape cancels.`;
    window.addEventListener("keydown", this.onCaptureKeyBound, true);
  }

  private captureBinding(event: KeyboardEvent): void {
    if (!this.pendingRebind) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.code === "Escape") {
      this.cancelRebind();
      this.element<HTMLElement>("rebind-status").textContent = "Key assignment cancelled.";
      return;
    }
    if (event.code.startsWith("Shift") || event.code.startsWith("Control") || event.code.startsWith("Alt") || event.code.startsWith("Meta")) return;
    const action = this.pendingRebind;
    const success = this.onRebind?.(action, event.code) ?? false;
    this.cancelRebind();
    if (success) {
      this.bindings = { ...this.bindings, [action]: event.code };
      this.setBindings(this.bindings);
      this.element<HTMLElement>("rebind-status").textContent = `${CONTROL_LABELS.find(([id]) => id === action)?.[1] ?? action} bound to ${bindingLabel(event.code)}.`;
    } else {
      this.renderControlBindings();
      this.element<HTMLElement>("rebind-status").textContent = "That key is already assigned or cannot be used. Choose a different key.";
    }
  }

  private cancelRebind(): void {
    if (this.pendingRebindButton && this.pendingRebind) this.pendingRebindButton.textContent = bindingLabel(this.bindings[this.pendingRebind]);
    this.pendingRebind = null;
    this.pendingRebindButton = null;
    window.removeEventListener("keydown", this.onCaptureKeyBound, true);
  }

  private openConfirmation(
    title: string,
    message: string,
    onAccept: () => void,
    acceptLabel = "KINDLE ANEW",
    cancelLabel = "KEEP THIS JOURNEY",
  ): void {
    this.element<HTMLElement>("confirm-title").textContent = title;
    this.element<HTMLElement>("confirm-message").textContent = message;
    this.element<HTMLButtonElement>("confirm-accept").textContent = acceptLabel;
    this.element<HTMLButtonElement>("confirm-cancel").textContent = cancelLabel;
    this.confirmationTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.confirmAction = onAccept;
    this.element<HTMLElement>("confirm-dialog").hidden = false;
    this.element<HTMLButtonElement>("confirm-cancel").focus({ preventScroll: true });
  }

  private confirmAction: (() => void) | null = null;

  private acceptConfirmation(): void {
    const action = this.confirmAction;
    this.closeConfirmation(false);
    action?.();
  }

  private closeConfirmation(restoreFocus = true): void {
    this.confirmAction = null;
    this.element<HTMLElement>("confirm-dialog").hidden = true;
    const trigger = this.confirmationTrigger;
    this.confirmationTrigger = null;
    if (restoreFocus && trigger?.isConnected && !trigger.hasAttribute("disabled")) trigger.focus({ preventScroll: true });
  }

  private textElement<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text: string): HTMLElementTagNameMap[K] {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.textContent = text;
    return element;
  }

  private derivedRow(label: string, value: string): HTMLElement {
    const row = document.createElement("div");
    row.className = "derived-row";
    row.append(this.textElement("span", "", label), this.textElement("strong", "", value));
    return row;
  }

  private focusGameplayCanvas(): void {
    if (!this.root.classList.contains("is-gameplay")) return;
    this.root.querySelector<HTMLCanvasElement>("#game-canvas")?.focus({ preventScroll: true });
  }

  private element<T extends HTMLElement>(id: string): T {
    const element = this.root.querySelector<T>(`#${id}`);
    if (!element) throw new Error(`HUD element #${id} is missing from index.html`);
    return element;
  }
}

function bindingLabel(code: string): string {
  const names: Record<string, string> = { Space: "SPACE", Escape: "ESC", Tab: "TAB", Enter: "ENTER", Backspace: "BACKSPACE", ShiftLeft: "L-SHIFT", ShiftRight: "R-SHIFT", ControlLeft: "L-CTRL", ControlRight: "R-CTRL" };
  if (names[code]) return names[code];
  if (code.startsWith("Key")) return code.slice(3).toUpperCase();
  if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Arrow")) return code.slice(5).toUpperCase();
  return code.toUpperCase();
}

function isCriticalMessage(message: string): boolean {
  return /damage|drowned sun|minokawa|heart|fallen|fades|spent|gloam draught|no .* remain|not enough|low vigor|restore|ward|death|wakes|crash|leave the vale|close this browser/i.test(message);
}
