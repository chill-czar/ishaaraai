"use client";

import type React from "react";
import { Camera, CameraOff, Hand } from "lucide-react";
import { type ClinicSignId } from "@/lib/vision/classifier";
import {
  CONFIDENCE_THRESHOLD,
  type DetectorStatus,
} from "@/lib/vision/useSignDetector";

export interface SignCameraCardProps {
  enabled: boolean;
  onToggle: () => void;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  status: DetectorStatus;
  error: string | null;
  activeCandidate: ClinicSignId | null;
  confidence: number;
  dwellProgress: number;
}

const SIGN_DISPLAY_NAMES: Record<ClinicSignId, string> = {
  YES: "Yes",
  NO: "No",
  PAIN: "Pain",
  FEVER: "Fever",
  MEDICINE: "Need Medicine",
  ALLERGY: "Allergy",
  HELP: "Need Help",
  WATER: "Need Water",
  COUNT_1: "1",
  COUNT_2: "2",
  COUNT_3: "3",
  COUNT_4: "4",
  COUNT_5: "5",
};

export function SignCameraCard({
  enabled,
  onToggle,
  videoRef,
  canvasRef,
  status,
  error,
  activeCandidate,
  confidence,
  dwellProgress,
}: SignCameraCardProps) {
  const confidencePct = Math.round(confidence * 100);
  const dwellPct = Math.round(dwellProgress * 100);
  const ringRadius = 16;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - Math.min(1, Math.max(0, dwellProgress)));

  let statusLabel = "Camera Off";
  let statusBadge = "bg-slate-100 text-slate-700";
  if (enabled) {
    if (status === "initializing") {
      statusLabel = "Starting Camera...";
      statusBadge = "bg-amber-100 text-amber-900";
    } else if (status === "ready") {
      statusLabel = "Tracking Active";
      statusBadge = "bg-emerald-100 text-emerald-900";
    } else if (status === "error") {
      statusLabel = "Offline Fallback";
      statusBadge = "bg-rose-100 text-rose-900";
    }
  }

  return (
    <section
      aria-label="Patient Sign Camera"
      className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Hand className="h-4 w-4 text-teal-700" />
          <h3 className="text-sm font-bold tracking-wide text-slate-800 uppercase">
            Patient Sign Camera
          </h3>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusBadge}`}
          >
            {statusLabel}
          </span>
        </div>

        <button
          type="button"
          onClick={onToggle}
          aria-pressed={enabled}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
            enabled
              ? "border border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200"
              : "bg-teal-700 text-white hover:bg-teal-800"
          }`}
        >
          {enabled ? (
            <>
              <CameraOff className="h-3.5 w-3.5" />
              Turn Off Camera
            </>
          ) : (
            <>
              <Camera className="h-3.5 w-3.5" />
              Enable Sign Camera
            </>
          )}
        </button>
      </div>

      {error && (
        <div
          role="status"
          className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-950"
        >
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto] sm:items-center">
        <div className="relative h-40 w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`h-full w-full -scale-x-100 object-cover ${
              enabled && status !== "error" ? "opacity-100" : "opacity-0"
            }`}
          />
          <canvas
            ref={canvasRef}
            className={`pointer-events-none absolute inset-0 h-full w-full -scale-x-100 object-cover ${
              enabled && status !== "error" ? "opacity-100" : "opacity-0"
            }`}
          />
          {(!enabled || status === "error") && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 px-4 text-center">
              <CameraOff className="h-5 w-5 text-slate-400" />
              <p className="text-xs font-medium text-slate-300">
                {enabled
                  ? "Camera unavailable — tap a clinic card below"
                  : "Camera paused — enable for hand signs or tap cards below"}
              </p>
            </div>
          )}
        </div>

        <div className="flex min-w-44 flex-col justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                Detected Sign
              </p>
              <p className="text-base font-bold text-slate-900">
                {activeCandidate
                  ? SIGN_DISPLAY_NAMES[activeCandidate]
                  : "Waiting..."}
              </p>
            </div>

            <div className="relative flex h-11 w-11 shrink-0 items-center justify-center">
              <svg className="h-11 w-11 -rotate-90" viewBox="0 0 40 40">
                <circle
                  cx="20"
                  cy="20"
                  r={ringRadius}
                  fill="none"
                  stroke="#e2e8f0"
                  strokeWidth="4"
                />
                <circle
                  cx="20"
                  cy="20"
                  r={ringRadius}
                  fill="none"
                  stroke={dwellPct >= 100 ? "#059669" : "#0d9488"}
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  className="transition-[stroke-dashoffset] duration-75"
                />
              </svg>
              <span className="absolute text-[10px] font-bold text-slate-700">
                {dwellPct}%
              </span>
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-slate-600">
              <span>Confidence</span>
              <span>{confidencePct}%</span>
            </div>
            <div className="relative h-2 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className={`h-full transition-all duration-100 ${
                  confidence >= CONFIDENCE_THRESHOLD
                    ? "bg-teal-600"
                    : "bg-amber-500"
                }`}
                style={{ width: `${Math.min(100, Math.max(0, confidencePct))}%` }}
              />
              <div
                title={`Threshold ${Math.round(CONFIDENCE_THRESHOLD * 100)}%`}
                className="absolute top-0 bottom-0 w-0.5 bg-slate-700/70"
                style={{ left: `${CONFIDENCE_THRESHOLD * 100}%` }}
              />
            </div>
            <p className="mt-1 text-[10px] text-slate-500">
              Hold sign steady 500ms ({Math.round(CONFIDENCE_THRESHOLD * 100)}%+ gate)
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
