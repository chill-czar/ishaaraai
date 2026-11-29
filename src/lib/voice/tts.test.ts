import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { speakText, stopSpeaking } from "./tts";

class MockUtterance {
  text: string;
  lang = "";
  voice: SpeechSynthesisVoice | null = null;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(text: string) {
    this.text = text;
  }
}

function makeVoice(name: string, lang: string): SpeechSynthesisVoice {
  return {
    default: false,
    lang,
    localService: true,
    name,
    voiceURI: name,
  };
}

describe("tts (speakText / stopSpeaking)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    stopSpeaking();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("no-ops safely on SSR when window is undefined", async () => {
    vi.stubGlobal("window", undefined);
    await expect(speakText("Namaste", "hi-IN")).resolves.toBeUndefined();
    expect(() => stopSpeaking()).not.toThrow();
  });

  it("no-ops safely when window.speechSynthesis is missing", async () => {
    vi.stubGlobal("window", {});
    await expect(speakText("Go to room 4")).resolves.toBeUndefined();
    expect(() => stopSpeaking()).not.toThrow();
  });

  it("cancels stale utterances, selects matching en-IN/hi-IN voice, and resolves on onend", async () => {
    const voices = [
      makeVoice("US English", "en-US"),
      makeVoice("India English", "en-IN"),
      makeVoice("India Hindi", "hi-IN"),
    ];

    let capturedUtterance: MockUtterance | null = null;
    const cancel = vi.fn();
    const speak = vi.fn((utterance: MockUtterance) => {
      capturedUtterance = utterance;
    });
    const getVoices = vi.fn(() => voices);

    vi.stubGlobal("SpeechSynthesisUtterance", MockUtterance);
    vi.stubGlobal("window", {
      speechSynthesis: {
        cancel,
        speak,
        getVoices,
      },
    });

    const promise = speakText("Dard kahan hai?", "hi-IN");
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenCalledTimes(1);
    expect(capturedUtterance).not.toBeNull();
    expect(capturedUtterance!.lang).toBe("hi-IN");
    expect(capturedUtterance!.voice?.lang).toBe("hi-IN");

    let resolved = false;
    void promise.then(() => {
      resolved = true;
    });

    await Promise.resolve();
    expect(resolved).toBe(false);

    capturedUtterance!.onend?.();
    await promise;
    expect(resolved).toBe(true);
  });

  it("falls back to base language prefix when exact en-IN voice is unavailable", async () => {
    const voices = [
      makeVoice("US English", "en-US"),
      makeVoice("India Hindi", "hi-IN"),
    ];
    let capturedUtterance: MockUtterance | null = null;

    vi.stubGlobal("SpeechSynthesisUtterance", MockUtterance);
    vi.stubGlobal("window", {
      speechSynthesis: {
        cancel: vi.fn(),
        speak: vi.fn((utterance: MockUtterance) => {
          capturedUtterance = utterance;
        }),
        getVoices: vi.fn(() => voices),
      },
    });

    const promise = speakText("Fever check", "en-IN");
    expect(capturedUtterance!.voice?.lang).toBe("en-US");
    capturedUtterance!.onerror?.();
    await expect(promise).resolves.toBeUndefined();
  });

  it("resolves cleanly via safety timeout Math.max(1500, text.length * 80)", async () => {
    vi.stubGlobal("SpeechSynthesisUtterance", MockUtterance);
    vi.stubGlobal("window", {
      speechSynthesis: {
        cancel: vi.fn(),
        speak: vi.fn(),
        getVoices: vi.fn(() => []),
      },
    });

    const shortPromise = speakText("Hi"); // Math.max(1500, 160) = 1500ms
    let shortResolved = false;
    void shortPromise.then(() => {
      shortResolved = true;
    });

    await vi.advanceTimersByTimeAsync(1499);
    expect(shortResolved).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await shortPromise;
    expect(shortResolved).toBe(true);

    const longText = "Take one tablet after food every morning"; // 40 chars => 3200ms
    const longPromise = speakText(longText, "en-IN");
    let longResolved = false;
    void longPromise.then(() => {
      longResolved = true;
    });

    await vi.advanceTimersByTimeAsync(3199);
    expect(longResolved).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await longPromise;
    expect(longResolved).toBe(true);
  });

  it("resolves pending speakText immediately when stopSpeaking is called", async () => {
    const cancel = vi.fn();
    vi.stubGlobal("SpeechSynthesisUtterance", MockUtterance);
    vi.stubGlobal("window", {
      speechSynthesis: {
        cancel,
        speak: vi.fn(),
        getVoices: vi.fn(() => []),
      },
    });

    const promise = speakText("Please confirm your allergy details");
    let resolved = false;
    void promise.then(() => {
      resolved = true;
    });

    stopSpeaking();
    await promise;
    expect(resolved).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(2);
  });

  it("skips speaking whitespace-only text while still cancelling prior utterances", async () => {
    const cancel = vi.fn();
    const speak = vi.fn();
    vi.stubGlobal("SpeechSynthesisUtterance", MockUtterance);
    vi.stubGlobal("window", {
      speechSynthesis: {
        cancel,
        speak,
        getVoices: vi.fn(() => []),
      },
    });

    await speakText("   ");
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(speak).not.toHaveBeenCalled();
  });
});
