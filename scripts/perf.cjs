// Frame rate on the big demo airport, with the CPU slowed down 4 times: node scripts/perf.cjs
const { chromium } = require("playwright");
(async () => {
  const browser = await chromium.launch();
  for (const [name, vw, vh, dsf] of [["wide 1440x900", 1440, 900, 1], ["phone 390x780 @2", 390, 780, 2], ["toki frame 390x293 @2", 390, 293, 2]]) {
    for (const rate of [1, 4]) {
      const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: dsf });
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.goto("http://localhost:4173/");
      await page.waitForFunction(() => window.hub);
      await page.evaluate(() => { const h = window.hub; h.enterWorld(h.demoWorld(3, 13, 150, 3)); h.hideMenu(); });
      const cdp = await ctx.newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate });
      await page.waitForTimeout(1500);
      const r = await page.evaluate(() => new Promise((res) => {
        let n = 0, worst = 0, last = performance.now(); const t0 = last;
        const f = (t) => { n++; worst = Math.max(worst, t - last); last = t; if (t - t0 < 5000) requestAnimationFrame(f); else res({ fps: Math.round((n / (t - t0)) * 10000) / 10, worst: Math.round(worst), planes: window.hub.app.w.planes.length, pax: window.hub.app.w.pax.length }); };
        requestAnimationFrame(f);
      }));
      console.log(name, "cpu x" + rate, JSON.stringify(r), errors.length ? "ERRORS " + errors[0] : "");
      await ctx.close();
    }
  }
  await browser.close();
})();
