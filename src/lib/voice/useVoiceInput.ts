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

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable) {
    return true;
  }
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

function stopMediaStream(stream: MediaStream | null): void {
  if (!stream) {
    return;
  }
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

/**
 * Unified voice-first input hook supporting:
 * 1. Browser SpeechRecognition / webkitSpeechRecognition (en-IN, interimResults)
 * 2. Optional MediaRecorder audio capture fallback when onAudioCaptured is provided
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

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const intentionalStopRef = useRef(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordingSessionRef = useRef(0);
  const mountedRef = useRef(true);
  const spaceHoldActiveRef = useRef(false);
  const prevAutoListenRef = useRef(false);

  const setDraftText = useCallback((text: string) => {
    draftTextRef.current = text;
    setDraftTextState(text);
  }, []);

  const stopActiveCapture = useCallback((cancelAudioUpload: boolean) => {
    if (recognitionRef.current) {
      intentionalStopRef.current = true;
      const recognition = recognitionRef.current;
      recognitionRef.current = null;
      try {
        recognition.stop();
      } catch {
        try {
          recognition.abort();
        } catch {
          // Ignore stop/abort errors on already-ended recognition instances.
        }
      }
    }

    if (cancelAudioUpload) {
      recordingSessionRef.current += 1;
    }

    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        stopMediaStream(mediaStreamRef.current);
        mediaStreamRef.current = null;
        recorderRef.current = null;
      }
    } else {
      stopMediaStream(mediaStreamRef.current);
      mediaStreamRef.current = null;
      recorderRef.current = null;
    }

    if (mountedRef.current) {
      setIsListening(false);
    }
  }, []);

  const stopListening = useCallback(() => {
    stopActiveCapture(false);
  }, [stopActiveCapture]);

  const startMediaRecorder = useCallback(async () => {
    const sessionId = ++recordingSessionRef.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current || recordingSessionRef.current !== sessionId) {
        stopMediaStream(stream);
        return;
      }

      mediaStreamRef.current = stream;
      const mimeType = pickSupportedAudioMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;

      const chunks: Blob[] = [];
      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data.size > 0) {
          chunks.push(event.data);
        }
      };

      recorder.onerror = () => {
        stopMediaStream(stream);
        if (mediaStreamRef.current === stream) {
          mediaStreamRef.current = null;
        }
        if (recorderRef.current === recorder) {
          recorderRef.current = null;
        }
        if (mountedRef.current) {
          setIsListening(false);
          setError("Audio recording failed. Type or use Wispr Flow.");
        }
      };

      recorder.onstop = () => {
        stopMediaStream(stream);
        if (mediaStreamRef.current === stream) {
          mediaStreamRef.current = null;
        }
        if (recorderRef.current === recorder) {
          recorderRef.current = null;
        }

        if (mountedRef.current) {
          setIsListening(false);
        }

        if (!mountedRef.current || recordingSessionRef.current !== sessionId) {
          return;
        }

        const resolvedMime =
          recorder.mimeType.length > 0
            ? recorder.mimeType
            : (mimeType ?? "audio/webm");
        const audioBlob = new Blob(chunks, { type: resolvedMime });
        if (audioBlob.size === 0 || !onAudioCapturedRef.current) {
          return;
        }

        const reader = new FileReader();
        reader.onloadend = () => {
          if (
            !mountedRef.current ||
            recordingSessionRef.current !== sessionId
          ) {
            return;
          }
          const rawResult =
            typeof reader.result === "string" ? reader.result : "";
          const base64 = rawResult.includes(",")
            ? (rawResult.split(",")[1] ?? "")
            : rawResult;
          if (base64.length > 0) {
            onAudioCapturedRef.current?.(base64, resolvedMime);
          }
        };
        reader.readAsDataURL(audioBlob);
      };

      recorder.start();
      if (mountedRef.current && recordingSessionRef.current === sessionId) {
        setIsListening(true);
      }
    } catch (err) {
      if (mountedRef.current && recordingSessionRef.current === sessionId) {
        setIsListening(false);
        setError(formatVoiceError(err));
        inputRef.current?.focus({ preventScroll: true });
      }
    }
  }, []);

  const startListening = useCallback(() => {
    setError(null);
    stopActiveCapture(true);

    const SpeechCtor = getSpeechRecognitionConstructor();
    if (SpeechCtor) {
      try {
        const recognition = new SpeechCtor();
        recognition.lang = "en-IN";
        recognition.continuous = false;
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;

        let submittedInSession = false;
        intentionalStopRef.current = false;
        recognitionRef.current = recognition;

        recognition.onstart = () => {
          if (mountedRef.current && recognitionRef.current === recognition) {
            setIsListening(true);
          }
        };

        recognition.onresult = (event: SpeechRecognitionEventLike) => {
          if (!mountedRef.current || recognitionRef.current !== recognition) {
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
            setDraftText("");
            onTranscriptRef.current(finalTrimmed);
            return;
          }

          const combined = `${finalTranscript}${interimTranscript}`.trimStart();
          if (combined.length > 0 && !submittedInSession) {
            setDraftText(combined);
          }
        };

        recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
          if (recognitionRef.current === recognition) {
            recognitionRef.current = null;
          }
          if (!mountedRef.current) {
            return;
          }
          setIsListening(false);
          if (intentionalStopRef.current && event.error === "aborted") {
            return;
          }
          setError(formatSpeechRecognitionError(event.error));
          inputRef.current?.focus({ preventScroll: true });
        };

        recognition.onend = () => {
          if (recognitionRef.current === recognition) {
            recognitionRef.current = null;
          }
          if (mountedRef.current) {
            setIsListening(false);
          }
        };

        setIsListening(true);
        recognition.start();
        return;
      } catch (err) {
        recognitionRef.current = null;
        if (mountedRef.current) {
          setIsListening(false);
          setError(formatVoiceError(err));
        }
        return;
      }
    }

    if (onAudioCapturedRef.current && canRecordAudio()) {
      void startMediaRecorder();
      return;
    }

    setError(
      "Voice capture unavailable in this browser. Type or use Wispr Flow.",
    );
    inputRef.current?.focus({ preventScroll: true });
  }, [setDraftText, startMediaRecorder, stopActiveCapture]);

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
    mountedRef.current = true;
    const supported = getSpeechRecognitionConstructor() !== null;
    setSupportsSpeechApi(supported);
    setSpeechApiChecked(true);
    inputRef.current?.focus({ preventScroll: true });

    return () => {
      mountedRef.current = false;
      stopActiveCapture(true);
    };
  }, [stopActiveCapture]);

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
        isEditableElement(event.target)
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

    window.addEventListener("keydown", handleWindowKeyDown);
    window.addEventListener("keyup", handleWindowKeyUp);
    return () => {
      window.removeEventListener("keydown", handleWindowKeyDown);
      window.removeEventListener("keyup", handleWindowKeyUp);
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
