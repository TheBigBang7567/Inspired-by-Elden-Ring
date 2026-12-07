import test from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { InputManager } from "../src/game/core/InputManager";

test("keyboard and mouse gameplay input is gated in UI mode and mouse look stays separate", () => {
  const browser = new Window({ url: "http://lantern-vale.test" });
  browser.document.body.innerHTML = '<canvas id="game-canvas"></canvas><button id="ui-button">Menu</button>';
  const original = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    localStorage: globalThis.localStorage,
    navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator"),
  };
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    localStorage: browser.localStorage,
  });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: browser.navigator });

  const canvas = browser.document.getElementById("game-canvas") as unknown as HTMLCanvasElement;
  const uiButton = browser.document.getElementById("ui-button") as unknown as HTMLButtonElement;
  const input = new InputManager(canvas);
  const key = (code: string) => new browser.KeyboardEvent("keydown", { code, bubbles: true, cancelable: true }) as unknown as KeyboardEvent;
  const pointer = (type: string, button: number) => new browser.MouseEvent(type, { bubbles: true, cancelable: true, button }) as unknown as MouseEvent;

  try {
    input.setEnabled(true);
    assert.equal(input.setBinding("moveForward", "Tab"), false, "Tab remains available for native focus traversal");
    input.setUiMode(false);
    canvas.focus();
    canvas.dispatchEvent(key("KeyW"));
    assert.equal(input.readFrame().moveZ, 1, "W moves forward during gameplay");

    input.setUiMode(true);
    canvas.dispatchEvent(key("KeyW"));
    canvas.dispatchEvent(key("KeyE"));
    const menuFrame = input.readFrame();
    assert.equal(menuFrame.moveZ, 0, "movement cannot leak through an open menu");
    assert.equal(menuFrame.interactPressed, false, "gameplay shortcuts are ignored in UI mode");
    assert.equal(menuFrame.mouseDeltaX, 0);
    assert.equal(menuFrame.cameraDeltaX, 0);

    input.setUiMode(false);
    uiButton.focus();
    uiButton.dispatchEvent(key("KeyW"));
    assert.equal(input.readFrame().moveZ, 0, "typing or navigating a focused control does not move the player");

    canvas.dispatchEvent(pointer("pointerdown", 0) as unknown as PointerEvent);
    assert.equal(input.readFrame().lightPressed, true, "a normal primary click attacks");
    canvas.dispatchEvent(pointer("pointerdown", 0) as unknown as PointerEvent);
    input.suppressPrimaryClick();
    assert.equal(input.readFrame().lightPressed, false, "the first cursor-capture click does not also attack");

    canvas.dispatchEvent(pointer("pointerdown", 2) as unknown as PointerEvent);
    const movement = new browser.MouseEvent("mousemove", { bubbles: true });
    Object.defineProperty(movement, "movementX", { value: 10 });
    Object.defineProperty(movement, "movementY", { value: -4 });
    browser.dispatchEvent(movement);
    const lookFrame = input.readFrame();
    assert.equal(lookFrame.guard, true, "right mouse guards");
    assert.equal(lookFrame.mouseDeltaX, 8.5, "drag-to-look yields mouse-only camera input");
    assert.equal(lookFrame.mouseDeltaY, -3.4);
    assert.equal(lookFrame.cameraDeltaX, 0, "gamepad camera input remains in its own channel");
  } finally {
    input.dispose();
    browser.happyDOM.abort();
    Object.assign(globalThis, {
      window: original.window,
      document: original.document,
      HTMLElement: original.HTMLElement,
      localStorage: original.localStorage,
    });
    if (original.navigator) Object.defineProperty(globalThis, "navigator", original.navigator);
    else Reflect.deleteProperty(globalThis, "navigator");
  }
});
