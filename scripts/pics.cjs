// Makes the pictures for the Toki page from the real game: node scripts/pics.cjs [cover|1|2|3|4 ...]
// Needs the built game on http://localhost:4173 (npm run build && npx vite preview --port 4173).
const { chromium } = require("playwright");
const LOGO = `<div style="display:flex;align-items:center;gap:20px;background:#ffc233;color:#14181f;border-radius:26px;padding:18px 34px 18px 20px;box-shadow:0 10px 0 #b98509,0 24px 60px rgba(0,0,0,.55)"><div style="width:112px;height:112px;border-radius:22px;background:#14181f;display:grid;place-items:center"><svg viewBox="0 0 24 24" width="76" height="76" fill="#ffc233"><path d="M21.5 2.5c-1.2-1.2-3.2-.9-4.6.5l-3.3 3.3L4.2 3.8 2.6 5.4l7.6 4.3-3.5 3.6-2.6-.4-1.4 1.4 3.6 1.9 1.9 3.6 1.4-1.4-.4-2.6 3.6-3.5 4.3 7.6 1.6-1.6-2.5-9.4 3.3-3.3c1.4-1.4 1.7-3.4.5-4.6z"/></svg></div><div style="font-weight:800;font-size:136px;line-height:1;letter-spacing:2px">HUB</div></div><div style="background:rgba(15,19,26,.82);color:#fff;font-weight:700;font-size:30px;padding:10px 20px;border-radius:14px">Build an airport that works</div>`;
const PICS = {
  cover: { w: 1200, h: 900, world: [3, 19.6, 150, 3], hour: -1, cam: [96, 74, 15.5], inside: "off", ui: false, logo: true },
  1: { w: 1920, h: 1080, world: [3, 13, 150, 3], hour: -1, cam: [98, 75, 20], inside: "off", ui: true },
  2: { w: 1920, h: 1080, world: [3, 22.2, 160, 3], hour: -1, cam: [100, 74, 18], inside: "off", ui: true },
  3: { w: 1920, h: 1080, world: [3, 10.4, 150, 3], hour: -1, cam: [86, 78.5, 44], inside: "on", ui: true },
  4: { w: 1920, h: 1080, world: [3, 17.4, 150, 2.5], hour: -1, cam: [104, 75, 17], inside: "off", ui: true, panel: "flights" },
};
(async () => {
  const want = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(PICS);
  const browser = await chromium.launch();
  for (const name of want) {
    const p = PICS[name];
    const page = await browser.newPage({ viewport: { width: p.w, height: p.h }, deviceScaleFactor: 1 });
    page.on("pageerror", (e) => console.log("error", String(e)));
    await page.goto(process.env.URL || "http://localhost:4173/");
    await page.waitForTimeout(900);
    await page.evaluate(([p, LOGO]) => {
      hub.store.settings.inside = p.inside; hub.store.settings.quality = 2; hub.store.settings.lang = "en";
      hub.enterWorld(hub.demoWorld(...p.world)); hub.hideMenu(); hub.app.w.notices = [];
      hub.app.hour = p.hour;
      const c = hub.app.cam; c.x = p.cam[0]; c.y = p.cam[1]; c.z = c.tz = p.cam[2];
      if (!p.ui) document.getElementById("ui").style.display = "none";
      if (p.logo) { const d = document.createElement("div"); d.style.cssText = "position:fixed;left:44px;bottom:44px;display:flex;flex-direction:column;gap:14px;align-items:flex-start;font-family:Inter,sans-serif;z-index:99"; d.innerHTML = LOGO; document.body.appendChild(d); }
    }, [p, LOGO]);
    await page.waitForTimeout(600);
    if (p.panel) await page.locator(`#nav [data-a="panel"][data-v="${p.panel}"]`).click();
    await page.waitForTimeout(2600);
    const file = `public/toki/${name === "cover" ? "cover" : "shot-" + name}.jpg`;
    await page.screenshot({ path: file, type: "jpeg", quality: 88 });
    console.log(file);
    await page.close();
  }
  await browser.close();
})();
