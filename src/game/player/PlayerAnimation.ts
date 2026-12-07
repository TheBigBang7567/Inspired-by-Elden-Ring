import { AnimationEvent } from "@babylonjs/core/Animations/animationEvent";
import type { Animation } from "@babylonjs/core/Animations/animation";
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";

export type Locomotion = "idle" | "walk" | "run" | "guard";

export interface AnimationActionOptions {
  readonly speed?: number;
  readonly activeStart?: number;
  readonly activeEnd?: number;
  readonly onActiveStart?: () => void;
  readonly onActiveEnd?: () => void;
  readonly onEnd?: () => void;
}

export interface AnimationActionResult {
  readonly duration: number;
  readonly group: AnimationGroup;
}

export class PlayerAnimation {
  private readonly groups = new Map<string, AnimationGroup>();
  private currentGroup: AnimationGroup | null = null;
  private currentKey = "";
  private actionGeneration = 0;
  private activeEvents: Array<{ track: Animation; frame: number }> = [];

  constructor(groups: readonly AnimationGroup[], private readonly onWarning: (message: string) => void) {
    for (const group of groups) {
      this.groups.set(normalizeName(group.name), group);
      group.enableBlending = true;
      group.blendingSpeed = 0.14;
    }
  }

  get availableClips(): readonly string[] {
    return [...this.groups.keys()];
  }

  playLocomotion(state: Locomotion, speed = 1): void {
    const key = state === "guard" ? "idle_swordright" : state;
    const clip = this.findClip(key, state === "walk" ? ["walking"] : state === "run" ? ["run_swordright", "run"] : state === "guard" ? ["idle_swordright", "idle"] : ["idle_swordright", "idle"]);
    if (!clip) return;
    const identity = `${clip.name}:${state}`;
    if (this.currentKey === identity && clip.isPlaying) {
      clip.speedRatio = speed;
      return;
    }
    this.cancelCurrent();
    this.currentGroup = clip;
    this.currentKey = identity;
    clip.start(true, speed, clip.from, clip.to);
  }

  playAction(name: string, options: AnimationActionOptions = {}): AnimationActionResult | null {
    const clip = this.findClip(name, name === "attack" ? ["runswordattack", "swordattackjump"] : name === "heavy" ? ["swordattackjump", "runswordattack"] : name === "dodge" ? ["roll_sword", "roll"] : name === "jump" ? ["jump"] : name === "death" ? ["death"] : []);
    if (!clip) {
      this.onWarning(`Animation clip “${name}” is missing. The action will use a brief local timing fallback.`);
      return null;
    }

    this.cancelCurrent();
    const generation = ++this.actionGeneration;
    const speed = Math.max(0.1, options.speed ?? 1);
    const from = clip.from;
    const to = clip.to;
    const frameSpan = Math.max(1, to - from);
    const track = clip.targetedAnimations[0]?.animation;
    this.removeActiveEvents();

    if (track && options.onActiveStart && options.onActiveEnd) {
      const startFrame = from + frameSpan * Math.max(0.02, Math.min(0.92, options.activeStart ?? 0.34));
      const endFrame = from + frameSpan * Math.max(0.05, Math.min(0.98, options.activeEnd ?? 0.58));
      const startEvent = new AnimationEvent(startFrame, () => {
        if (generation === this.actionGeneration) options.onActiveStart?.();
      }, true);
      const endEvent = new AnimationEvent(endFrame, () => {
        if (generation === this.actionGeneration) options.onActiveEnd?.();
      }, true);
      track.addEvent(startEvent);
      track.addEvent(endEvent);
      this.activeEvents.push({ track, frame: startFrame }, { track, frame: endFrame });
    }

    this.currentGroup = clip;
    this.currentKey = `action:${name}:${generation}`;
    const duration = Math.max(0.2, clip.getLength(from, to) / speed);
    clip.onAnimationGroupEndObservable.addOnce(() => {
      if (generation !== this.actionGeneration) return;
      options.onActiveEnd?.();
      this.removeActiveEvents();
      this.currentGroup = null;
      this.currentKey = "";
      options.onEnd?.();
    });
    clip.start(false, speed, from, to);
    return { duration, group: clip };
  }

  cancelAction(): void {
    this.actionGeneration += 1;
    this.cancelCurrent();
  }

  stop(): void {
    this.actionGeneration += 1;
    this.cancelCurrent();
  }

  dispose(): void {
    this.stop();
    for (const group of this.groups.values()) group.dispose();
    this.groups.clear();
  }

  private findClip(name: string, fallbacks: readonly string[]): AnimationGroup | null {
    const normalized = normalizeName(name);
    const direct = this.groups.get(normalized);
    if (direct) return direct;
    for (const clip of this.groups.values()) {
      if (clip.name.toLowerCase().endsWith(`|${normalized}`) || normalizeName(clip.name).endsWith(normalized)) return clip;
    }
    for (const fallback of fallbacks) {
      const clip = [...this.groups.entries()].find(([key]) => key.endsWith(fallback))?.[1];
      if (clip) return clip;
    }
    return null;
  }

  private cancelCurrent(): void {
    this.removeActiveEvents();
    if (this.currentGroup?.isPlaying) this.currentGroup.stop();
    this.currentGroup = null;
    this.currentKey = "";
  }

  private removeActiveEvents(): void {
    for (const event of this.activeEvents) event.track.removeEvents(event.frame);
    this.activeEvents = [];
  }
}

function normalizeName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}
