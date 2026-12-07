import { BESTIARY } from "../data/Bestiary";
import { LANTERN_DISCOVERIES, REGION_LOCATIONS, REGION_ROUTES } from "../data/Region01";
import { DEFAULT_INPUT_BINDINGS, type InputAction, type InputBindings } from "../core/InputManager";
import { canUnlockSkill, LANTERN_SKILL_PATHS, skillById, type LanternPathId } from "../progression/LanternSkillPaths";
import type { PlayerStats } from "../progression/PlayerStats";
import { GameSettingsStore, type GameSettings } from "./GameSettings";
import { LanternAudio } from "./LanternAudio";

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
  onUseAbility: (() => void) | null = null;
  onSettingsChange: ((settings: Readonly<GameSettings>) => void) | null = null;
  onRebind: ((action: InputAction, code: string) => boolean) | null = null;
  onResetBindings: (() => void) | null = null;
  onQuit: (() => void) | null = null;

  readonly audio = new LanternAudio();
  private readonly settingsStore = new GameSettingsStore();
  private toastTimer = 0;
  private feedbackTimer = 0;
  private noticeTimer = 0;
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
  private stats: PlayerStats | null = null;
  private bossDefeated = false;
  private abilityCooldown = 0;
  private wardRemaining = 0;
  private bindings: Readonly<InputBindings> = { ...DEFAULT_INPUT_BINDINGS };
  private pendingRebind: InputAction | null = null;
  private pendingRebindButton: HTMLButtonElement | null = null;
  private readonly onCaptureKeyBound = (event: KeyboardEvent): void => this.captureBinding(event);

  constructor(private readonly root: HTMLElement = document.body) {
    this.applySettingsVisuals(this.settingsStore.current);
    this.renderSettings();
    this.bindControls();
  }

  get settings(): Readonly<GameSettings> {
    return this.settingsStore.current;
  }

  setLoading(progress: number, caption: string): void {
    this.element<HTMLElement>("loading-bar").style.width = `${Math.max(0, Math.min(100, progress))}%`;
    this.element<HTMLElement>("loading-caption").textContent = caption;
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
  }

  hidePause(): void {
    this.element<HTMLElement>("pause-screen").hidden = true;
  }

  openNotes(tab: MenuTab = "inventory"): void {
    this.menuFromTitle = false;
    this.element<HTMLElement>("inventory-screen").hidden = false;
    this.setMenuTab(tab);
    this.element<HTMLButtonElement>("menu-close").focus({ preventScroll: true });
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
  }

  closeMenuFromButton(): void {
    if (this.menuFromTitle) {
      this.menuFromTitle = false;
      this.element<HTMLElement>("inventory-screen").hidden = true;
      this.root.querySelectorAll<HTMLButtonElement>("[data-menu-tab]").forEach((button) => { button.disabled = false; });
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

  showCombatFeedback(message: string): void {
    const text = this.element<HTMLElement>("combat-feedback");
    text.textContent = message;
    text.classList.add("is-visible");
    window.clearTimeout(this.feedbackTimer);
    this.feedbackTimer = window.setTimeout(() => text.classList.remove("is-visible"), 650);
    this.audio.playUiNote("select");
  }

  showEnding(): void {
    this.element<HTMLElement>("ending-screen").hidden = false;
    this.root.classList.add("is-judgement");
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
    this.renderControlBindings();
  }

  dispose(): void {
    this.cancelRebind();
    window.clearTimeout(this.toastTimer);
    window.clearTimeout(this.feedbackTimer);
    window.clearTimeout(this.noticeTimer);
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
    this.element<HTMLButtonElement>("quick-heal").addEventListener("click", () => this.onUseFlask?.());
    this.element<HTMLButtonElement>("ability-use-button").addEventListener("click", () => this.onUseAbility?.());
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
      if (!button) return;
      this.activeSkillPath = button.dataset.skillPath as LanternPathId;
      const path = LANTERN_SKILL_PATHS.find((entry) => entry.id === this.activeSkillPath);
      this.selectedSkillId = path?.skills[0]?.id ?? "ember-edge";
      this.renderSkillMenu();
    });
    this.element<HTMLElement>("skill-tree").addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-skill-id]");
      if (!button) return;
      this.selectedSkillId = button.dataset.skillId ?? this.selectedSkillId;
      this.renderSkillMenu();
    });
    this.element<HTMLButtonElement>("skill-unlock-button").addEventListener("click", () => {
      const skillId = this.selectedSkillId;
      if (skillId) this.onUnlockSkill?.(skillId);
      if (this.stats) this.renderSkillMenu();
    });
    this.element<HTMLButtonElement>("skill-equip-button").addEventListener("click", () => {
      const skillId = this.selectedSkillId;
      if (!this.stats || !skillId) return;
      const next = this.stats.equippedAbilityId === skillId ? null : skillId;
      this.onEquipAbility?.(next);
      if (this.stats) this.renderSkillMenu();
    });
    this.element<HTMLElement>("inventory-list").addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-item-id]");
      if (!button) return;
      this.selectedItemId = button.dataset.itemId ?? this.selectedItemId;
      this.renderInventory();
    });
    this.element<HTMLElement>("inventory-item-detail").addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-use-flask]");
      if (button) this.onUseFlask?.();
    });
    this.element<HTMLElement>("bestiary-list").addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-creature-id]");
      if (!button) return;
      this.selectedCreatureId = button.dataset.creatureId ?? null;
      this.renderBestiary();
    });
    this.element<HTMLElement>("world-map").addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-map-location]");
      if (!button) return;
      this.selectedMapLocationId = button.dataset.mapLocation ?? null;
      this.renderMapDetail();
      this.updateMap();
    });
    this.element<HTMLElement>("key-binding-list").addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-rebind]");
      if (button) this.beginRebind(button.dataset.rebind as InputAction, button);
    });
    this.root.addEventListener("keydown", (event) => {
      if (this.menuFromTitle && event.key === "Escape" && this.isNotesOpen()) {
        event.preventDefault();
        this.closeMenuFromButton();
      }
      if (event.key === "Enter" && (event.target as HTMLElement).id === "confirm-dialog") this.acceptConfirmation();
    });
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
    this.onSettingsChange?.(settings);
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
    fullscreen.textContent = document.fullscreenElement ? "EXIT FULLSCREEN" : "ENTER FULLSCREEN";
    this.setSettingsGroup(this.activeSettingsGroup);
  }

  private applySettingsVisuals(settings: Readonly<GameSettings>): void {
    this.root.classList.toggle("is-reduced-motion", settings.reducedMotion);
    this.root.classList.toggle("is-high-contrast", settings.highContrast);
    this.root.classList.toggle("hud-settings-hidden", !settings.hudVisible);
  }

  private async toggleFullscreen(): Promise<void> {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await this.root.requestFullscreen();
      this.renderSettings();
    } catch {
      this.showToast("Fullscreen is not available in this browser context.", 1900);
    }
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
      button.setAttribute("role", "option");
      button.setAttribute("aria-selected", String(item.id === this.selectedItemId));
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
    if (selected.usable) {
      const use = document.createElement("button");
      use.type = "button";
      use.className = "secondary-button settings-button";
      use.dataset.useFlask = "true";
      use.textContent = "DRINK GLOAM DRAUGHT";
      use.disabled = selected.quantity <= 0 || stats.health >= stats.maxHealth;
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
      { id: "oathblade", name: "Gloam Oathblade", category: "WEAPON", symbol: "╱", quantity: 1, equipped: true, description: "The Wayfarer's broad blade, drawn from the last watchfire at Ashen Gate. Its edge carries the weight of the road, not a vow of class or blood.", stats: [`${stats.attackPower} BASE ATTACK`, "HEAVY · POISE BREAK"] },
      { id: "buckler", name: "Wayfarer's Buckler", category: "OFF-HAND", symbol: "⬡", quantity: 1, equipped: true, description: "A weathered heater shield of oak and iron. Raise the guard to blunt a strike, or turn the instant into a timed parry.", stats: [`${Math.round((1 - stats.guardCostMultiplier) * 100)}% GUARD EFFICIENCY`, "PARRY WINDOW · 0.24 S"] },
      { id: "gloam-draught", name: "Gloam Draught", category: "CONSUMABLE", symbol: "◍", quantity: stats.flasks, description: "A dark, ember-flecked cordial. Restores the Wayfarer's vigor; the Thread Keeper skill improves its healing.", stats: [`${Math.round((56 + stats.vigor) * stats.flaskHealingMultiplier)} VIGOR RESTORED`, "QUICK ITEM · R"], usable: true },
    ];
    if (stats.shards > 0) items.push({ id: "mothglass", name: "Mothglass Shard", category: "MATERIAL", symbol: "✧", quantity: stats.shards, description: "A shard of pale glass that holds warmth without a flame. Found in a cache revealed by the Wayfarer's Lantern.", stats: ["MATERIAL · REGION 01"] });
    if (stats.emberThreads > 0) items.push({ id: "ember-thread", name: "Ember Thread", category: "MATERIAL", symbol: "⟢", quantity: stats.emberThreads, description: "A strand of the drowned bell's memory. Its warmth remains after the sound is gone.", stats: ["MATERIAL · REGION 01"] });
    if (this.foundDiscoveries.has("pale-causeway")) items.push({ id: "causeway-trace", name: "Pale Causeway Trace", category: "KEY ITEM", symbol: "⌖", quantity: 1, description: "A remembered line of cold light, enough to make the hidden road legible on the Vale map.", stats: ["WORLD PATH REVEALED"] });
    if (this.bossDefeated) items.push({ id: "drowned-sun-feather", name: "Feather of the Drowned Sun", category: "KEY ITEM", symbol: "☼", quantity: 1, description: "A feather from Minokawa's final shadow. The wing folded, but the road beyond the roost remains open.", stats: ["REGION 01 REWARD", "+240 ESSENCE RECEIVED"] });
    return items;
  }

  private renderEquipment(): void {
    if (!this.stats) return;
    const slots = this.element<HTMLElement>("equipment-slots");
    slots.replaceChildren();
    const definitions: [string, string, string, string][] = [
      ["MAIN HAND", "Gloam Oathblade", "╱", `${this.stats.attackPower} attack · heavy strikes break poise`],
      ["OFF-HAND", "Wayfarer's Buckler", "⬡", `${Math.round((1 - this.stats.guardCostMultiplier) * 100)}% guard efficiency · timed parry`],
      ["RELIC", "Wayfarer's Lantern", "◈", `${Math.floor(this.stats.lantern)} / ${this.stats.maxLantern} charge · reveal and pulse`],
      ["QUICK ITEM", "Gloam Draught", "◍", `${this.stats.flasks} carried · restores ${Math.round((56 + this.stats.vigor) * this.stats.flaskHealingMultiplier)} vigor`],
    ];
    for (const [category, name, symbol, description] of definitions) {
      const card = document.createElement("article");
      card.className = "equipment-slot";
      card.append(this.textElement("span", "equipment-symbol", symbol), this.textElement("span", "slot-category", category), this.textElement("strong", "", name), this.textElement("small", "", description));
      slots.append(card);
    }
    const derived = this.element<HTMLElement>("equipment-stat-list");
    derived.replaceChildren();
    for (const [label, value] of [
      ["ATTACK POWER", String(this.stats.attackPower)],
      ["HEALTH", `${Math.ceil(this.stats.health)} / ${this.stats.maxHealth}`],
      ["STAMINA", `${Math.ceil(this.stats.stamina)} / ${this.stats.maxStamina}`],
      ["LANTERN", `${Math.floor(this.stats.lantern)} / ${this.stats.maxLantern}`],
      ["DAMAGE REDUCTION", `${Math.round(this.stats.damageReduction * 100)}%`],
      ["EQUIPMENT LOAD", "LIGHT · 2 PIECES"],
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

  private renderAbilitySlot(): void {
    const button = this.element<HTMLButtonElement>("ability-use-button");
    const name = this.element<HTMLElement>("ability-slot-name");
    const state = this.element<HTMLElement>("ability-slot-state");
    const icon = this.element<HTMLElement>("ability-slot-icon");
    const skill = this.stats?.equippedAbilityId ? skillById(this.stats.equippedAbilityId) : undefined;
    const usable = Boolean(skill && skill.kind === "active");
    button.disabled = !usable || this.abilityCooldown > 0;
    icon.textContent = skill?.icon ?? "✧";
    name.textContent = skill?.name.toUpperCase() ?? "NO ABILITY";
    state.textContent = this.abilityCooldown > 0 ? `RECOVERING · ${this.abilityCooldown.toFixed(1)}s` : usable ? "ACTIVE SKILL · READY" : "UNLOCK AN ACTIVE SKILL";
    button.title = usable ? `${skill?.name} · V` : "Unlock and attune an active Lantern skill";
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

  private updateMap(): void {
    const map = this.element<HTMLElement>("world-map");
    if (!map) return;
    map.replaceChildren();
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
    map.append(svg);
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
      marker.title = known ? location.name : "Uncharted ground";
      marker.append(this.textElement("span", "marker-stone", known ? location.id === this.currentLocation ? "✦" : "•" : "?"));
      marker.append(this.textElement("span", "marker-label", known ? location.shortName : "Uncharted"));
      map.append(marker);
    }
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

  private openConfirmation(title: string, message: string, onAccept: () => void): void {
    this.element<HTMLElement>("confirm-title").textContent = title;
    this.element<HTMLElement>("confirm-message").textContent = message;
    this.confirmAction = onAccept;
    this.element<HTMLElement>("confirm-dialog").hidden = false;
    this.element<HTMLButtonElement>("confirm-cancel").focus({ preventScroll: true });
  }

  private confirmAction: (() => void) | null = null;

  private acceptConfirmation(): void {
    const action = this.confirmAction;
    this.closeConfirmation();
    action?.();
  }

  private closeConfirmation(): void {
    this.confirmAction = null;
    this.element<HTMLElement>("confirm-dialog").hidden = true;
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
