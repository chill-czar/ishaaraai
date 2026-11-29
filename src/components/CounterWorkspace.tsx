"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { FlipVertical2, Stethoscope } from "lucide-react";
import { AvatarStage } from "@/components/AvatarStage";
import { ClinicTapGrid } from "@/components/ClinicTapGrid";
import { OpdSlipCard } from "@/components/OpdSlipCard";
import { SignCameraCard } from "@/components/SignCameraCard";
import { StaffPanel } from "@/components/StaffPanel";
import { textToIslGloss } from "@/lib/clinic/fallback-parser";
import {
  type CounterMode,
  type CounterPhase,
  type OpdRecord,
  type VisualTag,
  VoiceTurnResponseSchema,
  type VoiceTurnResponse,
} from "@/lib/clinic/schema";
import {
  counterReducer,
  INITIAL_COUNTER_STATE,
  type PendingPatientReply,
} from "@/lib/clinic/state-machine";
import { useSignDetector } from "@/lib/vision/useSignDetector";
import { speakText, stopSpeaking } from "@/lib/voice/tts";
import { useVoiceInput } from "@/lib/voice/useVoiceInput";

const PHASE_LABELS: Record<CounterPhase, { label: string; style: string }> = {
  IDLE: { label: "Ready", style: "bg-slate-100 text-slate-700" },
  LISTENING_STAFF: {
    label: "Listening to Staff",
    style: "bg-teal-100 text-teal-900",
  },
  SIGNING_TO_PATIENT: {
    label: "Signing to Patient",
    style: "bg-teal-100 text-teal-900",
  },
  AWAITING_PATIENT_REPLY: {
    label: "Awaiting Patient Reply",
    style: "bg-amber-100 text-amber-900",
  },
  CONFIRMING_PATIENT_REPLY: {
    label: "Confirming Patient Reply",
    style: "bg-amber-200 text-amber-950",
  },
  READBACK_FINAL: {
    label: "Readback Verification",
    style: "bg-indigo-100 text-indigo-900",
  },
};

function buildReadbackPayload(record: OpdRecord): {
  captionEn: string;
  captionHi: string;
  islGloss: ReturnType<typeof textToIslGloss>;
  visualTags: VisualTag[];
} {
  const parts: string[] = [];
  const glossParts: string[] = [];
  const tags: VisualTag[] = [];

  if (record.patientName) {
    parts.push(`Patient ${record.patientName}`);
  }
  if (record.age) {
    parts.push(`age ${record.age}`);
  }
  if (record.chiefComplaint) {
    parts.push(`complaint ${record.chiefComplaint}`);
    glossParts.push(record.chiefComplaint);
    if (/pain|dard/i.test(record.chiefComplaint)) {
      tags.push({ icon: "pain", label: record.chiefComplaint });
    } else if (/fever|bukhar/i.test(record.chiefComplaint)) {
      tags.push({ icon: "fever", label: record.chiefComplaint });
    }
  }
  if (record.painScaleOrDays) {
    parts.push(`severity or days ${record.painScaleOrDays}`);
    glossParts.push(record.painScaleOrDays);
  }
  if (record.allergies.length > 0) {
    parts.push(`allergies ${record.allergies.join(", ")}`);
    glossParts.push("ALLERGY");
    tags.push({ icon: "allergy", label: record.allergies.join(", ") });
  }
  if (record.department) {
    parts.push(record.department);
    glossParts.push("DEPARTMENT", record.department);
    tags.push({ icon: "department", label: record.department });
  }
  if (record.room) {
    parts.push(`Room ${record.room}`);
    glossParts.push("ROOM", record.room);
    tags.push({ icon: "room", label: `Room ${record.room}` });
  }
  if (record.medicine) {
    parts.push(`Medicine ${record.medicine}`);
    glossParts.push("MEDICINE", record.medicine);
    tags.push({ icon: "medicine", label: record.medicine });
  }
  if (record.dosageTiming) {
    parts.push(record.dosageTiming);
    glossParts.push(record.dosageTiming);
    const lowerTiming = record.dosageTiming.toLowerCase();
    if (lowerTiming.includes("morning")) {
      tags.push({ icon: "morning", label: "Morning" });
    }
    if (lowerTiming.includes("night")) {
      tags.push({ icon: "night", label: "Night" });
    }
    if (lowerTiming.includes("empty")) {
      tags.push({ icon: "empty-stomach", label: "Empty Stomach" });
    }
    if (lowerTiming.includes("after food")) {
      tags.push({ icon: "after-food", label: "After Food" });
    }
  }
  if (record.instructions && parts.length === 0) {
    parts.push(record.instructions);
    glossParts.push(record.instructions);
  }

  const summary =
    parts.length > 0
      ? parts.join(", ")
      : "Please review your visit details";
  const glossSource =
    glossParts.length > 0
      ? `${glossParts.join(" ")} YES NO`
      : "CHECK GOOD YES NO";

  return {
    captionEn: `${summary}. Please confirm Yes or No.`,
    captionHi: `${summary} — कृपया हाँ (Yes) या नहीं (No) में पुष्टि करें।`,
    islGloss: textToIslGloss(glossSource),
    visualTags: tags,
  };
}

export function CounterWorkspace() {
  const [state, dispatch] = useReducer(counterReducer, INITIAL_COUNTER_STATE);
  const stateRef = useRef(state);
  stateRef.current = state;

  const [playbackId, setPlaybackId] = useState(0);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [cloudAudioEnabled, setCloudAudioEnabled] = useState(false);
  const [flipPatientView, setFlipPatientView] = useState(false);
  const [voiceConfirmArmed, setVoiceConfirmArmed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const confirmSeqRef = useRef(0);

  useEffect(() => {
    if (state.phase !== "CONFIRMING_PATIENT_REPLY" || !state.pendingReply) {
      confirmSeqRef.current += 1;
      setVoiceConfirmArmed(false);
      return;
    }

    const seq = ++confirmSeqRef.current;
    let cancelled = false;
    setVoiceConfirmArmed(false);

    void speakText(
      `Patient says: ${state.pendingReply.label}. Correct?`,
      "en-IN",
    ).then(() => {
      if (!cancelled && confirmSeqRef.current === seq) {
        setVoiceConfirmArmed(true);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [state.phase, state.pendingReply]);

  const handleReadback = useCallback(() => {
    stopSpeaking();
    const payload = buildReadbackPayload(stateRef.current.record);
    setPlaybackId((id) => id + 1);
    dispatch({
      type: "START_READBACK",
      captionEn: payload.captionEn,
      captionHi: payload.captionHi,
      islGloss: payload.islGloss,
      visualTags: payload.visualTags,
    });
    void speakText(payload.captionEn, "en-IN");
  }, []);

  const applyVoiceTurnResponse = useCallback(
    (data: VoiceTurnResponse) => {
      if (data.intent === "confirm_yes") {
        stopSpeaking();
        dispatch({ type: "STAFF_CONFIRM_REPLY" });
        return;
      }
      if (data.intent === "confirm_no") {
        stopSpeaking();
        dispatch({ type: "STAFF_REJECT_REPLY" });
        return;
      }
      if (data.intent === "trigger_readback") {
        handleReadback();
        return;
      }

      if (data.islGloss.length > 0) {
        setPlaybackId((id) => id + 1);
      }

      dispatch({
        type: "STAFF_TURN_RESOLVED",
        transcript: data.transcript,
        captionEn: data.captionEn,
        captionHi: data.captionHi,
        islGloss: data.islGloss,
        visualTags: data.visualTags,
        formUpdates: data.formUpdates,
      });
    },
    [handleReadback],
  );

  const submitVoiceTurn = useCallback(
    async (payload: {
      transcript?: string;
      audioBase64?: string;
      mimeType?: string;
      mode?: CounterMode;
    }) => {
      setIsSubmitting(true);
      setApiError(null);

      try {
        const current = stateRef.current;
        const { mode: overrideMode, ...restPayload } = payload;
        const res = await fetch("/api/voice-turn", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...restPayload,
            mode: overrideMode ?? current.mode,
            phase: current.phase,
            currentRecord: current.record,
          }),
        });

        const rawJson = (await res.json()) as { error?: string };
        if (!res.ok) {
          setApiError(
            rawJson.error ?? `Voice turn request failed (${res.status}).`,
          );
          return;
        }

        const parsed = VoiceTurnResponseSchema.safeParse(rawJson);
        if (!parsed.success) {
          setApiError("Unexpected response format from /api/voice-turn.");
          return;
        }

        applyVoiceTurnResponse(parsed.data);
      } catch {
        setApiError("Network error while processing staff voice turn.");
      } finally {
        setIsSubmitting(false);
      }
    },
    [applyVoiceTurnResponse],
  );

  const handleStaffTranscript = useCallback(
    (text: string) => {
      const clean = text.trim();
      if (!clean) return;
      void submitVoiceTurn({ transcript: clean });
    },
    [submitVoiceTurn],
  );

  const handleAudioCaptured = useCallback(
    (audioBase64: string, mimeType: string) => {
      void submitVoiceTurn({ audioBase64, mimeType });
    },
    [submitVoiceTurn],
  );

  const voiceInput = useVoiceInput({
    onTranscript: handleStaffTranscript,
    onAudioCaptured: cloudAudioEnabled ? handleAudioCaptured : undefined,
    autoListen:
      state.phase === "CONFIRMING_PATIENT_REPLY" && voiceConfirmArmed,
  });

  const handlePatientReply = useCallback((reply: PendingPatientReply) => {
    const currentPhase = stateRef.current.phase;
    if (
      currentPhase === "CONFIRMING_PATIENT_REPLY" &&
      reply.source === "camera"
    ) {
      return;
    }
    dispatch({ type: "PATIENT_REPLIED", reply });

    if (
      currentPhase === "READBACK_FINAL" &&
      reply.field === "confirmedByPatient"
    ) {
      const confirmed = reply.value.toUpperCase() === "YES";
      void speakText(
        confirmed
          ? "Patient confirmed instructions."
          : "Patient requested clarification.",
        "en-IN",
      );
    }
  }, []);

  const signDetector = useSignDetector({
    enabled: cameraEnabled,
    onConfirmedSign: handlePatientReply,
  });

  const handleAvatarFinished = useCallback(() => {
    if (stateRef.current.phase === "SIGNING_TO_PATIENT") {
      dispatch({ type: "AVATAR_FINISHED" });
    }
  }, []);

  const handleModeChange = useCallback((mode: CounterMode) => {
    dispatch({ type: "SET_MODE", mode });
  }, []);

  const handlePanelSubmit = useCallback(
    (text?: string, overrideMode?: CounterMode) => {
      if (text !== undefined) {
        const clean = text.trim();
        if (!clean) return;
        if (overrideMode && overrideMode !== stateRef.current.mode) {
          dispatch({ type: "SET_MODE", mode: overrideMode });
        }
        void submitVoiceTurn({ transcript: clean, mode: overrideMode });
        return;
      }
      voiceInput.submitText();
    },
    [submitVoiceTurn, voiceInput],
  );

  const handleConfirmReply = useCallback(() => {
    stopSpeaking();
    setVoiceConfirmArmed(false);
    dispatch({ type: "STAFF_CONFIRM_REPLY" });
  }, []);

  const handleRejectReply = useCallback(() => {
    stopSpeaking();
    setVoiceConfirmArmed(false);
    dispatch({ type: "STAFF_REJECT_REPLY" });
  }, []);

  const handleReset = useCallback(() => {
    stopSpeaking();
    confirmSeqRef.current += 1;
    setVoiceConfirmArmed(false);
    setApiError(null);
    dispatch({ type: "RESET" });
  }, []);

  const phaseMeta = PHASE_LABELS[state.phase];

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-700 text-white shadow-xs">
              <Stethoscope className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-extrabold tracking-tight text-slate-950 sm:text-lg">
                Ishaara AI
              </h1>
              <p className="text-xs font-medium text-slate-500">
                Voice-First Hospital OPD &amp; Pharmacy ISL Counter
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`rounded-full px-3 py-1 text-xs font-bold ${phaseMeta.style}`}
            >
              {phaseMeta.label}
            </span>

            <button
              type="button"
              onClick={() => setFlipPatientView((prev) => !prev)}
              aria-pressed={flipPatientView}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                flipPatientView
                  ? "border-teal-700 bg-teal-700 text-white"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <FlipVertical2 className="h-3.5 w-3.5" />
              Flip Patient View
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-7xl grid-cols-1 gap-5 px-4 py-5 sm:px-6 lg:grid-cols-2 lg:items-start">
        <div
          aria-label="Patient Facing Panel"
          className={`flex flex-col gap-4 transition-transform duration-300 ${
            flipPatientView ? "rotate-180" : ""
          }`}
        >
          <AvatarStage
            activeGloss={state.activeGloss}
            playbackId={playbackId}
            captionEn={state.captionEn}
            captionHi={state.captionHi}
            visualTags={state.visualTags}
            phase={state.phase}
            onFinished={handleAvatarFinished}
          />

          <SignCameraCard
            enabled={cameraEnabled}
            onToggle={() => setCameraEnabled((prev) => !prev)}
            videoRef={signDetector.videoRef}
            canvasRef={signDetector.canvasRef}
            status={signDetector.status}
            error={signDetector.error}
            activeCandidate={signDetector.activeCandidate}
            confidence={signDetector.confidence}
            dwellProgress={signDetector.dwellProgress}
          />

          <ClinicTapGrid
            fallbackCandidates={signDetector.fallbackCandidates}
            onSelectReply={handlePatientReply}
          />
        </div>

        <div
          aria-label="Staff Facing Panel"
          className="flex flex-col gap-4"
        >
          <StaffPanel
            mode={state.mode}
            phase={state.phase}
            pendingReply={state.pendingReply}
            log={state.log}
            isListening={voiceInput.isListening}
            supportsSpeechApi={voiceInput.supportsSpeechApi}
            cloudAudioEnabled={cloudAudioEnabled}
            voiceConfirmArmed={voiceConfirmArmed}
            isSubmitting={isSubmitting}
            draftText={voiceInput.draftText}
            voiceError={voiceInput.error}
            apiError={apiError}
            inputRef={voiceInput.inputRef}
            onModeChange={handleModeChange}
            onToggleCloudAudio={() => setCloudAudioEnabled((prev) => !prev)}
            onDraftChange={voiceInput.setDraftText}
            onSubmitText={handlePanelSubmit}
            onToggleListening={() => {
              if (voiceInput.isListening) {
                voiceInput.stopListening();
              } else {
                voiceInput.startListening();
              }
            }}
            onConfirmReply={handleConfirmReply}
            onRejectReply={handleRejectReply}
          />

          <OpdSlipCard
            mode={state.mode}
            record={state.record}
            onReadback={handleReadback}
            onReset={handleReset}
          />
        </div>
      </main>
    </div>
  );
}
