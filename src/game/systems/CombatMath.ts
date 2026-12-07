export interface PlanePosition {
  readonly x: number;
  readonly z: number;
  readonly y?: number;
}

export interface AttackVolume {
  readonly reach: number;
  readonly radius: number;
  readonly forwardDot: number;
  readonly verticalTolerance: number;
}

export interface DamageInput {
  readonly rawDamage: number;
  readonly guarding: boolean;
  readonly guardStamina: number;
  readonly guardCost: number;
  readonly parryWindow: boolean;
}

export interface DamageResult {
  readonly damage: number;
  readonly remainingGuardStamina: number;
  readonly blocked: boolean;
  readonly parried: boolean;
  readonly guardBroken: boolean;
}

export function canAffordAction(stamina: number, cost: number): boolean {
  return Number.isFinite(stamina) && Number.isFinite(cost) && stamina + 1e-6 >= Math.max(0, cost);
}

export function isInsideAttackVolume(
  origin: PlanePosition,
  forward: PlanePosition,
  target: PlanePosition,
  volume: AttackVolume,
): boolean {
  const dx = target.x - origin.x;
  const dz = target.z - origin.z;
  const horizontalDistance = Math.hypot(dx, dz);
  const verticalDistance = Math.abs((target.y ?? 0) - (origin.y ?? 0));

  if (verticalDistance > volume.verticalTolerance || horizontalDistance > volume.reach + volume.radius) {
    return false;
  }

  if (horizontalDistance <= volume.radius * 0.45) {
    return true;
  }

  const forwardLength = Math.hypot(forward.x, forward.z);
  if (forwardLength <= 1e-6) {
    return false;
  }
  const directionDot = (dx * forward.x + dz * forward.z) / (horizontalDistance * forwardLength);
  const nearestSurfaceDistance = Math.max(0, horizontalDistance - volume.radius);
  return directionDot >= volume.forwardDot && nearestSurfaceDistance <= volume.reach;
}

export function distanceToSegment2D(
  point: PlanePosition,
  segmentStart: PlanePosition,
  segmentEnd: PlanePosition,
): number {
  const segmentX = segmentEnd.x - segmentStart.x;
  const segmentZ = segmentEnd.z - segmentStart.z;
  const segmentLengthSquared = segmentX * segmentX + segmentZ * segmentZ;
  if (segmentLengthSquared <= 1e-9) {
    return Math.hypot(point.x - segmentStart.x, point.z - segmentStart.z);
  }

  const projection = Math.min(1, Math.max(0,
    ((point.x - segmentStart.x) * segmentX + (point.z - segmentStart.z) * segmentZ) / segmentLengthSquared,
  ));
  const nearestX = segmentStart.x + segmentX * projection;
  const nearestZ = segmentStart.z + segmentZ * projection;
  return Math.hypot(point.x - nearestX, point.z - nearestZ);
}

export function resolveIncomingDamage(input: DamageInput): DamageResult {
  const rawDamage = Math.max(0, input.rawDamage);
  const guardStamina = Math.max(0, input.guardStamina);
  const guardCost = Math.max(0, input.guardCost);

  if (input.parryWindow) {
    return {
      damage: 0,
      remainingGuardStamina: guardStamina,
      blocked: true,
      parried: true,
      guardBroken: false,
    };
  }

  if (!input.guarding) {
    return {
      damage: rawDamage,
      remainingGuardStamina: guardStamina,
      blocked: false,
      parried: false,
      guardBroken: false,
    };
  }

  if (guardStamina >= guardCost) {
    return {
      damage: rawDamage * 0.18,
      remainingGuardStamina: guardStamina - guardCost,
      blocked: true,
      parried: false,
      guardBroken: false,
    };
  }

  return {
    damage: rawDamage * 1.1,
    remainingGuardStamina: 0,
    blocked: false,
    parried: false,
    guardBroken: true,
  };
}

export function resolveAttackDamage(
  baseDamage: number,
  strength: number,
  strengthScaling: number,
  heavyMultiplier: number,
): number {
  const scaled = Math.max(0, baseDamage) * (1 + Math.max(0, strength) * Math.max(0, strengthScaling));
  return Math.round(scaled * Math.max(0, heavyMultiplier));
}

export function regenerateResource(current: number, maximum: number, ratePerSecond: number, deltaSeconds: number): number {
  if (!Number.isFinite(current) || !Number.isFinite(maximum) || !Number.isFinite(ratePerSecond) || !Number.isFinite(deltaSeconds)) {
    return 0;
  }
  return Math.min(Math.max(0, maximum), Math.max(0, current) + Math.max(0, ratePerSecond) * Math.max(0, deltaSeconds));
}

export function consumeResource(current: number, cost: number): number | null {
  if (!canAffordAction(current, cost)) {
    return null;
  }
  return Math.max(0, current - Math.max(0, cost));
}
