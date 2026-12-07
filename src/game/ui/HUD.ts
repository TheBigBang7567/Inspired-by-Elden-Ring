import type { AttributeName, PlayerStats } from "../progression/PlayerStats";
import { LANTERN_DISCOVERIES, REGION_LOCATIONS } from "../data/Region01";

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

export class HUD {
  onStart: (() => void) | null = null;
  onResume: (() => void) | null = null;
  onUseFlask: (() => void) | null = null;
  onToggleNotes: (() => void) | null = null;
  onUpgrade: ((attribute: AttributeName) => void) | null = null;
  onEndingReturn: (() => void) | null = null;

  private toastTimer = 0;
  private knownLocations = new Set<string>();
  private currentLocation = "ashen-gate";
  private foundDiscoveries = new Set<string>();

  constructor(private readonly root: HTMLElement = document.body) {
    this.bindControls();
  }

  setLoading(progress: number, caption: string): void {
    const fill = this.element<HTMLElement>("loading-bar");
    const text = this.element<HTMLElement>("loading-caption");
    fill.style.width = `${Math.max(0, Math.min(100, progress))}%`;
    text.textContent = caption;
  }

  setReady(): void {
    const button = this.element<HTMLButtonElement>("start-button");
    button.disabled = false;
    this.element<HTMLElement>("start-label").textContent = "Enter the Vale";
    this.setLoading(100, "The road is open");
  }

  showHud(): void {
    this.element<HTMLElement>("boot-screen").hidden = true;
    this.element<HTMLElement>("pause-screen").hidden = true;
    this.element<HTMLElement>("ending-screen").hidden = true;
    this.element<HTMLElement>("hud").classList.add("is-visible");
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

  openNotes(): void {
    this.element<HTMLElement>("inventory-screen").hidden = false;
  }

  closeNotes(): void {
    this.element<HTMLElement>("inventory-screen").hidden = true;
  }

  isNotesOpen(): boolean {
    return !this.element<HTMLElement>("inventory-screen").hidden;
  }

  isPauseOpen(): boolean {
    return !this.element<HTMLElement>("pause-screen").hidden;
  }

  updateStats(stats: PlayerStats): void {
    this.setBar("health-fill", stats.health, stats.maxHealth);
    this.setBar("stamina-fill", stats.stamina, stats.maxStamina);
    this.setBar("lantern-fill", stats.lantern, stats.maxLantern);
    this.element<HTMLElement>("health-label").textContent = `${Math.ceil(stats.health)} / ${stats.maxHealth}`;
    this.element<HTMLElement>("stamina-label").textContent = `${Math.ceil(stats.stamina)} / ${stats.maxStamina}`;
    this.element<HTMLElement>("lantern-label").textContent = `${Math.floor(stats.lantern)} / ${stats.maxLantern}`;
    this.element<HTMLElement>("essence-label").textContent = String(stats.essence);
    this.element<HTMLElement>("shard-label").textContent = String(stats.shards);
    this.element<HTMLElement>("flask-count").textContent = String(stats.flasks);
    this.element<HTMLElement>("inventory-flasks").textContent = String(stats.flasks);
    this.element<HTMLElement>("inventory-shards").textContent = String(stats.shards);
    this.element<HTMLElement>("inventory-thread").textContent = String(stats.emberThreads);
    this.element<HTMLElement>("stat-level").textContent = String(stats.level).padStart(2, "0");
    this.element<HTMLElement>("stat-vigor").textContent = String(stats.vigor).padStart(2, "0");
    this.element<HTMLElement>("stat-endurance").textContent = String(stats.endurance).padStart(2, "0");
    this.element<HTMLElement>("stat-attunement").textContent = String(stats.attunement).padStart(2, "0");
    const nextCost = stats.nextLevelCost;
    this.root.querySelectorAll<HTMLButtonElement>("[data-upgrade]").forEach((button) => {
      button.title = `Raise this attribute for ${nextCost} essence`;
      button.disabled = stats.essence < nextCost;
      button.classList.toggle("is-affordable", stats.essence >= nextCost);
    });
  }

  setRegion(locationId: string): void {
    const location = REGION_LOCATIONS.find((item) => item.id === locationId);
    if (!location) return;
    const changed = this.currentLocation !== locationId;
    this.currentLocation = locationId;
    this.knownLocations.add(locationId);
    this.element<HTMLElement>("location-title").textContent = location.shortName;
    this.element<HTMLElement>("ledger-objective").textContent = location.objective;
    this.updateLocationList();
    if (changed) this.showToast(location.name, 2100);
  }

  setKnownLocations(ids: readonly string[]): void {
    this.knownLocations = new Set(ids);
    this.knownLocations.add(this.currentLocation);
    this.updateLocationList();
  }

  setFoundDiscoveries(ids: readonly string[]): void {
    this.foundDiscoveries = new Set(ids);
    this.updateDiscoveryList();
  }

  setObjective(text: string): void {
    this.element<HTMLElement>("objective-text").textContent = text;
    this.element<HTMLElement>("ledger-objective").textContent = text;
  }

  setLantern(isLit: boolean, mode?: string): void {
    const status = this.element<HTMLElement>("lantern-status");
    status.classList.toggle("is-lit", isLit);
    this.element<HTMLElement>("lantern-mode").textContent = mode ?? (isLit ? "KINDLED" : "DORMANT");
  }

  setInteraction(text: string | null): void {
    const prompt = this.element<HTMLElement>("interaction-prompt");
    prompt.hidden = !text;
    if (text) this.element<HTMLElement>("interaction-text").textContent = text;
  }

  showBoss(state: BossHudState): void {
    const bar = this.element<HTMLElement>("boss-hud");
    bar.hidden = !state.visible;
    if (!state.visible) return;
    this.setBar("boss-health-fill", state.health, state.maxHealth);
    this.setBar("boss-poise-fill", state.poise, state.maxPoise);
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
    const toast = this.element<HTMLElement>("toast");
    toast.textContent = message;
    toast.classList.add("is-visible");
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), durationMs);
  }

  showCombatFeedback(message: string): void {
    const text = this.element<HTMLElement>("combat-feedback");
    text.textContent = message;
    text.classList.add("is-visible");
    window.setTimeout(() => text.classList.remove("is-visible"), 550);
  }

  showEnding(): void {
    this.element<HTMLElement>("ending-screen").hidden = false;
  }

  hideEnding(): void {
    this.element<HTMLElement>("ending-screen").hidden = true;
  }

  showNotice(message: string): void {
    const notice = this.element<HTMLElement>("notice-ribbon");
    notice.textContent = message;
    notice.hidden = false;
    window.setTimeout(() => { notice.hidden = true; }, 5000);
  }

  showFatal(message: string): void {
    this.hideHud();
    this.element<HTMLElement>("fatal-message").textContent = message;
    this.element<HTMLElement>("fatal-error").hidden = false;
  }

  getStartButton(): HTMLButtonElement {
    return this.element<HTMLButtonElement>("start-button");
  }

  private bindControls(): void {
    this.element<HTMLButtonElement>("start-button").addEventListener("click", () => this.onStart?.());
    this.element<HTMLButtonElement>("resume-button").addEventListener("click", () => this.onResume?.());
    this.element<HTMLButtonElement>("quick-heal").addEventListener("click", () => this.onUseFlask?.());
    this.element<HTMLButtonElement>("map-button").addEventListener("click", () => this.onToggleNotes?.());
    this.element<HTMLButtonElement>("notes-from-pause").addEventListener("click", () => this.onToggleNotes?.());
    this.element<HTMLButtonElement>("ending-return").addEventListener("click", () => this.onEndingReturn?.());
    this.element<HTMLElement>("inventory-screen").querySelectorAll<HTMLElement>("[data-close-panel]").forEach((button) => {
      button.addEventListener("click", () => this.onToggleNotes?.());
    });
    this.root.querySelectorAll<HTMLButtonElement>("[data-upgrade]").forEach((button) => {
      button.addEventListener("click", () => {
        const attribute = button.dataset.upgrade;
        if (attribute === "vigor" || attribute === "endurance" || attribute === "attunement") {
          this.onUpgrade?.(attribute);
        }
      });
    });
    this.element<HTMLButtonElement>("retry-button").addEventListener("click", () => window.location.reload());
  }

  private updateLocationList(): void {
    const list = this.element<HTMLElement>("location-list");
    list.replaceChildren();
    for (const location of REGION_LOCATIONS) {
      const row = document.createElement("div");
      row.className = "location-item";
      if (this.knownLocations.has(location.id)) row.classList.add("is-known");
      if (this.currentLocation === location.id) row.classList.add("is-current");
      const dot = document.createElement("span");
      dot.className = "location-dot";
      const name = document.createElement("span");
      name.textContent = location.name;
      row.append(dot, name);
      list.append(row);
    }
  }

  private updateDiscoveryList(): void {
    const list = this.element<HTMLElement>("discovery-list");
    list.replaceChildren();
    for (const discovery of LANTERN_DISCOVERIES) {
      const chip = document.createElement("span");
      chip.className = "discovery-chip";
      if (this.foundDiscoveries.has(discovery.id)) chip.classList.add("is-found");
      chip.textContent = this.foundDiscoveries.has(discovery.id) ? `✧ ${discovery.name}` : "?  Unseen trace";
      list.append(chip);
    }
  }

  private setBar(id: string, current: number, maximum: number): void {
    const bar = this.element<HTMLElement>(id);
    const percent = maximum <= 0 ? 0 : Math.min(100, Math.max(0, (current / maximum) * 100));
    bar.style.width = `${percent}%`;
  }

  private element<T extends HTMLElement>(id: string): T {
    const element = this.root.querySelector<T>(`#${id}`);
    if (!element) throw new Error(`HUD element #${id} is missing from index.html`);
    return element;
  }
}
