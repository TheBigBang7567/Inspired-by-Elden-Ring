import test from "node:test";
import assert from "node:assert/strict";
import { Scene } from "@babylonjs/core/scene";
import "../src/game/Game";

test("the game installs Babylon's Scene physics side effects before gameplay initialization", () => {
  const enablePhysics = Scene.prototype.enablePhysics as unknown as { __isSideEffectStub?: boolean };
  const getPhysicsEngine = Scene.prototype.getPhysicsEngine as unknown as { __isSideEffectStub?: boolean };
  assert.notEqual(enablePhysics.__isSideEffectStub, true, "Scene.enablePhysics must not be Babylon's missing-side-effect stub");
  assert.notEqual(getPhysicsEngine.__isSideEffectStub, true, "Scene.getPhysicsEngine must use the registered physics component");
});
