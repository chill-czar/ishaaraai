"use client";

import {
  Activity,
  AlertTriangle,
  Check,
  Droplets,
  HelpCircle,
  Pill,
  Thermometer,
  X,
} from "lucide-react";
import { type PendingPatientReply } from "@/lib/clinic/state-machine";
import { type ClinicSignId } from "@/lib/vision/classifier";

export interface ClinicTapGridProps {
  fallbackCandidates: ClinicSignId[];
  disabled?: boolean;
  onSelectReply: (reply: PendingPatientReply) => void;
}

interface ClinicTapButtonConfig {
  signId: ClinicSignId;
  label: string;
  hindiHint: string;
  reply: PendingPatientReply;
  tone: "default" | "yes" | "no" | "alert";
  icon: React.ReactNode;
}

const CLINIC_BUTTONS: ClinicTapButtonConfig[] = [
  {
    signId: "PAIN",
    label: "Stomach Pain",
    hindiHint: "पेट दर्द",
    reply: {
      label: "Stomach Pain",
      field: "chiefComplaint",
      value: "Stomach Pain",
      source: "tap",
    },
    tone: "alert",
    icon: <Activity className="h-4 w-4 text-rose-600" />,
  },
  {
    signId: "FEVER",
    label: "Fever",
    hindiHint: "बुखार",
    reply: {
      label: "Fever",
      field: "chiefComplaint",
      value: "Fever",
      source: "tap",
    },
    tone: "alert",
    icon: <Thermometer className="h-4 w-4 text-red-600" />,
  },
  {
    signId: "ALLERGY",
    label: "Allergy",
    hindiHint: "एलर्जी",
    reply: {
      label: "Allergy",
      field: "allergies",
      value: "Reported Allergy",
      source: "tap",
    },
    tone: "alert",
    icon: <AlertTriangle className="h-4 w-4 text-amber-600" />,
  },
  {
    signId: "MEDICINE",
    label: "Medicine",
    hindiHint: "दवाई",
    reply: {
      label: "Need Medicine",
      field: "chiefComplaint",
      value: "Medicine",
      source: "tap",
    },
    tone: "default",
    icon: <Pill className="h-4 w-4 text-teal-700" />,
  },
  {
    signId: "WATER",
    label: "Water",
    hindiHint: "पानी",
    reply: {
      label: "Need Water",
      field: "chiefComplaint",
      value: "Needs Water",
      source: "tap",
    },
    tone: "default",
    icon: <Droplets className="h-4 w-4 text-sky-600" />,
  },
  {
    signId: "HELP",
    label: "Help",
    hindiHint: "मदद",
    reply: {
      label: "Need Help",
      field: "chiefComplaint",
      value: "Needs Assistance",
      source: "tap",
    },
    tone: "default",
    icon: <HelpCircle className="h-4 w-4 text-indigo-600" />,
  },
  {
    signId: "YES",
    label: "Yes",
    hindiHint: "हाँ",
    reply: {
      label: "Yes",
      field: "confirmedByPatient",
      value: "YES",
      source: "tap",
    },
    tone: "yes",
    icon: <Check className="h-4 w-4 text-emerald-700" />,
  },
  {
    signId: "NO",
    label: "No",
    hindiHint: "नहीं",
    reply: {
      label: "No",
      field: "confirmedByPatient",
      value: "NO",
      source: "tap",
    },
    tone: "no",
    icon: <X className="h-4 w-4 text-rose-700" />,
  },
];

const SCALE_BUTTONS: Array<{ signId: ClinicSignId; value: string }> = [
  { signId: "COUNT_1", value: "1" },
  { signId: "COUNT_2", value: "2" },
  { signId: "COUNT_3", value: "3" },
  { signId: "COUNT_4", value: "4" },
  { signId: "COUNT_5", value: "5" },
];

export function ClinicTapGrid({
  fallbackCandidates,
  disabled = false,
  onSelectReply,
}: ClinicTapGridProps) {
  const candidateSet = new Set(fallbackCandidates);

  return (
    <section
      aria-label="Patient Quick-Tap Replies"
      className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold tracking-wide text-slate-800 uppercase">
          Quick-Tap Patient Cards
        </h3>
        {fallbackCandidates.length > 0 && (
          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900">
            Camera suggests highlighted cards
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {CLINIC_BUTTONS.map((btn) => {
          const isCandidate = candidateSet.has(btn.signId);
          let toneClasses =
            "border-slate-200 bg-slate-50 text-slate-900 hover:border-teal-400 hover:bg-teal-50";
          if (btn.tone === "yes") {
            toneClasses =
              "border-emerald-300 bg-emerald-50 text-emerald-950 hover:bg-emerald-100";
          } else if (btn.tone === "no") {
            toneClasses =
              "border-rose-300 bg-rose-50 text-rose-950 hover:bg-rose-100";
          }

          return (
            <button
              key={btn.signId}
              type="button"
              disabled={disabled}
              onClick={() => onSelectReply(btn.reply)}
              className={`relative flex min-h-14 flex-col items-start justify-center gap-0.5 rounded-xl border px-3 py-2 text-left transition-all active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 ${toneClasses} ${
                isCandidate
                  ? "ring-2 ring-amber-400 ring-offset-1 border-amber-400 bg-amber-50/90"
                  : ""
              }`}
            >
              <div className="flex w-full items-center justify-between gap-1.5">
                <span className="text-sm font-bold leading-tight">
                  {btn.label}
                </span>
                {btn.icon}
              </div>
              <span lang="hi" className="text-xs font-medium text-slate-600">
                {btn.hindiHint}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <span className="text-xs font-semibold tracking-wide text-slate-600 uppercase">
          Pain / Days (1–5):
        </span>
        <div className="flex flex-1 gap-2">
          {SCALE_BUTTONS.map(({ signId, value }) => {
            const isCandidate = candidateSet.has(signId);
            return (
              <button
                key={signId}
                type="button"
                disabled={disabled}
                onClick={() =>
                  onSelectReply({
                    label: value,
                    field: "painScaleOrDays",
                    value,
                    source: "tap",
                  })
                }
                className={`flex h-11 min-w-11 flex-1 items-center justify-center rounded-xl border text-base font-bold transition-all active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 ${
                  isCandidate
                    ? "border-amber-400 bg-amber-50 text-amber-950 ring-2 ring-amber-400"
                    : "border-slate-200 bg-slate-50 text-slate-900 hover:border-teal-400 hover:bg-teal-50"
                }`}
              >
                {value}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
