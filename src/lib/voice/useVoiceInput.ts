"use client";

import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

interface SpeechRecognitionAlternativeLike {
  readonly transcript: string;
  readonly confidence: number;
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  item?(index: number): SpeechRecognitionAlternativeLike | undefined;
  [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

interface SpeechRecognitionResultListLike {
  readonly length: number;
  item?(index: number): SpeechRecognitionResultLike | undefined;
  [index: number]: SpeechRecognitionResultLike | undefined;
}

interface SpeechRecognitionEventLike extends Event {
  readonly resultIndex: number;
  readonly results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionErrorEventLike extends Event {
  readonly error: string;
  readonly message?: string;
}

interface SpeechRecognitionInstance extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: ((this: SpeechRecognitionInstance, ev: Event) => void) | null;
  onresult:
    | ((
        this: SpeechRecognitionInstance,
        ev: SpeechRecognitionEventLike,
      ) => void)
    | null;
  onerror:
    | ((
        this: SpeechRecognitionInstance,
        ev: SpeechRecognitionErrorEventLike,
      ) => void)
    | null;
  onend: ((this: SpeechRecognitionInstance, ev: Event) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

interface WindowWithSpeechRecognition extends Window {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
}

export interface UseVoiceInputOptions {
  onTranscript: (text: string) => void;
  onAudioCaptured?: (audioBase64: string, mimeType: string) => void;
  autoListen?: boolean;
}

export interface UseVoiceInputResult {
  isListening: boolean;
  supportsSpeechApi: boolean;
  draftText: string;
  setDraftText: (text: string) => void;
  startListening: () => void;
  stopListening: () => void;
  submitText: (text?: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  error: string | null;
}

export interface VoiceCaptureControllerOptions {
  getOnTranscript: () => (text: string) => void;
  getOnAudioCaptured: () =>
    ((audioBase64: string, mimeType: string) => void) | undefined;
  onListeningChange: (listening: boolean) => void;
  onDraftChange: (text: string) => void;
  onError: (message: string | null) => void;
  onFocusFallback: () => void;
}

export interface VoiceCaptureController {
  start: () => void;
  stop: (cancelPendingAndInflight?: boolean) => void;
  dispose: () => void;
}

const PREFERRED_AUDIO_MIME_TYPES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg",
] as const;

function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") {
    return null;
  }
  const win = window as WindowWithSpeechRecognition;
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function canRecordAudio(): boolean {
  return (
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function" &&
    typeof MediaRecorder !== "undefined"
  );
}

function pickSupportedAudioMimeType(): string | undefined {
  if (
    typeof MediaRecorder === "undefined" ||
    typeof MediaRecorder.isTypeSupported !== "function"
  ) {
    return undefined;
  }
  return PREFERRED_AUDIO_MIME_TYPES.find((mimeType) =>
    MediaRecorder.isTypeSupported(mimeType),
  );
}

function formatVoiceError(err: unknown): string {
  if (err instanceof DOMException) {
    if (
      err.name === "NotAllowedError" ||
      err.name === "PermissionDeniedError"
    ) {
      return "Microphone permission denied. Type or use Wispr Flow.";
    }
    if (err.name === "NotFoundError" || err.name === "DevicesNotFoundError") {
      return "No microphone detected. Type or use Wispr Flow.";
    }
  }
  return "Voice input unavailable. Type or use Wispr Flow.";
}

function formatSpeechRecognitionError(code: string): string {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone permission denied. Type or use Wispr Flow.";
    case "audio-capture":
      return "No microphone detected. Type or use Wispr Flow.";
    case "no-speech":
      return "No speech detected. Speak again or type.";
    case "network":
      return "Speech recognition network error. Type or use Wispr Flow.";
    default:
      return "Speech recognition interrupted. Type or use Wispr Flow.";
  }
}

export function extractBase64Payload(dataUrlOrBase64: string): string {
  return dataUrlOrBase64.includes(",")
    ? (dataUrlOrBase64.split(",")[1] ?? "")
    : dataUrlOrBase64;
}

/**
 * Returns true when Space push-to-talk must not hijack normal keyboard behavior
 * (typing in inputs/editables or activating interactive controls such as buttons/links).
 */
export function shouldIgnoreSpaceShortcut(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") {
    return false;
  }

  const el = target as {
    isContentEditable?: unknown;
    tagName?: unknown;
    getAttribute?: (name: string) => string | null;
    closest?: (selector: string) => unknown;
  };

  if (el.isContentEditable === true) {
    return true;
  }

  const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
  if (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    tag === "BUTTON" ||
    tag === "A" ||
    tag === "SUMMARY"
  ) {
    return true;
  }

  if (typeof el.getAttribute === "function") {
    const role = el.getAttribute("role");
    if (role?.toLowerCase() === "button") {
      return true;
    }
  }

  if (typeof el.closest === "function") {
    if (
      el.closest(
        'button, a, summary, [role="button"], [contenteditable="true"]',
      )
    ) {
      return true;
    }
  }

  return false;
}

function stopMediaStream(stream: MediaStream | null): void {
  if (!stream) {
    return;
  }
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

interface ActiveRecognitionEntry {
  instance: SpeechRecognitionInstance;
  sessionId: number;
  intentionalStop: boolean;
}

/**
 * Creates a framework-agnostic voice capture controller coordinating:
 * - MediaRecorder cloud STT capture (preferred when onAudioCaptured is provided)
 * - Web Speech API SpeechRecognition (primary when onAudioCaptured is omitted, or fallback)
 * - Safe session isolation across async getUserMedia() and graceful SpeechRecognition stop()
 */
export function createVoiceCaptureController(
  opts: VoiceCaptureControllerOptions,
): VoiceCaptureController {
  let recognitionSessionId = 0;
  let activeRecognition: ActiveRecognitionEntry | null = null;
  let recordingSessionId = 0;
  let pendingGetUserMediaSessionId: number | null = null;
  let activeRecorder: MediaRecorder | null = null;
  let activeStream: MediaStream | null = null;
  let disposed = false;

  const stop = (cancelPendingAndInflight = false): void => {
    // Always invalidate pending getUserMedia() so stopListening() prevents late recorder.start().
    pendingGetUserMediaSessionId = null;

    if (activeRecognition) {
      const entry = activeRecognition;
      entry.intentionalStop = true;

      if (cancelPendingAndInflight) {
        recognitionSessionId += 1;
        activeRecognition = null;
        try {
          entry.instance.abort();
        } catch {
          try {
            entry.instance.stop();
          } catch {
            // Ignore abort/stop errors on already-ended recognition instances.
          }
        }
      } else {
        // Keep activeRecognition and recognitionSessionId alive until onend/onerror so
        // the browser's flushed final onresult is still accepted.
        try {
          entry.instance.stop();
        } catch {
          try {
            entry.instance.abort();
          } catch {
            // Ignore stop/abort errors on already-ended recognition instances.
          }
          if (activeRecognition === entry) {
            activeRecognition = null;
          }
        }
      }
    } else if (cancelPendingAndInflight) {
      recognitionSessionId += 1;
    }

    if (cancelPendingAndInflight) {
      recordingSessionId += 1;
    }

    const recorder = activeRecorder;
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        stopMediaStream(activeStream);
        activeStream = null;
        activeRecorder = null;
      }
    } else {
      stopMediaStream(activeStream);
      activeStream = null;
      activeRecorder = null;
    }

    if (!disposed) {
      opts.onListeningChange(false);
    }
  };

  const startSpeechRecognition = (): boolean => {
    const SpeechCtor = getSpeechRecognitionConstructor();
    if (!SpeechCtor) {
      return false;
    }

    try {
      const sessionId = ++recognitionSessionId;
      const recognition = new SpeechCtor();
      recognition.lang = "en-IN";
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      let submittedInSession = false;
      const entry: ActiveRecognitionEntry = {
        instance: recognition,
        sessionId,
        intentionalStop: false,
      };
      activeRecognition = entry;

      recognition.onstart = () => {
        if (!disposed && recognitionSessionId === sessionId) {
          opts.onListeningChange(true);
        }
      };

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        if (disposed || recognitionSessionId !== sessionId) {
          return;
        }

        let finalTranscript = "";
        let interimTranscript = "";

        for (let i = 0; i < event.results.length; i += 1) {
          const result = event.results[i] ?? event.results.item?.(i);
          if (!result) {
            continue;
          }
          const alt = result[0] ?? result.item?.(0);
          if (!alt) {
            continue;
          }
          if (result.isFinal) {
            finalTranscript += alt.transcript;
          } else {
            interimTranscript += alt.transcript;
          }
        }

        const finalTrimmed = finalTranscript.trim();
        if (finalTrimmed.length > 0 && !submittedInSession) {
          submittedInSession = true;
          opts.onDraftChange("");
          opts.getOnTranscript()(finalTrimmed);
          return;
        }

        const combined = `${finalTranscript}${interimTranscript}`.trimStart();
        if (combined.length > 0 && !submittedInSession) {
          opts.onDraftChange(combined);
        }
      };

      recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
        if (recognitionSessionId !== sessionId) {
          return;
        }
        if (activeRecognition === entry) {
          activeRecognition = null;
        }
        if (disposed) {
          return;
        }
        opts.onListeningChange(false);
        if (entry.intentionalStop && event.error === "aborted") {
          return;
        }
        opts.onError(formatSpeechRecognitionError(event.error));
        opts.onFocusFallback();
      };

      recognition.onend = () => {
        if (activeRecognition === entry) {
          activeRecognition = null;
        }
        if (!disposed && recognitionSessionId === sessionId) {
          opts.onListeningChange(false);
        }
      };

      opts.onListeningChange(true);
      recognition.start();
      return true;
    } catch (err) {
      activeRecognition = null;
      if (!disposed) {
        opts.onListeningChange(false);
        opts.onError(formatVoiceError(err));
        opts.onFocusFallback();
      }
      return true;
    }
  };

  const startMediaRecorder = async (
    allowSpeechFallback: boolean,
  ): Promise<void> => {
    const sessionId = ++recordingSessionId;
    pendingGetUserMediaSessionId = sessionId;
    let awaitingGetUserMedia = true;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const wasPendingCancelled = pendingGetUserMediaSessionId !== sessionId;
      awaitingGetUserMedia = false;
      if (pendingGetUserMediaSessionId === sessionId) {
        pendingGetUserMediaSessionId = null;
      }

      if (disposed || recordingSessionId !== sessionId || wasPendingCancelled) {
        stopMediaStream(stream);
        return;
      }

      activeStream = stream;
      const mimeType = pickSupportedAudioMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      activeRecorder = recorder;

      const chunks: Blob[] = [];
      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data.size > 0) {
          chunks.push(event.data);
        }
      };

      recorder.onerror = () => {
        stopMediaStream(stream);
        if (activeStream === stream) {
          activeStream = null;
        }
        if (activeRecorder === recorder) {
          activeRecorder = null;
        }
        if (disposed || recordingSessionId !== sessionId) {
          return;
        }
        opts.onListeningChange(false);
        opts.onError("Audio recording failed. Type or use Wispr Flow.");
      };

      recorder.onstop = () => {
        stopMediaStream(stream);
        if (activeStream === stream) {
          activeStream = null;
        }
        if (activeRecorder === recorder) {
          activeRecorder = null;
        }

        if (disposed || recordingSessionId !== sessionId) {
          return;
        }

        opts.onListeningChange(false);

        const resolvedMime =
          recorder.mimeType.length > 0
            ? recorder.mimeType
            : (mimeType ?? "audio/webm");
        const audioBlob = new Blob(chunks, { type: resolvedMime });
        const onAudioCaptured = opts.getOnAudioCaptured();
        if (audioBlob.size === 0 || !onAudioCaptured) {
          return;
        }

        const reader = new FileReader();
        reader.onloadend = () => {
          if (disposed || recordingSessionId !== sessionId) {
            return;
          }
          const rawResult =
            typeof reader.result === "string" ? reader.result : "";
          const base64 = extractBase64Payload(rawResult);
          if (base64.length > 0) {
            opts.getOnAudioCaptured()?.(base64, resolvedMime);
          }
        };
        reader.readAsDataURL(audioBlob);
      };

      recorder.start();
      if (!disposed && recordingSessionId === sessionId) {
        opts.onListeningChange(true);
      }
    } catch (err) {
      const wasCancelledWhilePending =
        awaitingGetUserMedia && pendingGetUserMediaSessionId !== sessionId;
      if (pendingGetUserMediaSessionId === sessionId) {
        pendingGetUserMediaSessionId = null;
      }
      if (
        disposed ||
        recordingSessionId !== sessionId ||
        wasCancelledWhilePending
      ) {
        return;
      }

      const isPermissionDenied =
        err instanceof DOMException &&
        (err.name === "NotAllowedError" ||
          err.name === "PermissionDeniedError");

      if (
        allowSpeechFallback &&
        !isPermissionDenied &&
        startSpeechRecognition()
      ) {
        return;
      }

      opts.onListeningChange(false);
      opts.onError(formatVoiceError(err));
      opts.onFocusFallback();
    }
  };

  const start = (): void => {
    opts.onError(null);
    stop(true);

    if (opts.getOnAudioCaptured() && canRecordAudio()) {
      void startMediaRecorder(true);
      return;
    }

    if (startSpeechRecognition()) {
      return;
    }

    opts.onError(
      "Voice capture unavailable in this browser. Type or use Wispr Flow.",
    );
    opts.onFocusFallback();
  };

  const dispose = (): void => {
    disposed = true;
    stop(true);
  };

  return { start, stop, dispose };
}

/**
 * Unified voice-first input hook supporting:
 * 1. MediaRecorder audio capture when onAudioCaptured is provided
 * 2. Browser SpeechRecognition / webkitSpeechRecognition (en-IN, interimResults)
 * 3. Auto-focused Wispr Flow-compatible inputRef with Enter submit and Space push-to-talk
 */
export function useVoiceInput(
  options: UseVoiceInputOptions,
): UseVoiceInputResult {
  const { onTranscript, onAudioCaptured, autoListen = false } = options;

  const [isListening, setIsListening] = useState(false);
  const [supportsSpeechApi, setSupportsSpeechApi] = useState(false);
  const [speechApiChecked, setSpeechApiChecked] = useState(false);
  const [draftText, setDraftTextState] = useState("");
  const [error, setError] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const draftTextRef = useRef("");
  const onTranscriptRef = useRef(onTranscript);
  const onAudioCapturedRef = useRef(onAudioCaptured);
  onTranscriptRef.current = onTranscript;
  onAudioCapturedRef.current = onAudioCaptured;

  const spaceHoldActiveRef = useRef(false);
  const prevAutoListenRef = useRef(false);

  const setDraftText = useCallback((text: string) => {
    draftTextRef.current = text;
    setDraftTextState(text);
  }, []);

  const controllerRef = useRef<VoiceCaptureController | null>(null);
  const getController = useCallback((): VoiceCaptureController => {
    controllerRef.current ??= createVoiceCaptureController({
      getOnTranscript: () => onTranscriptRef.current,
      getOnAudioCaptured: () => onAudioCapturedRef.current,
      onListeningChange: setIsListening,
      onDraftChange: setDraftText,
      onError: setError,
      onFocusFallback: () => {
        inputRef.current?.focus({ preventScroll: true });
      },
    });
    return controllerRef.current;
  }, [setDraftText]);

  const startListening = useCallback(() => {
    getController().start();
  }, [getController]);

  const stopListening = useCallback(() => {
    controllerRef.current?.stop(false);
  }, []);

  const submitText = useCallback((overrideText?: string) => {
    const candidate = (overrideText ?? draftTextRef.current).trim();
    if (candidate.length === 0) {
      return;
    }
    draftTextRef.current = "";
    setDraftTextState("");
    setError(null);
    onTranscriptRef.current(candidate);
  }, []);

  useEffect(() => {
    const supported = getSpeechRecognitionConstructor() !== null;
    setSupportsSpeechApi(supported);
    setSpeechApiChecked(true);
    inputRef.current?.focus({ preventScroll: true });

    const controller = getController();
    return () => {
      controller.dispose();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, [getController]);

  useEffect(() => {
    if (!speechApiChecked) {
      return;
    }
    if (!autoListen) {
      prevAutoListenRef.current = false;
      return;
    }
    if (!prevAutoListenRef.current) {
      prevAutoListenRef.current = true;
      if (supportsSpeechApi) {
        startListening();
      } else {
        inputRef.current?.focus({ preventScroll: true });
      }
    }
  }, [autoListen, speechApiChecked, startListening, supportsSpeechApi]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const handleWindowKeyDown = (event: KeyboardEvent) => {
      if (
        inputRef.current &&
        event.target === inputRef.current &&
        event.key === "Enter" &&
        !event.shiftKey &&
        !event.isComposing
      ) {
        event.preventDefault();
        submitText();
        return;
      }

      if (
        event.code !== "Space" ||
        event.repeat ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        shouldIgnoreSpaceShortcut(event.target)
      ) {
        return;
      }
      event.preventDefault();
      spaceHoldActiveRef.current = true;
      startListening();
    };

    const handleWindowKeyUp = (event: KeyboardEvent) => {
      if (event.code !== "Space" || !spaceHoldActiveRef.current) {
        return;
      }
      spaceHoldActiveRef.current = false;
      stopListening();
    };

    const handleWindowBlur = () => {
      if (!spaceHoldActiveRef.current) {
        return;
      }
      spaceHoldActiveRef.current = false;
      stopListening();
    };

    window.addEventListener("keydown", handleWindowKeyDown);
    window.addEventListener("keyup", handleWindowKeyUp);
    window.addEventListener("blur", handleWindowBlur);
    return () => {
      window.removeEventListener("keydown", handleWindowKeyDown);
      window.removeEventListener("keyup", handleWindowKeyUp);
      window.removeEventListener("blur", handleWindowBlur);
    };
  }, [startListening, stopListening, submitText]);

  return {
    isListening,
    supportsSpeechApi,
    draftText,
    setDraftText,
    startListening,
    stopListening,
    submitText,
    inputRef,
    error,
  };
}
