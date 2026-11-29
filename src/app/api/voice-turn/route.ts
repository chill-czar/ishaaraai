import { z } from "zod";
import {
  HOSPITAL_SIGN_WORDS,
  parseVoiceTurnFallback,
  textToIslGloss,
} from "@/lib/clinic/fallback-parser";
import {
  OpdRecordSchema,
  type CounterMode,
  type CounterPhase,
  type OpdRecord,
  VisualTagSchema,
  VoiceIntentSchema,
  VoiceTurnRequestSchema,
  VoiceTurnResponseSchema,
  type VoiceTurnResponse,
} from "@/lib/clinic/schema";

const GROQ_STT_URL = "https://api.groq.com/openai/v1/audio/transcriptions";
const GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";
const GEMINI_FLASH_URL =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";

const CloudNluOutputSchema = z.object({
  formUpdates: OpdRecordSchema.partial().default({}),
  islGlossWords: z.array(z.string().min(1)).default([]),
  captionEn: z.string().default(""),
  captionHi: z.string().default(""),
  visualTags: z.array(VisualTagSchema).default([]),
  intent: VoiceIntentSchema.default("utterance"),
});

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

function stripBase64DataPrefix(raw: string): string {
  return raw.replace(/^data:[^,]+;base64,/i, "").trim();
}

function getFileExtension(mimeType: string): string {
  if (mimeType.includes("wav")) return "wav";
  if (mimeType.includes("mp4") || mimeType.includes("m4a")) return "m4a";
  if (mimeType.includes("ogg")) return "ogg";
  if (mimeType.includes("mpeg") || mimeType.includes("mp3")) return "mp3";
  return "webm";
}

function stripNullishRecordFields(raw: unknown): Record<string, unknown> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return {};
  }
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (value !== null && value !== undefined) {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

function extractJsonObject(rawText: string): unknown {
  const trimmed = rawText.trim();
  const fencedMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const candidate = fencedMatch?.[1]?.trim() ?? trimmed;
  return JSON.parse(candidate) as unknown;
}

function buildNluPrompt(
  transcript: string,
  mode: CounterMode,
  phase: CounterPhase,
  currentRecord: OpdRecord,
): string {
  const knownSigns = Array.from(HOSPITAL_SIGN_WORDS).join(", ");
  return [
    "You are an Indian hospital OPD / Pharmacy desk NLU assistant for Deaf patient communication.",
    `Counter mode: ${mode}`,
    `Current conversation phase: ${phase}`,
    'Intent rule: return "confirm_yes" or "confirm_no" ONLY when Current conversation phase is "CONFIRMING_PATIENT_REPLY"; otherwise return "trigger_readback" (for read-back / repeat-slip requests) or "utterance".',
    `Current OPD record: ${JSON.stringify(currentRecord)}`,
    `Known ISL hospital sign words: ${knownSigns}`,
    "Return ONLY valid JSON matching this exact shape:",
    JSON.stringify({
      formUpdates: {
        patientName: "string (optional)",
        age: "string (optional)",
        chiefComplaint: "string (optional)",
        painScaleOrDays: "string (optional)",
        allergies: ["string (optional)"],
        department: "string (optional)",
        room: "string (optional)",
        medicine: "string (optional)",
        dosageTiming: "string (optional)",
        instructions: "string (optional)",
        confirmedByPatient: "boolean (optional)",
      },
      islGlossWords: ["Array of uppercase ISL gloss words, preferring known sign words when possible"],
      captionEn: "Clear English caption for patient display",
      captionHi: "Clear Hindi/Hinglish caption for patient display",
      visualTags: [{ icon: "morning|night|empty-stomach|after-food|medicine|room|department|pain|fever|allergy|water", label: "Short label" }],
      intent: "utterance|confirm_yes|confirm_no|trigger_readback",
    }),
    `Spoken/Hinglish transcript: ${JSON.stringify(transcript)}`,
  ].join("\n");
}

function buildValidatedResponse(
  rawJson: unknown,
  transcript: string,
  source: "groq" | "gemini",
): VoiceTurnResponse {
  const rawObj =
    typeof rawJson === "object" && rawJson !== null && !Array.isArray(rawJson)
      ? (rawJson as Record<string, unknown>)
      : {};

  const parsed = CloudNluOutputSchema.parse({
    ...rawObj,
    formUpdates: stripNullishRecordFields(rawObj.formUpdates),
  });

  const glossInput = parsed.islGlossWords
    .map((word) => word.replace(/^FS:/i, "").trim())
    .filter(Boolean)
    .join(" ");

  const islGloss =
    parsed.intent !== "utterance"
      ? []
      : glossInput
        ? textToIslGloss(glossInput)
        : textToIslGloss(transcript);

  return VoiceTurnResponseSchema.parse({
    transcript,
    formUpdates: parsed.formUpdates,
    islGloss,
    captionEn: parsed.captionEn || transcript,
    captionHi: parsed.captionHi || transcript,
    visualTags: parsed.visualTags,
    intent: parsed.intent,
    source,
  });
}

async function transcribeWithGroq(
  audioBase64: string,
  mimeType: string,
  apiKey: string,
): Promise<string> {
  const bytes = Buffer.from(stripBase64DataPrefix(audioBase64), "base64");
  const blob = new Blob([bytes], { type: mimeType });
  const form = new FormData();
  form.append("file", blob, `audio.${getFileExtension(mimeType)}`);
  form.append("model", "whisper-large-v3-turbo");

  const res = await fetch(GROQ_STT_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error(`Groq STT failed with status ${res.status}`);
  }
  const data = (await res.json()) as { text?: unknown };
  if (typeof data.text !== "string" || !data.text.trim()) {
    throw new Error("Groq STT returned an empty transcript");
  }
  return data.text.trim();
}

async function transcribeWithGemini(
  audioBase64: string,
  mimeType: string,
  apiKey: string,
): Promise<string> {
  const url = `${GEMINI_FLASH_URL}?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({
      contents: [
        {
          parts: [
            {
              text: "Transcribe this hospital clinic audio verbatim (English/Hindi/Hinglish). Output only the plain transcript text.",
            },
            {
              inlineData: {
                mimeType,
                data: stripBase64DataPrefix(audioBase64),
              },
            },
          ],
        },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(`Gemini STT failed with status ${res.status}`);
  }
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: unknown }> } }>;
  };
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof text !== "string" || !text.trim()) {
    throw new Error("Gemini STT returned an empty transcript");
  }
  return text.trim();
}

async function runGroqNlu(
  transcript: string,
  mode: CounterMode,
  phase: CounterPhase,
  currentRecord: OpdRecord,
  apiKey: string,
): Promise<VoiceTurnResponse> {
  const res = await fetch(GROQ_CHAT_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({
      model: "llama-3.3-70b-versatile",
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: "You extract structured hospital clinic data and ISL glosses as strict JSON.",
        },
        {
          role: "user",
          content: buildNluPrompt(transcript, mode, phase, currentRecord),
        },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(`Groq NLU failed with status ${res.status}`);
  }
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: unknown } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new Error("Groq NLU returned empty content");
  }
  return buildValidatedResponse(extractJsonObject(content), transcript, "groq");
}

async function runGeminiNlu(
  transcript: string,
  mode: CounterMode,
  phase: CounterPhase,
  currentRecord: OpdRecord,
  apiKey: string,
): Promise<VoiceTurnResponse> {
  const url = `${GEMINI_FLASH_URL}?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0,
      },
      contents: [
        {
          parts: [{ text: buildNluPrompt(transcript, mode, phase, currentRecord) }],
        },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(`Gemini NLU failed with status ${res.status}`);
  }
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: unknown }> } }>;
  };
  const content = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof content !== "string" || !content.trim()) {
    throw new Error("Gemini NLU returned empty content");
  }
  return buildValidatedResponse(extractJsonObject(content), transcript, "gemini");
}

export async function POST(req: Request): Promise<Response> {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsedRequest = VoiceTurnRequestSchema.safeParse(rawBody);
  if (!parsedRequest.success) {
    return Response.json(
      { error: "Invalid request payload.", details: parsedRequest.error.flatten() },
      { status: 400 },
    );
  }

  const { mode, phase, currentRecord } = parsedRequest.data;
  const mimeType = nonEmpty(parsedRequest.data.mimeType) ?? "audio/webm";
  let transcript = nonEmpty(parsedRequest.data.transcript) ?? "";
  const audioBase64 = nonEmpty(parsedRequest.data.audioBase64) ?? "";

  if (!transcript && !audioBase64) {
    return Response.json(
      { error: "Either non-empty transcript or audioBase64 is required." },
      { status: 400 },
    );
  }

  const groqKey = nonEmpty(process.env.GROQ_API_KEY);
  const geminiKey = nonEmpty(process.env.GEMINI_API_KEY);

  if (!transcript && audioBase64 && !groqKey && !geminiKey) {
    return Response.json(
      {
        error:
          "Audio transcription requires GROQ_API_KEY or GEMINI_API_KEY. Use browser speech/text mode or configure an API key.",
      },
      { status: 400 },
    );
  }

  if (!transcript && audioBase64) {
    if (groqKey) {
      try {
        transcript = await transcribeWithGroq(audioBase64, mimeType, groqKey);
      } catch {
        // Fall through to Gemini STT if configured
      }
    }
    if (!transcript && geminiKey) {
      try {
        transcript = await transcribeWithGemini(audioBase64, mimeType, geminiKey);
      } catch {
        // Handled below if still empty
      }
    }
    if (!transcript) {
      return Response.json(
        { error: "Audio transcription failed across configured providers." },
        { status: 502 },
      );
    }
  }

  if (groqKey) {
    try {
      const response = await runGroqNlu(transcript, mode, phase, currentRecord, groqKey);
      return Response.json(response, { status: 200 });
    } catch {
      // Fall through to Gemini NLU or local fallback
    }
  }

  if (geminiKey) {
    try {
      const response = await runGeminiNlu(transcript, mode, phase, currentRecord, geminiKey);
      return Response.json(response, { status: 200 });
    } catch {
      // Fall through to local fallback
    }
  }

  const fallback = VoiceTurnResponseSchema.parse(
    parseVoiceTurnFallback(transcript, mode, phase),
  );
  return Response.json(fallback, { status: 200 });
}
