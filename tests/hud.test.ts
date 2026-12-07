import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Window } from "happy-dom";
import { HUD } from "../src/game/ui/HUD";
import { DEFAULT_INPUT_BINDINGS } from "../src/game/core/InputManager";
import { unlockSkill } from "../src/game/progression/LanternSkillPaths";
import { PlayerStats } from "../src/game/progression/PlayerStats";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

test("HUD navigation, loading-only cursors, New Journey activation, skills, settings, and items are wired", async () => {
  const browser = new Window({ url: "http://lantern-vale.test" });
  browser.document.write(html);
  browser.document.head.insertAdjacentHTML("beforeend", `<style>${css}</style>`);
  const original = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    HTMLInputElement: globalThis.HTMLInputElement,
    HTMLSelectElement: globalThis.HTMLSelectElement,
    getComputedStyle: globalThis.getComputedStyle,
    localStorage: globalThis.localStorage,
  };
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    HTMLInputElement: browser.HTMLInputElement,
    HTMLSelectElement: browser.HTMLSelectElement,
    getComputedStyle: browser.getComputedStyle.bind(browser),
    localStorage: browser.localStorage,
  });
  const select = <T>(selector: string): T | null => browser.document.querySelector(selector) as unknown as T | null;
  const cursor = (element: HTMLElement): string => browser.getComputedStyle(element as never).cursor;
  let hud: HUD | null = null;
  try {
    const root = select<HTMLElement>("#game-root");
    assert.ok(root);
    hud = new HUD(root);
    hud.setReady(false);
    hud.showPause();
    const pauseTab = new browser.KeyboardEvent("keydown", { key: "Tab", code: "Tab", shiftKey: true, bubbles: true, cancelable: true });
    select<HTMLButtonElement>("#resume-button")?.dispatchEvent(pauseTab as never);
    assert.equal(pauseTab.defaultPrevented, true, "pause menus trap keyboard focus");
    assert.equal(browser.document.activeElement?.id, "settings-from-pause");
    hud.hidePause();
    assert.equal(select<HTMLButtonElement>("#load-journey-button")?.disabled, true);
    const newJourneyButton = select<HTMLButtonElement>("#new-journey-button");
    assert.ok(newJourneyButton);
    assert.equal(newJourneyButton.disabled, false);
    assert.equal(select<HTMLElement>("#loading-block")?.hidden, true);
    assert.equal(root.classList.contains("is-loading"), false);
    for (const id of ["start-button", "new-journey-button", "title-settings-button", "quit-button"]) {
      const button = select<HTMLButtonElement>(`#${id}`);
      assert.ok(button);
      assert.equal(cursor(button), "pointer", `${id} is interactive when ready`);
    }
    assert.equal(cursor(select<HTMLButtonElement>("#load-journey-button")!), "default");
    assert.equal(browser.getComputedStyle(select<HTMLElement>("#ui-layer") as never).pointerEvents, "none");
    assert.equal(browser.getComputedStyle(select<HTMLElement>("#boot-screen") as never).pointerEvents, "auto", "menu screens remain clickable above the canvas");
    assert.equal(browser.getComputedStyle(select<HTMLButtonElement>("#map-button") as never).pointerEvents, "auto", "HUD controls remain clickable while the overlay layer passes world clicks through");
    let newJourneyRequests = 0;
    hud.onNewJourney = () => {
      newJourneyRequests += 1;
      hud?.setLoadingActive(true);
    };
    for (const eventName of ["mouseenter", "mouseover", "pointerenter", "pointerover"]) {
      newJourneyButton.dispatchEvent(new browser.Event(eventName, { bubbles: true }) as never);
    }
    assert.equal(newJourneyRequests, 0);
    assert.equal(root.classList.contains("is-loading"), false);
    assert.equal(select<HTMLElement>("#loading-block")?.hidden, true);
    assert.equal(cursor(newJourneyButton), "pointer");

    hud.navigateMainMenu(false, true, false);
    assert.equal(browser.document.activeElement?.id, "start-button");
    hud.navigateMainMenu(false, true, false);
    assert.equal(browser.document.activeElement?.id, "new-journey-button");
    hud.navigateMainMenu(false, false, true);
    assert.equal(newJourneyRequests, 1);
    assert.equal(root.classList.contains("is-loading"), true);
    assert.equal(select<HTMLElement>("#loading-block")?.hidden, false);
    assert.equal(cursor(newJourneyButton), "wait");
    assert.equal(select<HTMLElement>("#confirm-dialog")?.hidden, true);

    hud.setReady(true);
    assert.equal(root.classList.contains("is-loading"), false);
    assert.equal(select<HTMLElement>("#loading-block")?.hidden, true);
    const loadJourneyButton = select<HTMLButtonElement>("#load-journey-button");
    assert.ok(loadJourneyButton);
    assert.equal(loadJourneyButton.disabled, false);
    assert.equal(cursor(loadJourneyButton), "pointer");

    let startRequests = 0;
    hud.onStart = () => { startRequests += 1; hud?.setLoadingActive(true); };
    select<HTMLButtonElement>("#start-button")?.click();
    assert.equal(startRequests, 1);
    assert.equal(root.classList.contains("is-loading"), true);
    hud.setReady(true);
    loadJourneyButton.click();
    assert.equal(startRequests, 2);
    assert.equal(root.classList.contains("is-loading"), true);
    hud.setReady(true);

    let quitRequests = 0;
    hud.onQuit = () => { quitRequests += 1; };
    select<HTMLButtonElement>("#quit-button")?.click();
    assert.equal(quitRequests, 1);
    assert.equal(root.classList.contains("is-loading"), false);
    select<HTMLButtonElement>("#title-settings-button")?.click();
    assert.equal(select<HTMLElement>("#inventory-screen")?.hidden, false);
    select<HTMLButtonElement>("#menu-close")?.click();
    assert.equal(select<HTMLElement>("#inventory-screen")?.hidden, true);

    newJourneyButton.click();
    assert.equal(select<HTMLElement>("#confirm-dialog")?.hidden, false);
    assert.equal(newJourneyRequests, 1);
    assert.equal(root.classList.contains("is-loading"), false);
    hud.navigateMainMenu(false, true, false);
    assert.equal(browser.document.activeElement?.id, "confirm-accept");
    hud.navigateMainMenu(false, false, true);
    assert.equal(newJourneyRequests, 2);
    assert.equal(root.classList.contains("is-loading"), true);
    assert.equal(select<HTMLElement>("#confirm-dialog")?.hidden, true);
    hud.setReady(true);

    hud.navigateMainMenu(false, true, false);
    assert.equal(browser.document.activeElement?.id, "start-button");
    hud.navigateMainMenu(false, true, false);
    assert.equal(browser.document.activeElement?.id, "load-journey-button");

    const stats = new PlayerStats();
    stats.addLanternSkillPoints(3);
    hud.updateStats(stats);
    hud.onUnlockSkill = (skillId) => {
      assert.equal(unlockSkill(stats, skillId), true);
      hud?.updateStats(stats);
    };
    hud.onEquipAbility = (skillId) => {
      assert.equal(stats.equipAbility(skillId), true);
      hud?.updateStats(stats);
    };
    hud.openNotes("skills");
    select<HTMLButtonElement>('[data-skill-id="ember-edge"]')?.click();
    select<HTMLButtonElement>("#skill-unlock-button")?.click();
    assert.equal(select<HTMLElement>("#confirm-dialog")?.hidden, false, "spending Lantern Skill Points asks for confirmation");
    assert.equal(stats.hasSkill("ember-edge"), false, "the skill stays locked until the confirmation is accepted");
    select<HTMLButtonElement>("#confirm-accept")?.click();
    assert.equal(stats.hasSkill("ember-edge"), true);
    select<HTMLButtonElement>('[data-skill-id="cinder-lance"]')?.click();
    select<HTMLButtonElement>("#skill-unlock-button")?.click();
    select<HTMLButtonElement>("#confirm-accept")?.click();
    assert.equal(stats.hasSkill("cinder-lance"), true);
    select<HTMLButtonElement>("#skill-equip-button")?.click();
    assert.equal(stats.equippedAbilityId, "cinder-lance");
    assert.equal(browser.document.activeElement?.dataset.skillId, "cinder-lance", "selection and attunement preserve keyboard focus");

    hud.openNotes("equipment");
    select<HTMLButtonElement>('[data-equipment-slot="mainHand"]')?.click();
    assert.equal(select<HTMLElement>("#confirm-dialog")?.hidden, false, "unequipping a weapon explains its gameplay consequences");
    assert.match(select<HTMLElement>("#confirm-message")?.textContent ?? "", /Melee attacks.*Cinder Lance/);
    select<HTMLButtonElement>("#confirm-cancel")?.click();
    assert.equal(stats.mainHandEquipped, true, "cancel keeps the weapon equipped");
    select<HTMLButtonElement>('[data-equipment-slot="mainHand"]')?.click();
    select<HTMLButtonElement>("#confirm-accept")?.click();
    assert.equal(stats.mainHandEquipped, false);
    assert.equal(select<HTMLButtonElement>('[data-equipment-slot="mainHand"]')?.getAttribute("aria-pressed"), "false");
    assert.equal(select<HTMLButtonElement>("#ability-use-button")?.disabled, true, "Cinder Lance reflects its main-hand requirement in the HUD");
    assert.match(select<HTMLButtonElement>("#ability-use-button")?.title ?? "", /requires the Gloam Oathblade/);
    select<HTMLButtonElement>('[data-equipment-slot="mainHand"]')?.click();
    assert.equal(stats.mainHandEquipped, true, "an empty equipment slot can be restored with one click");
    assert.equal(select<HTMLButtonElement>("#ability-use-button")?.disabled, false);

    hud.openNotes("inventory");
    stats.health = 60;
    hud.updateStats(stats);
    select<HTMLButtonElement>('[data-item-id="gloam-draught"]')?.click();
    assert.match(select<HTMLElement>("#inventory-item-detail")?.textContent ?? "", /Gloam Draught/);
    select<HTMLButtonElement>("[data-use-flask]")?.click();
    assert.equal(select<HTMLElement>("#confirm-dialog")?.hidden, false, "consuming a finite draught requires confirmation");
    const shiftTab = new browser.KeyboardEvent("keydown", { key: "Tab", code: "Tab", shiftKey: true, bubbles: true, cancelable: true });
    select<HTMLButtonElement>("#confirm-cancel")?.dispatchEvent(shiftTab as never);
    assert.equal(browser.document.activeElement?.id, "confirm-accept", "confirmation focus wraps inside the modal");
    const escape = new browser.KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true });
    select<HTMLButtonElement>("#confirm-accept")?.dispatchEvent(escape as never);
    assert.equal(select<HTMLElement>("#confirm-dialog")?.hidden, true);
    assert.equal(stats.flasks, 3, "cancelling a consumption prompt does not use the item");
    const useButton = select<HTMLButtonElement>("#inventory-item-detail [data-use-flask]");
    assert.ok(useButton);
    useButton.focus();
    const ledgerTab = new browser.KeyboardEvent("keydown", { key: "Tab", code: "Tab", bubbles: true, cancelable: true });
    useButton.dispatchEvent(ledgerTab as never);
    assert.equal(ledgerTab.defaultPrevented, true, "the ledger keeps keyboard focus inside its modal");
    assert.equal(browser.document.activeElement?.id, "menu-close", "Tab wraps from the last ledger control to its close button");

    const draughtItem = select<HTMLButtonElement>('[data-item-id="gloam-draught"]');
    assert.ok(draughtItem);
    draughtItem.focus();
    await new Promise<void>((resolve) => browser.setTimeout(resolve, 420));
    assert.equal(select<HTMLElement>("#hover-tooltip")?.hidden, false, "keyboard focus reveals the item tooltip");
    assert.match(select<HTMLElement>("#hover-tooltip")?.textContent ?? "", /Gloam Draught/);
    const contextEvent = new browser.MouseEvent("contextmenu", { button: 2, bubbles: true, cancelable: true, clientX: 40, clientY: 50 });
    draughtItem.dispatchEvent(contextEvent as never);
    assert.equal(contextEvent.defaultPrevented, true, "right-click opens the in-game action menu instead of the browser menu");
    assert.equal(select<HTMLElement>("#inventory-context-menu")?.hidden, false);
    assert.match(select<HTMLElement>("#inventory-context-menu")?.textContent ?? "", /Inspect item.*Unequip.*Drink Gloam Draught/s);
    const escapeContext = new browser.KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true });
    select<HTMLButtonElement>("#inventory-context-menu button")?.dispatchEvent(escapeContext as never);
    assert.equal(select<HTMLElement>("#inventory-context-menu")?.hidden, true, "Escape closes the context menu");
    assert.equal(browser.document.activeElement?.dataset.itemId, "gloam-draught", "closing the context menu restores focus");

    hud.setBestiaryProgress(["vale-wolf"], [], []);
    hud.openNotes("bestiary");
    assert.match(select<HTMLElement>("#bestiary-list")?.textContent ?? "", /Unrecorded presence/);
    assert.doesNotMatch(select<HTMLElement>("#bestiary-list")?.textContent ?? "", /Minokawa/);
    select<HTMLButtonElement>('[data-creature-id="vale-wolf"]')?.click();
    const veiledKnowledge = select<HTMLElement>("#bestiary-detail")?.textContent ?? "";
    assert.match(veiledKnowledge, /WEAKNESS · UNPROVEN/);
    assert.doesNotMatch(veiledKnowledge, /A heavy blow or a timed parry/);
    hud.setBestiaryProgress(["vale-wolf"], ["vale-wolf"], ["vale-wolf"]);
    const revealedKnowledge = select<HTMLElement>("#bestiary-detail")?.textContent ?? "";
    assert.match(revealedKnowledge, /A heavy blow or a timed parry/);
    assert.match(revealedKnowledge, /The lantern catches a second shadow/);

    hud.openSettingsFromTitle();
    const renderScale = select<HTMLInputElement>('[data-setting="renderScale"]');
    assert.ok(renderScale);
    renderScale.value = "1.25";
    renderScale.dispatchEvent(new browser.Event("input", { bubbles: true }) as never);
    assert.equal(hud.settings.renderScale, 1.25);
    const contrast = select<HTMLInputElement>('[data-setting="highContrast"]');
    assert.ok(contrast);
    contrast.checked = true;
    contrast.dispatchEvent(new browser.Event("change", { bubbles: true }) as never);
    assert.equal(hud.settings.highContrast, true);
    assert.equal(root.classList.contains("is-high-contrast"), true);
    const displayMode = select<HTMLSelectElement>('[data-setting="displayMode"]');
    assert.ok(displayMode);
    Object.defineProperty(browser.document, "fullscreenElement", { configurable: true, get: () => root });
    hud.syncBrowserDisplayMode();
    assert.equal(hud.settings.displayMode, "borderless", "browser fullscreen state synchronizes into saved settings");
    assert.equal(displayMode.value, "borderless");
    Object.defineProperty(browser.document, "fullscreenElement", { configurable: true, get: () => null });
    hud.syncBrowserDisplayMode();
    assert.equal(hud.settings.displayMode, "windowed");
    const uiScale = select<HTMLInputElement>('[data-setting="uiScale"]');
    assert.ok(uiScale);
    uiScale.value = "1.2";
    uiScale.dispatchEvent(new browser.Event("input", { bubbles: true }) as never);
    assert.equal(hud.settings.uiScale, 1.2);
    assert.equal(root.style.getPropertyValue("--ui-scale"), "1.2");
    assert.equal(select<HTMLSelectElement>("#setting-resolution")?.disabled, true, "browser resolution controls stay disabled without a desktop host");
    select<HTMLButtonElement>("#menu-close")?.click();
    assert.equal(select<HTMLElement>("#inventory-screen")?.hidden, true);

    hud.setBindings({ ...DEFAULT_INPUT_BINDINGS, ability: "KeyB", notes: "KeyN", quickHeal: "KeyU" });
    assert.equal(select<HTMLElement>('#ability-use-button [data-binding="ability"]')?.textContent, "B");
    assert.match(select<HTMLButtonElement>("#ability-use-button")?.dataset.tooltip ?? "", /Keyboard: B/);
    assert.match(select<HTMLButtonElement>("#map-button")?.title ?? "", /N/);
    assert.match(select<HTMLButtonElement>("#quick-heal")?.title ?? "", /U/);
    let quickItemUses = 0;
    hud.onUseFlask = () => { quickItemUses += 1; };
    root.classList.add("is-gameplay");
    select<HTMLButtonElement>("#quick-heal")?.click();
    assert.equal(quickItemUses, 1);
    assert.equal(browser.document.activeElement?.id, "game-canvas", "using a HUD quick item returns keyboard focus to gameplay");
    root.classList.remove("is-gameplay");

    hud.openNotes("map");
    const map = select<HTMLElement>("#world-map");
    assert.ok(map);
    const wheel = new browser.WheelEvent("wheel", { deltaY: -100, bubbles: true, cancelable: true });
    map.dispatchEvent(wheel as never);
    assert.equal(wheel.defaultPrevented, true, "scrolling the map zooms the region view");
    assert.equal(map.querySelector<HTMLElement>(".map-contents")?.style.transform, "scale(1.12)");
    assert.match(map.getAttribute("aria-label") ?? "", /112 percent/);
    const zoomIn = map.querySelector<HTMLButtonElement>('[data-map-zoom="in"]');
    const zoomReset = map.querySelector<HTMLButtonElement>('[data-map-zoom="reset"]');
    assert.ok(zoomIn && zoomReset, "zoom controls are available to mouse and keyboard users");
    zoomIn.focus();
    zoomIn.click();
    assert.equal(map.querySelector<HTMLElement>(".map-contents")?.style.transform, "scale(1.24)");
    assert.equal(zoomReset.textContent, "124%");
    zoomReset.click();
    assert.equal(map.querySelector<HTMLElement>(".map-contents")?.style.transform, "scale(1)");
    const marker = map.querySelector<HTMLButtonElement>('[data-map-location="wicker-crossing"]');
    assert.ok(marker);
    marker.click();
    assert.equal(browser.document.activeElement?.getAttribute("data-map-location"), "wicker-crossing", "map selection preserves focus after rerender");
    hud.closeNotes();

    const body = browser.document.body;
    body.tabIndex = -1;
    body.focus();
    body.dispatchEvent(new browser.KeyboardEvent("keydown", { key: "ArrowDown", code: "ArrowDown", bubbles: true, cancelable: true }) as never);
    assert.equal(browser.document.activeElement?.id, "start-button", "document-level keyboard navigation works when focus begins on the page");
    body.focus();
    let enterStartRequests = 0;
    hud.onStart = () => { enterStartRequests += 1; };
    const enter = new browser.KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true });
    body.dispatchEvent(enter as never);
    assert.equal(enter.defaultPrevented, true);
    assert.equal(enterStartRequests, 1, "Enter starts from the title screen even before a control has focus");

    hud.setLoadingActive(true);
    hud.showFatal("Initialization failed");
    assert.equal(root.classList.contains("is-loading"), false);
    assert.equal(select<HTMLElement>("#loading-block")?.hidden, true);
    assert.equal(newJourneyButton.disabled, true);
    assert.equal(cursor(newJourneyButton), "default");
  } finally {
    hud?.dispose();
    browser.happyDOM.abort();
    Object.assign(globalThis, original);
  }
});
