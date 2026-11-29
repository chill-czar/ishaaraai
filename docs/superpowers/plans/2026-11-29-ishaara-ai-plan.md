# Ishaara AI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build **Ishaara AI**, a local-first, voice-first two-way hospital counter tablet web app in Next.js + TypeScript where staff speak Hindi/English/Hinglish to drive a live procedural ISL signing avatar and voice-fill OPD/Rx forms, while Deaf patients reply via confidence-gated webcam clinic signs or tap fallback.

**Architecture:** Single Next.js App Router T3 application (`TypeScript`, `Tailwind CSS`, `ESLint`, no database/auth bloat) running on `http://localhost:3000`. Staff speech (via mic recording, Web Speech, or Wispr Flow dictation) hits `/api/voice-turn`, which extracts OPD/Rx form updates and ISL gloss tokens using Groq/Gemini when keys are present or a deterministic Hinglish parser locally. The patient panel renders a 60fps procedural WebGL2 signing avatar (ported from `reference/avatar-sign` and extended with Indian Hospital ISL signs), bilingual captions, visual instruction icons, and a MediaPipe Hand Landmarker 8-sign + finger-count detector with confidence-gated tap fallback.

**Tech Stack:** Next.js 15 (App Router), TypeScript (strict), Tailwind CSS, Zod, Vitest, WebGL2 procedural avatar engine, `@mediapipe/tasks-vision`, Web Speech API (`speechSynthesis` / `SpeechRecognition`), optional Groq / Gemini REST APIs.

**Spec:** [docs/superpowers/specs/2026-11-29-ishaara-ai-spec.md](file:///home/jimmy/Desktop/DEV/ishaaraai/docs/superpowers/specs/2026-11-29-ishaara-ai-spec.md)

## Global Constraints

- Runs locally first (`pnpm dev` on `http://localhost:3000`) with zero required API keys (`local-fallback` mode must complete the full demo loop end-to-end).
- Staff Voice → Sign Avatar must accept arbitrary Hinglish/English sentences (known signs animate procedurally; unknown words fingerspell automatically via `FS:WORD`).
- Patient Webcam → Staff Voice must only auto-trigger on the 8 core clinic signs (`YES`, `NO`, `PAIN`, `FEVER`, `MEDICINE`, `ALLERGY`, `HELP`, `WATER`) + `1–5` finger counts when confidence `>= 0.78` is sustained for `500ms`; uncertain frames (`0.40–0.77`) must highlight top-2 tap candidates instead of guessing.
- Never write patient replies into `OpdRecord` until staff confirms (`CONFIRMING_PATIENT_REPLY` → `confirm_yes`).
- `reference/avatar-sign` is strictly a reference directory and must stay gitignored and unimported at runtime.

---

### Task 1: Scaffold T3 Next.js App, Test Harness, and Core Schemas

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.js` (or `.ts`), `eslint.config.js`, `.gitignore`, `vitest.config.ts` (via `pnpm create t3-app@latest` + Vitest setup)
- Create: `src/lib/clinic/schema.ts`
- Test: `src/lib/clinic/schema.test.ts`

**Interfaces:**
- Produces in `src/lib/clinic/schema.ts`:
  - `CounterMode = "registration" | "pharmacy"`
  - `CounterPhase = "IDLE" | "LISTENING_STAFF" | "SIGNING_TO_PATIENT" | "AWAITING_PATIENT_REPLY" | "CONFIRMING_PATIENT_REPLY" | "READBACK_FINAL"`
  - `OpdRecord`, `GlossToken`, `VisualTag`, `VoiceTurnRequest`, `VoiceTurnResponse` (Zod schemas + inferred TS types)
  - `EMPTY_OPD_RECORD: OpdRecord`

- [ ] **Step 1: Initialize git, `.gitignore`, and scaffold T3 app cleanly**

Run in `/tmp` so `create-t3-app` doesn't fail on existing `reference/` and `docs/` folders, then copy the scaffolded files into `/home/jimmy/Desktop/DEV/ishaaraai` and install `zod`, `vitest`, `@mediapipe/tasks-vision`, and `lucide-react`:

```bash
cd /home/jimmy/Desktop/DEV/ishaaraai
git init
printf "node_modules\n.next\n.env\n.env.local\nreference/\n" > .gitignore
pnpm create t3-app@latest /tmp/ishaara-t3-tmp --CI --tailwind --appRouter --eslint --noGit --noInstall
cp -rn /tmp/ishaara-t3-tmp/. /home/jimmy/Desktop/DEV/ishaaraai/
rm -rf /tmp/ishaara-t3-tmp
pnpm install
pnpm add zod lucide-react @mediapipe/tasks-vision
pnpm add -D vitest @vitejs/plugin-react
```

- [ ] **Step 2: Configure `vitest.config.ts` and `"test"` script**

Create `vitest.config.ts`:
```ts
import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
```
Add `"test": "vitest run"` to `package.json` `scripts`.

- [ ] **Step 3: Write the failing schema test**

Create `src/lib/clinic/schema.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import {
  EMPTY_OPD_RECORD,
  VoiceTurnResponseSchema,
  OpdRecordSchema,
} from "./schema";

describe("clinic schemas", () => {
  it("validates EMPTY_OPD_RECORD against OpdRecordSchema", () => {
    const parsed = OpdRecordSchema.parse(EMPTY_OPD_RECORD);
    expect(parsed.confirmedByPatient).toBe(false);
    expect(parsed.allergies).toEqual([]);
  });

  it("validates a complete VoiceTurnResponse payload", () => {
    const res = VoiceTurnResponseSchema.parse({
      transcript: "Aapka naam kya hai?",
      formUpdates: { department: "General Medicine", room: "4" },
      islGloss: [
        { gloss: "YOUR", start: 0.2, duration: 0.6 },
        { gloss: "NAME", start: 0.9, duration: 0.7 },
        { gloss: "WHAT", start: 1.7, duration: 0.7 },
      ],
      captionEn: "What is your name?",
      captionHi: "आपका नाम क्या है?",
      visualTags: [{ icon: "room", label: "Room 4" }],
      intent: "utterance",
      source: "local-fallback",
    });
    expect(res.islGloss).toHaveLength(3);
  });
});
```

- [ ] **Step 4: Run test to verify it fails**

Run: `pnpm test src/lib/clinic/schema.test.ts`
Expected: FAIL (`Cannot find module './schema'`).

- [ ] **Step 5: Implement `src/lib/clinic/schema.ts`**

```ts
import { z } from "zod";

export const CounterModeSchema = z.enum(["registration", "pharmacy"]);
export type CounterMode = z.infer<typeof CounterModeSchema>;

export const CounterPhaseSchema = z.enum([
  "IDLE",
  "LISTENING_STAFF",
  "SIGNING_TO_PATIENT",
  "AWAITING_PATIENT_REPLY",
  "CONFIRMING_PATIENT_REPLY",
  "READBACK_FINAL",
]);
export type CounterPhase = z.infer<typeof CounterPhaseSchema>;

export const OpdRecordSchema = z.object({
  patientName: z.string().default(""),
  age: z.string().default(""),
  chiefComplaint: z.string().default(""),
  painScaleOrDays: z.string().default(""),
  allergies: z.array(z.string()).default([]),
  department: z.string().default(""),
  room: z.string().default(""),
  medicine: z.string().default(""),
  dosageTiming: z.string().default(""),
  instructions: z.string().default(""),
  confirmedByPatient: z.boolean().default(false),
});
export type OpdRecord = z.infer<typeof OpdRecordSchema>;

export const EMPTY_OPD_RECORD: OpdRecord = {
  patientName: "",
  age: "",
  chiefComplaint: "",
  painScaleOrDays: "",
  allergies: [],
  department: "",
  room: "",
  medicine: "",
  dosageTiming: "",
  instructions: "",
  confirmedByPatient: false,
};

export const GlossTokenSchema = z.object({
  gloss: z.string().min(1),
  start: z.number().nonnegative(),
  duration: z.number().positive(),
});
export type GlossToken = z.infer<typeof GlossTokenSchema>;

export const VisualTagSchema = z.object({
  icon: z.enum([
    "morning",
    "night",
    "empty-stomach",
    "after-food",
    "medicine",
    "room",
    "department",
    "pain",
    "fever",
    "allergy",
    "water",
  ]),
  label: z.string().min(1),
});
export type VisualTag = z.infer<typeof VisualTagSchema>;

export const VoiceIntentSchema = z.enum([
  "utterance",
  "confirm_yes",
  "confirm_no",
  "trigger_readback",
]);
export type VoiceIntent = z.infer<typeof VoiceIntentSchema>;

export const VoiceTurnRequestSchema = z.object({
  transcript: z.string().optional(),
  audioBase64: z.string().optional(),
  mimeType: z.string().optional(),
  mode: CounterModeSchema.default("registration"),
  phase: CounterPhaseSchema.default("IDLE"),
  currentRecord: OpdRecordSchema.default(EMPTY_OPD_RECORD),
});
export type VoiceTurnRequest = z.infer<typeof VoiceTurnRequestSchema>;

export const VoiceTurnResponseSchema = z.object({
  transcript: z.string(),
  formUpdates: OpdRecordSchema.partial(),
  islGloss: z.array(GlossTokenSchema),
  captionEn: z.string(),
  captionHi: z.string(),
  visualTags: z.array(VisualTagSchema),
  intent: VoiceIntentSchema,
  source: z.enum(["groq", "gemini", "local-fallback"]),
});
export type VoiceTurnResponse = z.infer<typeof VoiceTurnResponseSchema>;
```

- [ ] **Step 6: Run test and commit**

Run: `pnpm test src/lib/clinic/schema.test.ts`
Expected: PASS (2 tests).
```bash
git add .gitignore package.json pnpm-lock.yaml tsconfig.json next.config.* eslint.config.* postcss.config.* vitest.config.ts src/
git commit -m "chore: scaffold T3 Next.js app and define clinic schemas"
```

---

### Task 2: Deterministic Hinglish Parser & ISL Gloss Builder

**Files:**
- Create: `src/lib/clinic/fallback-parser.ts`
- Test: `src/lib/clinic/fallback-parser.test.ts`

**Interfaces:**
- Consumes: `OpdRecord`, `CounterMode`, `CounterPhase`, `VoiceTurnResponse` from `src/lib/clinic/schema.ts`
- Produces:
  - `HOSPITAL_SIGN_WORDS: ReadonlySet<string>`
  - `textToIslGloss(text: string): GlossToken[]`
  - `parseVoiceTurnFallback(transcript: string, mode: CounterMode, phase: CounterPhase): VoiceTurnResponse`

- [ ] **Step 1: Write the failing parser tests**

Create `src/lib/clinic/fallback-parser.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { parseVoiceTurnFallback, textToIslGloss } from "./fallback-parser";

describe("Hinglish fallback parser & ISL gloss builder", () => {
  it("converts Hinglish instructions into ISL gloss tokens with fingerspelling fallback", () => {
    const tokens = textToIslGloss("Ramesh kal subah khali pet aana");
    const glosses = tokens.map((t) => t.gloss);
    expect(glosses).toContain("TOMORROW");
    expect(glosses).toContain("MORNING");
    expect(glosses).toContain("EMPTY-STOMACH");
    expect(glosses).toContain("COME");
    expect(glosses).toContain("FS:RAMESH");
  });

  it("extracts patient name, age, department, room, and timing from Hinglish registration speech", () => {
    const res = parseVoiceTurnFallback(
      "Patient Ramesh Kumar, age 34, General Medicine Room 4, kal subah khali pet aana",
      "registration",
      "IDLE",
    );
    expect(res.intent).toBe("utterance");
    expect(res.formUpdates.patientName).toBe("Ramesh Kumar");
    expect(res.formUpdates.age).toBe("34");
    expect(res.formUpdates.department).toBe("General Medicine");
    expect(res.formUpdates.room).toBe("4");
    expect(res.visualTags.some((t) => t.icon === "empty-stomach")).toBe(true);
    expect(res.visualTags.some((t) => t.icon === "morning")).toBe(true);
  });

  it("recognizes confirmation yes/no during CONFIRMING_PATIENT_REPLY phase", () => {
    const yesRes = parseVoiceTurnFallback("Haan sahi hai", "registration", "CONFIRMING_PATIENT_REPLY");
    expect(yesRes.intent).toBe("confirm_yes");

    const noRes = parseVoiceTurnFallback("Nahi galat hai", "registration", "CONFIRMING_PATIENT_REPLY");
    expect(noRes.intent).toBe("confirm_no");
  });

  it("recognizes readback trigger phrase", () => {
    const res = parseVoiceTurnFallback("Read back instructions please", "pharmacy", "IDLE");
    expect(res.intent).toBe("trigger_readback");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test src/lib/clinic/fallback-parser.test.ts`
Expected: FAIL (`Cannot find module './fallback-parser'`).

- [ ] **Step 3: Implement `src/lib/clinic/fallback-parser.ts`**

```ts
import type {
  CounterMode,
  CounterPhase,
  GlossToken,
  OpdRecord,
  VisualTag,
  VoiceIntent,
  VoiceTurnResponse,
} from "./schema";

export const HOSPITAL_SIGN_WORDS = new Set([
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

function extractFormUpdates(transcript: string, mode: CounterMode): Partial<OpdRecord> {
  const updates: Partial<OpdRecord> = {};

  const nameMatch = transcript.match(/(?:patient|name|naam)\s+(?:is\s+|hai\s+)?([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/i);
  if (nameMatch?.[1]) {
    updates.patientName = nameMatch[1].replace(/\b(?:age|umar|room)\b.*$/i, "").trim();
  }

  const ageMatch = transcript.match(/(?:age|umar)\s*(?:is\s*)?(\d{1,3})/i);
  if (ageMatch?.[1]) updates.age = ageMatch[1];

  const roomMatch = transcript.match(/room\s*(?:no\.?|number)?\s*(\d+[a-z]?)/i);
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
    if (transcript.toLowerCase().includes(dept.toLowerCase())) {
      updates.department = dept;
      break;
    }
  }

  const medMatch = transcript.match(/\b(Paracetamol|Azithromycin|Amoxicillin|Metformin|Ibuprofen|ORS|Cetirizine)(?:\s+\d+\s*mg)?\b/i);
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
```

- [ ] **Step 4: Run test and commit**

Run: `pnpm test src/lib/clinic/fallback-parser.test.ts`
Expected: PASS (4 tests).
```bash
git add src/lib/clinic/fallback-parser.ts src/lib/clinic/fallback-parser.test.ts
git commit -m "feat: add Hinglish fallback parser and ISL gloss builder"
```

---

### Task 3: Conversation & Confirmation State Machine

**Files:**
- Create: `src/lib/clinic/state-machine.ts`
- Test: `src/lib/clinic/state-machine.test.ts`

**Interfaces:**
- Consumes: `CounterMode`, `CounterPhase`, `GlossToken`, `OpdRecord`, `VisualTag`, `EMPTY_OPD_RECORD` from `src/lib/clinic/schema.ts`
- Produces:
  - `PendingPatientReply`: `{ label: string; field: "chiefComplaint" | "painScaleOrDays" | "allergies" | "confirmedByPatient"; value: string; source: "camera" | "tap" }`
  - `CounterState`, `CounterEvent`
  - `INITIAL_COUNTER_STATE: CounterState`
  - `counterReducer(state: CounterState, event: CounterEvent): CounterState`

- [ ] **Step 1: Write the failing state machine tests**

Create `src/lib/clinic/state-machine.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { counterReducer, INITIAL_COUNTER_STATE } from "./state-machine";

describe("counterReducer state machine", () => {
  it("transitions IDLE -> LISTENING_STAFF -> SIGNING_TO_PATIENT -> AWAITING_PATIENT_REPLY", () => {
    let s = counterReducer(INITIAL_COUNTER_STATE, { type: "START_LISTENING" });
    expect(s.phase).toBe("LISTENING_STAFF");

    s = counterReducer(s, {
      type: "STAFF_TURN_RESOLVED",
      transcript: "Kya takleef hai?",
      captionEn: "What problem are you having?",
      captionHi: "क्या तकलीफ है?",
      islGloss: [{ gloss: "PAIN", start: 0.2, duration: 0.7 }],
      visualTags: [{ icon: "pain", label: "Pain Check" }],
      formUpdates: { department: "General Medicine" },
    });
    expect(s.phase).toBe("SIGNING_TO_PATIENT");
    expect(s.record.department).toBe("General Medicine");

    s = counterReducer(s, { type: "AVATAR_FINISHED" });
    expect(s.phase).toBe("AWAITING_PATIENT_REPLY");
  });

  it("holds patient reply in pending confirmation until staff confirms or rejects", () => {
    const awaiting = { ...INITIAL_COUNTER_STATE, phase: "AWAITING_PATIENT_REPLY" as const };
    const pending = counterReducer(awaiting, {
      type: "PATIENT_REPLIED",
      reply: { label: "Stomach Pain", field: "chiefComplaint", value: "Stomach Pain", source: "camera" },
    });
    expect(pending.phase).toBe("CONFIRMING_PATIENT_REPLY");
    expect(pending.record.chiefComplaint).toBe("");

    const rejected = counterReducer(pending, { type: "STAFF_REJECT_REPLY" });
    expect(rejected.phase).toBe("AWAITING_PATIENT_REPLY");
    expect(rejected.record.chiefComplaint).toBe("");

    const confirmed = counterReducer(pending, { type: "STAFF_CONFIRM_REPLY" });
    expect(confirmed.phase).toBe("IDLE");
    expect(confirmed.record.chiefComplaint).toBe("Stomach Pain");
  });

  it("marks OPD record confirmedByPatient when patient replies YES in READBACK_FINAL", () => {
    const readback = { ...INITIAL_COUNTER_STATE, phase: "READBACK_FINAL" as const };
    const done = counterReducer(readback, {
      type: "PATIENT_REPLIED",
      reply: { label: "Yes, Confirmed", field: "confirmedByPatient", value: "YES", source: "camera" },
    });
    expect(done.record.confirmedByPatient).toBe(true);
    expect(done.phase).toBe("IDLE");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test src/lib/clinic/state-machine.test.ts`
Expected: FAIL (`Cannot find module './state-machine'`).

- [ ] **Step 3: Implement `src/lib/clinic/state-machine.ts`**

```ts
import {
  EMPTY_OPD_RECORD,
  type CounterMode,
  type CounterPhase,
  type GlossToken,
  type OpdRecord,
  type VisualTag,
} from "./schema";

export interface PendingPatientReply {
  label: string;
  field: "chiefComplaint" | "painScaleOrDays" | "allergies" | "confirmedByPatient";
  value: string;
  source: "camera" | "tap";
}

export interface ConversationEntry {
  id: string;
  speaker: "staff" | "patient" | "system";
  text: string;
}

export interface CounterState {
  mode: CounterMode;
  phase: CounterPhase;
  record: OpdRecord;
  activeGloss: GlossToken[];
  captionEn: string;
  captionHi: string;
  visualTags: VisualTag[];
  pendingReply: PendingPatientReply | null;
  log: ConversationEntry[];
}

export const INITIAL_COUNTER_STATE: CounterState = {
  mode: "registration",
  phase: "IDLE",
  record: EMPTY_OPD_RECORD,
  activeGloss: [],
  captionEn: "Ready for staff voice...",
  captionHi: "बोलने के लिए तैयार...",
  visualTags: [],
  pendingReply: null,
  log: [],
};

export type CounterEvent =
  | { type: "SET_MODE"; mode: CounterMode }
  | { type: "START_LISTENING" }
  | { type: "CANCEL_LISTENING" }
  | {
      type: "STAFF_TURN_RESOLVED";
      transcript: string;
      captionEn: string;
      captionHi: string;
      islGloss: GlossToken[];
      visualTags: VisualTag[];
      formUpdates: Partial<OpdRecord>;
    }
  | { type: "AVATAR_FINISHED" }
  | { type: "PATIENT_REPLIED"; reply: PendingPatientReply }
  | { type: "STAFF_CONFIRM_REPLY" }
  | { type: "STAFF_REJECT_REPLY" }
  | { type: "START_READBACK"; captionEn: string; captionHi: string; islGloss: GlossToken[]; visualTags: VisualTag[] }
  | { type: "RESET" };

function appendLog(log: ConversationEntry[], speaker: ConversationEntry["speaker"], text: string): ConversationEntry[] {
  return [...log, { id: `${Date.now()}-${log.length}`, speaker, text }];
}

function mergeRecord(current: OpdRecord, updates: Partial<OpdRecord>): OpdRecord {
  const nextAllergies = updates.allergies
    ? Array.from(new Set([...current.allergies, ...updates.allergies]))
    : current.allergies;
  return { ...current, ...updates, allergies: nextAllergies };
}

export function counterReducer(state: CounterState, event: CounterEvent): CounterState {
  switch (event.type) {
    case "SET_MODE":
      return { ...state, mode: event.mode };
    case "START_LISTENING":
      return { ...state, phase: "LISTENING_STAFF" };
    case "CANCEL_LISTENING":
      return { ...state, phase: state.pendingReply ? "CONFIRMING_PATIENT_REPLY" : "IDLE" };
    case "STAFF_TURN_RESOLVED":
      return {
        ...state,
        phase: event.islGloss.length > 0 ? "SIGNING_TO_PATIENT" : "AWAITING_PATIENT_REPLY",
        record: mergeRecord(state.record, event.formUpdates),
        activeGloss: event.islGloss,
        captionEn: event.captionEn,
        captionHi: event.captionHi,
        visualTags: event.visualTags,
        log: appendLog(state.log, "staff", event.transcript),
      };
    case "AVATAR_FINISHED":
      if (state.phase === "READBACK_FINAL") return state;
      return { ...state, phase: "AWAITING_PATIENT_REPLY" };
    case "PATIENT_REPLIED": {
      if (state.phase === "READBACK_FINAL" && event.reply.field === "confirmedByPatient") {
        const confirmed = event.reply.value.toUpperCase() === "YES";
        return {
          ...state,
          phase: confirmed ? "IDLE" : "AWAITING_PATIENT_REPLY",
          record: { ...state.record, confirmedByPatient: confirmed },
          pendingReply: null,
          log: appendLog(state.log, "patient", confirmed ? "Confirmed instructions (YES)" : "Requested clarification (NO)"),
        };
      }
      return {
        ...state,
        phase: "CONFIRMING_PATIENT_REPLY",
        pendingReply: event.reply,
        log: appendLog(state.log, "patient", `${event.reply.label} (${event.reply.source})`),
      };
    }
    case "STAFF_CONFIRM_REPLY": {
      if (!state.pendingReply) return { ...state, phase: "IDLE" };
      const { field, value } = state.pendingReply;
      let nextRecord = state.record;
      if (field === "allergies") {
        nextRecord = mergeRecord(state.record, { allergies: [value] });
      } else if (field === "confirmedByPatient") {
        nextRecord = { ...state.record, confirmedByPatient: value === "YES" };
      } else {
        nextRecord = { ...state.record, [field]: value };
      }
      return {
        ...state,
        phase: "IDLE",
        record: nextRecord,
        pendingReply: null,
        log: appendLog(state.log, "system", `Confirmed: ${state.pendingReply.label}`),
      };
    }
    case "STAFF_REJECT_REPLY":
      return {
        ...state,
        phase: "AWAITING_PATIENT_REPLY",
        pendingReply: null,
        log: appendLog(state.log, "system", "Reply rejected — awaiting patient retry"),
      };
    case "START_READBACK":
      return {
        ...state,
        phase: "READBACK_FINAL",
        activeGloss: event.islGloss,
        captionEn: event.captionEn,
        captionHi: event.captionHi,
        visualTags: event.visualTags,
        log: appendLog(state.log, "system", `Readback: ${event.captionEn}`),
      };
    case "RESET":
      return { ...INITIAL_COUNTER_STATE, mode: state.mode };
  }
}
```

- [ ] **Step 4: Run test and commit**

Run: `pnpm test src/lib/clinic/state-machine.test.ts`
Expected: PASS (3 tests).
```bash
git add src/lib/clinic/state-machine.ts src/lib/clinic/state-machine.test.ts
git commit -m "feat: implement conversation and confirmation state machine"
```

---

### Task 4: Procedural WebGL2 ISL Avatar Engine & Hospital Lexicon

**Files:**
- Create: `src/lib/avatar/rig.ts` (ported from `reference/avatar-sign/packages/player/src/engine/rig.ts`)
- Create: `src/lib/avatar/shader.ts` (ported from `reference/avatar-sign/packages/player/src/engine/shader.ts`)
- Create: `src/lib/avatar/avatars.ts` (ported from `reference/avatar-sign/packages/player/src/avatars.ts`)
- Create: `src/lib/avatar/isl-lexicon.ts` (registers Indian Hospital ISL pose specs into `LEXM` via `compile`)
- Create: `src/lib/avatar/timeline.ts` (ported & typed against `GlossToken[]`)
- Create: `src/lib/avatar/player.ts` (ported `createAvatarPlayer` without external workspace deps)
- Test: `src/lib/avatar/timeline.test.ts`

**Interfaces:**
- Consumes: `GlossToken` from `src/lib/clinic/schema.ts`
- Produces:
  - `unitsFor(gloss: string): Unit[]`
  - `naturalDuration(gloss: string): number`
  - `buildTimeline(signs: GlossToken[]): Timeline`
  - `knownSigns(): string[]`
  - `createAvatarPlayer(container: HTMLElement, opts?: AvatarPlayerOptions): AvatarPlayer`

- [ ] **Step 1: Port engine files (`rig.ts`, `shader.ts`, `avatars.ts`) and create `isl-lexicon.ts`**

Copy `reference/avatar-sign/packages/player/src/engine/rig.ts` → `src/lib/avatar/rig.ts`, `shader.ts` → `src/lib/avatar/shader.ts`, and `avatars.ts` → `src/lib/avatar/avatars.ts`.
Create `src/lib/avatar/isl-lexicon.ts` adding/verifying Indian hospital ISL entries in `LEXM` and `GLOSS` before `timeline.ts` compiles them:
```ts
import { GLOSS, LEXM, SIGNS, compile, signOf } from "./rig";

const HOSPITAL_ISL_LEXM: Record<string, string> = {
  FEVER: "FLAT FH:th U.B T1",
  ALLERGY: "FIVE NS:th F.M >FIVE Out",
  STOMACH: "FLAT ST:th U.M Cw",
  "EMPTY-STOMACH": "BENT ST:th F.D Dn",
  "AFTER-FOOD": "FO MO:th U.M T2 | b:FLAT:N.U",
  TABLET: "NO1 MO:th U.M In",
  ROOM: "FLAT P U.M Out | 2",
  DEPARTMENT: "D N F.M Out | 2",
  MORNING: "FLAT WR U.F Up | b:FLAT:U.B",
  NIGHT: "BENT N F.D Dn | b:FLAT:N.D",
};

const HOSPITAL_GLOSS_ALIASES: Record<string, string> = {
  BUKHAR: "FEVER",
  DARD: "PAIN",
  DAWAI: "MEDICINE",
  GOLI: "TABLET",
  PAANI: "WATER",
  SUBAH: "MORNING",
  RAAT: "NIGHT",
};

export function registerHospitalIslLexicon(): void {
  Object.assign(LEXM, HOSPITAL_ISL_LEXM);
  Object.assign(GLOSS, HOSPITAL_GLOSS_ALIASES);
  for (const [key, spec] of Object.entries(HOSPITAL_ISL_LEXM)) {
    if (!SIGNS[key]) {
      SIGNS[key] = compile(spec);
    }
  }
}

export function resolveHospitalSign(gloss: string): string | undefined {
  registerHospitalIslLexicon();
  return signOf(gloss);
}
```
*(Verify during implementation that location/handshape tokens like `FH`, `NS`, `ST`, `MO`, `WR`, `P`, `N` exist in `rig.ts` `compile()` table; adjust any token to valid `rig.ts` location codes if needed so `compile()` never throws.)*

- [ ] **Step 2: Write the failing timeline & lexicon test**

Create `src/lib/avatar/timeline.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { buildTimeline, knownSigns, unitsFor } from "./timeline";
import { HN } from "./rig";

describe("ISL avatar timeline and hospital lexicon", () => {
  it("resolves every core hospital sign without fingerspelling", () => {
    const core = ["PAIN", "FEVER", "ALLERGY", "MEDICINE", "YES", "NO", "HELP", "WATER", "ROOM", "MORNING", "EMPTY-STOMACH"];
    for (const word of core) {
      const units = unitsFor(word);
      expect(units[0]).toHaveProperty("sign");
    }
    expect(knownSigns().length).toBeGreaterThan(50);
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
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `pnpm test src/lib/avatar/timeline.test.ts`
Expected: FAIL (`Cannot find module './timeline'`).

- [ ] **Step 4: Implement `src/lib/avatar/timeline.ts` and `src/lib/avatar/player.ts`**

Adapt `reference/avatar-sign/packages/player/src/timeline.ts` into `src/lib/avatar/timeline.ts` (calling `registerHospitalIslLexicon()` at module load, and accepting `GlossToken[]` directly in `buildTimeline(signs: GlossToken[])`).
Adapt `reference/avatar-sign/packages/player/src/index.ts` into `src/lib/avatar/player.ts` using `buildTimeline(signs)` in `load(signs: GlossToken[])`.

- [ ] **Step 5: Run test and commit**

Run: `pnpm test src/lib/avatar/timeline.test.ts`
Expected: PASS (2 tests).
```bash
git add src/lib/avatar/
git commit -m "feat: port procedural WebGL2 avatar engine and add hospital ISL lexicon"
```

---

### Task 5: In-Browser Patient Sign Classifier & Confidence Gate

**Files:**
- Create: `src/lib/vision/classifier.ts`
- Create: `src/lib/vision/useSignDetector.ts`
- Test: `src/lib/vision/classifier.test.ts`

**Interfaces:**
- Consumes: `PendingPatientReply` from `src/lib/clinic/state-machine.ts`
- Produces:
  - `ClinicSignId = "YES" | "NO" | "PAIN" | "FEVER" | "MEDICINE" | "ALLERGY" | "HELP" | "WATER" | "COUNT_1" | "COUNT_2" | "COUNT_3" | "COUNT_4" | "COUNT_5"`
  - `LandmarkPoint = { x: number; y: number; z: number }`
  - `ClassificationResult = { label: ClinicSignId | null; confidence: number; candidates: ClinicSignId[]; reply?: PendingPatientReply }`
  - `classifyHandLandmarks(landmarks: LandmarkPoint[], secondHand?: LandmarkPoint[]): ClassificationResult`

- [ ] **Step 1: Write the failing classifier tests**

Create `src/lib/vision/classifier.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { classifyHandLandmarks, type LandmarkPoint } from "./classifier";

function makeBaseHand(): LandmarkPoint[] {
  // 21 landmarks: wrist at (0.5, 0.8), MCPs around y=0.6, curled tips by default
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
  pts[2] = { x: 0.38, y: 0.72, z: 0 };
  pts[3] = { x: 0.35, y: 0.68, z: 0 };
  pts[4] = { x: 0.38, y: 0.64, z: 0 };
  return pts;
}

describe("clinic hand sign classifier", () => {
  it("detects PAIN when only index finger is extended horizontally/pointing inward", () => {
    const h = makeBaseHand();
    h[8] = { x: 0.42, y: 0.38, z: 0 }; // index extended high
    // other tips curled below PIP
    h[12] = { x: 0.48, y: 0.68, z: 0 };
    h[16] = { x: 0.54, y: 0.68, z: 0 };
    h[20] = { x: 0.60, y: 0.69, z: 0 };
    const res = classifyHandLandmarks(h);
    expect(res.label).toBe("COUNT_1");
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
  });

  it("returns label: null with fallback candidates for ambiguous poses", () => {
    const h = makeBaseHand(); // half-curled ambiguous hand
    const res = classifyHandLandmarks(h);
    expect(res.label).toBeNull();
    expect(res.candidates.length).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test src/lib/vision/classifier.test.ts`
Expected: FAIL (`Cannot find module './classifier'`).

- [ ] **Step 3: Implement `src/lib/vision/classifier.ts` and `src/lib/vision/useSignDetector.ts`**

`src/lib/vision/classifier.ts`:
- Compute finger extension states (`thumbUp`, `thumbOut`, `index`, `middle`, `ring`, `pinky`) and hand height (`wristY = landmarks[0].y`).
- Map distinct geometric signatures with explicit confidence scores:
  - `FEVER`: 4–5 fingers open AND `wristY < 0.50` (hand raised to forehead zone) → `0.86`
  - `HELP`: 5 fingers open AND `secondHand` present below (or open palm in mid zone `0.50 <= wristY <= 0.72` with spread fingers) → `0.83` (or `COUNT_5` if neutral)
  - `YES`: `thumbUp` only, all 4 fingers curled → `0.88`
  - `NO`: `index` + `middle` pinched/extended sideways or closed fist shake (`0` fingers, thumb across) → `0.82`
  - `WATER`: `index` + `middle` + `ring` (`W` shape, 3 fingers up) near upper zone (`wristY < 0.65`) → `0.85` (else `COUNT_3`)
  - `PAIN`: two hands' index fingers near each other (`secondHand` present and index tips within `0.14` distance) OR index+pinky/tense pinch near chest (`y > 0.55`) → `0.84`
  - `MEDICINE`: thumb-index-middle pinch/cupped (`dist(4, 8) < 0.06` with palm facing mid/upper) → `0.81`
  - `ALLERGY`: `index` + `pinky` extended (warning/horns) or crossed two hands → `0.82`
  - `COUNT_1`..`COUNT_5`: exact extended finger counts when not matched by a higher-priority clinic pose (`1` → `COUNT_1`, `2` → `COUNT_2`, `4` → `COUNT_4`, `5` → `COUNT_5`).
- Gate: only set `label` and `reply` when top score `>= 0.78`; otherwise `label: null` and return top 2 `candidates` for tap fallback.

`src/lib/vision/useSignDetector.ts`:
- React client hook loading MediaPipe `HandLandmarker` (`@mediapipe/tasks-vision`), drawing live landmarks onto an overlay `<canvas>`, running `classifyHandLandmarks`, and enforcing a `500ms` continuous hold timer before invoking `onConfirmedSign(reply)`.

- [ ] **Step 4: Run test and commit**

Run: `pnpm test src/lib/vision/classifier.test.ts`
Expected: PASS (4 tests).
```bash
git add src/lib/vision/
git commit -m "feat: add confidence-gated clinic hand sign classifier and detector hook"
```

---

### Task 6: Unified Voice-Turn API Route (`/api/voice-turn`)

**Files:**
- Create: `src/app/api/voice-turn/route.ts`
- Test: `src/app/api/voice-turn/route.test.ts`

**Interfaces:**
- Consumes: `VoiceTurnRequestSchema`, `VoiceTurnResponseSchema` (`src/lib/clinic/schema.ts`), `parseVoiceTurnFallback` (`src/lib/clinic/fallback-parser.ts`), `HOSPITAL_SIGN_WORDS`
- Produces: `POST(req: Request): Promise<Response>` returning JSON matching `VoiceTurnResponseSchema`

- [ ] **Step 1: Write the failing API route test**

Create `src/app/api/voice-turn/route.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { POST } from "./route";
import { EMPTY_OPD_RECORD, VoiceTurnResponseSchema } from "@/lib/clinic/schema";

describe("POST /api/voice-turn", () => {
  it("returns valid VoiceTurnResponse in local fallback mode without API keys", async () => {
    const req = new Request("http://localhost:3000/api/voice-turn", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        transcript: "Patient Anita Sharma, age 28, ENT Room 2, kal subah khali pet aana",
        mode: "registration",
        phase: "IDLE",
        currentRecord: EMPTY_OPD_RECORD,
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = VoiceTurnResponseSchema.parse(await res.json());
    expect(json.source).toBe("local-fallback");
    expect(json.formUpdates.patientName).toBe("Anita Sharma");
    expect(json.formUpdates.room).toBe("2");
    expect(json.islGloss.length).toBeGreaterThan(0);
  });

  it("returns 400 when neither transcript nor audioBase64 is provided", async () => {
    const req = new Request("http://localhost:3000/api/voice-turn", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "registration", phase: "IDLE", currentRecord: EMPTY_OPD_RECORD }),
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test src/app/api/voice-turn/route.test.ts`
Expected: FAIL (`Cannot find module './route'`).

- [ ] **Step 3: Implement `src/app/api/voice-turn/route.ts`**

- Parse body with `VoiceTurnRequestSchema`.
- If `audioBase64` is provided and `process.env.GROQ_API_KEY` exists, transcribe via Groq `whisper-large-v3-turbo` (`/openai/v1/audio/transcriptions`); else if `process.env.GEMINI_API_KEY` exists, send inline audio + prompt to `gemini-2.5-flash` (`generativelanguage.googleapis.com`).
- When `transcript` is ready and `GROQ_API_KEY` or `GEMINI_API_KEY` exists, request strict JSON matching `{ formUpdates, islGlossWords, captionEn, captionHi, visualTags, intent }`, map `islGlossWords` through `textToIslGloss` timing, and validate with `VoiceTurnResponseSchema`.
- On missing keys or provider error, return `parseVoiceTurnFallback(transcript, mode, phase)` with HTTP 200 so local testing never breaks.

- [ ] **Step 4: Run test and commit**

Run: `pnpm test src/app/api/voice-turn/route.test.ts`
Expected: PASS (2 tests).
```bash
git add src/app/api/voice-turn/
git commit -m "feat: add /api/voice-turn route with cloud NLU and local fallback"
```

---

### Task 7: Browser Voice Output (TTS) and Voice-First Input Hook

**Files:**
- Create: `src/lib/voice/tts.ts`
- Create: `src/lib/voice/useVoiceInput.ts`

**Interfaces:**
- Produces:
  - `speakText(text: string, lang?: "en-IN" | "hi-IN"): Promise<void>`
  - `stopSpeaking(): void`
  - `useVoiceInput({ onTranscript, autoListen }): { isListening, supportsSpeechApi, draftText, setDraftText, startListening, stopListening, submitText, inputRef }`

- [ ] **Step 1: Implement `src/lib/voice/tts.ts`**

Wrap `window.speechSynthesis` safely (no-op on SSR), prefer `en-IN` or `hi-IN` voices, cancel stale utterances before speaking, and resolve the returned Promise on `onend` or timeout fallback (`Math.max(1500, text.length * 80)` ms) so callers can auto-arm listening right after the prompt finishes speaking.

- [ ] **Step 2: Implement `src/lib/voice/useVoiceInput.ts`**

Provide three unified input paths inside one hook:
1. `MediaRecorder` mic capture when cloud STT is enabled (falls back gracefully if denied or unavailable).
2. Browser `SpeechRecognition` / `webkitSpeechRecognition` (`lang = "en-IN"`, `interimResults = true`) for zero-key live speech-to-text.
3. Auto-focused Wispr Flow-compatible input ref (`inputRef`) + `Space` hold / `Enter` submit so OS-level Wispr dictation drops straight into the counter turn.

- [ ] **Step 3: Type-check and commit**

Run: `pnpm exec tsc --noEmit`
Expected: 0 errors.
```bash
git add src/lib/voice/
git commit -m "feat: add browser TTS readback and Wispr-compatible voice input hook"
```

---

### Task 8: Split-Screen Hospital Counter Tablet UI & Local E2E Verification

**Files:**
- Create: `src/components/AvatarStage.tsx` (mounts `createAvatarPlayer` and drives `requestAnimationFrame` clock over `activeGloss`)
- Create: `src/components/SignCameraCard.tsx` (webcam feed + landmark overlay + 500ms confidence ring + top-2 tap candidate highlighting)
- Create: `src/components/ClinicTapGrid.tsx` (1-tap fallback buttons for `Stomach Pain`, `Fever`, `Allergy`, `Yes`, `No`, `Medicine`, `Help`, `Water`, `1–5`)
- Create: `src/components/StaffPanel.tsx` (Push-to-Talk mic, Wispr-ready command bar, Spoken Confirmation banner, quick Hinglish demo utterance buttons)
- Create: `src/components/OpdSlipCard.tsx` (live voice-filled OPD/Rx card with highlight animation on updated fields + Readback button)
- Create: `src/components/CounterWorkspace.tsx` (connects `counterReducer`, `/api/voice-turn`, `speakText`, and patient/staff split layout + Patient Flip View toggle)
- Modify: `src/app/page.tsx`

- [ ] **Step 1: Build Patient UI components (`AvatarStage.tsx`, `SignCameraCard.tsx`, `ClinicTapGrid.tsx`)**
- [ ] **Step 2: Build Staff UI components (`StaffPanel.tsx`, `OpdSlipCard.tsx`, `CounterWorkspace.tsx`) and wire `src/app/page.tsx`**
- [ ] **Step 3: Run full test suite + production typecheck/lint/build**

Run:
```bash
pnpm test
pnpm exec tsc --noEmit
pnpm lint
pnpm build
```
Expected: All unit/integration tests PASS, 0 TypeScript errors, clean ESLint, clean Next.js production build.

- [ ] **Step 4: Local live browser verification**

Start `pnpm dev`, open `http://localhost:3000`, and verify the complete loop end-to-end:
1. Trigger/speak `"Aapka naam kya hai? Kya takleef hai?"` → Avatar signs `YOUR NAME WHAT | PAIN SICK WHAT`, Hindi+English captions appear.
2. Sign or tap `Stomach Pain` → App speaks `"Patient says: Stomach Pain. Correct?"` and awaits staff confirmation.
3. Confirm with `"Yes"` → `Chief Complaint` updates on OPD Slip.
4. Speak `"Patient Ramesh Kumar, age 34, General Medicine Room 4, kal subah khali pet aana"` → OPD Slip fields populate automatically + visual tags (`Morning`, `Empty Stomach`, `Room 4`, `General Medicine`) appear.
5. Trigger Readback → App speaks & signs instructions → Patient confirms `YES` → OPD Slip marked `Confirmed`.

- [ ] **Step 5: Commit UI and final verified build**

```bash
git add src/components/ src/app/page.tsx
git commit -m "feat: build split-screen voice-first Ishaara AI counter UI"
```
