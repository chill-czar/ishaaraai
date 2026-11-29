# Ishaara AI — Product & Technical Specification

> Synthesized via `/to-spec` from the Hackathon Round 1 & Round 2 requirements and the `reference/avatar-sign` architectural study.

---

## Problem Statement

In Indian hospitals and clinics, Deaf patients at registration, consultation, triage, and pharmacy counters cannot understand what staff are saying, and staff cannot understand them. India has roughly 50 lakh Deaf citizens (Census 2011) and fewer than 300 certified Indian Sign Language (ISL) interpreters, leaving almost every OPD visit without interpretation.

Today, hospital staff shout, write illegible notes on paper, or manually type and tap through forms while queues build behind them. Deaf patients leave with the wrong department, misunderstood dosage instructions, or no clarity on what was asked. Hearing staff are hands-busy and will not learn sign language or stop to type.

---

## Solution

**Ishaara AI** is a **voice-first, two-way counter tablet** web application built for Indian OPD and pharmacy counters:

- **Staff communicate 100% by voice** in Hindi, English, or Hinglish—asking questions, confirming patient replies, filling OPD/Rx forms, and triggering final readbacks without typing or learning sign language.
- **Patients see a live procedural ISL signing avatar** paired with clear Hindi/English captions and visual instruction icons (e.g., morning/night/empty stomach), regardless of what sentence the staff speaks.
- **Patients reply** via webcam-recognized core clinic signs (`YES`, `NO`, `PAIN`, `FEVER`, `MEDICINE`, `ALLERGY`, `HELP`, `WATER`, plus `1–5` finger count) or one-tap clinic phrase cards. Whenever camera confidence is uncertain, the system **never guesses**—it falls back to highlighted tap choices.
- **Human-in-the-loop spoken confirmation** ensures medical safety: the app speaks every recognized patient reply aloud in Hindi/English and waits for staff voice confirmation before writing to the OPD record, then reads back final instructions (*department, room, time, dose*) for patient confirmation.

---

## User Stories

1. As a hospital registration clerk, I want to speak naturally in Hindi, English, or Hinglish into the counter tablet, so that I do not have to type or learn sign language while managing a queue.
2. As a hospital clerk using Wispr Flow on a laptop/desktop, I want the voice transcript bar to accept OS-level dictation seamlessly, so that I can use my preferred voice workflow without friction.
3. As a hospital clerk running the app locally without paid cloud keys, I want a built-in zero-key fallback mode, so that I can test and demo the full counter conversation immediately on localhost.
4. As a Deaf patient, I want any sentence the staff speaks to be translated into ISL gloss and signed by an on-screen avatar immediately, so that I understand what is being asked regardless of phrasing.
5. As a Deaf patient, I want unknown words such as my name, doctor names, room numbers, or medicine names to be fingerspelled automatically while shown as large captions, so that no critical information is silently dropped.
6. As a Deaf patient, I want Hindi and English captions plus simple visual icons (morning, night, empty stomach, water) alongside the avatar, so that dosage and visit timing are unmistakable.
7. As a Deaf patient, I want to reply by signing common clinic words (`YES`, `NO`, `PAIN`, `FEVER`, `MEDICINE`, `ALLERGY`, `HELP`, `WATER`) in front of the tablet camera, so that I can communicate in my own modality.
8. As a Deaf patient answering "how many days" or "pain severity", I want to hold up 1–5 fingers to the camera, so that I can give numeric answers without typing.
9. As a Deaf patient in poor lighting or wearing partial hand coverings, I want the app to avoid guessing when recognition confidence is low and instead highlight likely clinic phrase buttons for a single tap, so that my symptoms are never misrecorded.
10. As a nurse or clerk, I want the app to speak the patient's reply aloud and ask *"Patient says: [reply]. Correct?"*, so that I can confirm by voice (*"Yes / Haan"*) before anything enters the medical record.
11. As a nurse or clerk, I want to reject a misheard or unintended patient reply by saying *"No / Galat"*, so that the patient can re-sign or tap the right option immediately.
12. As a registration clerk, I want to dictate patient details and routing in one natural sentence (e.g., *"Patient Ramesh Kumar, age 34, General Medicine Room 4, kal subah khali pet aana"*), so that the OPD slip fields populate automatically by voice.
13. As a pharmacist, I want to switch the counter preset to Pharmacy Dispensing and speak dosage instructions (e.g., *"Paracetamol 500mg subah aur raat khane ke baad"*), so that the patient sees the medicine, timing icons, and signing avatar together.
14. As a staff member completing a visit, I want to trigger a final instruction readback by voice (*"Read back instructions"*), so that the app speaks and signs the confirmed department, room, timing, and dose for final patient `YES` approval.
15. As a patient or staff member facing each other across a counter, I want a quick-tap/keyboard-accessible counter view and one-click scenario presets, so that testing and live demos take seconds to reset and run.

---

## Implementation Decisions

### Architectural & Hosting Decisions
- **Single Local-First Full-Stack App:** Built with Next.js App Router, TypeScript (strict), and Tailwind CSS (`create-t3-app` baseline without Prisma, Drizzle, NextAuth, or tRPC overhead). Runs locally via `pnpm dev` on `http://localhost:3000`.
- **Dual-Mode AI Pipeline (Zero-Key Local + Cloud Upgrade):**
  - When `GROQ_API_KEY` or `GEMINI_API_KEY` is configured in `.env.local`, the server route transcribes Hinglish audio (if supplied) and uses strict JSON-schema structured output to extract OPD/Rx form updates and ISL gloss sequences.
  - When no API keys are configured (or a provider errors), the server seamlessly falls back to a deterministic Hinglish/English clinical parser and lexicon mapper so the full two-way flow never fails locally.
- **No Unbounded Text-to-Pose Diffusion:** Staff Voice → Sign Avatar handles arbitrary speech via **LLM/Rule Gloss Translation + Procedural WebGL2 Pose Engine + Automatic Fingerspelling**, rather than slow or hallucination-prone generative video/motion diffusion.

### Core Modules & Interfaces
- **Clinic Domain & State Machine:**
  - Counter modes: `"registration" | "pharmacy"`.
  - Strict conversation state machine preventing races between speech, avatar playback, camera recognition, and form mutations:

```ts
export type CounterPhase =
  | "IDLE"
  | "LISTENING_STAFF"
  | "SIGNING_TO_PATIENT"
  | "AWAITING_PATIENT_REPLY"
  | "CONFIRMING_PATIENT_REPLY"
  | "READBACK_FINAL";
```

  - Structured OPD / Rx record (`OpdRecord`) tracks `patientName`, `age`, `chiefComplaint`, `allergies`, `department`, `room`, `medicine`, `dosageTiming`, `instructions`, `confirmedByPatient`, and `history`.
- **Procedural ISL Avatar Engine:**
  - Ported from the reference WebGL2 raymarched SDF hand/face engine with spring-physics interpolation (`rig`, `shader`, `timeline`, `avatars`, `player`).
  - Extended with Indian Hospital ISL pose definitions (`FEVER`, `ALLERGY`, `STOMACH`, `HEAD`, `MEDICINE`, `TABLET`, `MORNING`, `NIGHT`, `EMPTY-STOMACH`, `FOOD`, `WATER`, `DOCTOR`, `ROOM`, `DEPARTMENT`, `YES`, `NO`, `PAIN`, `HELP`, `NAME`, `WAIT`, `COME`, `TOMORROW`) and ISL grammar ordering (`TIME → TOPIC → OBJECT → QUESTION/NEGATION`).
  - Exposes `createAvatarPlayer(container, options)` with `load(track)`, `tick(timeSec)`, `playSign(gloss)`, `play()`, `pause()`, and `destroy()`.
- **Confidence-Gated Vision Classifier:**
  - Uses in-browser MediaPipe Hand Landmarker at client frame rate with zero server round-trips.
  - Pure geometric + motion classifier accepts normalized 21-point hand landmarks and returns `{ label, confidence, candidates }`.
  - Confidence gate: requires `confidence >= 0.78` sustained across a `500ms` dwell window before triggering `CONFIRMING_PATIENT_REPLY`. Scores in `0.40..0.77` highlight top-2 candidate clinic tap cards instead of emitting a recognized sign.
- **Voice Input & Spoken Feedback:**
  - MediaRecorder audio capture (when cloud STT key present) + Web Speech API (`SpeechRecognition`) + auto-focusable Wispr Flow-compatible transcript input.
  - Browser `speechSynthesis` (`en-IN` / `hi-IN`) speaks patient reply confirmations and readback summaries, then auto-arms staff listening for `"Yes / Haan"` or `"No / Galat"`.
- **API Contract (`POST /api/voice-turn`):**
  - Input: `{ transcript?: string; audioBase64?: string; mimeType?: string; mode: CounterMode; currentRecord: OpdRecord }`
  - Output (`VoiceTurnResponse`): `{ transcript, formUpdates, islGloss: GlossToken[], captionEn, captionHi, visualTags: VisualTag[], intent: "utterance" | "confirm_yes" | "confirm_no" | "trigger_readback", source: "groq" | "gemini" | "local-fallback" }`

---

## Testing Decisions

- **Testing Philosophy:** Test external behavior and deterministic contracts through pure module boundaries rather than testing DOM styling or WebGL pixel output.
- **Test Runner:** Vitest for fast TypeScript unit and integration tests.
- **Modules Under Test:**
  1. **Avatar Timeline & Hospital Lexicon:** Verify every clinical ISL gloss resolves to valid finite 66-element hand poses and unknown words fingerspell cleanly without throwing.
  2. **Counter State Machine:** Verify every transition across all 6 phases, including confirmation commit (`confirm_yes`), rejection discard (`confirm_no`), and readback completion.
  3. **Hinglish Fallback Parser:** Verify extraction of patient names, ages, symptoms, departments, room numbers, timing (`kal subah khali pet`), and medicines from realistic Hinglish sentences.
  4. **Sign Landmark Classifier:** Verify synthetic 21-point landmark fixtures classify all 8 clinic signs plus `1–5` finger counts above threshold, while ambiguous poses return `candidates` with `label: null`.
  5. **API Route Contract:** Verify `/api/voice-turn` returns schema-valid `VoiceTurnResponse` in local fallback mode without requiring external network calls.

---

## Out of Scope

- Full open-vocabulary continuous ISL video recognition from webcam (intentionally restricted to high-precision clinic signs + tap fallback for medical safety).
- Persistent hospital EHR/ABDM database integration, user authentication, and multi-tenant clinic accounts.
- Chrome browser extension surface (only needed in the YouTube reference repo, not on a counter tablet).
- Custom server-side GPU text-to-video sign synthesis.

---

## Further Notes

- Note on `/to-spec`: No remote issue tracker (Linear/GitHub Issues) is configured in this fresh local workspace (`ishaaraai`), so this specification is published locally in `docs/superpowers/specs/` for immediate implementation planning.
- `reference/avatar-sign` remains strictly a read-only architectural reference and is excluded from the application runtime and git history via `.gitignore`.
