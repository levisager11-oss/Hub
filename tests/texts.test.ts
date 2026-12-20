import { describe, expect, it } from "vitest";
import toki from "../toki.json";
import { TEXTS } from "../src/i18n";
import { ACHIEVEMENTS, BUILDINGS, TIERS } from "../src/sim/defs";

describe("texts", () => {
  it("English and German have the same keys", () => {
    const en = Object.keys(TEXTS.en).sort(), de = Object.keys(TEXTS.de).sort();
    expect(de.filter((k) => !(k in TEXTS.en))).toEqual([]);
    expect(en.filter((k) => !(k in TEXTS.de))).toEqual([]);
  });
  it("German uses ss and „…“", () => {
    for (const [k, v] of Object.entries(TEXTS.de)) {
      expect(v.includes("ß"), k).toBe(false);
      expect(/"[A-Za-zÄÖÜäöü]/.test(v), k).toBe(false);
    }
  });
  it("every building and tier has a name", () => {
    for (const b of BUILDINGS) for (const l of ["en", "de"] as const) { expect(TEXTS[l]["b." + b.id], b.id).toBeTruthy(); expect(TEXTS[l]["b." + b.id + ".d"], b.id).toBeTruthy(); }
    for (const t of TIERS) for (const l of ["en", "de"] as const) expect(TEXTS[l]["tier." + t.id], t.id).toBeTruthy();
  });
});

describe("toki.json", () => {
  const j = toki;
  it("keeps to Toki's limits", () => {
    expect(j.slug).toBe("hub");
    expect([...j.description].length).toBeLessThanOrEqual(1000);
    expect([...j.description_de].length).toBeLessThanOrEqual(1000);
    expect([...j.controls].length).toBeLessThanOrEqual(500);
    expect([...j.controls_de].length).toBeLessThanOrEqual(500);
    expect(j.achievements.length).toBeGreaterThanOrEqual(20);
    expect(j.achievements.length).toBeLessThanOrEqual(30);
    for (const a of j.achievements) {
      expect(a.id).toMatch(/^[a-z0-9][a-z0-9-]{0,31}$/);
      expect([...a.name].length).toBeLessThanOrEqual(40);
      expect([...a.name_de].length).toBeLessThanOrEqual(40);
      expect([...a.description].length).toBeLessThanOrEqual(120);
      expect([...a.description_de].length).toBeLessThanOrEqual(120);
      expect(a.icon).toBeTruthy();
    }
  });
  it("lists exactly the achievements and boards the game sends", () => {
    expect(j.achievements.map((a: { id: string }) => a.id).sort()).toEqual([...ACHIEVEMENTS].sort());
    expect(j.boards.map((b: { id: string }) => b.id).sort()).toEqual(["", "city", "daily", "flights-day", "freight", "hard", "island", "pax-day", "rating", "valley"]);
    expect(j.boards.find((b: { id: string }) => b.id === "daily")?.day_list).toBe(true);
  });
});
