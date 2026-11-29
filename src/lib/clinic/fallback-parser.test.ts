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

  it("matches departments with word boundaries so 'patient' does not match 'ENT'", () => {
    const pharmacyRes = parseVoiceTurnFallback("Patient Ramesh, Paracetamol 500mg", "pharmacy", "IDLE");
    expect(pharmacyRes.formUpdates.patientName).toBe("Ramesh");
    expect(pharmacyRes.formUpdates.medicine).toBe("Paracetamol 500mg");
    expect(pharmacyRes.formUpdates.department).toBe("Pharmacy Counter");

    const regRes = parseVoiceTurnFallback("Patient Ramesh, age 34, Room 4", "registration", "IDLE");
    expect(regRes.formUpdates.department).toBeUndefined();

    const entRes = parseVoiceTurnFallback("Patient Ramesh, ENT Room 2", "registration", "IDLE");
    expect(entRes.formUpdates.department).toBe("ENT");
  });

  it("does not assign empty string patientName when age/umar/room immediately follows patient", () => {
    const res = parseVoiceTurnFallback("Patient age 34", "registration", "IDLE");
    expect(res.formUpdates.patientName).toBeUndefined();
    expect(res.formUpdates.age).toBe("34");
  });
});
