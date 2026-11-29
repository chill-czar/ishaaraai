export type TtsLanguage = "en-IN" | "hi-IN";

interface ActiveUtteranceHandle {
  id: number;
  settle: () => void;
}

let nextUtteranceId = 1;
let activeUtterance: ActiveUtteranceHandle | null = null;

function hasSpeechSynthesis(): boolean {
  return (
    typeof window !== "undefined" &&
    "speechSynthesis" in window &&
    typeof window.speechSynthesis !== "undefined" &&
    typeof SpeechSynthesisUtterance !== "undefined"
  );
}

function normalizeLangTag(tag: string): string {
  return tag.trim().replace(/_/g, "-").toLowerCase();
}

function selectBestVoice(
  voices: SpeechSynthesisVoice[],
  lang: TtsLanguage,
): SpeechSynthesisVoice | undefined {
  if (voices.length === 0) {
    return undefined;
  }

  const target = normalizeLangTag(lang);
  const basePrefix = target.split("-")[0] ?? target;

  const exactMatch = voices.find(
    (voice) => normalizeLangTag(voice.lang) === target,
  );
  if (exactMatch) {
    return exactMatch;
  }

  const regionalIndianMatch = voices.find((voice) => {
    const normalized = normalizeLangTag(voice.lang);
    return (
      normalized.startsWith(`${basePrefix}-`) && normalized.endsWith("-in")
    );
  });
  if (regionalIndianMatch) {
    return regionalIndianMatch;
  }

  return voices.find((voice) =>
    normalizeLangTag(voice.lang).startsWith(basePrefix),
  );
}

/**
 * Cancels any active speech synthesis utterance and resolves any pending speakText promise.
 */
export function stopSpeaking(): void {
  if (activeUtterance) {
    const handle = activeUtterance;
    activeUtterance = null;
    handle.settle();
  }

  if (!hasSpeechSynthesis()) {
    return;
  }

  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore browser speech synthesis cancellation errors.
  }
}

/**
 * Speaks the provided text using browser speechSynthesis, preferring en-IN or hi-IN voices.
 * Safely no-ops on SSR or when speechSynthesis is unavailable, and always resolves via
 * utterance completion, error, cancellation, or safety timeout.
 */
export function speakText(
  text: string,
  lang: TtsLanguage = "en-IN",
): Promise<void> {
  if (!hasSpeechSynthesis()) {
    return Promise.resolve();
  }

  stopSpeaking();

  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return Promise.resolve();
  }

  return new Promise<void>((resolve) => {
    const utteranceId = nextUtteranceId++;
    let settled = false;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    const settle = () => {
      if (settled) {
        return;
      }
      settled = true;
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      if (activeUtterance?.id === utteranceId) {
        activeUtterance = null;
      }
      resolve();
    };

    activeUtterance = { id: utteranceId, settle };

    const safetyTimeoutMs = Math.max(1500, text.length * 80);
    timeoutId = setTimeout(settle, safetyTimeoutMs);

    try {
      const utterance = new SpeechSynthesisUtterance(trimmed);
      utterance.lang = lang;

      const voices =
        typeof window.speechSynthesis.getVoices === "function"
          ? window.speechSynthesis.getVoices()
          : [];
      const matchedVoice = selectBestVoice(voices, lang);
      if (matchedVoice) {
        utterance.voice = matchedVoice;
      }

      utterance.onend = settle;
      utterance.onerror = settle;

      window.speechSynthesis.speak(utterance);
    } catch {
      settle();
    }
  });
}
