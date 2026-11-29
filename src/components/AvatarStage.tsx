"use client";

import { useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Building2,
  Clock,
  DoorOpen,
  Droplets,
  Moon,
  Pill,
  RotateCcw,
  Sun,
  Thermometer,
  Utensils,
} from "lucide-react";
import {
  AVATARS,
  createAvatarPlayer,
  DEFAULT_AVATAR,
  type AvatarPlayer,
} from "@/lib/avatar/player";
import {
  type CounterPhase,
  type GlossToken,
  type VisualTag,
} from "@/lib/clinic/schema";

export interface AvatarStageProps {
  activeGloss: GlossToken[];
  playbackId: number;
  captionEn: string;
  captionHi: string;
  visualTags: VisualTag[];
  phase: CounterPhase;
  onFinished?: () => void;
}

function VisualTagPill({ tag }: { tag: VisualTag }) {
  const iconClass = "h-4 w-4 shrink-0";
  let iconNode: React.ReactNode;
  let badgeStyle = "border-slate-200 bg-slate-50 text-slate-800";

  switch (tag.icon) {
    case "morning":
      iconNode = <Sun className={`${iconClass} text-amber-600`} />;
      badgeStyle = "border-amber-200 bg-amber-50 text-amber-900";
      break;
    case "night":
      iconNode = <Moon className={`${iconClass} text-indigo-600`} />;
      badgeStyle = "border-indigo-200 bg-indigo-50 text-indigo-900";
      break;
    case "empty-stomach":
      iconNode = <Clock className={`${iconClass} text-orange-600`} />;
      badgeStyle = "border-orange-200 bg-orange-50 text-orange-900";
      break;
    case "after-food":
      iconNode = <Utensils className={`${iconClass} text-emerald-600`} />;
      badgeStyle = "border-emerald-200 bg-emerald-50 text-emerald-900";
      break;
    case "medicine":
      iconNode = <Pill className={`${iconClass} text-teal-600`} />;
      badgeStyle = "border-teal-200 bg-teal-50 text-teal-900";
      break;
    case "room":
      iconNode = <DoorOpen className={`${iconClass} text-sky-600`} />;
      badgeStyle = "border-sky-200 bg-sky-50 text-sky-900";
      break;
    case "department":
      iconNode = <Building2 className={`${iconClass} text-blue-600`} />;
      badgeStyle = "border-blue-200 bg-blue-50 text-blue-900";
      break;
    case "pain":
      iconNode = <Activity className={`${iconClass} text-rose-600`} />;
      badgeStyle = "border-rose-200 bg-rose-50 text-rose-900";
      break;
    case "fever":
      iconNode = <Thermometer className={`${iconClass} text-red-600`} />;
      badgeStyle = "border-red-200 bg-red-50 text-red-900";
      break;
    case "allergy":
      iconNode = <AlertTriangle className={`${iconClass} text-amber-700`} />;
      badgeStyle = "border-amber-300 bg-amber-50 text-amber-950";
      break;
    case "water":
      iconNode = <Droplets className={`${iconClass} text-cyan-600`} />;
      badgeStyle = "border-cyan-200 bg-cyan-50 text-cyan-900";
      break;
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${badgeStyle}`}
    >
      {iconNode}
      <span>{tag.label}</span>
    </span>
  );
}

export function AvatarStage({
  activeGloss,
  playbackId,
  captionEn,
  captionHi,
  visualTags,
  phase,
  onFinished,
}: AvatarStageProps) {
  const [selectedAvatar, setSelectedAvatar] = useState<number>(DEFAULT_AVATAR);
  const [renderMode, setRenderMode] = useState<"auto" | "2d">("auto");
  const [replayCount, setReplayCount] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<AvatarPlayer | null>(null);
  const activeGlossRef = useRef<GlossToken[]>(activeGloss);
  activeGlossRef.current = activeGloss;

  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const player = createAvatarPlayer(container, {
      showGloss: true,
      avatar: selectedAvatar,
      renderMode,
    });
    playerRef.current = player;
    player.load(activeGlossRef.current);

    return () => {
      player.destroy();
      if (playerRef.current === player) {
        playerRef.current = null;
      }
    };
  }, [selectedAvatar, renderMode]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;

    player.load(activeGloss);

    if (activeGloss.length === 0) {
      player.tick(0);
      setIsPlaying(false);
      return;
    }

    const lastEnd = activeGloss.reduce(
      (maxEnd, token) => Math.max(maxEnd, token.start + token.duration),
      0,
    );
    const totalDuration = lastEnd + 0.4;
    const startTime = performance.now();
    let finishedSent = false;
    let rafId = 0;

    player.play();
    setIsPlaying(true);

    const frame = (now: number) => {
      const elapsed = Math.max(0, (now - startTime) / 1000);
      player.tick(Math.min(elapsed, totalDuration));

      if (elapsed < totalDuration) {
        rafId = requestAnimationFrame(frame);
      } else {
        setIsPlaying(false);
        if (!finishedSent) {
          finishedSent = true;
          onFinishedRef.current?.();
        }
      }
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [activeGloss, playbackId, replayCount, selectedAvatar, renderMode]);

  const glossSummary = activeGloss.map((token) => token.gloss).join(" | ");

  return (
    <section
      aria-label="ISL Signing Avatar Stage"
      className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex h-2.5 w-2.5 rounded-full ${
              isPlaying
                ? "animate-pulse bg-teal-500"
                : phase === "AWAITING_PATIENT_REPLY"
                  ? "bg-amber-500"
                  : "bg-slate-300"
            }`}
          />
          <h2 className="text-sm font-bold tracking-wide text-slate-800 uppercase">
            Patient Sign Display
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <div
            role="group"
            aria-label="Select signing avatar"
            className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5"
          >
            {AVATARS.map((name, idx) => (
              <button
                key={name}
                type="button"
                onClick={() => setSelectedAvatar(idx)}
                aria-pressed={selectedAvatar === idx}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                  selectedAvatar === idx
                    ? "bg-teal-700 text-white shadow-xs"
                    : "text-slate-600 hover:bg-slate-200/70 hover:text-slate-900"
                }`}
              >
                {name}
              </button>
            ))}
          </div>

          <div
            role="group"
            aria-label="Select renderer mode"
            className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5"
          >
            {(["auto", "2d"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setRenderMode(mode)}
                aria-pressed={renderMode === mode}
                className={`rounded-md px-2 py-1 text-xs font-semibold transition-colors ${
                  renderMode === mode
                    ? "bg-slate-800 text-white shadow-xs"
                    : "text-slate-600 hover:bg-slate-200/70 hover:text-slate-900"
                }`}
              >
                {mode === "auto" ? "3D" : "2D"}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setReplayCount((c) => c + 1)}
            disabled={activeGloss.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Replay
          </button>
        </div>
      </div>

      <div className="relative h-72 w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-900 sm:h-80">
        <div
          ref={containerRef}
          className="relative h-full w-full text-white"
        />
        {isPlaying && (
          <span className="pointer-events-none absolute top-3 left-3 rounded-full bg-teal-600/90 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-white uppercase">
            Signing ISL
          </span>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-slate-50/90 p-3.5">
        <p
          lang="hi"
          className="text-lg leading-snug font-bold text-slate-950"
        >
          {captionHi}
        </p>
        <p className="mt-1 text-sm font-medium text-slate-700">{captionEn}</p>

        {glossSummary.length > 0 && (
          <p className="mt-2 font-mono text-xs font-semibold tracking-wide text-teal-800">
            GLOSS: {glossSummary}
          </p>
        )}

        {visualTags.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {visualTags.map((tag, idx) => (
              <VisualTagPill key={`${tag.icon}-${tag.label}-${idx}`} tag={tag} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
