import { type PendingPatientReply } from "../clinic/state-machine";

export type ClinicSignId =
  | "YES"
  | "NO"
  | "PAIN"
  | "FEVER"
  | "MEDICINE"
  | "ALLERGY"
  | "HELP"
  | "WATER"
  | "COUNT_1"
  | "COUNT_2"
  | "COUNT_3"
  | "COUNT_4"
  | "COUNT_5";

export interface LandmarkPoint {
  x: number;
  y: number;
  z: number;
}

export interface ClassificationResult {
  label: ClinicSignId | null;
  confidence: number;
  candidates: ClinicSignId[];
  reply?: PendingPatientReply;
}

export const CONFIDENCE_GATE = 0.78;

const ALL_SIGNS: ClinicSignId[] = [
  "YES",
  "NO",
  "PAIN",
  "FEVER",
  "MEDICINE",
  "ALLERGY",
  "HELP",
  "WATER",
  "COUNT_1",
  "COUNT_2",
  "COUNT_3",
  "COUNT_4",
  "COUNT_5",
];

const SIGN_REPLY_MAP: Record<ClinicSignId, Omit<PendingPatientReply, "source">> = {
  YES: { label: "Yes", field: "confirmedByPatient", value: "YES" },
  NO: { label: "No", field: "confirmedByPatient", value: "NO" },
  PAIN: { label: "Pain", field: "chiefComplaint", value: "Pain" },
  FEVER: { label: "Fever", field: "chiefComplaint", value: "Fever" },
  MEDICINE: { label: "Need Medicine", field: "chiefComplaint", value: "Medicine" },
  ALLERGY: { label: "Allergy", field: "allergies", value: "Reported Allergy" },
  HELP: { label: "Need Help", field: "chiefComplaint", value: "Needs Assistance" },
  WATER: { label: "Need Water", field: "chiefComplaint", value: "Needs Water" },
  COUNT_1: { label: "1", field: "painScaleOrDays", value: "1" },
  COUNT_2: { label: "2", field: "painScaleOrDays", value: "2" },
  COUNT_3: { label: "3", field: "painScaleOrDays", value: "3" },
  COUNT_4: { label: "4", field: "painScaleOrDays", value: "4" },
  COUNT_5: { label: "5", field: "painScaleOrDays", value: "5" },
};

export function signToPendingReply(
  sign: ClinicSignId,
  source: "camera" | "tap" = "camera",
): PendingPatientReply {
  const base = SIGN_REPLY_MAP[sign];
  return { ...base, source };
}

function pt(hand: LandmarkPoint[], index: number): LandmarkPoint {
  return hand[index] ?? { x: 0.5, y: 0.5, z: 0 };
}

function dist(a: LandmarkPoint, b: LandmarkPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

interface HandFeatures {
  wristY: number;
  handScale: number;
  index: boolean;
  middle: boolean;
  ring: boolean;
  pinky: boolean;
  thumbUp: boolean;
  thumbOut: boolean;
  thumbAcross: boolean;
  extendedCount: number;
  allCurledTightly: boolean;
  indexHorizontal: boolean;
  twoFingersSideways: boolean;
  pinchThumbIndex: boolean;
  pinchThumbIndexMiddle: boolean;
  wideSpread: boolean;
  indexTip: LandmarkPoint;
  middleMcp: LandmarkPoint;
  wrist: LandmarkPoint;
}

function isFingerExtended(
  hand: LandmarkPoint[],
  mcpIdx: number,
  pipIdx: number,
  tipIdx: number,
): boolean {
  const wrist = pt(hand, 0);
  const mcp = pt(hand, mcpIdx);
  const pip = pt(hand, pipIdx);
  const tip = pt(hand, tipIdx);

  const wristToTip = dist(wrist, tip);
  const wristToPip = dist(wrist, pip);
  const mcpToTip = dist(mcp, tip);
  const mcpToPip = dist(mcp, pip);

  return wristToTip > wristToPip * 1.12 && mcpToTip > mcpToPip * 1.35;
}

function extractHandFeatures(hand: LandmarkPoint[]): HandFeatures {
  const wrist = pt(hand, 0);
  const thumbIp = pt(hand, 3);
  const thumbTip = pt(hand, 4);
  const indexMcp = pt(hand, 5);
  const indexPip = pt(hand, 6);
  const indexTip = pt(hand, 8);
  const middleMcp = pt(hand, 9);
  const middleTip = pt(hand, 12);
  const ringMcp = pt(hand, 13);
  const ringTip = pt(hand, 16);
  const pinkyMcp = pt(hand, 17);
  const pinkyTip = pt(hand, 20);

  const handScale = Math.max(0.1, dist(wrist, middleMcp));
  const scaleFactor = handScale / 0.25;

  const index = isFingerExtended(hand, 5, 6, 8);
  const middle = isFingerExtended(hand, 9, 10, 12);
  const ring = isFingerExtended(hand, 13, 14, 16);
  const pinky = isFingerExtended(hand, 17, 18, 20);

  const thumbUp =
    thumbTip.y < thumbIp.y - 0.08 * scaleFactor &&
    thumbTip.y < indexMcp.y - 0.08 * scaleFactor &&
    dist(wrist, thumbTip) > dist(wrist, thumbIp) * 1.15;

  const palmDir = Math.sign(pinkyMcp.x - indexMcp.x) || 1;
  const thumbAcross =
    (thumbTip.x - indexMcp.x) * palmDir > handScale * 0.05 &&
    thumbTip.y > indexPip.y - 0.04 * scaleFactor;

  const thumbOut =
    !thumbAcross &&
    dist(thumbTip, indexMcp) > handScale * 0.45 &&
    dist(wrist, thumbTip) > dist(wrist, thumbIp) * 1.12;

  const extendedCount =
    Number(index) + Number(middle) + Number(ring) + Number(pinky);

  const allCurledTightly =
    !index &&
    !middle &&
    !ring &&
    !pinky &&
    indexTip.y > indexMcp.y + 0.02 &&
    middleTip.y > middleMcp.y + 0.02 &&
    ringTip.y > ringMcp.y + 0.02 &&
    pinkyTip.y > pinkyMcp.y + 0.02;

  const indexHorizontal =
    index &&
    Math.abs(indexTip.x - indexMcp.x) > Math.abs(indexTip.y - indexMcp.y) * 1.15;

  const twoFingersSideways =
    index &&
    middle &&
    !ring &&
    !pinky &&
    Math.abs(indexTip.x - indexMcp.x) > Math.abs(indexTip.y - indexMcp.y) * 1.1 &&
    Math.abs(middleTip.x - middleMcp.x) > Math.abs(middleTip.y - middleMcp.y) * 1.1;

  const thumbIndexDist = dist(thumbTip, indexTip);
  const thumbMiddleDist = dist(thumbTip, middleTip);

  const pinchThumbIndex = thumbIndexDist < handScale * 0.26;
  const pinchThumbIndexMiddle =
    thumbIndexDist < handScale * 0.34 && thumbMiddleDist < handScale * 0.42;

  const wideSpread = dist(indexTip, pinkyTip) > handScale * 0.85;

  return {
    wristY: wrist.y,
    handScale,
    index,
    middle,
    ring,
    pinky,
    thumbUp,
    thumbOut,
    thumbAcross,
    extendedCount,
    allCurledTightly,
    indexHorizontal,
    twoFingersSideways,
    pinchThumbIndex,
    pinchThumbIndexMiddle,
    wideSpread,
    indexTip,
    middleMcp,
    wrist,
  };
}

/**
 * Classifies 21-point MediaPipe hand landmarks into the 8 core clinic signs
 * plus 1-5 finger counts, enforcing the 0.78 confidence gate.
 */
export function classifyHandLandmarks(
  landmarks: LandmarkPoint[],
  secondHand?: LandmarkPoint[],
): ClassificationResult {
  if (landmarks.length < 21) {
    return { label: null, confidence: 0, candidates: ["YES", "NO"] };
  }

  const f = extractHandFeatures(landmarks);
  const f2 = secondHand && secondHand.length >= 21 ? extractHandFeatures(secondHand) : null;

  const scores: Record<ClinicSignId, number> = {
    YES: 0.25,
    NO: 0.28,
    PAIN: 0.22,
    FEVER: 0.20,
    MEDICINE: 0.24,
    ALLERGY: 0.18,
    HELP: 0.20,
    WATER: 0.18,
    COUNT_1: 0.26,
    COUNT_2: 0.22,
    COUNT_3: 0.19,
    COUNT_4: 0.17,
    COUNT_5: 0.16,
  };

  // Partial baseline affinities so uncertain poses yield sensible top-2 candidates in 0.40..0.77
  if (f.extendedCount === 0) {
    scores.NO += 0.24;
    scores.YES += 0.20;
    scores.MEDICINE += 0.18;
  } else if (f.extendedCount === 1) {
    scores.COUNT_1 += 0.30;
    scores.PAIN += 0.26;
  } else if (f.extendedCount === 2) {
    scores.COUNT_2 += 0.28;
    scores.NO += 0.22;
  } else if (f.extendedCount === 3) {
    scores.COUNT_3 += 0.28;
    scores.WATER += 0.26;
  } else if (f.extendedCount >= 4) {
    scores.COUNT_5 += 0.28;
    scores.FEVER += 0.24;
    scores.HELP += 0.24;
  }

  // 1. FEVER: 4-5 fingers open raised near forehead zone (wristY < 0.50)
  if (f.extendedCount === 4 && f.wristY < 0.50) {
    scores.FEVER = 0.86;
  }

  // 2. PAIN: two-hand index proximity OR single-hand horizontal index near chest
  const twoHandIndexProximity =
    f2 !== null &&
    f.index &&
    f2.index &&
    dist(f.indexTip, f2.indexTip) <= Math.max(0.14, f.handScale * 0.6);
  if (twoHandIndexProximity) {
    scores.PAIN = 0.86;
  } else if (f.indexHorizontal && !f.middle && !f.ring && !f.pinky && f.wristY >= 0.55) {
    scores.PAIN = 0.84;
  }

  // 3. HELP: open 5-finger palm supported by second hand below, or mid-zone wide open palm
  const isTwoHandHelp = (upper: HandFeatures, lower: HandFeatures | null): boolean =>
    lower !== null &&
    upper.extendedCount === 4 &&
    (upper.thumbOut || upper.thumbUp) &&
    lower.wrist.y > upper.wrist.y + 0.05;
  const twoHandHelp = isTwoHandHelp(f, f2) || (f2 !== null && isTwoHandHelp(f2, f));
  if (twoHandHelp) {
    scores.HELP = 0.87;
  } else if (
    f.extendedCount === 4 &&
    f.thumbOut &&
    f.wideSpread &&
    f.wristY >= 0.50 &&
    f.wristY <= 0.72
  ) {
    scores.HELP = 0.83;
  }

  // 4. YES: clear thumbs-up with all 4 fingers curled
  if (f.thumbUp && f.extendedCount === 0) {
    scores.YES = 0.88;
  }

  // 5. NO: two-finger sideways/pinch OR closed fist with thumb across
  if (f.twoFingersSideways || (f.index && f.middle && !f.ring && !f.pinky && f.pinchThumbIndexMiddle)) {
    scores.NO = 0.84;
  } else if (f.allCurledTightly && f.thumbAcross && !f.thumbUp && !f.thumbOut && !f.pinchThumbIndex) {
    scores.NO = 0.82;
  }

  // 6. WATER: 3-finger W shape raised near mouth/chin zone (wristY < 0.65)
  if (f.index && f.middle && f.ring && !f.pinky && f.wristY < 0.65) {
    scores.WATER = 0.85;
  }

  // 7. MEDICINE: thumb-index cupped pinch with remaining fingers curled
  if (f.pinchThumbIndex && !f.index && !f.middle && !f.ring && !f.pinky && !f.thumbUp && !f.thumbAcross) {
    scores.MEDICINE = 0.82;
  }

  // 8. ALLERGY: index + pinky warning horns OR crossed two hands
  const crossedTwoHands =
    f2 !== null &&
    !twoHandIndexProximity &&
    dist(f.wrist, f2.wrist) < f.handScale * 0.55;
  if ((f.index && f.pinky && !f.middle && !f.ring) || crossedTwoHands) {
    scores.ALLERGY = 0.83;
  }

  // 9. COUNT_1..COUNT_5: exact finger counts when not matched by a higher-priority clinic pose
  if (f.index && !f.middle && !f.ring && !f.pinky && !f.indexHorizontal && !twoHandIndexProximity) {
    scores.COUNT_1 = 0.85;
  }
  if (
    f.index &&
    f.middle &&
    !f.ring &&
    !f.pinky &&
    !f.twoFingersSideways &&
    !f.pinchThumbIndexMiddle
  ) {
    scores.COUNT_2 = 0.85;
  }
  if (f.index && f.middle && f.ring && !f.pinky && f.wristY >= 0.65) {
    scores.COUNT_3 = 0.85;
  }
  if (f.extendedCount === 4 && !f.thumbOut && !f.thumbUp && f.wristY >= 0.50) {
    scores.COUNT_4 = 0.85;
  }
  if (
    f.extendedCount === 4 &&
    (f.thumbOut || f.thumbUp) &&
    f.wristY >= 0.50 &&
    !twoHandHelp &&
    !(f.wideSpread && f.wristY <= 0.72)
  ) {
    scores.COUNT_5 = 0.85;
  }

  const ranked = [...ALL_SIGNS].sort((a, b) => scores[b] - scores[a]);
  const topSign = ranked[0] ?? "YES";
  const secondSign = ranked[1] ?? "NO";
  const topConfidence = Number(scores[topSign].toFixed(2));
  const candidates = [topSign, secondSign];

  if (topConfidence >= CONFIDENCE_GATE) {
    return {
      label: topSign,
      confidence: topConfidence,
      candidates,
      reply: signToPendingReply(topSign, "camera"),
    };
  }

  return {
    label: null,
    confidence: topConfidence,
    candidates,
  };
}
