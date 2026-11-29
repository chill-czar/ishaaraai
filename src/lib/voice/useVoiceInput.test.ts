import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createVoiceCaptureController,
  extractBase64Payload,
  shouldIgnoreSpaceShortcut,
  type VoiceCaptureControllerOptions,
} from "./useVoiceInput";

interface MockSpeechResult {
  isFinal: boolean;
  length: number;
  0: { transcript: string; confidence: number };
}

class MockSpeechRecognition extends EventTarget {
  static instances: MockSpeechRecognition[] = [];

  lang = "";
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  onstart: ((ev: Event) => void) | null = null;
  onresult:
    | ((ev: { resultIndex: number; results: MockSpeechResult[] }) => void)
    | null = null;
  onerror: ((ev: { error: string; message?: string }) => void) | null = null;
  onend: ((ev: Event) => void) | null = null;

  start = vi.fn(() => {
    this.onstart?.(new Event("start"));
  });
  stop = vi.fn();
  abort = vi.fn();

  constructor() {
    super();
    MockSpeechRecognition.instances.push(this);
  }
}

class MockMediaRecorder {
  static instances: MockMediaRecorder[] = [];
  static isTypeSupported = vi.fn(() => true);

  state: "inactive" | "recording" = "inactive";
  mimeType: string;
  ondataavailable: ((ev: { data: Blob }) => void) | null = null;
  onerror: (() => void) | null = null;
  onstop: (() => void) | null = null;

  start = vi.fn(() => {
    this.state = "recording";
  });

  stop = vi.fn(() => {
    this.state = "inactive";
    this.ondataavailable?.({
      data: new Blob(["hello"], { type: this.mimeType }),
    });
    this.onstop?.();
  });

  constructor(_stream: MediaStream, options?: { mimeType?: string }) {
    this.mimeType = options?.mimeType ?? "audio/webm";
    MockMediaRecorder.instances.push(this);
  }
}

class MockFileReader {
  result: string | ArrayBuffer | null = null;
  onloadend: (() => void) | null = null;

  readAsDataURL = vi.fn(() => {
    this.result = "data:audio/webm;codecs=opus;base64,UklGRg==";
    this.onloadend?.();
  });
}

function makeControllerHarness(
  overrides?: Partial<VoiceCaptureControllerOptions>,
) {
  const listeningStates: boolean[] = [];
  const drafts: string[] = [];
  const transcripts: string[] = [];
  const errors: Array<string | null> = [];
  const onFocusFallback = vi.fn();

  const onTranscript = (text: string) => {
    transcripts.push(text);
  };

  const controller = createVoiceCaptureController({
    getOnTranscript: () => onTranscript,
    getOnAudioCaptured: () => undefined,
    onListeningChange: (listening) => {
      listeningStates.push(listening);
    },
    onDraftChange: (text) => {
      drafts.push(text);
    },
    onError: (msg) => {
      errors.push(msg);
    },
    onFocusFallback,
    ...overrides,
  });

  return {
    controller,
    listeningStates,
    drafts,
    transcripts,
    errors,
    onFocusFallback,
  };
}

describe("useVoiceInput helpers and capture controller", () => {
  afterEach(() => {
    MockSpeechRecognition.instances = [];
    MockMediaRecorder.instances = [];
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe("shouldIgnoreSpaceShortcut", () => {
    it("ignores editable elements, buttons, links, summaries, and role=button controls", () => {
      expect(shouldIgnoreSpaceShortcut(null)).toBe(false);
      expect(
        shouldIgnoreSpaceShortcut({
          tagName: "BODY",
        } as unknown as EventTarget),
      ).toBe(false);
      expect(
        shouldIgnoreSpaceShortcut({ tagName: "DIV" } as unknown as EventTarget),
      ).toBe(false);

      expect(
        shouldIgnoreSpaceShortcut({
          isContentEditable: true,
        } as unknown as EventTarget),
      ).toBe(true);
      for (const tagName of [
        "INPUT",
        "TEXTAREA",
        "SELECT",
        "BUTTON",
        "A",
        "SUMMARY",
      ]) {
        expect(
          shouldIgnoreSpaceShortcut({ tagName } as unknown as EventTarget),
        ).toBe(true);
      }

      expect(
        shouldIgnoreSpaceShortcut({
          tagName: "DIV",
          getAttribute: (name: string) => (name === "role" ? "button" : null),
        } as unknown as EventTarget),
      ).toBe(true);

      expect(
        shouldIgnoreSpaceShortcut({
          tagName: "SPAN",
          closest: () => ({ tagName: "BUTTON" }),
        } as unknown as EventTarget),
      ).toBe(true);
    });
  });

  describe("extractBase64Payload", () => {
    it("strips data URL prefix cleanly and preserves raw base64", () => {
      expect(
        extractBase64Payload("data:audio/webm;codecs=opus;base64,QUJD"),
      ).toBe("QUJD");
      expect(extractBase64Payload("QUJD")).toBe("QUJD");
    });
  });

  describe("SpeechRecognition graceful stop vs cancellation", () => {
    it("keeps session alive on stop(false) so flushed final onresult is delivered", () => {
      vi.stubGlobal("window", {
        SpeechRecognition: MockSpeechRecognition,
      });

      const { controller, transcripts, listeningStates } =
        makeControllerHarness();
      controller.start();

      const instance = MockSpeechRecognition.instances[0];
      expect(instance).toBeDefined();
      expect(instance!.lang).toBe("en-IN");
      expect(instance!.interimResults).toBe(true);

      // Graceful stop (Space keyup / stopListening) calls stop(), not abort()
      controller.stop(false);
      expect(instance!.stop).toHaveBeenCalledTimes(1);
      expect(instance!.abort).not.toHaveBeenCalled();

      // Browser flushes final transcript after stop() before onend
      instance!.onresult?.({
        resultIndex: 0,
        results: [
          {
            isFinal: true,
            length: 1,
            0: {
              transcript: "  Take paracetamol after food ",
              confidence: 0.94,
            },
          },
        ],
      });
      instance!.onend?.(new Event("end"));

      expect(transcripts).toEqual(["Take paracetamol after food"]);
      expect(listeningStates.at(-1)).toBe(false);
    });

    it("invalidates stale recognition errors and aborted results across restarts", () => {
      vi.stubGlobal("window", {
        SpeechRecognition: MockSpeechRecognition,
      });

      const { controller, transcripts, errors, listeningStates } =
        makeControllerHarness();
      controller.start();
      const first = MockSpeechRecognition.instances[0]!;

      // Restart invalidates first session via stop(true) -> abort()
      controller.start();
      const second = MockSpeechRecognition.instances[1]!;
      expect(first.abort).toHaveBeenCalledTimes(1);

      // Stale events on first instance must be ignored
      first.onresult?.({
        resultIndex: 0,
        results: [
          {
            isFinal: true,
            length: 1,
            0: { transcript: "stale words", confidence: 0.9 },
          },
        ],
      });
      first.onerror?.({ error: "network" });
      first.onend?.(new Event("end"));

      expect(transcripts).toEqual([]);
      expect(errors).toEqual([null, null]);
      expect(listeningStates.at(-1)).toBe(true);

      // Intentional stop on second instance with aborted error suppresses error
      controller.stop(false);
      second.onerror?.({ error: "aborted" });
      expect(errors).toEqual([null, null]);
    });
  });

  describe("MediaRecorder cloud STT preference and pending getUserMedia race", () => {
    it("prefers MediaRecorder when onAudioCaptured is provided even if SpeechRecognition exists", async () => {
      const trackStop = vi.fn();
      const getUserMedia = vi.fn(async () => ({
        getTracks: () => [{ stop: trackStop }],
      }));

      vi.stubGlobal("window", {
        SpeechRecognition: MockSpeechRecognition,
      });
      vi.stubGlobal("navigator", {
        mediaDevices: { getUserMedia },
      });
      vi.stubGlobal("MediaRecorder", MockMediaRecorder);
      vi.stubGlobal("FileReader", MockFileReader);

      const audioUploads: Array<{ base64: string; mimeType: string }> = [];
      const { controller } = makeControllerHarness({
        getOnAudioCaptured: () => (base64, mimeType) => {
          audioUploads.push({ base64, mimeType });
        },
      });

      controller.start();
      await Promise.resolve();
      await Promise.resolve();

      expect(getUserMedia).toHaveBeenCalledTimes(1);
      expect(MockSpeechRecognition.instances).toHaveLength(0);
      expect(MockMediaRecorder.instances).toHaveLength(1);
      expect(MockMediaRecorder.instances[0]!.start).toHaveBeenCalledTimes(1);

      controller.stop(false);
      expect(MockMediaRecorder.instances[0]!.stop).toHaveBeenCalledTimes(1);
      expect(trackStop).toHaveBeenCalledTimes(1);
      expect(audioUploads).toEqual([
        { base64: "UklGRg==", mimeType: "audio/webm;codecs=opus" },
      ]);
    });

    it("cancels pending getUserMedia() when stop(false) is called before stream resolves", async () => {
      const trackStop = vi.fn();
      let resolveStream:
        | ((stream: { getTracks: () => Array<{ stop: () => void }> }) => void)
        | null = null;
      const getUserMedia = vi.fn(
        () =>
          new Promise<{ getTracks: () => Array<{ stop: () => void }> }>(
            (resolve) => {
              resolveStream = resolve;
            },
          ),
      );

      vi.stubGlobal("window", {});
      vi.stubGlobal("navigator", {
        mediaDevices: { getUserMedia },
      });
      vi.stubGlobal("MediaRecorder", MockMediaRecorder);

      const { controller } = makeControllerHarness({
        getOnAudioCaptured: () => vi.fn(),
      });

      controller.start();
      expect(getUserMedia).toHaveBeenCalledTimes(1);

      // Space released before getUserMedia resolves
      controller.stop(false);

      resolveStream!({ getTracks: () => [{ stop: trackStop }] });
      await Promise.resolve();
      await Promise.resolve();

      expect(trackStop).toHaveBeenCalledTimes(1);
      expect(MockMediaRecorder.instances).toHaveLength(0);
    });

    it("ignores pending getUserMedia() rejection after stop(false) without fallback or error", async () => {
      let rejectStream: ((err: unknown) => void) | null = null;
      const getUserMedia = vi.fn(
        () =>
          new Promise<MediaStream>((_resolve, reject) => {
            rejectStream = reject;
          }),
      );

      vi.stubGlobal("window", {
        SpeechRecognition: MockSpeechRecognition,
      });
      vi.stubGlobal("navigator", {
        mediaDevices: { getUserMedia },
      });
      vi.stubGlobal("MediaRecorder", MockMediaRecorder);

      const { controller, errors, onFocusFallback } = makeControllerHarness({
        getOnAudioCaptured: () => vi.fn(),
      });

      controller.start();
      expect(getUserMedia).toHaveBeenCalledTimes(1);

      // Space released before getUserMedia rejects
      controller.stop(false);

      rejectStream!(new Error("Aborted after release"));
      await Promise.resolve();
      await Promise.resolve();

      expect(MockSpeechRecognition.instances).toHaveLength(0);
      expect(errors).toEqual([null]);
      expect(onFocusFallback).not.toHaveBeenCalled();
    });

    it("falls back to SpeechRecognition when MediaRecorder setup fails with non-permission error", async () => {
      const getUserMedia = vi.fn(async () => {
        throw new Error("Audio device busy");
      });

      vi.stubGlobal("window", {
        SpeechRecognition: MockSpeechRecognition,
      });
      vi.stubGlobal("navigator", {
        mediaDevices: { getUserMedia },
      });
      vi.stubGlobal("MediaRecorder", MockMediaRecorder);

      const { controller, errors } = makeControllerHarness({
        getOnAudioCaptured: () => vi.fn(),
      });

      controller.start();
      await Promise.resolve();
      await Promise.resolve();

      expect(MockSpeechRecognition.instances).toHaveLength(1);
      expect(MockSpeechRecognition.instances[0]!.start).toHaveBeenCalledTimes(
        1,
      );
      expect(errors).toEqual([null]);
    });
  });
});
