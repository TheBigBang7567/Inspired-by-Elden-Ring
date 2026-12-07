import "@babylonjs/loaders/glTF";
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import type { Scene } from "@babylonjs/core/scene";
import type { Skeleton } from "@babylonjs/core/Bones/skeleton";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";

export interface AssetInstanceOptions {
  position?: Vector3;
  rotationY?: number;
  scale?: number | Vector3;
  parent?: TransformNode;
  cloneMaterials?: boolean;
  namePrefix?: string;
  visible?: boolean;
}

export interface AssetInstance {
  root: TransformNode;
  meshes: AbstractMesh[];
  animationGroups: AnimationGroup[];
  skeletons: Skeleton[];
  dispose(): void;
}

const ASSETS = {
  player: "/assets/models/characters/KnightCharacter.glb",
  wolf: "/assets/models/enemies/Wolf.glb",
  sword: "/assets/models/weapons/Sword_Big.glb",
  shield: "/assets/models/weapons/Shield_Heater.glb",
  treeA: "/assets/models/environment/CommonTree_1.glb",
  treeB: "/assets/models/environment/CommonTree_3.glb",
  deadTree: "/assets/models/environment/CommonTree_Dead_3.glb",
  mossRockA: "/assets/models/environment/Rock_Moss_1.glb",
  mossRockB: "/assets/models/environment/Rock_Moss_3.glb",
  stump: "/assets/models/environment/TreeStump_Moss.glb",
  house: "/assets/models/architecture/House_2.glb",
  belfry: "/assets/models/architecture/Bell_Tower.glb",
  well: "/assets/models/architecture/Well.glb",
  bonfire: "/assets/models/architecture/Bonfire_Lit.glb",
  barrel: "/assets/models/architecture/Barrel.glb",
  fence: "/assets/models/architecture/Fence.glb",
  entrance: "/assets/models/architecture/Entrance.glb",
  entranceTall: "/assets/models/architecture/Entrance2.glb",
  stoneWall: "/assets/models/architecture/ModularStoneWall.glb",
  stoneFloor: "/assets/models/architecture/ModularFloor.glb",
  brokenColumn: "/assets/models/architecture/Column_Broken.glb",
  torch: "/assets/models/architecture/Torch.glb",
  chest: "/assets/models/architecture/Chest.glb",
} as const;

export type AssetKey = keyof typeof ASSETS;

export class AssetManager {
  private readonly containers = new Map<AssetKey, Promise<AssetContainer>>();
  private sequence = 0;
  onProgress: ((completed: number, total: number, name: string) => void) | null = null;
  onWarning: ((message: string) => void) | null = null;

  constructor(private readonly scene: Scene) {}

  async warm(keys: readonly AssetKey[]): Promise<void> {
    let completed = 0;
    const total = keys.length;
    await Promise.all(keys.map(async (key) => {
      try {
        await this.loadContainer(key);
      } catch (error) {
        this.onWarning?.(`Asset unavailable: ${key}. The local fallback will be used.`);
        console.warn(`Could not preload Lantern Vale asset "${key}".`, error);
      } finally {
        completed += 1;
        this.onProgress?.(completed, total, key);
      }
    }));
  }

  async instantiate(key: AssetKey, options: AssetInstanceOptions = {}): Promise<AssetInstance> {
    const container = await this.loadContainer(key);
    this.sequence += 1;
    const prefix = options.namePrefix ?? `${key}_${this.sequence}`;
    const entries = container.instantiateModelsToScene(
      (name) => `${prefix}_${name}`,
      options.cloneMaterials ?? false,
    );

    const root = new TransformNode(`${prefix}_anchor`, this.scene);
    for (const node of entries.rootNodes) node.parent = root;
    root.name = `${prefix}_root`;
    if (options.position) root.position.copyFrom(options.position);
    if (typeof options.scale === "number") {
      root.scaling.setAll(options.scale);
    } else if (options.scale) {
      root.scaling.copyFrom(options.scale);
    }
    if (options.rotationY !== undefined) root.rotation.y = options.rotationY;
    if (options.parent) root.parent = options.parent;

    const meshes = root.getChildMeshes(false);
    for (const mesh of meshes) {
      mesh.isVisible = options.visible ?? true;
      mesh.receiveShadows = true;
      mesh.alwaysSelectAsActiveMesh = false;
      mesh.metadata = { ...(mesh.metadata ?? {}), assetKey: key, assetSource: ASSETS[key] };
    }

    return {
      root,
      meshes,
      animationGroups: entries.animationGroups,
      skeletons: entries.skeletons,
      dispose: () => {
        entries.dispose();
        root.dispose(false, true);
      },
    };
  }

  getUrl(key: AssetKey): string {
    return ASSETS[key];
  }

  private loadContainer(key: AssetKey): Promise<AssetContainer> {
    const existing = this.containers.get(key);
    if (existing) return existing;

    const promise = LoadAssetContainerAsync(ASSETS[key], this.scene, {
      pluginExtension: ".glb",
      onProgress: (event) => {
        if (event.lengthComputable && event.total > 0) {
          const completed = Math.max(0, Math.min(event.total, event.loaded));
          this.onProgress?.(completed, event.total, key);
        }
      },
    }).catch((error: unknown) => {
      this.containers.delete(key);
      throw error;
    });
    this.containers.set(key, promise);
    return promise;
  }
}
