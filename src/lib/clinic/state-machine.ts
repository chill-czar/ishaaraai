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
  const definedUpdates = Object.fromEntries(
    Object.entries(updates).filter(([key, value]) => key !== "allergies" && value !== undefined),
  ) as Partial<OpdRecord>;
  const nextAllergies = updates.allergies
    ? Array.from(new Set([...current.allergies, ...updates.allergies]))
    : [...current.allergies];
  return { ...current, ...definedUpdates, allergies: nextAllergies };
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
        pendingReply: null,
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
      const { field, value, label } = state.pendingReply;
      let nextRecord = state.record;
      if (field === "allergies") {
        nextRecord = mergeRecord(state.record, { allergies: [value] });
      } else if (field === "confirmedByPatient") {
        nextRecord = { ...state.record, confirmedByPatient: value.toUpperCase() === "YES" };
      } else {
        nextRecord = { ...state.record, [field]: value };
      }
      return {
        ...state,
        phase: "IDLE",
        record: nextRecord,
        pendingReply: null,
        log: appendLog(state.log, "system", `Confirmed: ${label}`),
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
        pendingReply: null,
        log: appendLog(state.log, "system", `Readback: ${event.captionEn}`),
      };
    case "RESET":
      return { ...INITIAL_COUNTER_STATE, mode: state.mode };
  }
}
