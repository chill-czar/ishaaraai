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
