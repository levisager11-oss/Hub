// Plays the start of a career with real mouse or touch input and takes pictures.
// node scripts/play.cjs <width> <height> [dpr] [prefix]
const { chromium } = require("playwright");
(async () => {
  const [w, h, dpr = "1", prefix = "play"] = process.argv.slice(2);
  const touch = +dpr > 1;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: +dpr, hasTouch: touch, isMobile: touch });
  const page = await ctx.newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(process.env.URL || "http://localhost:4173/");
  await page.waitForTimeout(1200);
  let n = 0;
  const shot = async (name) => { await page.screenshot({ path: `shots/${prefix}-${String(++n).padStart(2, "0")}-${name}.png` }); };
  const tap = async (sel) => { const el = page.locator(sel).first(); if (touch) await el.tap(); else await el.click(); await page.waitForTimeout(250); };
  const at = (tx, ty) => page.evaluate(([tx, ty]) => { const c = hub.app.cam; return [(tx + 0.5 - c.x) * c.z + c.vw / 2, (ty + 0.5 - c.y) * c.z + c.vh / 2]; }, [tx, ty]);
  // puts tile (x, y) in the middle of the part of the screen that no panel covers
  const look = async (x, y, z) => { await page.evaluate(([x, y, z]) => {
    const c = hub.app.cam; const r = (id) => document.getElementById(id).getBoundingClientRect();
    const tut = r("tutorial"), nav = r("nav"), top = r("top");
    const y0 = Math.max(top.bottom, tut.height ? tut.bottom : 0) + 8, y1 = (nav.width > 200 ? nav.top : innerHeight) - 78;
    const x0 = nav.width > 200 ? 0 : nav.right;
    c.z = c.tz = z; c.x = x - ((x0 + innerWidth) / 2 - innerWidth / 2) / z; c.y = y - ((y0 + y1) / 2 - innerHeight / 2) / z; c.vx = c.vy = 0;
  }, [x, y, z]); await page.waitForTimeout(150); };
  const cdp = touch ? await ctx.newCDPSession(page) : null;
  const drag = async (x0, y0, x1, y1) => {
    const [ax, ay] = await at(x0, y0), [bx, by] = await at(x1, y1);
    if (touch) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: ax, y: ay }] });
      for (let k = 1; k <= 8; k++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: ax + ((bx - ax) * k) / 8, y: ay + ((by - ay) * k) / 8 }] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForTimeout(200);
      await shot("pending");
      await tap('[data-a="confirm"]');
    } else {
      await page.mouse.move(ax, ay); await page.mouse.down(); await page.mouse.move((ax + bx) / 2, (ay + by) / 2, { steps: 4 }); await page.mouse.move(bx, by, { steps: 4 }); await page.mouse.up();
    }
    await page.waitForTimeout(250);
  };
  const click = async (tx, ty) => {
    const [x, y] = await at(tx, ty);
    if (touch) { await page.touchscreen.tap(x, y); await page.waitForTimeout(200); await shot("pending"); await tap('[data-a="confirm"]'); }
    else { await page.mouse.move(x, y); await page.mouse.click(x, y); }
    await page.waitForTimeout(250);
  };
  const pick = async (cat, type) => { await tap('[data-a="panel"][data-v="build"]'); await tap(`[data-a="cat"][data-v="${cat}"]`); if (type === "@shot") { await shot("build-" + cat); return; } await tap(`[data-a="pick"][data-v="${type}"]`); };

  await shot("menu");
  await tap('[data-a="go"][data-v="career"]');
  await shot("career");
  await tap('[data-a="startCareer"]');
  await page.waitForTimeout(700);
  await shot("start");
  await tap('[data-a="tnext"]');
  const z = Math.max(6, Math.min((+w - (+h < 440 ? 70 : 0)) / 30, 16));
  await pick("air", "@shot");
  await tap('[data-a="pick"][data-v="runway_grass"]');
  await look(79, 66, z);
  await shot("tool");
  await drag(66, 66, 91, 66);
  await shot("runway");
  await pick("air", "taxiway");
  await look(74, 70, z);
  await drag(72, 68, 72, 71);
  await drag(66, 71, 82, 71);
  await shot("taxi");
  await pick("air", "stand_s");
  await look(72, 73, z);
  await click(69, 73);
  await click(73, 73);
  await shot("stands");
  await pick("term", "hut");
  await look(70, 76, z);
  await click(69, 76);
  await shot("hut");
  await pick("land", "road");
  await look(69, 92, 4);
  await page.evaluate(() => { const c = hub.app.cam; c.z = c.tz = Math.max(c.z, 4); });
  const hutY = await page.evaluate(() => { for (const b of hub.app.w.b.values()) if (b.type === "hut") return b.y + b.h; return 78; });
  await drag(69, hutY, 69, 106);
  await shot("road");
  console.log(await page.evaluate(() => { const w = hub.app.w; let roads = 0, minY = 999, maxY = 0; for (let i = 0; i < w.surf.length; i++) if (w.surf[i] === 3 && Math.floor(i / 176) < 107) { roads++; const y = Math.floor(i / 176); minY = Math.min(minY, y); maxY = Math.max(maxY, y); } return JSON.stringify({ roads, minY, maxY, pending: !!hub.app.pending, money: w.money, b: [...w.b.values()].map((b) => [b.type, b.x, b.y, b.w, b.h, b.rot]) }); }));
  await tap('[data-a="cancel"]');
  await look(76, 70, Math.min(z, 9));
  await tap('[data-a="panel"][data-v="airlines"]');
  await shot("airlines");
  await tap('[data-a="accept"]:not(.off)');
  await shot("accepted");
  await tap('[data-a="panel"][data-v="airlines"]');
  if (await page.locator('[data-a="cycle"]').first().isVisible()) await tap('[data-a="cycle"]'), await tap('[data-a="cycle"]'); else await tap('[data-a="speed"][data-v="3"]');
  await page.waitForTimeout(9000);
  await shot("flying");
  await page.waitForTimeout(14000);
  await shot("later");
  for (const p of ["flights", "money", "goals", "view"]) { await tap(`#nav [data-a="panel"][data-v="${p}"]`); await shot(p); }
  await tap('[data-a="close"]'); await tap('[data-a="panel"][data-v="settings"]'); await shot("settings");
  await tap('[data-a="close"]');
  const state = await page.evaluate(() => { const w = hub.app.w; return { day: w.day, time: Math.round(w.time), money: Math.round(w.money), planes: w.planes.length, pax: w.pax.length, tut: w.tut, flights: w.flights.length, landed: w.flags.landed || 0, contracts: w.contracts.filter((c) => c.active).length, fps: Math.round(hub.app.fps) }; });
  console.log(JSON.stringify(state));
  if (errors.length) console.log("ERRORS:", [...new Set(errors)].slice(0, 8).join("\n"));
  await browser.close();
})();
