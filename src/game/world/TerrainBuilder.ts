import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { PhysicsAggregate } from "@babylonjs/core/Physics/v2/physicsAggregate";
import { PhysicsShapeType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import type { Scene } from "@babylonjs/core/scene";
import { REGION_LOCATIONS, REGION_ROUTES } from "../data/Region01";
import { distanceToSegment2D } from "../systems/CombatMath";

export interface TerrainBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export class TerrainBuilder {
  readonly bounds: TerrainBounds = { minX: -116, maxX: 116, minZ: -105, maxZ: 105 };
  readonly width = this.bounds.maxX - this.bounds.minX;
  readonly depth = this.bounds.maxZ - this.bounds.minZ;
  readonly mesh: Mesh;
  private readonly staticAggregate: PhysicsAggregate;

  constructor(private readonly scene: Scene, segmentsX = 128, segmentsZ = 116) {
    this.mesh = this.buildMesh(segmentsX, segmentsZ);
    this.staticAggregate = new PhysicsAggregate(
      this.mesh,
      PhysicsShapeType.MESH,
      { mass: 0, friction: 0.92, restitution: 0 },
      this.scene,
    );
    this.mesh.receiveShadows = true;
    this.mesh.metadata = { role: "terrain", collision: "static-havok-mesh" };
  }

  heightAt(x: number, z: number): number {
    const location = this.nearestRoute(x, z);
    const routeMask = smoothStep(1.4, 8.5, location.distance);
    let height = this.rawHeight(x, z);
    height = lerp(0.28 + 0.12 * Math.sin(location.along * Math.PI), height, routeMask);

    const nearestSettlement = REGION_LOCATIONS.reduce((best, place) => {
      const distance = Math.hypot(x - place.x, z - place.z);
      return Math.min(best, distance);
    }, Number.POSITIVE_INFINITY);
    const settlementMask = smoothStep(7, 15, nearestSettlement);
    height = lerp(height, 0.22, 1 - settlementMask);
    return height;
  }

  dispose(): void {
    this.staticAggregate.dispose();
    this.mesh.dispose(false, true);
  }

  private buildMesh(segmentsX: number, segmentsZ: number): Mesh {
    const mesh = new Mesh("Vale Terrain · 01", this.scene);
    const vertexCount = (segmentsX + 1) * (segmentsZ + 1);
    const positions = new Float32Array(vertexCount * 3);
    const colors = new Float32Array(vertexCount * 4);
    const indices: number[] = [];
    const pathColor = new Color3(0.285, 0.263, 0.212);
    const meadowDark = new Color3(0.215, 0.282, 0.235);
    const meadowLight = new Color3(0.285, 0.337, 0.265);
    const stoneColor = new Color3(0.252, 0.275, 0.265);
    const waterColor = new Color3(0.123, 0.196, 0.190);

    for (let row = 0; row <= segmentsZ; row += 1) {
      for (let column = 0; column <= segmentsX; column += 1) {
        const u = column / segmentsX;
        const v = row / segmentsZ;
        const x = lerp(this.bounds.minX, this.bounds.maxX, u);
        const z = lerp(this.bounds.minZ, this.bounds.maxZ, v);
        const y = this.heightAt(x, z);
        const index = row * (segmentsX + 1) + column;
        const offset = index * 3;
        positions[offset] = x;
        positions[offset + 1] = y;
        positions[offset + 2] = z;

        const route = this.nearestRoute(x, z).distance;
        const noise = Math.sin(x * 0.37 + z * 0.21) * 0.035 + Math.sin(z * 0.51 - x * 0.15) * 0.025;
        const pathBlend = 1 - smoothStep(2.4, 6.8, route);
        const lowlandBlend = 1 - smoothStep(-1.1, -0.2, y);
        const ridgeBlend = smoothStep(3.8, 5.9, y);
        let ground = Color3.Lerp(meadowDark, meadowLight, clamp01(0.45 + noise * 5));
        ground = Color3.Lerp(ground, stoneColor, ridgeBlend * 0.68);
        ground = Color3.Lerp(ground, waterColor, lowlandBlend * 0.34);
        ground = Color3.Lerp(ground, pathColor, pathBlend * (0.78 + noise));
        const colorOffset = index * 4;
        colors[colorOffset] = clamp01(ground.r);
        colors[colorOffset + 1] = clamp01(ground.g);
        colors[colorOffset + 2] = clamp01(ground.b);
        colors[colorOffset + 3] = 1;
      }
    }

    for (let row = 0; row < segmentsZ; row += 1) {
      for (let column = 0; column < segmentsX; column += 1) {
        const a = row * (segmentsX + 1) + column;
        const b = a + 1;
        const c = a + segmentsX + 1;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    const normals = new Float32Array(vertexCount * 3);
    VertexData.ComputeNormals(positions, indices, normals);
    const vertexData = new VertexData();
    vertexData.positions = positions;
    vertexData.indices = indices;
    vertexData.normals = normals;
    vertexData.colors = colors;
    vertexData.applyToMesh(mesh, true);

    const material = new StandardMaterial("Ashen Vale · vertex-painted earth", this.scene);
    material.diffuseColor = new Color3(1, 1, 1);
    material.ambientColor = new Color3(0.12, 0.15, 0.13);
    material.specularColor = new Color3(0.025, 0.03, 0.025);
    material.backFaceCulling = false;
    mesh.useVertexColors = true;
    mesh.material = material;
    mesh.receiveShadows = true;
    mesh.freezeWorldMatrix();
    return mesh;
  }

  private rawHeight(x: number, z: number): number {
    const broad = Math.sin(x * 0.035 + z * 0.019) * 1.3
      + Math.cos(z * 0.041 - x * 0.022) * 1.05
      + Math.sin((x + z) * 0.073) * 0.48;
    const ridgeA = gaussian(x, z, 8, -4, 34, 15) * 5.5;
    const ridgeB = gaussian(x, z, -25, 15, 18, 38) * 3.8;
    const ridgeC = gaussian(x, z, 65, -54, 22, 19) * 4.2;
    const edge = Math.max(Math.abs(x) / 116, Math.abs(z) / 105);
    const risingRim = smoothStep(0.78, 0.98, edge) * 7.3;
    const streamCut = gaussian(x, z, 4, 35, 65, 4.5) * -0.45;
    return broad + ridgeA + ridgeB + ridgeC + risingRim + streamCut;
  }

  private nearestRoute(x: number, z: number): { distance: number; along: number } {
    let nearest = { distance: Number.POSITIVE_INFINITY, along: 0 };
    for (const route of REGION_ROUTES) {
      if (route.secret) continue;
      const start = REGION_LOCATIONS.find((location) => location.id === route.from);
      const end = REGION_LOCATIONS.find((location) => location.id === route.to);
      if (!start || !end) continue;
      const vx = end.x - start.x;
      const vz = end.z - start.z;
      const lengthSquared = vx * vx + vz * vz;
      const along = lengthSquared === 0
        ? 0
        : clamp01(((x - start.x) * vx + (z - start.z) * vz) / lengthSquared);
      const distance = distanceToSegment2D({ x, z }, start, end);
      if (distance < nearest.distance) nearest = { distance, along };
    }
    return nearest;
  }
}

export function createBoundaryCollider(
  name: string,
  position: Vector3,
  extents: Vector3,
  scene: Scene,
): PhysicsAggregate {
  const wall = MeshBuilderCreateBox(name, extents, scene);
  wall.position.copyFrom(position);
  wall.isVisible = false;
  wall.isPickable = false;
  wall.metadata = { role: "world-boundary", collision: "static-havok-box" };
  return new PhysicsAggregate(wall, PhysicsShapeType.BOX, {
    mass: 0,
    extents: extents.clone(),
    friction: 0.8,
    restitution: 0,
  }, scene);
}

function MeshBuilderCreateBox(name: string, size: Vector3, scene: Scene): Mesh {
  // Kept behind this helper so every boundary is an explicit, static collision-only volume.
  return MeshBuilder.CreateBox(name, { width: size.x, height: size.y, depth: size.z }, scene);
}

function gaussian(x: number, z: number, centerX: number, centerZ: number, spreadX: number, spreadZ: number): number {
  const dx = (x - centerX) / spreadX;
  const dz = (z - centerZ) / spreadZ;
  return Math.exp(-0.5 * (dx * dx + dz * dz));
}

function smoothStep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, amount: number): number {
  return a + (b - a) * amount;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
