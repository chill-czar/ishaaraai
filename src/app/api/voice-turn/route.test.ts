import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { EMPTY_OPD_RECORD, VoiceTurnResponseSchema } from "@/lib/clinic/schema";

describe("POST /api/voice-turn", () => {
  const originalGroqKey = process.env.GROQ_API_KEY;
  const originalGeminiKey = process.env.GEMINI_API_KEY;

  beforeEach(() => {
    delete process.env.GROQ_API_KEY;
    delete process.env.GEMINI_API_KEY;
  });

  afterEach(() => {
    if (originalGroqKey === undefined) {
      delete process.env.GROQ_API_KEY;
    } else {
      process.env.GROQ_API_KEY = originalGroqKey;
    }
    if (originalGeminiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalGeminiKey;
    }
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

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

  it("returns 400 when request body is invalid JSON", async () => {
    const req = new Request("http://localhost:3000/api/voice-turn", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not-valid-json",
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it("returns 400 when transcript is whitespace-only and audioBase64 is absent", async () => {
    const req = new Request("http://localhost:3000/api/voice-turn", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        transcript: "   \n\t ",
        mode: "registration",
        phase: "IDLE",
        currentRecord: EMPTY_OPD_RECORD,
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it("returns 400 with helpful guidance when audioBase64 is sent without cloud STT keys", async () => {
    const req = new Request("http://localhost:3000/api/voice-turn", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        audioBase64: Buffer.from("fake-audio").toString("base64"),
        mimeType: "audio/webm",
        mode: "registration",
        phase: "IDLE",
        currentRecord: EMPTY_OPD_RECORD,
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error?: string };
    expect(body.error).toMatch(/GROQ_API_KEY|GEMINI_API_KEY/i);
    expect(body.error).toMatch(/browser|speech|text/i);
  });

  it("uses Groq NLU when GROQ_API_KEY is configured and maps islGlossWords", async () => {
    process.env.GROQ_API_KEY = "test-groq-key";
    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  formUpdates: { patientName: "Anita Sharma", room: "2", department: "ENT" },
                  islGlossWords: ["TOMORROW", "MORNING", "EMPTY-STOMACH", "COME"],
                  captionEn: "Come tomorrow morning on an empty stomach to ENT Room 2.",
                  captionHi: "Kal subah khali pet ENT Room 2 mein aana.",
                  visualTags: [
                    { icon: "morning", label: "Morning" },
                    { icon: "empty-stomach", label: "Empty Stomach" },
                    { icon: "room", label: "Room 2" },
                  ],
                  intent: "utterance",
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const req = new Request("http://localhost:3000/api/voice-turn", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        transcript: "Patient Anita Sharma ENT Room 2 kal subah khali pet aana",
        mode: "registration",
        phase: "IDLE",
        currentRecord: EMPTY_OPD_RECORD,
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = VoiceTurnResponseSchema.parse(await res.json());
    expect(json.source).toBe("groq");
    expect(json.formUpdates.patientName).toBe("Anita Sharma");
    expect(json.islGloss.map((t) => t.gloss)).toEqual([
      "TOMORROW",
      "MORNING",
      "EMPTY-STOMACH",
      "COME",
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("transcribes audioBase64 via Groq whisper-large-v3-turbo when GROQ_API_KEY is set", async () => {
    process.env.GROQ_API_KEY = "test-groq-key";
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ text: "Paracetamol 500mg raat khane ke baad" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    formUpdates: { medicine: "Paracetamol 500mg", dosageTiming: "Night · After food" },
                    islGlossWords: ["MEDICINE", "NIGHT", "AFTER-FOOD"],
                    captionEn: "Take Paracetamol 500mg at night after food.",
                    captionHi: "Paracetamol 500mg raat ko khane ke baad lein.",
                    visualTags: [
                      { icon: "medicine", label: "Paracetamol 500mg" },
                      { icon: "night", label: "Night" },
                      { icon: "after-food", label: "After Food" },
                    ],
                    intent: "utterance",
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const req = new Request("http://localhost:3000/api/voice-turn", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        audioBase64: Buffer.from("fake-webm").toString("base64"),
        mimeType: "audio/webm",
        mode: "pharmacy",
        phase: "LISTENING_STAFF",
        currentRecord: EMPTY_OPD_RECORD,
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = VoiceTurnResponseSchema.parse(await res.json());
    expect(json.source).toBe("groq");
    expect(json.transcript).toBe("Paracetamol 500mg raat khane ke baad");
    expect(json.formUpdates.medicine).toBe("Paracetamol 500mg");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/openai/v1/audio/transcriptions");
  });

  it("uses Gemini when only GEMINI_API_KEY is set for audioBase64", async () => {
    process.env.GEMINI_API_KEY = "test-gemini-key";
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              { content: { parts: [{ text: "Patient Ramesh, General Medicine Room 4" }] } },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        formUpdates: { patientName: "Ramesh", department: "General Medicine", room: "4" },
                        islGlossWords: ["YOUR", "NAME", "RAMESH", "ROOM", "4"],
                        captionEn: "Patient Ramesh, go to General Medicine Room 4.",
                        captionHi: "Mareez Ramesh, General Medicine Room 4 mein jaaiye.",
                        visualTags: [
                          { icon: "department", label: "General Medicine" },
                          { icon: "room", label: "Room 4" },
                        ],
                        intent: "utterance",
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const req = new Request("http://localhost:3000/api/voice-turn", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        audioBase64: Buffer.from("fake-audio").toString("base64"),
        mimeType: "audio/webm",
        mode: "registration",
        phase: "IDLE",
        currentRecord: EMPTY_OPD_RECORD,
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = VoiceTurnResponseSchema.parse(await res.json());
    expect(json.source).toBe("gemini");
    expect(json.formUpdates.patientName).toBe("Ramesh");
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("generativelanguage.googleapis.com");
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("gemini-2.5-flash");
  });

  it("falls back to local-fallback with HTTP 200 when cloud NLU provider fails", async () => {
    process.env.GROQ_API_KEY = "test-groq-key";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("Internal Server Error", { status: 500 })),
    );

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
  });

  it("strips data:audio/webm;codecs=opus;base64, prefix cleanly and sets fetch timeout signals", async () => {
    process.env.GEMINI_API_KEY = "test-gemini-key";
    const rawBase64 = Buffer.from("opus-audio-bytes").toString("base64");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: "Paani ke saath lena" }] } }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        formUpdates: { instructions: "Take with water" },
                        islGlossWords: ["WATER", "MEDICINE"],
                        captionEn: "Take with water.",
                        captionHi: "Paani ke saath lena.",
                        visualTags: [{ icon: "water", label: "Water" }],
                        intent: "utterance",
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const req = new Request("http://localhost:3000/api/voice-turn", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        audioBase64: `data:audio/webm;codecs=opus;base64,${rawBase64}`,
        mimeType: "audio/webm;codecs=opus",
        mode: "pharmacy",
        phase: "IDLE",
        currentRecord: EMPTY_OPD_RECORD,
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const firstInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const secondInit = fetchMock.mock.calls[1]?.[1] as RequestInit;
    expect(firstInit.signal).toBeInstanceOf(AbortSignal);
    expect(secondInit.signal).toBeInstanceOf(AbortSignal);

    const sttBody = JSON.parse(
      typeof firstInit.body === "string" ? firstInit.body : "",
    ) as {
      contents: Array<{ parts: Array<{ inlineData?: { data: string } }> }>;
    };
    expect(sttBody.contents[0]?.parts[1]?.inlineData?.data).toBe(rawBase64);
  });
});
