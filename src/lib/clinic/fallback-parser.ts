import type {
  CounterMode,
  CounterPhase,
  GlossToken,
  OpdRecord,
  VisualTag,
  VoiceIntent,
  VoiceTurnResponse,
} from "./schema";

export const HOSPITAL_SIGN_WORDS: ReadonlySet<string> = new Set([
  "YOUR", "NAME", "WHAT", "HOW", "WHERE", "WHEN",
  "YES", "NO", "NOT", "HELP", "PLEASE", "THANK-YOU",
  "PAIN", "FEVER", "ALLERGY", "SICK", "STOMACH", "HEAD",
  "MEDICINE", "TABLET", "DOCTOR", "HOSPITAL", "ROOM", "DEPARTMENT",
  "MORNING", "AFTERNOON", "NIGHT", "TODAY", "TOMORROW",
  "EAT", "FOOD", "EMPTY-STOMACH", "AFTER-FOOD", "WATER",
  "COME", "GO", "WAIT", "STOP", "GOOD", "CHECK", "BLOOD",
  "1", "2", "3", "4", "5", "6", "7", "8", "9",
]);

const HINGLISH_PHRASE_MAP: [RegExp, string[]][] = [
  [/\bkhali\s+pet\b/gi, ["EMPTY-STOMACH"]],
  [/\bempty\s+stomach\b/gi, ["EMPTY-STOMACH"]],
  [/\bkhane\s+ke\s+baad\b/gi, ["AFTER-FOOD"]],
  [/\bafter\s+food\b/gi, ["AFTER-FOOD"]],
  [/\bkal\s+subah\b/gi, ["TOMORROW", "MORNING"]],
  [/\bsubah\b/gi, ["MORNING"]],
  [/\braat\b/gi, ["NIGHT"]],
  [/\bdopahar\b/gi, ["AFTERNOON"]],
  [/\bkal\b/gi, ["TOMORROW"]],
  [/\baaj\b/gi, ["TODAY"]],
  [/\baapka\s+naam\s+kya\s+hai\b/gi, ["YOUR", "NAME", "WHAT"]],
  [/\bkya\s+takleef\s+hai\b/gi, ["PAIN", "SICK", "WHAT"]],
  [/\bpet\s+dard\b/gi, ["STOMACH", "PAIN"]],
  [/\bsir\s+dard\b/gi, ["HEAD", "PAIN"]],
  [/\bbukhar\b/gi, ["FEVER"]],
  [/\bdard\b/gi, ["PAIN"]],
  [/\bdawai\b|\bgoli\b/gi, ["MEDICINE"]],
  [/\bpaani\b/gi, ["WATER"]],
  [/\baana\b|\baaiye\b/gi, ["COME"]],
  [/\bjao\b|\bjaaiye\b/gi, ["GO"]],
  [/\bruko\b|\bintezar\b/gi, ["WAIT"]],
  [/\bhaan\b|\bsahi\b/gi, ["YES"]],
  [/\bnahi\b|\bgalat\b/gi, ["NO"]],
  [/\bnaam\b/gi, ["NAME"]],
  [/\bkya\b/gi, ["WHAT"]],
  [/\bkaun\b/gi, ["WHAT"]],
  [/\bkahan\b/gi, ["WHERE"]],
  [/\bkab\b/gi, ["WHEN"]],
  [/\baapka\b/gi, ["YOUR"]],
];

const STOP_WORDS = new Set([
  "THE", "A", "AN", "IS", "ARE", "AM", "TO", "IN", "AT", "ON", "FOR", "OF",
  "AND", "OR", "MEIN", "SE", "KO", "KA", "KE", "KI", "HAI", "HO", "EK", "DO",
  "AUR", "PATIENT", "AGE", "YEARS", "SEND", "JI", "PLEASE",
]);

export function textToIslGloss(text: string): GlossToken[] {
  let normalized = text.trim();
  for (const [pattern, replacements] of HINGLISH_PHRASE_MAP) {
    normalized = normalized.replace(pattern, ` ${replacements.join(" ")} `);
  }

  const rawTokens = normalized
    .toUpperCase()
    .replace(/[^A-Z0-9-\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

  const glosses: string[] = [];
  for (const tok of rawTokens) {
    if (STOP_WORDS.has(tok)) continue;
    if (HOSPITAL_SIGN_WORDS.has(tok)) {
      glosses.push(tok);
    } else if (/^\d+$/.test(tok)) {
      for (const ch of tok) glosses.push(ch === "0" ? "FS:0" : ch);
    } else {
      glosses.push(`FS:${tok}`);
    }
  }

  let cursor = 0.2;
  return glosses.map((gloss) => {
    const duration = gloss.startsWith("FS:")
      ? Math.max(0.7, Math.min(2.2, (gloss.length - 3) * 0.28))
      : 0.75;
    const token: GlossToken = { gloss, start: Number(cursor.toFixed(2)), duration };
    cursor += duration + 0.12;
    return token;
  });
}

function detectIntent(transcript: string, phase: CounterPhase): VoiceIntent {
  const lower = transcript.toLowerCase();
  if (phase === "CONFIRMING_PATIENT_REPLY") {
    if (/\b(yes|yeah|yep|correct|confirm|right|haan|han|sahi|theek|ok|okay)\b/.test(lower)) {
      return "confirm_yes";
    }
    if (/\b(no|nope|wrong|cancel|nahi|nahin|galat)\b/.test(lower)) {
      return "confirm_no";
    }
  }
  if (/\b(read\s*back|repeat\s*instructions|confirm\s*slip|sunao|padh\s*ke\s*sunao)\b/.test(lower)) {
    return "trigger_readback";
  }
  return "utterance";
}

const NON_NAME_WORDS = new Set([
  "patient",
  "name",
  "naam",
  "kya",
  "hai",
  "kaun",
  "what",
  "is",
  "your",
  "aapka",
  "batao",
  "bataiye",
  "batayein",
  "please",
  "ji",
  "ko",
  "ke",
  "ka",
  "ki",
  "mein",
  "se",
  "room",
  "age",
  "umar",
  "takleef",
]);

function extractFormUpdates(transcript: string, mode: CounterMode): Partial<OpdRecord> {
  const updates: Partial<OpdRecord> = {};

  const nameMatch = /(?:patient|name|naam)\s+(?:is\s+|hai\s+)?([A-Za-z]+(?:\s+[A-Za-z]+)?)/i.exec(transcript);
  if (nameMatch?.[1]) {
    const validWords: string[] = [];
    for (const word of nameMatch[1].trim().split(/\s+/)) {
      if (NON_NAME_WORDS.has(word.toLowerCase())) break;
      validWords.push(word);
    }
    const cleanedName = validWords.join(" ").trim();
    if (cleanedName) updates.patientName = cleanedName;
  }

  const ageMatch = /(?:age|umar)\s*(?:is\s*)?(\d{1,3})/i.exec(transcript);
  if (ageMatch?.[1]) updates.age = ageMatch[1];

  const roomMatch = /room\s*(?:no\.?|number)?\s*(\d+[a-z]?)/i.exec(transcript);
  if (roomMatch?.[1]) updates.room = roomMatch[1];

  const depts = [
    "General Medicine",
    "Orthopedics",
    "ENT",
    "Pediatrics",
    "Dermatology",
    "Cardiology",
    "Emergency",
  ];
  for (const dept of depts) {
    if (new RegExp(`\\b${dept}\\b`, "i").test(transcript)) {
      updates.department = dept;
      break;
    }
  }

  const medMatch = /\b(Paracetamol|Azithromycin|Amoxicillin|Metformin|Ibuprofen|ORS|Cetirizine)(?:\s+\d+\s*mg)?\b/i.exec(transcript);
  if (medMatch?.[0]) updates.medicine = medMatch[0];

  const timings: string[] = [];
  if (/\b(subah|morning)\b/i.test(transcript)) timings.push("Morning");
  if (/\b(dopahar|afternoon)\b/i.test(transcript)) timings.push("Afternoon");
  if (/\b(raat|night)\b/i.test(transcript)) timings.push("Night");
  if (/\b(khali\s+pet|empty\s+stomach)\b/i.test(transcript)) timings.push("Empty stomach");
  if (/\b(khane\s+ke\s+baad|after\s+food)\b/i.test(transcript)) timings.push("After food");
  if (timings.length > 0) updates.dosageTiming = timings.join(" · ");

  if (mode === "pharmacy" && updates.medicine && !updates.department) {
    updates.department = "Pharmacy Counter";
  }

  if (timings.length > 0 || updates.room || updates.department) {
    updates.instructions = transcript.trim();
  }

  return updates;
}

function extractVisualTags(transcript: string, updates: Partial<OpdRecord>): VisualTag[] {
  const tags: VisualTag[] = [];
  const lower = transcript.toLowerCase();
  if (/\b(subah|morning)\b/.test(lower)) tags.push({ icon: "morning", label: "Morning" });
  if (/\b(raat|night)\b/.test(lower)) tags.push({ icon: "night", label: "Night" });
  if (/\b(khali\s+pet|empty\s+stomach)\b/.test(lower)) tags.push({ icon: "empty-stomach", label: "Empty Stomach" });
  if (/\b(khane\s+ke\s+baad|after\s+food)\b/.test(lower)) tags.push({ icon: "after-food", label: "After Food" });
  if (updates.medicine) tags.push({ icon: "medicine", label: updates.medicine });
  if (updates.department) tags.push({ icon: "department", label: updates.department });
  if (updates.room) tags.push({ icon: "room", label: `Room ${updates.room}` });
  if (/\b(dard|pain)\b/.test(lower)) tags.push({ icon: "pain", label: "Pain Check" });
  if (/\b(bukhar|fever)\b/.test(lower)) tags.push({ icon: "fever", label: "Fever Check" });
  if (/\ballerg(?:y|ies)\b/.test(lower)) tags.push({ icon: "allergy", label: "Allergy Check" });
  if (/\b(water|paani)\b/.test(lower)) tags.push({ icon: "water", label: "Water" });
  return tags;
}

export function parseVoiceTurnFallback(
  transcript: string,
  mode: CounterMode,
  phase: CounterPhase,
): VoiceTurnResponse {
  const clean = transcript.trim();
  const intent = detectIntent(clean, phase);
  const formUpdates = intent === "utterance" ? extractFormUpdates(clean, mode) : {};
  const islGloss = intent === "utterance" ? textToIslGloss(clean) : [];
  const visualTags = intent === "utterance" ? extractVisualTags(clean, formUpdates) : [];

  return {
    transcript: clean,
    formUpdates,
    islGloss,
    captionEn: clean,
    captionHi: clean,
    visualTags,
    intent,
    source: "local-fallback",
  };
}
