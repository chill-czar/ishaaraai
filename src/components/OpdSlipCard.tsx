"use client";

import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ClipboardList,
  Clock,
  RotateCcw,
  Volume2,
} from "lucide-react";
import { type CounterMode, type OpdRecord } from "@/lib/clinic/schema";

export interface OpdSlipCardProps {
  mode: CounterMode;
  record: OpdRecord;
  onReadback: () => void;
  onReset: () => void;
}

type RecordFieldKey = keyof OpdRecord;

function getChangedFields(prev: OpdRecord, next: OpdRecord): RecordFieldKey[] {
  const changed: RecordFieldKey[] = [];
  const scalarKeys: Exclude<RecordFieldKey, "allergies" | "confirmedByPatient">[] = [
    "patientName",
    "age",
    "chiefComplaint",
    "painScaleOrDays",
    "department",
    "room",
    "medicine",
    "dosageTiming",
    "instructions",
  ];

  for (const key of scalarKeys) {
    if (prev[key] !== next[key] && next[key].length > 0) {
      changed.push(key);
    }
  }

  if (
    prev.allergies.join("|") !== next.allergies.join("|") &&
    next.allergies.length > 0
  ) {
    changed.push("allergies");
  }

  if (prev.confirmedByPatient !== next.confirmedByPatient && next.confirmedByPatient) {
    changed.push("confirmedByPatient");
  }

  return changed;
}

export function OpdSlipCard({
  mode,
  record,
  onReadback,
  onReset,
}: OpdSlipCardProps) {
  const prevRecordRef = useRef<OpdRecord>(record);
  const [highlighted, setHighlighted] = useState<Set<RecordFieldKey>>(new Set());

  useEffect(() => {
    const changed = getChangedFields(prevRecordRef.current, record);
    prevRecordRef.current = record;

    if (changed.length === 0) {
      return;
    }

    setHighlighted(new Set(changed));
    const timer = setTimeout(() => {
      setHighlighted(new Set());
    }, 1800);

    return () => clearTimeout(timer);
  }, [record]);

  const fieldBox = (key: RecordFieldKey) =>
    `rounded-xl border px-3 py-2 transition-all duration-500 ${
      highlighted.has(key)
        ? "border-teal-500 bg-teal-50 ring-2 ring-teal-300"
        : "border-slate-200 bg-slate-50/70"
    }`;

  return (
    <section
      aria-label="Live OPD and Prescription Slip"
      className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ClipboardList className="h-4 w-4 text-teal-700" />
          <h3 className="text-sm font-bold tracking-wide text-slate-800 uppercase">
            {mode === "pharmacy" ? "Pharmacy Rx Slip" : "Live OPD Slip"}
          </h3>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold transition-colors ${
            record.confirmedByPatient
              ? "bg-emerald-100 text-emerald-900"
              : "bg-slate-100 text-slate-700"
          }`}
        >
          {record.confirmedByPatient ? (
            <>
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
              Confirmed
            </>
          ) : (
            <>
              <Clock className="h-3.5 w-3.5 text-slate-500" />
              Pending Confirmation
            </>
          )}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        <div className={`${fieldBox("patientName")} col-span-2 sm:col-span-2`}>
          <p className="text-[10px] font-bold tracking-wide text-slate-500 uppercase">
            Patient Name
          </p>
          <p className="mt-0.5 text-sm font-bold text-slate-900">
            {record.patientName || "—"}
          </p>
        </div>

        <div className={fieldBox("age")}>
          <p className="text-[10px] font-bold tracking-wide text-slate-500 uppercase">
            Age
          </p>
          <p className="mt-0.5 text-sm font-bold text-slate-900">
            {record.age || "—"}
          </p>
        </div>

        <div className={`${fieldBox("chiefComplaint")} col-span-2`}>
          <p className="text-[10px] font-bold tracking-wide text-slate-500 uppercase">
            Chief Complaint
          </p>
          <p className="mt-0.5 text-sm font-bold text-slate-900">
            {record.chiefComplaint || "—"}
          </p>
        </div>

        <div className={fieldBox("painScaleOrDays")}>
          <p className="text-[10px] font-bold tracking-wide text-slate-500 uppercase">
            Pain / Days
          </p>
          <p className="mt-0.5 text-sm font-bold text-slate-900">
            {record.painScaleOrDays || "—"}
          </p>
        </div>

        <div className={fieldBox("department")}>
          <p className="text-[10px] font-bold tracking-wide text-slate-500 uppercase">
            Department
          </p>
          <p className="mt-0.5 text-sm font-bold text-slate-900">
            {record.department || "—"}
          </p>
        </div>

        <div className={fieldBox("room")}>
          <p className="text-[10px] font-bold tracking-wide text-slate-500 uppercase">
            Room
          </p>
          <p className="mt-0.5 text-sm font-bold text-slate-900">
            {record.room || "—"}
          </p>
        </div>

        <div className={fieldBox("allergies")}>
          <p className="text-[10px] font-bold tracking-wide text-slate-500 uppercase">
            Allergies
          </p>
          {record.allergies.length > 0 ? (
            <div className="mt-1 flex flex-wrap gap-1">
              {record.allergies.map((item) => (
                <span
                  key={item}
                  className="rounded-md bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-950"
                >
                  {item}
                </span>
              ))}
            </div>
          ) : (
            <p className="mt-0.5 text-sm font-bold text-slate-900">—</p>
          )}
        </div>

        <div className={fieldBox("medicine")}>
          <p className="text-[10px] font-bold tracking-wide text-slate-500 uppercase">
            Medicine
          </p>
          <p className="mt-0.5 text-sm font-bold text-slate-900">
            {record.medicine || "—"}
          </p>
        </div>

        <div className={`${fieldBox("dosageTiming")} col-span-2`}>
          <p className="text-[10px] font-bold tracking-wide text-slate-500 uppercase">
            Dosage Timing
          </p>
          <p className="mt-0.5 text-sm font-bold text-slate-900">
            {record.dosageTiming || "—"}
          </p>
        </div>

        <div className={`${fieldBox("instructions")} col-span-2 sm:col-span-3`}>
          <p className="text-[10px] font-bold tracking-wide text-slate-500 uppercase">
            Instructions
          </p>
          <p className="mt-0.5 text-sm font-medium text-slate-800">
            {record.instructions || "—"}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={onReadback}
          className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-teal-800"
        >
          <Volume2 className="h-4 w-4" />
          Read Back Instructions
        </button>

        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-100"
        >
          <RotateCcw className="h-4 w-4" />
          Reset
        </button>
      </div>
    </section>
  );
}
