export type InputAction =
  | "moveForward" | "moveBack" | "moveLeft" | "moveRight" | "sprint"
  | "jump" | "dodge" | "light" | "heavy" | "guard" | "parry" | "interact"
  | "lanternToggle" | "lanternPulse" | "lockOn" | "targetPrevious" | "targetNext"
  | "quickHeal" | "notes" | "pause" | "ability";

export type InputBindings = Record<InputAction, string>;

export const DEFAULT_INPUT_BINDINGS: Readonly<InputBindings> = {
  moveForward: "KeyW",
  moveBack: "KeyS",
  moveLeft: "KeyA",
  moveRight: "KeyD",
  sprint: "ShiftLeft",
  jump: "KeyC",
  dodge: "Space",
  light: "KeyJ",
  heavy: "KeyH",
  guard: "KeyG",
  parry: "KeyF",
  interact: "KeyE",
  lanternToggle: "KeyL",
  lanternPulse: "KeyQ",
  lockOn: "KeyT",
  targetPrevious: "KeyZ",
  targetNext: "KeyX",
  quickHeal: "KeyR",
  notes: "KeyM",
  pause: "Escape",
  ability: "KeyV",
};

export interface InputFrame {
  readonly moveX: number;
  readonly moveZ: number;
  readonly sprint: boolean;
  readonly guard: boolean;
  readonly heavyHeld: boolean;
  readonly mouseDeltaX: number;
  readonly mouseDeltaY: number;
  readonly cameraDeltaX: number;
  readonly cameraDeltaY: number;
  readonly jumpPressed: boolean;
  readonly dodgePressed: boolean;
  readonly lightPressed: boolean;
  readonly heavyReleased: boolean;
  readonly parryPressed: boolean;
  readonly interactPressed: boolean;
  readonly lanternTogglePressed: boolean;
  readonly lanternPulsePressed: boolean;
  readonly lockOnPressed: boolean;
  readonly targetPreviousPressed: boolean;
  readonly targetNextPressed: boolean;
  readonly quickHealPressed: boolean;
  readonly notesPressed: boolean;
  readonly pausePressed: boolean;
  readonly abilityPressed: boolean;
}

const BINDINGS_KEY = "lantern-vale.bindings.v1";
const DEAD_ZONE = 0.18;

export class InputManager {
  private readonly keys = new Set<string>();
  private readonly edges = new Set<InputAction>();
  private bindings: InputBindings = loadBindings();
  private enabled = false;
  private uiMode = true;
  private rightMouseDown = false;
  private leftMouseDown = false;
  private dragging = false;
  private mouseDeltaX = 0;
  private mouseDeltaY = 0;
  private heavyWasHeld = false;
  private readonly gamepadButtons = new Set<number>();
  private readonly onKeyDownBound = (event: KeyboardEvent): void => this.onKeyDown(event);
  private readonly onKeyUpBound = (event: KeyboardEvent): void => this.onKeyUp(event);
  private readonly onPointerDownBound = (event: PointerEvent): void => this.onPointerDown(event);
  private readonly onPointerUpBound = (event: PointerEvent): void => this.onPointerUp(event);
  private readonly onMouseMoveBound = (event: MouseEvent): void => this.onMouseMove(event);
  private readonly onContextMenuBound = (event: MouseEvent): void => event.preventDefault();
  private readonly onWindowBlurBound = (): void => this.clearHeldInputs();

  constructor(private readonly canvas: HTMLCanvasElement) {
    canvas.tabIndex = 0;
    canvas.addEventListener("pointerdown", this.onPointerDownBound);
    window.addEventListener("pointerup", this.onPointerUpBound);
    window.addEventListener("mousemove", this.onMouseMoveBound);
    window.addEventListener("keydown", this.onKeyDownBound);
    window.addEventListener("keyup", this.onKeyUpBound);
    window.addEventListener("blur", this.onWindowBlurBound);
    canvas.addEventListener("contextmenu", this.onContextMenuBound);
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.clearHeldInputs();
  }

  setUiMode(active: boolean): void {
    if (this.uiMode === active) return;
    this.uiMode = active;
    this.clearHeldInputs(false);
  }

  suppressPrimaryClick(): void {
    this.edges.delete("light");
    this.leftMouseDown = false;
    if (!this.rightMouseDown) this.dragging = false;
  }

  getBindings(): Readonly<InputBindings> {
    return { ...this.bindings };
  }

  setBinding(action: InputAction, code: string): boolean {
    if (!code || code.startsWith("Mouse") || code === "Unidentified" || code === "Tab") return false;
    const duplicate = (Object.keys(this.bindings) as InputAction[]).some((key) => key !== action && this.bindings[key] === code);
    if (duplicate) return false;
    this.bindings = { ...this.bindings, [action]: code };
    try {
      localStorage.setItem(BINDINGS_KEY, JSON.stringify(this.bindings));
    } catch {
      // Bindings remain active for the current session when storage is unavailable.
    }
    return true;
  }

  resetBindings(): void {
    this.bindings = { ...DEFAULT_INPUT_BINDINGS };
    try {
      localStorage.setItem(BINDINGS_KEY, JSON.stringify(this.bindings));
    } catch {
      // Keep the defaults in memory.
    }
  }

  readFrame(): InputFrame {
    const pad = this.readGamepad();
    const keyboardActive = this.enabled && !this.uiMode;
    const padUiActive = this.enabled;
    const padGameplayActive = this.enabled && !this.uiMode;
    const pressed = (action: InputAction, button?: number): boolean =>
      (keyboardActive && this.edges.has(action)) || (padUiActive && button !== undefined && pad.justPressed.has(button));
    const moveX = clamp(
      (keyboardActive ? Number(this.keys.has(this.bindings.moveRight)) - Number(this.keys.has(this.bindings.moveLeft)) : 0)
      + (padGameplayActive ? pad.axisX : 0),
    );
    const moveZ = clamp(
      (keyboardActive ? Number(this.keys.has(this.bindings.moveForward)) - Number(this.keys.has(this.bindings.moveBack)) : 0)
      - (padGameplayActive ? pad.axisY : 0),
    );
    const heavyHeld = (keyboardActive && this.keys.has(this.bindings.heavy)) || (padGameplayActive && pad.held.has(7));
    const heavyReleased = this.heavyWasHeld && !heavyHeld;
    this.heavyWasHeld = heavyHeld;

    const frame: InputFrame = {
      moveX,
      moveZ,
      sprint: (keyboardActive && this.keys.has(this.bindings.sprint)) || (padGameplayActive && pad.held.has(10)),
      guard: (keyboardActive && (this.rightMouseDown || this.keys.has(this.bindings.guard))) || (padGameplayActive && pad.held.has(4)),
      heavyHeld,
      mouseDeltaX: keyboardActive ? this.mouseDeltaX : 0,
      mouseDeltaY: keyboardActive ? this.mouseDeltaY : 0,
      cameraDeltaX: padGameplayActive ? pad.lookX : 0,
      cameraDeltaY: padGameplayActive ? pad.lookY : 0,
      jumpPressed: pressed("jump", 0),
      dodgePressed: pressed("dodge", 1),
      lightPressed: keyboardActive && this.leftMouseDown && !this.edges.has("light") ? false : pressed("light", 5),
      heavyReleased,
      parryPressed: pressed("parry", 6),
      interactPressed: pressed("interact", 2),
      lanternTogglePressed: pressed("lanternToggle", 16),
      lanternPulsePressed: pressed("lanternPulse", 3),
      lockOnPressed: pressed("lockOn", 11),
      targetPreviousPressed: pressed("targetPrevious", 14),
      targetNextPressed: pressed("targetNext", 15),
      quickHealPressed: pressed("quickHeal", 12),
      notesPressed: pressed("notes", 8),
      pausePressed: pressed("pause", 9),
      abilityPressed: pressed("ability", 13),
    };
    this.edges.clear();
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
    return frame;
  }

  dispose(): void {
    this.canvas.removeEventListener("pointerdown", this.onPointerDownBound);
    window.removeEventListener("pointerup", this.onPointerUpBound);
    window.removeEventListener("mousemove", this.onMouseMoveBound);
    window.removeEventListener("keydown", this.onKeyDownBound);
    window.removeEventListener("keyup", this.onKeyUpBound);
    window.removeEventListener("blur", this.onWindowBlurBound);
    this.canvas.removeEventListener("contextmenu", this.onContextMenuBound);
  }

  clearMouseDeltas(): void {
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (!this.enabled || this.uiMode || isUiControlTarget(event.target, this.canvas)) return;
    const isFreshPress = !this.keys.has(event.code);
    this.keys.add(event.code);
    if (!isFreshPress) return;
    for (const action of Object.keys(this.bindings) as InputAction[]) {
      if (this.bindings[action] !== event.code) continue;
      if (event.code !== "Tab") event.preventDefault();
      if (action !== "moveForward" && action !== "moveBack" && action !== "moveLeft" && action !== "moveRight" && action !== "sprint" && action !== "heavy" && action !== "guard") {
        this.edges.add(action);
      }
    }
  }

  private onKeyUp(event: KeyboardEvent): void {
    this.keys.delete(event.code);
  }

  private onPointerDown(event: PointerEvent): void {
    if (!this.enabled || this.uiMode) return;
    if (event.button === 0) {
      this.leftMouseDown = true;
      this.edges.add("light");
      this.dragging = true;
    } else if (event.button === 2) {
      this.rightMouseDown = true;
      this.dragging = true;
    }
    this.canvas.focus({ preventScroll: true });
  }

  private onPointerUp(event: PointerEvent): void {
    if (event.button === 0) this.leftMouseDown = false;
    if (event.button === 2) this.rightMouseDown = false;
    if (!this.leftMouseDown && !this.rightMouseDown) this.dragging = false;
  }

  private onMouseMove(event: MouseEvent): void {
    if (!this.enabled || this.uiMode) return;
    const pointerLocked = document.pointerLockElement === this.canvas;
    if (!pointerLocked && !this.dragging) return;
    this.mouseDeltaX += pointerLocked ? event.movementX : event.movementX * 0.85;
    this.mouseDeltaY += pointerLocked ? event.movementY : event.movementY * 0.85;
  }

  private clearHeldInputs(clearGamepadState = true): void {
    this.keys.clear();
    this.edges.clear();
    this.rightMouseDown = false;
    this.leftMouseDown = false;
    this.dragging = false;
    this.heavyWasHeld = false;
    if (clearGamepadState) this.gamepadButtons.clear();
    this.clearMouseDeltas();
  }

  private readGamepad(): { held: Set<number>; justPressed: Set<number>; axisX: number; axisY: number; lookX: number; lookY: number } {
    const pad = typeof navigator.getGamepads === "function" ? [...navigator.getGamepads()].find((candidate) => candidate?.connected) : null;
    if (!pad) {
      const justPressed = new Set<number>();
      if (this.gamepadButtons.has(7)) justPressed.add(-7);
      this.gamepadButtons.clear();
      return { held: new Set(), justPressed, axisX: 0, axisY: 0, lookX: 0, lookY: 0 };
    }
    const held = new Set<number>();
    pad.buttons.forEach((button, index) => { if (button.pressed || button.value > 0.45) held.add(index); });
    const justPressed = new Set([...held].filter((button) => !this.gamepadButtons.has(button)));
    this.gamepadButtons.clear();
    for (const button of held) this.gamepadButtons.add(button);
    const deadzone = (value: number): number => Math.abs(value) < DEAD_ZONE ? 0 : Math.sign(value) * ((Math.abs(value) - DEAD_ZONE) / (1 - DEAD_ZONE));
    return {
      held,
      justPressed,
      axisX: deadzone(pad.axes[0] ?? 0),
      axisY: deadzone(pad.axes[1] ?? 0),
      lookX: deadzone(pad.axes[2] ?? 0) * 13,
      lookY: deadzone(pad.axes[3] ?? 0) * 13,
    };
  }
}

function loadBindings(): InputBindings {
  try {
    const raw = localStorage.getItem(BINDINGS_KEY);
    if (!raw) return { ...DEFAULT_INPUT_BINDINGS };
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return { ...DEFAULT_INPUT_BINDINGS };
    const candidate = { ...DEFAULT_INPUT_BINDINGS, ...(parsed as Partial<InputBindings>) };
    const unique = new Set<string>();
    for (const key of Object.keys(DEFAULT_INPUT_BINDINGS) as InputAction[]) {
      if (typeof candidate[key] !== "string" || candidate[key] === "Tab" || unique.has(candidate[key])) return { ...DEFAULT_INPUT_BINDINGS };
      unique.add(candidate[key]);
    }
    return candidate;
  } catch {
    return { ...DEFAULT_INPUT_BINDINGS };
  }
}

function isUiControlTarget(target: EventTarget | null, canvas: HTMLCanvasElement): boolean {
  if (!(target instanceof HTMLElement) || target === canvas) return false;
  return Boolean(target.closest("button, input, select, textarea, a[href], [contenteditable='true'], [role='button']"));
}

function clamp(value: number): number {
  return Math.max(-1, Math.min(1, value));
}
