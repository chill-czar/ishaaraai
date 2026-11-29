"use client";

import { useEffect, useRef, useState } from "react";
import { type HandLandmarker } from "@mediapipe/tasks-vision";
import { type PendingPatientReply } from "../clinic/state-machine";
import {
  classifyHandLandmarks,
  CONFIDENCE_GATE,
  signToPendingReply,
  type ClassificationResult,
  type ClinicSignId,
  type LandmarkPoint,
} from "./classifier";

export const CONFIDENCE_THRESHOLD = CONFIDENCE_GATE;
export const DWELL_DURATION_MS = 500;
export const UNCERTAIN_MIN_CONFIDENCE = 0.4;

const DEFAULT_WASM_BASE_PATH =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm";
const DEFAULT_HAND_MODEL_PATH =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

export type DetectorStatus = "idle" | "initializing" | "ready" | "error";

export interface DwellState {
  label: ClinicSignId | null;
  startedAt: number;
  confirmed: boolean;
}

export const INITIAL_DWELL_STATE: DwellState = {
  label: null,
  startedAt: 0,
  confirmed: false,
};

export interface DwellStepOutput {
  nextState: DwellState;
  activeCandidate: ClinicSignId | null;
  dwellProgress: number;
  fallbackCandidates: ClinicSignId[];
  confirmedReply: PendingPatientReply | null;
}

/**
 * Advances the 500ms confidence-gated dwell tracker by one classification frame.
 */
export function advanceDwellGate(
  state: DwellState,
  result: ClassificationResult | null,
  nowMs: number,
  options?: { confidenceThreshold?: number; dwellMs?: number },
): DwellStepOutput {
  const confidenceThreshold = options?.confidenceThreshold ?? CONFIDENCE_THRESHOLD;
  const dwellMs = options?.dwellMs ?? DWELL_DURATION_MS;

  if (!result) {
    return {
      nextState: INITIAL_DWELL_STATE,
      activeCandidate: null,
      dwellProgress: 0,
      fallbackCandidates: [],
      confirmedReply: null,
    };
  }

  if (result.label !== null && result.confidence >= confidenceThreshold) {
    if (state.label === result.label) {
      const elapsed = Math.max(0, nowMs - state.startedAt);
      const dwellProgress = Math.min(1, elapsed / dwellMs);
      if (elapsed >= dwellMs && !state.confirmed) {
        return {
          nextState: { ...state, confirmed: true },
          activeCandidate: result.label,
          dwellProgress: 1,
          fallbackCandidates: [],
          confirmedReply: result.reply ?? signToPendingReply(result.label, "camera"),
        };
      }
      return {
        nextState: state,
        activeCandidate: result.label,
        dwellProgress,
        fallbackCandidates: [],
        confirmedReply: null,
      };
    }

    return {
      nextState: { label: result.label, startedAt: nowMs, confirmed: false },
      activeCandidate: result.label,
      dwellProgress: 0,
      fallbackCandidates: [],
      confirmedReply: null,
    };
  }

  const fallbackCandidates =
    result.confidence >= UNCERTAIN_MIN_CONFIDENCE ? result.candidates.slice(0, 2) : [];

  return {
    nextState: INITIAL_DWELL_STATE,
    activeCandidate: null,
    dwellProgress: 0,
    fallbackCandidates,
    confirmedReply: null,
  };
}

export interface UseSignDetectorOptions {
  enabled?: boolean;
  onConfirmedSign: (reply: PendingPatientReply) => void;
  dwellMs?: number;
  confidenceThreshold?: number;
  wasmBasePath?: string;
  modelAssetPath?: string;
}

export interface UseSignDetectorResult {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  status: DetectorStatus;
  error: string | null;
  isReady: boolean;
  activeCandidate: ClinicSignId | null;
  confidence: number;
  dwellProgress: number;
  fallbackCandidates: ClinicSignId[];
  lastResult: ClassificationResult | null;
}

function formatDetectorError(err: unknown): string {
  if (err instanceof DOMException) {
    if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
      return "Camera permission denied. Use the quick-tap cards below.";
    }
    if (err.name === "NotFoundError" || err.name === "DevicesNotFoundError") {
      return "No camera detected. Use the quick-tap cards below.";
    }
  }
  if (err instanceof Error && /wasm|fetch|network|model|load/i.test(err.message)) {
    return "Hand tracking model unavailable offline. Use the quick-tap cards below.";
  }
  return "Camera sign detection unavailable. Use the quick-tap cards below.";
}

function toLandmarkPoints(landmarks: Array<{ x: number; y: number; z?: number }>): LandmarkPoint[] {
  return landmarks.map((pt) => ({ x: pt.x, y: pt.y, z: pt.z ?? 0 }));
}

export function useSignDetector(options: UseSignDetectorOptions): UseSignDetectorResult {
  const {
    enabled = true,
    onConfirmedSign,
    dwellMs = DWELL_DURATION_MS,
    confidenceThreshold = CONFIDENCE_THRESHOLD,
    wasmBasePath = DEFAULT_WASM_BASE_PATH,
    modelAssetPath = DEFAULT_HAND_MODEL_PATH,
  } = options;

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onConfirmedSignRef = useRef(onConfirmedSign);
  onConfirmedSignRef.current = onConfirmedSign;

  const [status, setStatus] = useState<DetectorStatus>(enabled ? "initializing" : "idle");
  const [error, setError] = useState<string | null>(null);
  const [activeCandidate, setActiveCandidate] = useState<ClinicSignId | null>(null);
  const [confidence, setConfidence] = useState(0);
  const [dwellProgress, setDwellProgress] = useState(0);
  const [fallbackCandidates, setFallbackCandidates] = useState<ClinicSignId[]>([]);
  const [lastResult, setLastResult] = useState<ClassificationResult | null>(null);

  useEffect(() => {
    if (!enabled) {
      setStatus("idle");
      setActiveCandidate(null);
      setConfidence(0);
      setDwellProgress(0);
      setFallbackCandidates([]);
      setLastResult(null);
      return;
    }

    let cancelled = false;
    let rafId = 0;
    let stream: MediaStream | null = null;
    let landmarker: HandLandmarker | null = null;
    let dwellState: DwellState = INITIAL_DWELL_STATE;
    let lastVideoTime = -1;
    let lastTimestamp = 0;
    const mountedVideoEl = videoRef.current;

    async function startDetector() {
      setStatus("initializing");
      setError(null);

      try {
        if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
          throw new Error("MediaDevices API unavailable");
        }

        const mediaStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        if (cancelled) {
          mediaStream.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = mediaStream;

        const videoEl = videoRef.current;
        if (videoEl) {
          videoEl.srcObject = mediaStream;
          await videoEl.play().catch(() => undefined);
        }

        const vision = await import("@mediapipe/tasks-vision");
        const fileset = await vision.FilesetResolver.forVisionTasks(wasmBasePath);
        const createLandmarker = (delegate: "GPU" | "CPU") =>
          vision.HandLandmarker.createFromOptions(fileset, {
            baseOptions: {
              modelAssetPath,
              delegate,
            },
            runningMode: "VIDEO",
            numHands: 2,
            minHandDetectionConfidence: 0.6,
            minHandPresenceConfidence: 0.6,
            minTrackingConfidence: 0.6,
          });
        const createdLandmarker = await createLandmarker("GPU").catch(() =>
          createLandmarker("CPU"),
        );

        if (cancelled) {
          createdLandmarker.close();
          return;
        }

        landmarker = createdLandmarker;
        setStatus("ready");

        let cachedCtx: CanvasRenderingContext2D | null = null;
        let cachedDrawer: InstanceType<typeof vision.DrawingUtils> | null = null;

        const renderLoop = () => {
          if (cancelled) return;

          const video = videoRef.current;
          const canvas = canvasRef.current;

          if (video && landmarker && video.readyState >= 2 && video.videoWidth > 0) {
            if (canvas) {
              if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
                canvas.width = video.videoWidth;
                canvas.height = video.videoHeight;
              }
            }

            if (video.currentTime !== lastVideoTime) {
              lastVideoTime = video.currentTime;
              const now = Math.max(lastTimestamp + 1, performance.now());
              lastTimestamp = now;

              try {
                const detection = landmarker.detectForVideo(video, now);

                if (canvas) {
                  const ctx = canvas.getContext("2d");
                  if (ctx) {
                    if (ctx !== cachedCtx || !cachedDrawer) {
                      cachedCtx = ctx;
                      cachedDrawer = new vision.DrawingUtils(ctx);
                    }
                    ctx.clearRect(0, 0, canvas.width, canvas.height);
                    for (const hand of detection.landmarks) {
                      cachedDrawer.drawConnectors(hand, vision.HandLandmarker.HAND_CONNECTIONS, {
                        color: "#38bdf8",
                        lineWidth: 2,
                      });
                      cachedDrawer.drawLandmarks(hand, {
                        color: "#f8fafc",
                        radius: 3,
                      });
                    }
                  }
                }

                const primaryHand = detection.landmarks[0];
                const secondaryHand = detection.landmarks[1];
                const result = primaryHand
                  ? classifyHandLandmarks(
                      toLandmarkPoints(primaryHand),
                      secondaryHand ? toLandmarkPoints(secondaryHand) : undefined,
                    )
                  : null;

                const step = advanceDwellGate(dwellState, result, now, {
                  confidenceThreshold,
                  dwellMs,
                });
                dwellState = step.nextState;

                setLastResult(result);
                setConfidence(result?.confidence ?? 0);
                setActiveCandidate(step.activeCandidate);
                setDwellProgress(step.dwellProgress);
                setFallbackCandidates(step.fallbackCandidates);

                if (step.confirmedReply) {
                  onConfirmedSignRef.current(step.confirmedReply);
                }
              } catch {
                // Keep loop alive across transient frame errors
              }
            }
          }

          rafId = requestAnimationFrame(renderLoop);
        };

        rafId = requestAnimationFrame(renderLoop);
      } catch (err) {
        if (cancelled) return;
        stream?.getTracks().forEach((t) => t.stop());
        stream = null;
        setStatus("error");
        setError(formatDetectorError(err));
      }
    }

    void startDetector();

    return () => {
      cancelled = true;
      if (rafId) {
        cancelAnimationFrame(rafId);
      }
      stream?.getTracks().forEach((t) => t.stop());
      if (mountedVideoEl) {
        mountedVideoEl.srcObject = null;
      }
      landmarker?.close();
    };
  }, [enabled, dwellMs, confidenceThreshold, wasmBasePath, modelAssetPath]);

  return {
    videoRef,
    canvasRef,
    status,
    error,
    isReady: status === "ready",
    activeCandidate,
    confidence,
    dwellProgress,
    fallbackCandidates,
    lastResult,
  };
}
