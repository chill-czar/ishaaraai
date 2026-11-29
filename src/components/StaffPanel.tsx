"use client";

import { useEffect, useRef, type RefObject } from "react";
import {
  CheckCircle2,
  Mic,
  MicOff,
  Send,
  Sparkles,
  Volume2,
  XCircle,
} from "lucide-react";
import { type CounterMode, type CounterPhase } from "@/lib/clinic/schema";
import {
  type ConversationEntry,
  type PendingPatientReply,
} from "@/lib/clinic/state-machine";

export interface StaffPanelProps {
  mode: CounterMode;
  phase: CounterPhase;
  pendingReply: PendingPatientReply | null;
  log: ConversationEntry[];
  isListening: boolean;
  supportsSpeechApi: boolean;
  cloudAudioEnabled: boolean;
  voiceConfirmArmed: boolean;
  isSubmitting: boolean;
  draftText: string;
  voiceError: string | null;
  apiError: string | null;
  inputRef: RefObject<HTMLInputElement | null>;
  onModeChange: (mode: CounterMode) => void;
  onToggleCloudAudio: () => void;
  onDraftChange: (text: string) => void;
  onSubmitText: (text?: string, overrideMode?: CounterMode) => void;
  onToggleListening: () => void;
  onConfirmReply: () => void;
  onRejectReply: () => void;
}

const DEMO_PHRASES: Array<{ label: string; text: string; mode?: CounterMode }> = [
  {
    label: "Ask Name & Complaint",
    text: "Aapka naam kya hai? Kya takleef hai?",
  },
  {
    label: "OPD Room 4 + Empty Stomach",
    text: "Patient Ramesh Kumar, age 34, General Medicine Room 4, kal subah khali pet aana",
    mode: "registration",
  },
  {
    label: "Allergy Check",
    text: "Koi dawai se allergy hai?",
  },
  {
    label: "Pharmacy Rx (After Food)",
    text: "Paracetamol 500mg subah aur raat khane ke baad lena",
    mode: "pharmacy",
  },
];

export function StaffPanel({
  mode,
  phase,
  pendingReply,
  log,
  isListening,
  supportsSpeechApi,
  cloudAudioEnabled,
  voiceConfirmArmed,
  isSubmitting,
  draftText,
  voiceError,
  apiError,
  inputRef,
  onModeChange,
  onToggleCloudAudio,
  onDraftChange,
  onSubmitText,
  onToggleListening,
  onConfirmReply,
  onRejectReply,
}: StaffPanelProps) {
  const logEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [log.length]);

  const displayedError = apiError ?? voiceError;

  return (
    <section
      aria-label="Hospital Staff Voice Console"
      className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Counter Mode"
          className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "registration"}
            onClick={() => onModeChange("registration")}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
              mode === "registration"
                ? "bg-white text-teal-800 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            OPD Registration
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "pharmacy"}
            onClick={() => onModeChange("pharmacy")}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
              mode === "pharmacy"
                ? "bg-white text-teal-800 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Pharmacy
          </button>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
          <input
            type="checkbox"
            checked={cloudAudioEnabled}
            onChange={onToggleCloudAudio}
            className="h-3.5 w-3.5 rounded accent-teal-700"
          />
          Cloud Audio STT
        </label>
      </div>

      {phase === "CONFIRMING_PATIENT_REPLY" && pendingReply && (
        <div
          role="alert"
          aria-live="assertive"
          className="flex flex-col gap-3 rounded-xl border-2 border-amber-400 bg-amber-50 p-3.5 shadow-xs"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-xs font-bold tracking-wide text-amber-900 uppercase">
                Confirm Patient Reply ({pendingReply.source})
              </p>
              <p className="mt-0.5 text-base font-extrabold text-slate-950">
                Patient says: {pendingReply.label}. Correct?
              </p>
            </div>

            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                voiceConfirmArmed || isListening
                  ? "bg-emerald-100 text-emerald-900"
                  : "bg-amber-200/80 text-amber-950"
              }`}
            >
              <Volume2 className="h-3.5 w-3.5" />
              {isListening
                ? 'Listening — say "Yes" or "No"'
                : voiceConfirmArmed
                  ? 'Voice armed — say "Yes" / "No"'
                  : "Speaking prompt..."}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onConfirmReply}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-emerald-800"
            >
              <CheckCircle2 className="h-4 w-4" />
              Confirm (Yes)
            </button>
            <button
              type="button"
              onClick={onRejectReply}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-rose-300 bg-white px-4 py-2.5 text-sm font-bold text-rose-800 transition-colors hover:bg-rose-50"
            >
              <XCircle className="h-4 w-4" />
              Reject (No)
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <div className="flex items-stretch gap-2">
          <button
            type="button"
            onClick={onToggleListening}
            aria-pressed={isListening}
            title="Hold Spacebar or click to toggle microphone"
            className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-all ${
              isListening
                ? "animate-pulse bg-rose-600 text-white shadow-sm hover:bg-rose-700"
                : "bg-teal-700 text-white hover:bg-teal-800"
            }`}
          >
            {isListening ? (
              <>
                <MicOff className="h-4 w-4" />
                Listening...
              </>
            ) : (
              <>
                <Mic className="h-4 w-4" />
                Speak
              </>
            )}
          </button>

          <input
            ref={inputRef}
            type="text"
            value={draftText}
            onChange={(e) => onDraftChange(e.target.value)}
            placeholder={
              supportsSpeechApi
                ? "Speak, hold Space, or dictate with Wispr Flow..."
                : "Type or dictate with Wispr Flow, press Enter..."
            }
            aria-label="Staff transcript input"
            className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none"
          />

          <button
            type="button"
            onClick={() => onSubmitText()}
            disabled={isSubmitting || draftText.trim().length === 0}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
            {isSubmitting ? "Sending..." : "Send"}
          </button>
        </div>

        <p className="text-[11px] font-medium text-slate-500">
          Push-to-Talk: hold <kbd className="rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-700">Space</kbd> outside text field, click <strong>Speak</strong>, or dictate directly via Wispr Flow.
        </p>
      </div>

      {displayedError && (
        <div
          role="status"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-900"
        >
          {displayedError}
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-slate-500 uppercase">
          <Sparkles className="h-3.5 w-3.5 text-teal-700" />
          Quick Hinglish Demo Utterances
        </div>
        <div className="flex flex-wrap gap-1.5">
          {DEMO_PHRASES.map((phrase) => (
            <button
              key={phrase.label}
              type="button"
              disabled={isSubmitting}
              onClick={() => {
                if (phrase.mode && phrase.mode !== mode) {
                  onModeChange(phrase.mode);
                }
                onSubmitText(phrase.text, phrase.mode);
              }}
              className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors disabled:opacity-40 ${
                phrase.mode && phrase.mode !== mode
                  ? "border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                  : "border-teal-200 bg-teal-50/70 text-teal-900 hover:bg-teal-100"
              }`}
            >
              {phrase.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] font-bold tracking-wide text-slate-500 uppercase">
          Counter Transcript Log
        </span>
        <div className="max-h-36 min-h-20 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2.5">
          {log.length === 0 ? (
            <p className="text-xs text-slate-400">
              No turns yet. Speak or click a Hinglish demo chip above to begin.
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {log.map((entry) => (
                <li
                  key={entry.id}
                  className="flex items-baseline gap-2 text-xs leading-relaxed"
                >
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                      entry.speaker === "staff"
                        ? "bg-teal-100 text-teal-900"
                        : entry.speaker === "patient"
                          ? "bg-amber-100 text-amber-900"
                          : "bg-slate-200 text-slate-700"
                    }`}
                  >
                    {entry.speaker}
                  </span>
                  <span className="font-medium text-slate-800">
                    {entry.text}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div ref={logEndRef} />
        </div>
      </div>
    </section>
  );
}
