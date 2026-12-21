import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-700.css";
import "@fontsource/inter/latin-800.css";
import "@fontsource/b612-mono/latin-400.css";
import "@fontsource/b612-mono/latin-700.css";
import "./style.css";
import { app, enterWorld, initInput, resize, setTool, startDemo, startGame, startLoop } from "./app";
import { demoWorld, runBot, starter } from "./sim/bot";
import { acceptContract, makeOffer, step } from "./sim/sim";
import { place } from "./sim/build";
import { audio } from "./audio";
import { detectLang, setLang } from "./i18n";
import { saveWorld, loadStore, store } from "./store";
import { initMenu, openCreation, refreshMenu, showMenu } from "./ui/menu";
import { initUI } from "./ui/ui";
import { render } from "./render/renderer";
import { newCam } from "./render/camera";
import { toki } from "./toki";

loadStore();
setLang(store.settings.lang || detectLang());
audio.settings(store.settings);

const canvas = document.getElementById("game") as HTMLCanvasElement;
app.canvas = canvas;
app.ctx = canvas.getContext("2d", { alpha: false })!;
resize();
initUI(document.getElementById("ui")!);
initMenu(document.getElementById("menu")!);
initInput(canvas);
window.addEventListener("resize", resize);
new ResizeObserver(resize).observe(canvas);

const leave = () => { if (app.w) saveWorld(app.w); };
document.addEventListener("visibilitychange", () => { audio.hidden(document.hidden); if (document.hidden) leave(); });
window.addEventListener("pagehide", leave);
window.addEventListener("pointerdown", () => audio.unlock(), { capture: true });
window.addEventListener("keydown", () => audio.unlock(), { capture: true });

if (new URLSearchParams(location.search).get("record") === "1") {
  // ?record=1: the game plays itself for a promo video (record.ts). Everyone else gets the game.
  void import("./record").then((r) => r.record(new URLSearchParams(location.search), startLoop));
} else {
  showMenu();
  startLoop();
  // shared airports: show the menu's button once Toki says sharing works, open one when Toki asks
  toki.onShare(() => refreshMenu());
  toki.onCreation((id) => openCreation(id));
  // the airport behind the menu takes a moment to build: draw the menu first
  setTimeout(() => { startDemo(); }, 30);
}

// for tests and pictures
(window as unknown as { hub: unknown }).hub = { app, store, starter, accept: acceptContract, startGame, enterWorld, setTool, demoWorld, runBot, step, place, makeOffer, showMenu, render, newCam, hideMenu: () => { const m = document.getElementById("menu")!; m.hidden = true; m.innerHTML = ""; } };
