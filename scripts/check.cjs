// Checks modes and panels in a real browser: node scripts/check.cjs  (needs the preview on :4173)
const { chromium } = require("playwright");
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("http://localhost:4173/");
  await page.waitForTimeout(900);
  const shot = (n) => page.screenshot({ path: `shots/check-${n}.png` });
  const out = {};
  // 1. career: build with the bot's first steps, run a while, save, reload, continue
  await page.evaluate(() => { hub.startGame("career", "normal"); hub.hideMenu(); const w = hub.app.w; w.tut = 99; hub.starter(w); });
  await page.evaluate(() => { const w = hub.app.w; for (let i = 0; i < 30 * 200; i++) hub.step(w, 1 / 30); for (const c of w.contracts) if (!c.active) hub.accept(w, c.id); for (let i = 0; i < 30 * 520; i++) hub.step(w, 1 / 30); });
  out.before = await page.evaluate(() => { const w = hub.app.w; return { day: w.day, money: Math.round(w.money), b: w.b.size, contracts: w.contracts.filter((c) => c.active).length, tier: w.tier, landed: w.flags.landed }; });
  await page.locator('[data-a="panel"][data-v="settings"]').first().click(); await page.waitForTimeout(200); await shot("settings");
  await page.locator('[data-a="exit"]').click(); await page.waitForTimeout(500); await shot("menu-continue");
  await page.reload(); await page.waitForTimeout(900);
  await page.locator('[data-a="continue"]').click(); await page.waitForTimeout(600);
  out.after = await page.evaluate(() => { const w = hub.app.w; return { day: w.day, money: Math.round(w.money), b: w.b.size, contracts: w.contracts.filter((c) => c.active).length, tier: w.tier, landed: w.flags.landed, flights: w.flights.length }; });
  await page.waitForTimeout(3000);
  out.afterRun = await page.evaluate(() => ({ planes: hub.app.w.planes.length, time: Math.round(hub.app.w.time) }));
  // overlays, cards, bulldozer, land
  for (const p of ["goals", "money", "airlines", "flights", "view"]) { await page.locator(`#nav [data-a="panel"][data-v="${p}"]`).click(); await page.waitForTimeout(250); await shot("panel-" + p); }
  for (const o of ["queue", "paths", "mood"]) { await page.locator(`[data-a="overlay"][data-v="${o}"]`).click(); await page.waitForTimeout(400); }
  await shot("overlay-mood");
  await page.locator('[data-a="overlay"][data-v=""]').click();
  await page.locator('[data-a="close"]').click();
  await page.evaluate(() => { const c = hub.app.cam; c.x = 74; c.y = 72; c.z = c.tz = 26; });
  await page.waitForTimeout(300);
  const at = (tx, ty) => page.evaluate(([tx, ty]) => { const c = hub.app.cam; return [(tx + 0.5 - c.x) * c.z + c.vw / 2, (ty + 0.5 - c.y) * c.z + c.vh / 2]; }, [tx, ty]);
  let [x, y] = await at(69, 73); await page.mouse.click(x, y); await page.waitForTimeout(300); await shot("card-stand");
  [x, y] = await at(81, 74); await page.mouse.click(x, y); await page.waitForTimeout(300); await shot("card-fuel");
  out.sel = await page.evaluate(() => hub.app.sel);
  await page.keyboard.press("Escape");
  await page.keyboard.press("b"); await page.waitForTimeout(200);
  [x, y] = await at(81, 71); await page.mouse.click(x, y); await page.waitForTimeout(200);
  out.afterDoze = await page.evaluate(() => hub.app.w.surf[71 * 176 + 81]);
  await page.keyboard.press("Control+z"); await page.waitForTimeout(200);
  out.afterUndo = await page.evaluate(() => hub.app.w.surf[71 * 176 + 81]);
  await page.keyboard.press("Escape");
  // German
  await page.locator('[data-a="panel"][data-v="settings"]').first().click(); await page.locator('[data-a="lang"][data-v="de"]').click(); await page.waitForTimeout(300); await shot("de-settings");
  await page.locator('#nav [data-a="panel"][data-v="build"]').click(); await page.waitForTimeout(300); await shot("de-build");
  await page.locator('#nav [data-a="panel"][data-v="goals"]').click(); await page.waitForTimeout(300); await shot("de-goals");
  await page.locator('[data-a="close"]').click();
  // 2. sandbox
  await page.evaluate(() => { hub.startGame("sandbox", "relaxed", { events: true }); hub.hideMenu(); });
  await page.waitForTimeout(500);
  out.sandbox = await page.evaluate(() => ({ mode: hub.app.w.mode, money: hub.app.w.money, tier: hub.app.w.tier }));
  await page.locator('#nav [data-a="panel"][data-v="build"]').click(); await page.waitForTimeout(300); await shot("sandbox-build");
  // 3. daily: play it through with the bot's first steps
  await page.evaluate(() => { hub.startGame("daily", "normal"); hub.hideMenu(); const w = hub.app.w; hub.starter(w); });
  await page.evaluate(() => { const w = hub.app.w; for (let k = 0; k < 40 && !w.over; k++) { for (const c of w.contracts) if (!c.active) hub.accept(w, c.id); for (let i = 0; i < 30 * 40; i++) hub.step(w, 1 / 30); } });
  await page.waitForTimeout(1200);
  out.daily = await page.evaluate(() => ({ over: hub.app.w.over, day: hub.app.w.day, score: hub.app.w.best && hub.app.w.best.score, daily: hub.store.daily && { key: hub.store.daily.key, best: hub.store.daily.best } }));
  await shot("daily-end");
  console.log(JSON.stringify(out, null, 1));
  if (errors.length) console.log("ERRORS:", [...new Set(errors)].slice(0, 8).join("\n"));
  await browser.close();
})();
