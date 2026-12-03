// Balance run: a scripted player on each difficulty. `npm run bot -- [days] [seed] [diff] [-v]`
import { runBot } from "../src/sim/bot";
import type { Diff } from "../src/sim/types";
declare const process: { argv: string[] };
const args: string[] = process.argv.slice(2);
const verbose = args.includes("-v");
const nums = args.filter((a) => /^\d+$/.test(a)).map(Number);
const only = args.find((a) => ["relaxed", "normal", "hard"].includes(a)) as Diff | undefined;
const days = nums[0] ?? 40, seed = nums[1] ?? 5;
for (const diff of (only ? [only] : ["relaxed", "normal", "hard"]) as Diff[]) {
  const t = Date.now();
  const r = runBot(diff, days, seed, verbose);
  if (verbose) console.log(r.log.join("\n"));
  console.log(`${diff}: tiers reached on days ${r.tierDay.join(", ")} | days ${r.days} | money ${r.money} (lowest ${Math.round(r.minMoney)}) | bankrupt ${r.bankrupt} | last day pax ${r.lastPax} sat ${Math.round(r.lastSat)} on time ${Math.round(r.lastOnTime)} | score ${r.score} | diverted ${r.diverted} | stuck ${r.stuck} | last 30 days: ${r.flights30} flights, ${r.avgOnTime}% on time | ${((Date.now() - t) / 1000).toFixed(1)}s`);
}
