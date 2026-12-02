import { createWorld, infra } from "../src/sim/world";
import { acceptContract, blockers, makeOffer, step } from "../src/sim/sim";
import { starter } from "../src/sim/bot";
import { DT, DAY } from "../src/sim/types";
const w = createWorld({ seed: 11, mode: "career", diff: "normal" });
starter(w);
console.log("b", [...w.b.values()].map(b=>b.type+"@"+b.x+","+b.y), "doors", infra(w).doors.length, [...infra(w).stands.values()]);
let c = makeOffer(w)!;
console.log(c, blockers(w, c));
console.log("accept", acceptContract(w, c.id), w.flights.map(f=>[f.no, Math.round(f.arr), f.status]));
let last = "";
for (let i = 0; i < (DAY * 1.2) / DT; i++) {
  step(w, DT);
  const s = w.flights.map(f=>f.no+":"+f.status+":"+f.boarded+"/"+f.spawned+"/"+f.missed).join(" ") + " | " + w.planes.map(p=>p.state+"@"+p.x.toFixed(0)+","+p.y.toFixed(0)).join(" ");
  const k = w.flights.map(f=>f.status).join()+w.planes.map(p=>p.state).join();
  if (k !== last) { last = k; console.log(Math.round(w.time), s, "pax", w.pax.length); }
}
console.log(w.stats, w.history, w.notices);
