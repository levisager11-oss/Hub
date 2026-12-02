import { createWorld, infra, idx } from "../src/sim/world";
import { starter } from "../src/sim/bot";
import { findPath } from "../src/sim/flights";
import { W } from "../src/sim/types";
const w = createWorld({ seed: 11, mode: "career", diff: "normal" });
starter(w);
const inf = infra(w); const rw = inf.runways[0]; const st=[...inf.stands.values()][0];
for (const x of [66,70,72,77,80,88]) for (const y of [66,67]) console.log(x,y, w.surf[idx(x,y)], findPath(w, idx(x,y), st.entry, rw.id, 5, false)?.length);
let row=""; for (let y=64;y<78;y++){ row=""; for(let x=62;x<92;x++) row+=w.surf[idx(x,y)]; console.log(row);} 
