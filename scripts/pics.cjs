// Makes the pictures for the Toki page from the real game: node scripts/pics.cjs [cover|1|2|3|4 ...]
// Needs the built game on http://localhost:4173 (npm run build && npx vite preview --port 4173), or URL=... .
const { chromium } = require("playwright");
const LOGO = `<div style="display:flex;align-items:center;gap:20px;background:#ffc233;color:#14181f;border-radius:26px;padding:18px 34px 18px 20px;box-shadow:0 10px 0 #b98509,0 24px 60px rgba(0,0,0,.55)"><div style="width:112px;height:112px;border-radius:22px;background:#14181f;display:grid;place-items:center"><svg viewBox="0 0 24 24" width="76" height="76" fill="#ffc233"><path d="M21.5 2.5c-1.2-1.2-3.2-.9-4.6.5l-3.3 3.3L4.2 3.8 2.6 5.4l7.6 4.3-3.5 3.6-2.6-.4-1.4 1.4 3.6 1.9 1.9 3.6 1.4-1.4-.4-2.6 3.6-3.5 4.3 7.6 1.6-1.6-2.5-9.4 3.3-3.3c1.4-1.4 1.7-3.4.5-4.6z"/></svg></div><div style="font-weight:800;font-size:136px;line-height:1;letter-spacing:2px">HUB</div></div><div style="background:rgba(15,19,26,.82);color:#fff;font-weight:700;font-size:30px;padding:10px 20px;border-radius:14px">Build an airport that works</div>`;
// world: the menu's demo airport [seed, hour, warm-up, load]; bot: an airport the scripted player built [airport, days, hour]
const PICS = {
  cover: { w: 1200, h: 900, bot: ["city", 10, 20.1], hour: -1, cam: [84, 72, 16.5], inside: "off", ui: false, logo: true },
  1: { w: 1920, h: 1080, world: [3, 13, 150, 3], hour: -1, cam: [98, 75, 20], inside: "off", ui: true },
  2: { w: 1920, h: 1080, bot: ["city", 10, 12.5], hour: -1, cam: [92, 76, 15], inside: "off", ui: true, panel: "goals" },
  3: { w: 1920, h: 1080, bot: ["valley", 8, 14], hour: -1, cam: [90, 74, 14.5], inside: "off", ui: true },
  4: { w: 1920, h: 1080, world: [3, 10.4, 150, 3], hour: -1, customs: true, inside: "on", ui: true },
  5: { w: 1920, h: 1080, world: [3, 18.2, 150, 2.5], hour: -1, cam: [96, 74, 13], inside: "off", ui: true, menu: "airports" },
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
      let w;
      if (p.bot) {
        hub.runBot("normal", p.bot[1], 5, false, (x) => { w = x; }, "career", p.bot[0]);
        while (Math.abs(w.time / 20 - p.bot[2]) > 0.05) hub.step(w, 1 / 30);
        w.outbox = []; w.tut = 99;
      } else w = hub.demoWorld(...p.world);
      if (p.customs) {
        // a passport control hall on the terminal, and two airlines from overseas
        let hall = null;
        for (let y = 76; y < 100 && !hall; y++) for (let x = 64; x < 130 && !hall; x++) {
          let touch = false;
          for (let k = 0; k < 4; k++) if (w.surf[(y - 1) * 176 + x + k] === 5 || w.surf[(y + 3) * 176 + x + k] === 5) touch = true;
          if (touch) { hall = hub.place(w, "customs", x, y, 0); if (hall) hall.level = 3; }
        }
        w.rep = 90;
        for (let i = 0, n = 0; i < 400 && n < 3; i++) { const c = hub.makeOffer(w); if (c && c.intl && !c.cargo && hub.accept(w, c.id)) n++; else if (c) w.contracts = w.contracts.filter((x) => x !== c); }
        // until a crowd stands at the passport desks
        for (let i = 0; i < 30 * 400 && w.pax.filter((x) => x.stage === "qCustoms").length < 8; i++) hub.step(w, 1 / 30);
        p.cam = [hall.x + 2, hall.y + 0.5, 56];
      }
      w.notices = [];
      if (p.menu) {
        // the menu over the airport, as a player some way into the game sees it
        Object.assign(hub.store, { bestTier: 6, medals: { island: 3, valley: 2, city: 1 }, apBest: { island: 21400, valley: 9800, city: 4100 }, airports: { island: null } });
        hub.app.demo = w;
      } else { hub.enterWorld(w); hub.hideMenu(); hub.app.w.notices = []; }
      hub.app.hour = p.hour;
      const c = hub.app.cam; if (p.cam) { c.x = p.cam[0]; c.y = p.cam[1]; c.z = c.tz = p.cam[2]; }
      if (!p.ui) document.getElementById("ui").style.display = "none";
      if (p.logo) { const d = document.createElement("div"); d.style.cssText = "position:fixed;left:44px;bottom:44px;display:flex;flex-direction:column;gap:14px;align-items:flex-start;font-family:Inter,sans-serif;z-index:99"; d.innerHTML = LOGO; document.body.appendChild(d); }
    }, [p, LOGO]);
    await page.waitForTimeout(600);
    if (p.panel) await page.locator(`#nav [data-a="panel"][data-v="${p.panel}"]`).click();
    if (p.menu) await page.evaluate((m) => { hub.showMenu(); document.querySelector(`[data-a="go"][data-v="${m}"]`).click(); }, p.menu);
    await page.waitForTimeout(2600);
    const file = `public/toki/${name === "cover" ? "cover" : "shot-" + name}.jpg`;
    await page.screenshot({ path: file, type: "jpeg", quality: 88 });
    console.log(file);
    await page.close();
  }
  await browser.close();
})();
