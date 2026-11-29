import { describe, expect, it } from "vitest";
import { classifyHandLandmarks, type LandmarkPoint } from "./classifier";
import {
  advanceDwellGate,
  CONFIDENCE_THRESHOLD,
  DWELL_DURATION_MS,
  INITIAL_DWELL_STATE,
} from "./useSignDetector";

function makeBaseHand(): LandmarkPoint[] {
  // 21 landmarks: wrist at (0.5, 0.85), MCPs around y=0.62, curled tips by default
  const pts: LandmarkPoint[] = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.65, z: 0 }));
  pts[0] = { x: 0.5, y: 0.85, z: 0 };
  // MCPs: 5,9,13,17
  pts[5] = { x: 0.42, y: 0.62, z: 0 };
  pts[9] = { x: 0.48, y: 0.60, z: 0 };
  pts[13] = { x: 0.54, y: 0.62, z: 0 };
  pts[17] = { x: 0.60, y: 0.65, z: 0 };
  // PIPs: 6,10,14,18
  pts[6] = { x: 0.42, y: 0.58, z: 0 };
  pts[10] = { x: 0.48, y: 0.56, z: 0 };
  pts[14] = { x: 0.54, y: 0.58, z: 0 };
  pts[18] = { x: 0.60, y: 0.61, z: 0 };
  // Thumb: 1,2,3,4
  pts[1] = { x: 0.43, y: 0.78, z: 0 };
  pts[2] = { x: 0.38, y: 0.72, z: 0 };
  pts[3] = { x: 0.35, y: 0.68, z: 0 };
  pts[4] = { x: 0.38, y: 0.64, z: 0 };
  return pts;
}

describe("clinic hand sign classifier", () => {
  it("detects COUNT_1 when only index finger is extended upward", () => {
    const h = makeBaseHand();
    h[8] = { x: 0.42, y: 0.38, z: 0 }; // index extended high
    // other tips curled below PIP
    h[12] = { x: 0.48, y: 0.68, z: 0 };
    h[16] = { x: 0.54, y: 0.68, z: 0 };
    h[20] = { x: 0.60, y: 0.69, z: 0 };
    const res = classifyHandLandmarks(h);
    expect(res.label).toBe("COUNT_1");
    expect(res.confidence).toBeGreaterThanOrEqual(0.78);
    expect(res.reply?.field).toBe("painScaleOrDays");
    expect(res.reply?.value).toBe("1");
  });

  it("detects FEVER when open flat hand is raised near forehead (y < 0.38)", () => {
    const h = makeBaseHand().map((p) => ({ ...p, y: p.y - 0.4 }));
    h[4] = { x: 0.30, y: 0.25, z: 0 };
    h[8] = { x: 0.42, y: 0.12, z: 0 };
    h[12] = { x: 0.48, y: 0.10, z: 0 };
    h[16] = { x: 0.54, y: 0.12, z: 0 };
    h[20] = { x: 0.60, y: 0.15, z: 0 };
    const res = classifyHandLandmarks(h);
    expect(res.label).toBe("FEVER");
    expect(res.confidence).toBeGreaterThanOrEqual(0.78);
    expect(res.reply?.field).toBe("chiefComplaint");
    expect(res.reply?.value).toBe("Fever");
  });

  it("detects YES for thumbs-up gesture", () => {
    const h = makeBaseHand();
    h[4] = { x: 0.36, y: 0.42, z: 0 }; // thumb straight up
    h[8] = { x: 0.42, y: 0.68, z: 0 };
    h[12] = { x: 0.48, y: 0.68, z: 0 };
    h[16] = { x: 0.54, y: 0.68, z: 0 };
    h[20] = { x: 0.60, y: 0.69, z: 0 };
    const res = classifyHandLandmarks(h);
    expect(res.label).toBe("YES");
    expect(res.confidence).toBeGreaterThanOrEqual(0.78);
    expect(res.reply?.field).toBe("confirmedByPatient");
    expect(res.reply?.value).toBe("YES");
  });

  it("detects NO when index and middle fingers extend sideways or fist closes with thumb across", () => {
    // Variant A: sideways two-finger pinch/wave
    const sideways = makeBaseHand();
    sideways[6] = { x: 0.32, y: 0.62, z: 0 };
    sideways[8] = { x: 0.22, y: 0.62, z: 0 };
    sideways[10] = { x: 0.36, y: 0.60, z: 0 };
    sideways[12] = { x: 0.24, y: 0.60, z: 0 };
    sideways[16] = { x: 0.54, y: 0.68, z: 0 };
    sideways[20] = { x: 0.60, y: 0.69, z: 0 };
    const resSideways = classifyHandLandmarks(sideways);
    expect(resSideways.label).toBe("NO");
    expect(resSideways.confidence).toBeGreaterThanOrEqual(0.78);
    expect(resSideways.reply?.field).toBe("confirmedByPatient");
    expect(resSideways.reply?.value).toBe("NO");

    // Variant B: closed fist with thumb tucked across palm
    const fist = makeBaseHand();
    fist[4] = { x: 0.52, y: 0.62, z: 0 };
    fist[8] = { x: 0.42, y: 0.68, z: 0 };
    fist[12] = { x: 0.48, y: 0.68, z: 0 };
    fist[16] = { x: 0.54, y: 0.68, z: 0 };
    fist[20] = { x: 0.60, y: 0.69, z: 0 };
    const resFist = classifyHandLandmarks(fist);
    expect(resFist.label).toBe("NO");
    expect(resFist.confidence).toBeGreaterThanOrEqual(0.78);
  });

  it("detects PAIN when two hands bring index fingers near each other", () => {
    const left = makeBaseHand();
    left[8] = { x: 0.45, y: 0.42, z: 0 };
    left[12] = { x: 0.48, y: 0.68, z: 0 };
    left[16] = { x: 0.54, y: 0.68, z: 0 };
    left[20] = { x: 0.60, y: 0.69, z: 0 };

    const right = makeBaseHand().map((p) => ({ ...p, x: p.x + 0.14 }));
    right[8] = { x: 0.52, y: 0.43, z: 0 }; // within 0.14 of left[8]
    right[12] = { x: 0.62, y: 0.68, z: 0 };
    right[16] = { x: 0.68, y: 0.68, z: 0 };
    right[20] = { x: 0.74, y: 0.69, z: 0 };

    const res = classifyHandLandmarks(left, right);
    expect(res.label).toBe("PAIN");
    expect(res.confidence).toBeGreaterThanOrEqual(0.78);
    expect(res.reply?.field).toBe("chiefComplaint");
    expect(res.reply?.value).toBe("Pain");
  });

  it("detects MEDICINE when thumb and index pinch in a cupped hold", () => {
    const h = makeBaseHand();
    h[4] = { x: 0.42, y: 0.56, z: 0 };
    h[8] = { x: 0.44, y: 0.55, z: 0 }; // dist(4, 8) < 0.06
    h[12] = { x: 0.48, y: 0.68, z: 0 };
    h[16] = { x: 0.54, y: 0.68, z: 0 };
    h[20] = { x: 0.60, y: 0.69, z: 0 };
    const res = classifyHandLandmarks(h);
    expect(res.label).toBe("MEDICINE");
    expect(res.confidence).toBeGreaterThanOrEqual(0.78);
    expect(res.reply?.value).toBe("Medicine");
  });

  it("detects ALLERGY when index and pinky fingers are extended", () => {
    const h = makeBaseHand();
    h[8] = { x: 0.42, y: 0.38, z: 0 };
    h[12] = { x: 0.48, y: 0.68, z: 0 };
    h[16] = { x: 0.54, y: 0.68, z: 0 };
    h[20] = { x: 0.60, y: 0.40, z: 0 };
    const res = classifyHandLandmarks(h);
    expect(res.label).toBe("ALLERGY");
    expect(res.confidence).toBeGreaterThanOrEqual(0.78);
    expect(res.reply?.field).toBe("allergies");
  });

  it("detects HELP when open five-finger hand is supported by second hand below regardless of hand order", () => {
    const top = makeBaseHand().map((p) => ({ ...p, y: p.y - 0.18 }));
    top[4] = { x: 0.30, y: 0.47, z: 0 };
    top[8] = { x: 0.40, y: 0.28, z: 0 };
    top[12] = { x: 0.48, y: 0.25, z: 0 };
    top[16] = { x: 0.56, y: 0.27, z: 0 };
    top[20] = { x: 0.64, y: 0.31, z: 0 };

    const support = makeBaseHand(); // wrist at y=0.85, clearly below top wrist y=0.67
    const res = classifyHandLandmarks(top, support);
    expect(res.label).toBe("HELP");
    expect(res.confidence).toBeGreaterThanOrEqual(0.78);
    expect(res.reply?.field).toBe("chiefComplaint");

    // Reversed MediaPipe landmark order: (lowerSupportHand, upperOpenHand)
    const reversedRes = classifyHandLandmarks(support, top);
    expect(reversedRes.label).toBe("HELP");
    expect(reversedRes.confidence).toBeGreaterThanOrEqual(0.78);
    expect(reversedRes.reply?.field).toBe("chiefComplaint");
  });

  it("detects WATER when three fingers (W) are raised in upper zone", () => {
    const h = makeBaseHand().map((p) => ({ ...p, y: p.y - 0.28 }));
    // wristY = 0.57 (< 0.65)
    h[8] = { x: 0.40, y: 0.15, z: 0 };
    h[12] = { x: 0.48, y: 0.13, z: 0 };
    h[16] = { x: 0.56, y: 0.16, z: 0 };
    h[20] = { x: 0.60, y: 0.42, z: 0 }; // pinky curled
    const res = classifyHandLandmarks(h);
    expect(res.label).toBe("WATER");
    expect(res.confidence).toBeGreaterThanOrEqual(0.78);
    expect(res.reply?.field).toBe("chiefComplaint");
  });

  it("detects COUNT_2 through COUNT_5 in neutral lower zone", () => {
    // COUNT_2
    const c2 = makeBaseHand();
    c2[8] = { x: 0.40, y: 0.36, z: 0 };
    c2[12] = { x: 0.50, y: 0.34, z: 0 };
    c2[16] = { x: 0.54, y: 0.68, z: 0 };
    c2[20] = { x: 0.60, y: 0.69, z: 0 };
    expect(classifyHandLandmarks(c2).label).toBe("COUNT_2");
    expect(classifyHandLandmarks(c2).reply?.value).toBe("2");

    // COUNT_3
    const c3 = makeBaseHand();
    c3[8] = { x: 0.40, y: 0.36, z: 0 };
    c3[12] = { x: 0.48, y: 0.34, z: 0 };
    c3[16] = { x: 0.56, y: 0.36, z: 0 };
    c3[20] = { x: 0.60, y: 0.69, z: 0 };
    expect(classifyHandLandmarks(c3).label).toBe("COUNT_3");
    expect(classifyHandLandmarks(c3).reply?.value).toBe("3");

    // COUNT_4
    const c4 = makeBaseHand();
    c4[8] = { x: 0.40, y: 0.36, z: 0 };
    c4[12] = { x: 0.48, y: 0.34, z: 0 };
    c4[16] = { x: 0.54, y: 0.36, z: 0 };
    c4[20] = { x: 0.60, y: 0.40, z: 0 };
    expect(classifyHandLandmarks(c4).label).toBe("COUNT_4");
    expect(classifyHandLandmarks(c4).reply?.value).toBe("4");

    // COUNT_5
    const c5 = makeBaseHand();
    c5[4] = { x: 0.28, y: 0.62, z: 0 };
    c5[8] = { x: 0.42, y: 0.36, z: 0 };
    c5[12] = { x: 0.48, y: 0.34, z: 0 };
    c5[16] = { x: 0.54, y: 0.36, z: 0 };
    c5[20] = { x: 0.60, y: 0.40, z: 0 };
    expect(classifyHandLandmarks(c5).label).toBe("COUNT_5");
    expect(classifyHandLandmarks(c5).reply?.value).toBe("5");
  });

  it("returns label: null with top-2 fallback candidates for ambiguous poses", () => {
    const h = makeBaseHand(); // half-curled ambiguous hand
    const res = classifyHandLandmarks(h);
    expect(res.label).toBeNull();
    expect(res.reply).toBeUndefined();
    expect(res.confidence).toBeGreaterThanOrEqual(0.4);
    expect(res.confidence).toBeLessThan(0.78);
    expect(res.candidates).toHaveLength(2);
  });
});

describe("confidence and 500ms dwell gate", () => {
  it("requires >= 0.78 confidence sustained for 500ms before confirming and exposes top-2 fallback on uncertainty", () => {
    expect(CONFIDENCE_THRESHOLD).toBe(0.78);
    expect(DWELL_DURATION_MS).toBe(500);

    const yesReply = {
      label: "Yes",
      field: "confirmedByPatient" as const,
      value: "YES",
      source: "camera" as const,
    };

    // Frame 1 at t=1000: high-confidence YES starts dwell
    const s1 = advanceDwellGate(
      INITIAL_DWELL_STATE,
      { label: "YES", confidence: 0.88, candidates: ["YES", "COUNT_1"], reply: yesReply },
      1000,
    );
    expect(s1.confirmedReply).toBeNull();
    expect(s1.activeCandidate).toBe("YES");
    expect(s1.dwellProgress).toBe(0);

    // Frame 2 at t=1300: sustained 300ms (< 500ms) -> still holding, not confirmed
    const s2 = advanceDwellGate(
      s1.nextState,
      { label: "YES", confidence: 0.88, candidates: ["YES", "COUNT_1"], reply: yesReply },
      1300,
    );
    expect(s2.confirmedReply).toBeNull();
    expect(s2.dwellProgress).toBeCloseTo(0.6, 2);

    // Frame 3 at t=1500: sustained 500ms -> confirms once
    const s3 = advanceDwellGate(
      s2.nextState,
      { label: "YES", confidence: 0.88, candidates: ["YES", "COUNT_1"], reply: yesReply },
      1500,
    );
    expect(s3.confirmedReply).toEqual(yesReply);
    expect(s3.dwellProgress).toBe(1);

    // Frame 4 at t=1700: holding same sign does not re-trigger
    const s4 = advanceDwellGate(
      s3.nextState,
      { label: "YES", confidence: 0.88, candidates: ["YES", "COUNT_1"], reply: yesReply },
      1700,
    );
    expect(s4.confirmedReply).toBeNull();

    // Frame 5 at t=1800: uncertain frame (0.40..0.77) resets dwell and surfaces top-2 candidates
    const s5 = advanceDwellGate(
      s4.nextState,
      { label: null, confidence: 0.58, candidates: ["FEVER", "WATER"] },
      1800,
    );
    expect(s5.confirmedReply).toBeNull();
    expect(s5.activeCandidate).toBeNull();
    expect(s5.dwellProgress).toBe(0);
    expect(s5.fallbackCandidates).toEqual(["FEVER", "WATER"]);
  });
});
