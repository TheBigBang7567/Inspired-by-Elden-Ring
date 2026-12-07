import "./styles.css";
import { LanternValeGame } from "./game/Game";
import { HUD } from "./game/ui/HUD";

const gameRoot = document.getElementById("game-root") ?? document.body;
const hud = new HUD(gameRoot);
const canvas = gameRoot.querySelector<HTMLCanvasElement>("#game-canvas");

if (!canvas) {
  hud.showFatal("The game canvas is missing from index.html.");
} else {
  void LanternValeGame.create(canvas, hud)
    .then((game) => {
      window.addEventListener("beforeunload", () => game.dispose(), { once: true });
    })
    .catch((error: unknown) => {
      console.error("Lantern Vale could not be initialized.", error);
      const detail = error instanceof Error ? error.message : String(error);
      hud.showFatal(`The 3D scene could not be initialized. ${detail}`);
    });
}
