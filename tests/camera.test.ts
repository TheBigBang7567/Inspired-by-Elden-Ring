import test from "node:test";
import assert from "node:assert/strict";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Scene } from "@babylonjs/core/scene";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Window } from "happy-dom";
import { ThirdPersonCamera } from "../src/game/camera/ThirdPersonCamera";

test("mouse and right-stick look use separate sensitivity channels", () => {
  const browser = new Window({ url: "http://lantern-vale.test" });
  const canvas = browser.document.createElement("canvas") as unknown as HTMLCanvasElement;
  const engine = new NullEngine({ renderWidth: 800, renderHeight: 600, textureSize: 256, deterministicLockstep: false, lockstepMaxSteps: 1 });
  const scene = new Scene(engine);
  const camera = new ThirdPersonCamera(scene, canvas, Vector3.Zero());

  try {
    camera.setSensitivities(2, 1);
    camera.update(Vector3.Zero(), 100, 0, 0, 0, 1 / 60);
    assert.ok(Math.abs(camera.yaw + 0.48) < 1e-9, "mouse sensitivity scales pointer look");

    camera.yaw = 0;
    camera.setSensitivities(3, 1);
    camera.update(Vector3.Zero(), 0, 0, 100, 0, 1 / 60);
    assert.ok(Math.abs(camera.yaw + 0.24) < 1e-9, "right-stick look uses camera sensitivity without the mouse multiplier");

    const wheel = new browser.WheelEvent("wheel", { deltaY: 1, bubbles: true, cancelable: true });
    canvas.dispatchEvent(wheel as never);
    assert.equal(wheel.defaultPrevented, true, "the gameplay camera consumes the wheel to zoom");
    assert.ok(Math.abs(camera.distance - 8.15) < 1e-9);
  } finally {
    camera.dispose();
    scene.dispose();
    engine.dispose();
    browser.happyDOM.abort();
  }
});
