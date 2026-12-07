export interface InputFrame {
  readonly moveX: number;
  readonly moveZ: number;
  readonly sprint: boolean;
  readonly guard: boolean;
  readonly heavyHeld: boolean;
  readonly mouseDeltaX: number;
  readonly mouseDeltaY: number;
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
}

export class InputManager {
  private readonly keys = new Set<string>();
  private enabled = false;
  private rightMouseDown = false;
  private leftMouseDown = false;
  private dragging = false;
  private mouseDeltaX = 0;
  private mouseDeltaY = 0;
  private jumpPressed = false;
  private dodgePressed = false;
  private lightPressed = false;
  private heavyReleased = false;
  private parryPressed = false;
  private interactPressed = false;
  private lanternTogglePressed = false;
  private lanternPulsePressed = false;
  private lockOnPressed = false;
  private targetPreviousPressed = false;
  private targetNextPressed = false;
  private quickHealPressed = false;
  private notesPressed = false;
  private pausePressed = false;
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

  readFrame(): InputFrame {
    const moveX = Number(this.keys.has("KeyD")) - Number(this.keys.has("KeyA"));
    const moveZ = Number(this.keys.has("KeyW")) - Number(this.keys.has("KeyS"));
    const frame: InputFrame = {
      moveX,
      moveZ,
      sprint: this.keys.has("ShiftLeft") || this.keys.has("ShiftRight"),
      guard: this.rightMouseDown || this.keys.has("KeyG"),
      heavyHeld: this.keys.has("KeyH"),
      mouseDeltaX: this.mouseDeltaX,
      mouseDeltaY: this.mouseDeltaY,
      jumpPressed: this.jumpPressed,
      dodgePressed: this.dodgePressed,
      lightPressed: this.lightPressed,
      heavyReleased: this.heavyReleased,
      parryPressed: this.parryPressed,
      interactPressed: this.interactPressed,
      lanternTogglePressed: this.lanternTogglePressed,
      lanternPulsePressed: this.lanternPulsePressed,
      lockOnPressed: this.lockOnPressed,
      targetPreviousPressed: this.targetPreviousPressed,
      targetNextPressed: this.targetNextPressed,
      quickHealPressed: this.quickHealPressed,
      notesPressed: this.notesPressed,
      pausePressed: this.pausePressed,
    };
    this.resetFrameEdges();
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
    if (!this.enabled) return;
    if (["Space", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.code)) event.preventDefault();
    const isFreshPress = !this.keys.has(event.code);
    this.keys.add(event.code);
    if (!isFreshPress) return;

    switch (event.code) {
      case "Space": this.dodgePressed = true; break;
      case "KeyC": this.jumpPressed = true; break;
      case "KeyJ": this.lightPressed = true; break;
      case "KeyF": this.parryPressed = true; break;
      case "KeyE": this.interactPressed = true; break;
      case "KeyL": this.lanternTogglePressed = true; break;
      case "KeyQ": this.lanternPulsePressed = true; break;
      case "Tab": this.lockOnPressed = true; break;
      case "KeyZ": this.targetPreviousPressed = true; break;
      case "KeyX": this.targetNextPressed = true; break;
      case "KeyR": this.quickHealPressed = true; break;
      case "KeyM": this.notesPressed = true; break;
      case "Escape": this.pausePressed = true; break;
      default: break;
    }
  }

  private onKeyUp(event: KeyboardEvent): void {
    if (!this.enabled) return;
    const wasDown = this.keys.delete(event.code);
    if (event.code === "KeyH" && wasDown) this.heavyReleased = true;
  }

  private onPointerDown(event: PointerEvent): void {
    if (!this.enabled) return;
    if (event.button === 0) {
      this.leftMouseDown = true;
      this.lightPressed = true;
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
    if (!this.enabled) return;
    const pointerLocked = document.pointerLockElement === this.canvas;
    if (!pointerLocked && !this.dragging) return;
    this.mouseDeltaX += pointerLocked ? event.movementX : event.movementX * 0.85;
    this.mouseDeltaY += pointerLocked ? event.movementY : event.movementY * 0.85;
  }

  private clearHeldInputs(): void {
    this.keys.clear();
    this.rightMouseDown = false;
    this.leftMouseDown = false;
    this.dragging = false;
    this.clearMouseDeltas();
    this.resetFrameEdges();
  }

  private resetFrameEdges(): void {
    this.jumpPressed = false;
    this.dodgePressed = false;
    this.lightPressed = false;
    this.heavyReleased = false;
    this.parryPressed = false;
    this.interactPressed = false;
    this.lanternTogglePressed = false;
    this.lanternPulsePressed = false;
    this.lockOnPressed = false;
    this.targetPreviousPressed = false;
    this.targetNextPressed = false;
    this.quickHealPressed = false;
    this.notesPressed = false;
    this.pausePressed = false;
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
  }
}
