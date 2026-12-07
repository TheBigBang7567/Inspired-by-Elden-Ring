import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { PhysicsAggregate } from "@babylonjs/core/Physics/v2/physicsAggregate";
import { PhysicsMotionType, PhysicsShapeType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { AssetManager, type AssetInstance, type AssetKey } from "../core/AssetManager";
import { LANTERN_DISCOVERIES, REGION_LOCATIONS, REGION_ROUTES, type LanternDiscovery, type RegionLocation } from "../data/Region01";
import { distanceToSegment2D } from "../systems/CombatMath";
import { createBoundaryCollider, TerrainBuilder } from "./TerrainBuilder";

export interface CheckpointSite {
  readonly id: string;
  readonly name: string;
  readonly position: Vector3;
  readonly radius: number;
  readonly light: PointLight;
  readonly root: AssetInstance["root"];
}

export interface DiscoverySite {
  readonly data: LanternDiscovery;
  readonly position: Vector3;
  readonly marker: Mesh;
  readonly light: PointLight;
  revealed: boolean;
  found: boolean;
}

export interface DynamicWorldProp {
  readonly id: string;
  readonly root: AssetInstance["root"];
  readonly aggregate: PhysicsAggregate;
  readonly radius: number;
}

export interface WorldBuildResult {
  readonly terrain: TerrainBuilder;
  readonly checkpoints: CheckpointSite[];
  readonly discoveries: DiscoverySite[];
  readonly dynamicProps: DynamicWorldProp[];
  readonly locationPoints: readonly RegionLocation[];
  readonly bossCenter: Vector3;
  readonly bossArenaRadius: number;
  readonly staticAggregates: PhysicsAggregate[];
  readonly importedInstances: AssetInstance[];
  setLanternDiscoveryRevealed(id: string, isRevealed: boolean): void;
  markDiscoveryFound(id: string): DiscoverySite | null;
  setDiscoveryFound(id: string): void;
  findNearbyDiscovery(position: Vector3, radius: number): DiscoverySite | null;
  findNearbyCheckpoint(position: Vector3, radius?: number): CheckpointSite | null;
  applyWeaponImpulse(position: Vector3, forward: Vector3, power: number): boolean;
  dispose(): void;
}

export class WorldBuilder {
  private readonly instances: AssetInstance[] = [];
  private readonly staticAggregates: PhysicsAggregate[] = [];
  private readonly checkpoints: CheckpointSite[] = [];
  private readonly discoveries: DiscoverySite[] = [];
  private readonly dynamicProps: DynamicWorldProp[] = [];
  private readonly visualMeshes: AbstractMesh[] = [];
  private readonly terrain: TerrainBuilder;
  private readonly secretCauseway: Mesh;
  private secretCausewayAggregate: PhysicsAggregate | null = null;
  private readonly sharedMaterials: StandardMaterial[] = [];

  constructor(
    private readonly scene: Scene,
    private readonly assets: AssetManager,
    private readonly shadows: ShadowGenerator,
    private readonly onWarning: (message: string) => void,
  ) {
    this.terrain = new TerrainBuilder(scene);
    this.secretCauseway = this.createCausewayOverlay();
    this.secretCauseway.isVisible = false;
    this.visualMeshes.push(this.secretCauseway);
  }

  async build(): Promise<WorldBuildResult> {
    this.buildWaterAndCrossing();
    await this.buildSettlements();
    await this.populateForests();
    await this.populateCliffRocks();
    await this.buildCheckpoints();
    this.buildLanternDiscoveries();
    await this.buildDynamicProps();
    this.buildWorldBoundaries();

    const bossCenter = this.positionAt(-67, -4, 0);
    return {
      terrain: this.terrain,
      checkpoints: this.checkpoints,
      discoveries: this.discoveries,
      dynamicProps: this.dynamicProps,
      locationPoints: REGION_LOCATIONS,
      bossCenter,
      bossArenaRadius: 17,
      staticAggregates: this.staticAggregates,
      importedInstances: this.instances,
      setLanternDiscoveryRevealed: (id, isRevealed) => this.setLanternDiscoveryRevealed(id, isRevealed),
      markDiscoveryFound: (id) => this.markDiscoveryFound(id),
      setDiscoveryFound: (id) => this.setDiscoveryFound(id),
      findNearbyDiscovery: (position, radius) => this.findNearbyDiscovery(position, radius),
      findNearbyCheckpoint: (position, radius) => this.findNearbyCheckpoint(position, radius),
      applyWeaponImpulse: (position, forward, power) => this.applyWeaponImpulse(position, forward, power),
      dispose: () => this.dispose(),
    };
  }

  getHeightAt(x: number, z: number): number {
    return this.terrain.heightAt(x, z);
  }

  setLanternDiscoveryRevealed(id: string, isRevealed: boolean): void {
    const site = this.discoveries.find((item) => item.data.id === id);
    if (!site || site.found) return;
    site.revealed = isRevealed;
    site.marker.isVisible = isRevealed;
    site.light.setEnabled(isRevealed);
  }

  markDiscoveryFound(id: string): DiscoverySite | null {
    const site = this.discoveries.find((item) => item.data.id === id);
    if (!site || site.found || !site.revealed) return null;
    site.found = true;
    site.marker.isVisible = false;
    site.light.setEnabled(false);
    if (site.data.kind === "path") this.openCauseway();
    return site;
  }

  setDiscoveryFound(id: string): void {
    const site = this.discoveries.find((item) => item.data.id === id);
    if (!site) return;
    site.found = true;
    site.revealed = true;
    site.marker.isVisible = false;
    site.light.setEnabled(false);
    if (site.data.kind === "path") this.openCauseway();
  }

  findNearbyDiscovery(position: Vector3, radius: number): DiscoverySite | null {
    return this.discoveries.find((site) => {
      if (site.found || !site.revealed) return false;
      return Vector3.DistanceSquared(position, site.position) <= radius * radius;
    }) ?? null;
  }

  findNearbyCheckpoint(position: Vector3, radius = 4): CheckpointSite | null {
    return this.checkpoints.find((site) => Vector3.DistanceSquared(position, site.position) <= radius * radius) ?? null;
  }

  applyWeaponImpulse(position: Vector3, forward: Vector3, power: number): boolean {
    let struck = false;
    for (const prop of this.dynamicProps) {
      if (prop.aggregate.body.motionType !== PhysicsMotionType.DYNAMIC) continue;
      const toProp = prop.root.getAbsolutePosition().subtract(position);
      const horizontal = new Vector3(toProp.x, 0, toProp.z);
      const distance = horizontal.length();
      if (distance > prop.radius + 1.1) continue;
      if (distance > 0.1 && Vector3.Dot(horizontal.normalize(), forward) < -0.05) continue;
      const impulse = forward.scale(power).add(new Vector3(0, power * 0.28, 0));
      prop.aggregate.body.applyImpulse(impulse, prop.root.getAbsolutePosition());
      struck = true;
    }
    return struck;
  }

  private async buildSettlements(): Promise<void> {
    const ashGate = REGION_LOCATIONS[0];
    const wicker = REGION_LOCATIONS[1];
    const orchard = REGION_LOCATIONS[2];
    const belfry = REGION_LOCATIONS[3];
    const hollow = REGION_LOCATIONS[4];
    const shrine = REGION_LOCATIONS[5];
    const roost = REGION_LOCATIONS[6];

    await this.place("house", ashGate.x - 8, ashGate.z + 5, { scale: 2.35, rotationY: -0.24, name: "ash-gate-hall" });
    await this.place("well", ashGate.x + 3.8, ashGate.z - 2.8, { scale: 2.5, rotationY: 0.3, name: "old-well" });
    await this.place("fence", ashGate.x - 15.2, ashGate.z - 1.6, { scale: 3.4, rotationY: Math.PI / 2, name: "gate-fence-west" });
    await this.place("fence", ashGate.x - 15.2, ashGate.z + 4.1, { scale: 3.4, rotationY: Math.PI / 2, name: "gate-fence-east" });
    await this.place("brokenColumn", ashGate.x + 7.5, ashGate.z + 3, { scale: 2.1, rotationY: 0.7, name: "broken-gate-marker" });
    this.addBoxCollider("Ashen Gate · hall", this.positionAt(ashGate.x - 8, ashGate.z + 5, 2.5), new Vector3(7.3, 6.2, 7.6));

    await this.place("brokenColumn", wicker.x - 3.2, wicker.z + 3, { scale: 1.6, rotationY: 0.1, name: "crossing-stone-01" });
    await this.place("brokenColumn", wicker.x + 3.5, wicker.z + 1.7, { scale: 1.25, rotationY: -0.4, name: "crossing-stone-02" });
    await this.place("stump", wicker.x - 4.2, wicker.z - 4.1, { scale: 1.25, rotationY: -0.4, name: "root-post" });
    await this.place("deadTree", wicker.x + 8.7, wicker.z + 8.2, { scale: 1.3, rotationY: 0.22, name: "crossing-dead-tree" });
    await this.place("fence", wicker.x + 7.9, wicker.z - 4.6, { scale: 2.8, rotationY: 0.12, name: "crossing-fence" });

    await this.place("treeA", orchard.x - 10, orchard.z - 8, { scale: 1.24, rotationY: 1.1, name: "orison-elder-tree" });
    await this.place("treeB", orchard.x + 10.2, orchard.z - 7.3, { scale: 1.28, rotationY: 2.2, name: "orison-witness-tree" });
    await this.place("deadTree", orchard.x - 8, orchard.z + 9.2, { scale: 1.38, rotationY: 0.5, name: "orison-hollow-tree" });
    await this.place("stump", orchard.x + 5, orchard.z + 5.4, { scale: 1.8, rotationY: 0.2, name: "mothglass-root" });
    this.addBoxCollider("Orison · fallen root", this.positionAt(orchard.x + 5, orchard.z + 5.4, 0.4), new Vector3(2.2, 1.25, 2.1));

    await this.place("belfry", belfry.x + 5.8, belfry.z + 2.4, { scale: 3.25, rotationY: -0.1, name: "silted-belfry" });
    await this.place("entranceTall", belfry.x - 4.2, belfry.z - 2, { scale: 2.5, rotationY: Math.PI * 0.5, name: "belfry-crypt-gate" });
    await this.place("brokenColumn", belfry.x - 7.6, belfry.z + 5.2, { scale: 2.05, rotationY: 1.6, name: "belfry-column-a" });
    await this.place("brokenColumn", belfry.x + 12.2, belfry.z - 4.6, { scale: 1.75, rotationY: -0.2, name: "belfry-column-b" });
    await this.place("torch", belfry.x - 5.1, belfry.z - 3.3, { scale: 1.8, rotationY: 0.4, name: "crypt-torch" });
    await this.place("stoneFloor", belfry.x - 2.5, belfry.z + 6.4, { scale: 3.4, rotationY: 0, name: "belfry-floor" });
    this.addBoxCollider("Silted Belfry · tower", this.positionAt(belfry.x + 5.8, belfry.z + 2.4, 8.4), new Vector3(9.8, 17, 9.8));
    this.addBoxCollider("Silted Belfry · crypt", this.positionAt(belfry.x - 4.2, belfry.z - 2, 1.9), new Vector3(4.4, 3.8, 2.3));

    await this.place("entranceTall", hollow.x + 2.1, hollow.z + 3.8, { scale: 2.8, rotationY: -0.35, name: "veiled-hollow-gate" });
    await this.place("stoneWall", hollow.x - 4.5, hollow.z + 3.4, { scale: 2.35, rotationY: 0.18, name: "hollow-wall-a" });
    await this.place("stoneWall", hollow.x + 7.3, hollow.z + 4.8, { scale: 2.1, rotationY: -0.28, name: "hollow-wall-b" });
    await this.place("mossRockA", hollow.x - 10.5, hollow.z - 4.8, { scale: 4.4, rotationY: 1.3, name: "hollow-outcrop" });
    this.addBoxCollider("Veiled Hollow · gate", this.positionAt(hollow.x + 2.1, hollow.z + 3.8, 2.2), new Vector3(4.6, 4.8, 1.4));

    await this.place("entrance", shrine.x - 2.4, shrine.z + 2.4, { scale: 3.1, rotationY: 0.25, name: "unmoored-altar-arch" });
    await this.place("stoneWall", shrine.x - 7, shrine.z + 2.5, { scale: 2.25, rotationY: 0, name: "shrine-stone-left" });
    await this.place("stoneWall", shrine.x + 5.1, shrine.z + 1.6, { scale: 2.1, rotationY: 0.08, name: "shrine-stone-right" });
    await this.place("brokenColumn", shrine.x + 8.4, shrine.z - 4.5, { scale: 2.3, rotationY: -0.3, name: "shrine-broken-column" });
    await this.place("torch", shrine.x - 7.8, shrine.z - 1.8, { scale: 1.7, rotationY: -1.4, name: "shrine-torch" });
    await this.place("stoneFloor", shrine.x - 1, shrine.z + 3, { scale: 3.5, rotationY: 0, name: "shrine-plinth" });
    this.addBoxCollider("Unmoored Shrine · altar", this.positionAt(shrine.x - 2.4, shrine.z + 2.4, 1.6), new Vector3(4.5, 3.5, 1.5));

    this.buildRoostArena(roost);
  }

  private buildWaterAndCrossing(): void {
    const water = MeshBuilder.CreateGround("Wicker runnel", { width: 76, height: 5.4, subdivisions: 2 }, this.scene);
    water.position.set(-2, this.terrain.heightAt(-2, 34) - 0.12, 34);
    water.rotation.y = -0.035;
    const waterMaterial = new StandardMaterial("Stillwater · silt", this.scene);
    waterMaterial.diffuseColor = new Color3(0.085, 0.19, 0.18);
    waterMaterial.emissiveColor = new Color3(0.018, 0.055, 0.05);
    waterMaterial.specularColor = new Color3(0.08, 0.14, 0.14);
    waterMaterial.alpha = 0.72;
    water.material = waterMaterial;
    water.isPickable = false;
    water.receiveShadows = true;
    this.visualMeshes.push(water);
    this.sharedMaterials.push(waterMaterial);

    const bridgeCenter = this.positionAt(-11, 39, 0.45);
    const bridgeMaterial = new StandardMaterial("Wicker crossing · old timber", this.scene);
    bridgeMaterial.diffuseColor = new Color3(0.28, 0.22, 0.16);
    bridgeMaterial.specularColor = new Color3(0.02, 0.02, 0.02);
    this.sharedMaterials.push(bridgeMaterial);
    for (let plank = 0; plank < 7; plank += 1) {
      const timber = MeshBuilder.CreateBox(`Wicker crossing · woven beam ${plank + 1}`, { width: 4.8, height: 0.24, depth: 0.42 }, this.scene);
      timber.position.copyFrom(bridgeCenter);
      timber.position.x += (plank - 3) * 0.58;
      timber.position.y += Math.sin(plank * 0.6) * 0.06;
      timber.rotation.y = 0.09 * (plank - 3);
      timber.rotation.z = (plank % 2 === 0 ? 1 : -1) * 0.035;
      timber.material = bridgeMaterial;
      timber.receiveShadows = true;
      this.visualMeshes.push(timber);
    }
    this.addBoxCollider("Wicker Crossing · woven footway", bridgeCenter.add(new Vector3(0, 0.02, 0)), new Vector3(6.2, 0.3, 2.1));
  }

  private async buildCheckpoints(): Promise<void> {
    const ash = REGION_LOCATIONS[0];
    const shrine = REGION_LOCATIONS[5];
    const fireA = await this.place("bonfire", ash.x + 1.2, ash.z + 2, { scale: 2.5, rotationY: -0.2, name: "ashen-gate-lantern" });
    const fireB = await this.place("bonfire", shrine.x + 1.6, shrine.z - 1.8, { scale: 2.5, rotationY: 0.4, name: "unmoored-lantern" });
    if (fireA) this.checkpoints.push(this.makeCheckpoint("ashen-gate", "Ashen Gate Lantern", fireA.root, ash.x + 1.2, ash.z + 2));
    if (fireB) this.checkpoints.push(this.makeCheckpoint("unmoored-shrine", "Unmoored Shrine", fireB.root, shrine.x + 1.6, shrine.z - 1.8));
  }

  private makeCheckpoint(id: string, name: string, root: AssetInstance["root"], x: number, z: number): CheckpointSite {
    const position = this.positionAt(x, z, 0.7);
    const light = new PointLight(`${id} · amber`, position.add(new Vector3(0, 1.1, 0)), this.scene);
    light.diffuse = new Color3(1, 0.58, 0.22);
    light.specular = new Color3(1, 0.69, 0.31);
    light.intensity = 1.25;
    light.range = 12;
    light.setEnabled(true);
    return { id, name, position, radius: 4.2, light, root };
  }

  private buildLanternDiscoveries(): void {
    for (const data of LANTERN_DISCOVERIES) {
      const ground = this.terrain.heightAt(data.x, data.z);
      const marker = MeshBuilder.CreatePolyhedron(`Lantern trace · ${data.id}`, { type: 1, size: 0.56 }, this.scene);
      marker.position.set(data.x, ground + 1.45, data.z);
      marker.rotation.set(0.34, 0.3, -0.16);
      marker.isVisible = false;
      marker.isPickable = false;
      marker.material = this.makeGlowMaterial(`Trace glow · ${data.id}`, new Color3(0.44, 0.81, 0.72));
      this.visualMeshes.push(marker);
      const light = new PointLight(`Trace light · ${data.id}`, marker.position.clone(), this.scene);
      light.diffuse = new Color3(0.43, 0.85, 0.74);
      light.intensity = 0.85;
      light.range = 9;
      light.setEnabled(false);
      this.discoveries.push({
        data,
        position: new Vector3(data.x, ground + 0.9, data.z),
        marker,
        light,
        revealed: false,
        found: false,
      });
    }
  }

  private async buildDynamicProps(): Promise<void> {
    const props = [
      { id: "wicker-barrel-a", x: -2.1, z: 32.2, rotation: 0.35 },
      { id: "wicker-barrel-b", x: 3.7, z: 42.8, rotation: -0.4 },
      { id: "orchard-barrel", x: 52.5, z: 32, rotation: 0.2 },
    ];
    for (const prop of props) {
      const instance = await this.place("barrel", prop.x, prop.z, { scale: 2.4, rotationY: prop.rotation, name: prop.id });
      if (!instance) continue;
      instance.root.position.y += 0.65;
      const aggregate = new PhysicsAggregate(instance.root, PhysicsShapeType.BOX, {
        mass: 3.5,
        extents: new Vector3(0.95, 0.82, 0.95),
        friction: 0.66,
        restitution: 0.12,
      }, this.scene);
      aggregate.body.startAsleep = false;
      this.dynamicProps.push({ id: prop.id, root: instance.root, aggregate, radius: 1.1 });
    }
  }

  private openCauseway(): void {
    this.secretCauseway.isVisible = true;
    if (!this.secretCausewayAggregate) {
      this.secretCausewayAggregate = new PhysicsAggregate(
        this.secretCauseway,
        PhysicsShapeType.MESH,
        { mass: 0, friction: 0.72, restitution: 0 },
        this.scene,
      );
      this.staticAggregates.push(this.secretCausewayAggregate);
    }
  }

  private buildWorldBoundaries(): void {
    const wallHeight = 36;
    const thickness = 4;
    const centerY = 6;
    const wallX = (this.terrain.bounds.minX + this.terrain.bounds.maxX) / 2;
    const wallZ = (this.terrain.bounds.minZ + this.terrain.bounds.maxZ) / 2;
    const width = this.terrain.width;
    const depth = this.terrain.depth;
    this.staticAggregates.push(createBoundaryCollider("Far ridge · west", new Vector3(this.terrain.bounds.minX - 1.5, centerY, wallZ), new Vector3(thickness, wallHeight, depth), this.scene));
    this.staticAggregates.push(createBoundaryCollider("Far ridge · east", new Vector3(this.terrain.bounds.maxX + 1.5, centerY, wallZ), new Vector3(thickness, wallHeight, depth), this.scene));
    this.staticAggregates.push(createBoundaryCollider("Far ridge · north", new Vector3(wallX, centerY, this.terrain.bounds.minZ - 1.5), new Vector3(width, wallHeight, thickness), this.scene));
    this.staticAggregates.push(createBoundaryCollider("Far ridge · south", new Vector3(wallX, centerY, this.terrain.bounds.maxZ + 1.5), new Vector3(width, wallHeight, thickness), this.scene));
  }

  private buildRoostArena(roost: RegionLocation): void {
    const floor = this.positionAt(roost.x, roost.z, 0.17);
    const arena = MeshBuilder.CreateDisc("Minokawa's slate roost", { radius: 15.4, tessellation: 24, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    arena.rotation.x = Math.PI / 2;
    arena.position.copyFrom(floor);
    const material = new StandardMaterial("Minokawa's roost · scored slate", this.scene);
    material.diffuseColor = new Color3(0.21, 0.24, 0.24);
    material.specularColor = new Color3(0.04, 0.06, 0.06);
    material.emissiveColor = new Color3(0.025, 0.033, 0.034);
    arena.material = material;
    arena.receiveShadows = true;
    this.visualMeshes.push(arena);
    this.sharedMaterials.push(material);
    this.staticAggregates.push(new PhysicsAggregate(arena, PhysicsShapeType.MESH, { mass: 0, friction: 0.8 }, this.scene));

    const rockOffsets = [
      [-18, -13, 1.7], [-20, 2, 1.9], [-14, 15, 2.4], [-2, 18, 1.6],
      [11, 16, 2.1], [19, 6, 1.9], [17, -12, 2.6], [4, -19, 2.2], [-11, -18, 1.8],
    ] as const;
    rockOffsets.forEach(([dx, dz, scale], index) => {
      const rock = MeshBuilder.CreatePolyhedron(`Roost slate tooth ${index + 1}`, { type: 1, size: 1.25 }, this.scene);
      rock.position.copyFrom(this.positionAt(roost.x + dx, roost.z + dz, 0.65));
      rock.scaling.set(scale * 0.78, scale * 1.9, scale * 0.8);
      rock.rotation.set(0.2 + index * 0.04, index * 0.51, -0.12 * index);
      rock.material = this.makeStoneMaterial(`Roost tooth material ${index + 1}`);
      rock.receiveShadows = true;
      this.visualMeshes.push(rock);
      if (index % 2 === 0) this.addBoxCollider(`Roost tooth collider ${index + 1}`, rock.position.clone(), new Vector3(scale * 1.4, scale * 3.2, scale * 1.4));
    });

    void this.place("brokenColumn", roost.x - 6.3, roost.z + 8.4, { scale: 2.9, rotationY: -0.3, name: "roost-fallen-pillar" });
  }

  private createCausewayOverlay(): Mesh {
    const points = [
      new Vector3(-7, 0, 39),
      new Vector3(-14, 0, 27),
      new Vector3(-22, 0, 12),
      new Vector3(-30, 0, -5),
      new Vector3(-38, 0, -25),
      new Vector3(-45, 0, -47),
    ];
    const width = 2.2;
    const positions: number[] = [];
    const indices: number[] = [];
    const colors: number[] = [];
    for (let index = 0; index < points.length; index += 1) {
      const point = points[index];
      const previous = points[Math.max(0, index - 1)];
      const next = points[Math.min(points.length - 1, index + 1)];
      const direction = next.subtract(previous).normalize();
      const side = new Vector3(-direction.z, 0, direction.x).scale(width * 0.5);
      const y = this.terrain.heightAt(point.x, point.z) + 0.34;
      const left = point.add(side);
      const right = point.subtract(side);
      positions.push(left.x, y, left.z, right.x, y, right.z);
      const color = index % 2 === 0 ? new Color4(0.56, 0.75, 0.71, 1) : new Color4(0.33, 0.54, 0.54, 1);
      colors.push(color.r, color.g, color.b, color.a, color.r * 0.78, color.g * 0.78, color.b * 0.8, color.a);
      if (index > 0) {
        const a = (index - 1) * 2;
        const b = a + 1;
        const c = index * 2;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    const mesh = new Mesh("Pale Causeway · revealed route", this.scene);
    const normals = new Array(positions.length).fill(0) as number[];
    VertexData.ComputeNormals(positions, indices, normals);
    const data = new VertexData();
    data.positions = positions;
    data.indices = indices;
    data.normals = normals;
    data.colors = colors;
    data.applyToMesh(mesh, true);
    const material = new StandardMaterial("Pale Causeway · lantern glass", this.scene);
    material.diffuseColor = new Color3(0.68, 0.82, 0.78);
    material.emissiveColor = new Color3(0.16, 0.35, 0.33);
    material.specularColor = new Color3(0.22, 0.32, 0.28);
    material.alpha = 0.76;
    material.backFaceCulling = false;
    mesh.useVertexColors = true;
    mesh.material = material;
    mesh.isPickable = false;
    this.sharedMaterials.push(material);
    return mesh;
  }

  private async populateForests(): Promise<void> {
    const random = createRandom(2071);
    const protectedSites = REGION_LOCATIONS.map((site) => ({ x: site.x, z: site.z }));
    const candidates: Array<{ key: AssetKey; x: number; z: number; scale: number; rotation: number; name: string }> = [];
    let attempts = 0;
    while (candidates.length < 78 && attempts < 650) {
      attempts += 1;
      const x = random() * 210 - 105;
      const z = random() * 185 - 92.5;
      if (Math.hypot(x, z) < 12) continue;
      if (this.terrain.heightAt(x, z) > 7.3 || this.terrain.heightAt(x, z) < -0.75) continue;
      if (this.distanceToMainRoute(x, z) < 7.3) continue;
      if (protectedSites.some((site) => Math.hypot(x - site.x, z - site.z) < 12.6)) continue;
      const choice = random();
      const key: AssetKey = choice < 0.49 ? "treeA" : choice < 0.78 ? "treeB" : "deadTree";
      candidates.push({
        key,
        x,
        z,
        scale: 0.86 + random() * 0.62,
        rotation: random() * Math.PI * 2,
        name: `vale-tree-${candidates.length + 1}`,
      });
    }
    for (const candidate of candidates) {
      const instance = await this.place(candidate.key, candidate.x, candidate.z, {
        scale: candidate.scale,
        rotationY: candidate.rotation,
        name: candidate.name,
      });
      if (!instance) continue;
      if (candidate.key === "treeA" && this.instances.length % 5 === 0) {
        this.shadows.addShadowCaster(instance.meshes[0], true);
      }
    }
  }

  private async populateCliffRocks(): Promise<void> {
    const random = createRandom(9127);
    const candidates: Array<{ key: AssetKey; x: number; z: number; scale: number }> = [];
    let attempts = 0;
    while (candidates.length < 53 && attempts < 480) {
      attempts += 1;
      const x = random() * 210 - 105;
      const z = random() * 190 - 95;
      const height = this.terrain.heightAt(x, z);
      if (height < 2.7 || this.distanceToMainRoute(x, z) < 6.2) continue;
      if (REGION_LOCATIONS.some((site) => Math.hypot(x - site.x, z - site.z) < 9.5)) continue;
      candidates.push({ key: random() < 0.5 ? "mossRockA" : "mossRockB", x, z, scale: 1.6 + random() * 4.5 });
    }
    for (const [index, candidate] of candidates.entries()) {
      const instance = await this.place(candidate.key, candidate.x, candidate.z, {
        scale: candidate.scale,
        rotationY: random() * Math.PI * 2,
        name: `moss-stone-${index + 1}`,
      });
      if (instance && index % 5 === 0) this.addBoxCollider(`Moss rock collider ${index + 1}`, this.positionAt(candidate.x, candidate.z, candidate.scale * 0.3), new Vector3(candidate.scale * 0.65, candidate.scale * 0.7, candidate.scale * 0.65));
    }
  }

  private async place(
    key: AssetKey,
    x: number,
    z: number,
    options: { scale?: number; rotationY?: number; name?: string; yOffset?: number },
  ): Promise<AssetInstance | null> {
    const position = this.positionAt(x, z, options.yOffset ?? 0);
    try {
      const instance = await this.assets.instantiate(key, {
        position,
        rotationY: options.rotationY ?? 0,
        scale: options.scale ?? 1,
        namePrefix: options.name,
      });
      for (const mesh of instance.meshes) {
        mesh.receiveShadows = true;
        if (mesh.getTotalVertices() > 8_000) mesh.isPickable = false;
        if (options.name?.includes("lantern") || options.name?.includes("fire")) this.shadows.addShadowCaster(mesh, true);
      }
      this.instances.push(instance);
      return instance;
    } catch (error) {
      const label = options.name ?? key;
      this.onWarning(`A local ${key} model did not load. ${label} is missing; see the asset manifest.`);
      console.error(`Could not instantiate Lantern Vale asset: ${key}`, error);
      return null;
    }
  }

  private positionAt(x: number, z: number, yOffset = 0): Vector3 {
    return new Vector3(x, this.terrain.heightAt(x, z) + yOffset, z);
  }

  private addBoxCollider(name: string, position: Vector3, extents: Vector3): void {
    const box = MeshBuilder.CreateBox(`${name} · collision`, {
      width: extents.x,
      height: extents.y,
      depth: extents.z,
    }, this.scene);
    box.position.copyFrom(position);
    box.isVisible = false;
    box.isPickable = false;
    box.metadata = { role: "static-collider", for: name };
    this.staticAggregates.push(new PhysicsAggregate(box, PhysicsShapeType.BOX, {
      mass: 0,
      extents: extents.clone(),
      friction: 0.88,
      restitution: 0,
    }, this.scene));
  }

  private makeGlowMaterial(name: string, color: Color3): StandardMaterial {
    const material = new StandardMaterial(name, this.scene);
    material.diffuseColor = color;
    material.emissiveColor = color.scale(0.72);
    material.specularColor = color.scale(0.2);
    this.sharedMaterials.push(material);
    return material;
  }

  private makeStoneMaterial(name: string): StandardMaterial {
    const material = new StandardMaterial(name, this.scene);
    material.diffuseColor = new Color3(0.24, 0.29, 0.28);
    material.specularColor = new Color3(0.025, 0.03, 0.03);
    material.emissiveColor = new Color3(0.018, 0.024, 0.025);
    this.sharedMaterials.push(material);
    return material;
  }

  private distanceToMainRoute(x: number, z: number): number {
    let nearest = Number.POSITIVE_INFINITY;
    for (const route of REGION_ROUTES) {
      if (route.secret) continue;
      const start = REGION_LOCATIONS.find((location) => location.id === route.from);
      const end = REGION_LOCATIONS.find((location) => location.id === route.to);
      if (!start || !end) continue;
      nearest = Math.min(nearest, distanceToSegment2D({ x, z }, start, end));
    }
    return nearest;
  }

  private dispose(): void {
    for (const aggregate of this.staticAggregates) aggregate.dispose();
    for (const prop of this.dynamicProps) prop.aggregate.dispose();
    for (const instance of this.instances) instance.dispose();
    for (const mesh of this.visualMeshes) mesh.dispose(false, false);
    for (const site of this.checkpoints) site.light.dispose();
    for (const site of this.discoveries) site.light.dispose();
    for (const material of this.sharedMaterials) material.dispose();
    this.terrain.dispose();
  }
}

function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}
