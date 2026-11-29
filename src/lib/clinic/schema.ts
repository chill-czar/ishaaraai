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
