import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Window } from "happy-dom";
import { HUD } from "../src/game/ui/HUD";
import { unlockSkill } from "../src/game/progression/LanternSkillPaths";
import { PlayerStats } from "../src/game/progression/PlayerStats";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

test("HUD navigation, loading-only cursors, New Journey activation, skills, settings, and items are wired", () => {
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
    assert.equal(stats.hasSkill("ember-edge"), true);
    select<HTMLButtonElement>('[data-skill-id="cinder-lance"]')?.click();
    select<HTMLButtonElement>("#skill-unlock-button")?.click();
    assert.equal(stats.hasSkill("cinder-lance"), true);
    select<HTMLButtonElement>("#skill-equip-button")?.click();
    assert.equal(stats.equippedAbilityId, "cinder-lance");

    hud.openNotes("inventory");
    select<HTMLButtonElement>('[data-item-id="gloam-draught"]')?.click();
    assert.match(select<HTMLElement>("#inventory-item-detail")?.textContent ?? "", /Gloam Draught/);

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
    select<HTMLButtonElement>("#menu-close")?.click();
    assert.equal(select<HTMLElement>("#inventory-screen")?.hidden, true);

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
