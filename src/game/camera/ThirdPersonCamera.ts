import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";

export interface CameraTarget {
  readonly id: string;
  readonly position: Vector3;
}

export class ThirdPersonCamera {
  readonly camera: FreeCamera;
  yaw = 0;
  pitch = 0.18;
  distance = 7.6;
  lockedTarget: CameraTarget | null = null;

  private readonly minDistance = 3.4;
  private readonly maxDistance = 10.8;
  private readonly onWheelBound = (event: WheelEvent): void => this.onWheel(event);
  private sensitivity = 0.0024;
  private smoothing = 8.5;

  constructor(
    private readonly scene: Scene,
    private readonly canvas: HTMLCanvasElement,
    initialPosition: Vector3,
  ) {
    this.camera = new FreeCamera("Wayfarer · third-person camera", initialPosition.add(new Vector3(0, 3.1, -7.8)), scene);
    this.camera.fov = 0.83;
    this.camera.minZ = 0.08;
    this.camera.maxZ = 260;
    this.camera.inertia = 0;
    this.camera.speed = 0;
    this.camera.inputs.clear();
    this.camera.upVector.set(0, 1, 0);
    this.camera.setTarget(initialPosition.add(new Vector3(0, 1.1, 0)));
    scene.activeCamera = this.camera;
    canvas.addEventListener("wheel", this.onWheelBound, { passive: false });
  }

  update(playerPosition: Vector3, mouseDeltaX: number, mouseDeltaY: number, deltaSeconds: number): void {
    const dt = Math.max(0, Math.min(0.05, deltaSeconds));
    if (this.lockedTarget) {
      const toTarget = this.lockedTarget.position.subtract(playerPosition);
      toTarget.y = 0;
      if (toTarget.lengthSquared() < 0.04) this.lockedTarget = null;
      else {
        const targetYaw = Math.atan2(toTarget.x, toTarget.z);
        this.yaw += shortestAngle(this.yaw, targetYaw) * Math.min(1, dt * 4.8);
      }
    }

    if (!this.lockedTarget) {
      this.yaw -= mouseDeltaX * this.sensitivity;
      this.pitch = Math.max(-0.08, Math.min(0.72, this.pitch - mouseDeltaY * this.sensitivity * 0.78));
    }

    const aimPoint = playerPosition.add(new Vector3(0, 1.18, 0));
    let targetPoint = aimPoint;
    if (this.lockedTarget) {
      const bossPoint = this.lockedTarget.position.add(new Vector3(0, 0.8, 0));
      targetPoint = Vector3.Lerp(aimPoint, bossPoint, 0.28);
    }

    const horizontal = new Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const cameraOffset = new Vector3(
      -horizontal.x * this.distance * Math.cos(this.pitch),
      0.58 + Math.sin(this.pitch) * this.distance,
      -horizontal.z * this.distance * Math.cos(this.pitch),
    );
    const desiredPosition = targetPoint.add(cameraOffset);
    const cameraDirection = desiredPosition.subtract(targetPoint).normalize();
    const rayStart = targetPoint.add(cameraDirection.scale(0.52));
    const physics = this.scene.getPhysicsEngine();
    if (physics) {
      const obstruction = physics.raycast(rayStart, desiredPosition);
      if (obstruction.hasHit) {
        const rayLength = Vector3.Distance(rayStart, desiredPosition);
        const safeLength = Math.max(0.75, Math.min(rayLength, obstruction.hitDistance - 0.32));
        desiredPosition.copyFrom(rayStart.add(cameraDirection.scale(safeLength)));
      }
    }

    const smoothing = 1 - Math.exp(-this.smoothing * Math.max(dt, 1 / 240));
    this.camera.position = Vector3.Lerp(this.camera.position, desiredPosition, smoothing);
    this.camera.setTarget(targetPoint);
  }

  setSensitivity(multiplier: number): void {
    this.sensitivity = 0.0024 * Math.max(0.35, Math.min(2.4, multiplier));
  }

  setLockedTarget(target: CameraTarget | null): void {
    this.lockedTarget = target;
    if (target) {
      const toTarget = target.position.subtract(this.camera.position);
      toTarget.y = 0;
      if (toTarget.lengthSquared() > 0.01) this.yaw = Math.atan2(toTarget.x, toTarget.z);
    }
  }

  toggleLock(target: CameraTarget | null): boolean {
    if (this.lockedTarget) {
      this.lockedTarget = null;
      return false;
    }
    if (!target) return false;
    this.setLockedTarget(target);
    return true;
  }

  dispose(): void {
    this.canvas.removeEventListener("wheel", this.onWheelBound);
    this.camera.dispose();
  }

  private onWheel(event: WheelEvent): void {
    event.preventDefault();
    this.distance = Math.max(this.minDistance, Math.min(this.maxDistance, this.distance + Math.sign(event.deltaY) * 0.55));
  }
}

function shortestAngle(from: number, to: number): number {
  let difference = (to - from + Math.PI) % (Math.PI * 2);
  if (difference < 0) difference += Math.PI * 2;
  return difference - Math.PI;
}
