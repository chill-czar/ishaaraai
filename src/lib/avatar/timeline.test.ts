import { describe, expect, it } from "vitest";
import { buildTimeline, knownSigns, naturalDuration, unitsFor } from "./timeline";
import { HN } from "./rig";
import { resolveHospitalSign } from "./isl-lexicon";
import { HOSPITAL_SIGN_WORDS } from "../clinic/fallback-parser";

describe("ISL avatar timeline and hospital lexicon", () => {
  it("resolves every core hospital sign without fingerspelling", () => {
    const core = [
      "PAIN",
      "FEVER",
      "ALLERGY",
      "MEDICINE",
      "YES",
      "NO",
      "HELP",
      "WATER",
      "ROOM",
      "MORNING",
      "EMPTY-STOMACH",
      "AFTER-FOOD",
      "STOMACH",
      "TABLET",
      "DEPARTMENT",
      "NIGHT",
    ];
    for (const word of core) {
      const units = unitsFor(word);
      expect(units[0]).toHaveProperty("sign");
      expect(naturalDuration(word)).toBeGreaterThan(0);
    }
    expect(knownSigns().length).toBeGreaterThan(50);
  });

  it("resolves Hinglish hospital aliases cleanly", () => {
    expect(resolveHospitalSign("BUKHAR")).toBe("FEVER");
    expect(resolveHospitalSign("DARD")).toBe("PAIN");
    expect(resolveHospitalSign("DAWAI")).toBe("MEDICINE");
    expect(resolveHospitalSign("GOLI")).toBe("TABLET");
    expect(resolveHospitalSign("PAANI")).toBe("WATER");
    expect(resolveHospitalSign("SUBAH")).toBe("MORNING");
    expect(resolveHospitalSign("RAAT")).toBe("NIGHT");
  });

  it("falls back to fingerspelling for unknown patient or drug names and outputs finite poses", () => {
    const tl = buildTimeline([
      { gloss: "FS:RAMESH", start: 0.2, duration: 1.4 },
      { gloss: "FEVER", start: 1.7, duration: 0.8 },
    ]);
    const out = new Array<number>(HN * 2).fill(0);
    tl.poseAt(0.5, out);
    expect(out.every(Number.isFinite)).toBe(true);
    expect(tl.glossAt(1.8)).toBe("FEVER");
    expect(tl.glossAt(0.5)).toBe("FS:RAMESH");
    expect(tl.glossAt(5.0)).toBeUndefined();
    expect(tl.end).toBeGreaterThan(2.5);
  });

  it("handles empty timeline and digits cleanly", () => {
    const empty = buildTimeline([]);
    const out = new Array<number>(HN * 2).fill(0);
    empty.poseAt(0, out);
    expect(out.every(Number.isFinite)).toBe(true);
    expect(empty.end).toBe(0);
    expect(empty.glossAt(0)).toBeUndefined();

    expect(unitsFor("4")).toEqual([{ sign: "FOUR" }]);
    expect(unitsFor("0")).toEqual([{ spell: "ZERO" }]);
  });

  it("resolves every word in HOSPITAL_SIGN_WORDS to a compiled sign", () => {
    for (const word of HOSPITAL_SIGN_WORDS) {
      const units = unitsFor(word);
      expect(units.length).toBeGreaterThan(0);
      expect(units.every((u) => "sign" in u)).toBe(true);
    }
  });
});
