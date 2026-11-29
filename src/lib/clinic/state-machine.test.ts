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

  it("does not mutate current record or overwrite populated fields with undefined", () => {
    const initial = counterReducer(INITIAL_COUNTER_STATE, {
      type: "STAFF_TURN_RESOLVED",
      transcript: "Ramesh, allergies penicillin",
      captionEn: "Noted patient and allergy",
      captionHi: "नाम और एलर्जी दर्ज",
      islGloss: [],
      visualTags: [],
      formUpdates: { patientName: "Ramesh", allergies: ["Penicillin"] },
    });
    const snapshot = structuredClone(initial.record);

    const updated = counterReducer(initial, {
      type: "STAFF_TURN_RESOLVED",
      transcript: "Go to room 4",
      captionEn: "Go to room 4",
      captionHi: "कमरा 4 में जाएं",
      islGloss: [{ gloss: "ROOM", start: 0, duration: 0.6 }],
      visualTags: [{ icon: "room", label: "Room 4" }],
      formUpdates: {
        patientName: undefined,
        room: "Room 4",
        allergies: ["Sulfa", "Penicillin"],
      },
    });

    expect(initial.record).toEqual(snapshot);
    expect(updated.record.patientName).toBe("Ramesh");
    expect(updated.record.room).toBe("Room 4");
    expect(updated.record.allergies).toEqual(["Penicillin", "Sulfa"]);
  });

  it("handles readback NO reply, allergy confirmation, mode switch, cancel, and reset", () => {
    const readback = counterReducer(INITIAL_COUNTER_STATE, {
      type: "START_READBACK",
      captionEn: "Take paracetamol after food",
      captionHi: "खाने के बाद पैरासिटामोल लें",
      islGloss: [{ gloss: "MEDICINE", start: 0, duration: 0.6 }],
      visualTags: [{ icon: "after-food", label: "After Food" }],
    });
    expect(readback.phase).toBe("READBACK_FINAL");
    expect(counterReducer(readback, { type: "AVATAR_FINISHED" }).phase).toBe("READBACK_FINAL");

    const clarified = counterReducer(readback, {
      type: "PATIENT_REPLIED",
      reply: { label: "Repeat Please", field: "confirmedByPatient", value: "NO", source: "tap" },
    });
    expect(clarified.phase).toBe("AWAITING_PATIENT_REPLY");
    expect(clarified.record.confirmedByPatient).toBe(false);

    const pendingAllergy = counterReducer(clarified, {
      type: "PATIENT_REPLIED",
      reply: { label: "Penicillin Allergy", field: "allergies", value: "Penicillin", source: "tap" },
    });
    const canceledWhileListening = counterReducer(
      counterReducer(pendingAllergy, { type: "START_LISTENING" }),
      { type: "CANCEL_LISTENING" },
    );
    expect(canceledWhileListening.phase).toBe("CONFIRMING_PATIENT_REPLY");

    const confirmedAllergy = counterReducer(canceledWhileListening, { type: "STAFF_CONFIRM_REPLY" });
    expect(confirmedAllergy.record.allergies).toEqual(["Penicillin"]);

    const pharmacy = counterReducer(confirmedAllergy, { type: "SET_MODE", mode: "pharmacy" });
    expect(pharmacy.mode).toBe("pharmacy");

    const reset = counterReducer(pharmacy, { type: "RESET" });
    expect(reset.mode).toBe("pharmacy");
    expect(reset.phase).toBe("IDLE");
    expect(reset.record.allergies).toEqual([]);
  });

  it("clears stale pendingReply on STAFF_TURN_RESOLVED and START_READBACK so CANCEL_LISTENING cannot resurrect it", () => {
    const withPending = counterReducer(INITIAL_COUNTER_STATE, {
      type: "PATIENT_REPLIED",
      reply: { label: "Fever", field: "chiefComplaint", value: "Fever", source: "camera" },
    });
    expect(withPending.pendingReply).not.toBeNull();

    const afterStaffTurn = counterReducer(withPending, {
      type: "STAFF_TURN_RESOLVED",
      transcript: "Room 4 mein jaaiye",
      captionEn: "Go to Room 4",
      captionHi: "कमरा 4 में जाएं",
      islGloss: [{ gloss: "ROOM", start: 0.2, duration: 0.75 }],
      visualTags: [{ icon: "room", label: "Room 4" }],
      formUpdates: { room: "4" },
    });
    expect(afterStaffTurn.pendingReply).toBeNull();

    const afterCancelFromStaffTurn = counterReducer(
      counterReducer(afterStaffTurn, { type: "START_LISTENING" }),
      { type: "CANCEL_LISTENING" },
    );
    expect(afterCancelFromStaffTurn.phase).toBe("IDLE");

    const afterReadback = counterReducer(withPending, {
      type: "START_READBACK",
      captionEn: "Please confirm",
      captionHi: "कृपया पुष्टि करें",
      islGloss: [{ gloss: "CHECK", start: 0.2, duration: 0.75 }],
      visualTags: [],
    });
    expect(afterReadback.pendingReply).toBeNull();

    const afterCancelFromReadback = counterReducer(
      counterReducer(afterReadback, { type: "START_LISTENING" }),
      { type: "CANCEL_LISTENING" },
    );
    expect(afterCancelFromReadback.phase).toBe("IDLE");
  });
});
