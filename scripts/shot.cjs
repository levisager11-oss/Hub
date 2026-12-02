// Screenshots for checking the game by eye: node scripts/shot.cjs <name> <width> <height> [dpr] [js to run in the page] [wait ms]
const { chromium } = require("playwright");
(async () => {
  const [name, w, h, dpr = "1", js = "", wait = "1500"] = process.argv.slice(2);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: +dpr, hasTouch: +dpr > 1, isMobile: +dpr > 1 });
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(process.env.URL || "http://localhost:4173/");
  await page.waitForTimeout(900);
  if (js) await page.evaluate(js);
  await page.waitForTimeout(+wait);
  await page.screenshot({ path: `shots/${name}.png` });
  if (errors.length) console.log("ERRORS:", errors.slice(0, 8).join("\n"));
  await browser.close();
})();
