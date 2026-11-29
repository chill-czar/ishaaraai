# Ishaara AI — System Design Specification

**Date:** 2026-11-29
**Hackathon:** India Runs on Voice (Scaler × Wispr Flow) — Healthcare Access
**Deployment Target:** Local-first (`http://localhost:3000`), Vercel-ready Next.js App Router application

---

## 1. Problem & Product Thesis

In Indian hospitals and clinics, Deaf patients at registration, consultation, triage, and pharmacy counters cannot easily communicate with staff, and busy staff have neither time nor training to use sign language. Existing workflows rely on shouting, paper notes, or manual form-typing while queues build up.

**Ishaara AI** is a **voice-first, two-way counter tablet** application:
- **Hearing staff** operate everything **by voice** in Hindi, English, or Hinglish—asking questions, confirming patient replies, filling OPD/pharmacy forms, and triggering instruction readbacks without typing or learning sign language.
- **Deaf patients** see a live **Indian Sign Language (ISL) avatar** with bilingual captions and visual instruction icons, and reply via **camera-recognized clinic signs** (with confidence-gated tap fallback).

---

## 2. Clarifying Input vs. Output Scope

| Direction | Vocabulary Scope | How It Works |
|---|---|---|
| **Staff → Patient (Output)** | **Unlimited** (full hospital ISL lexicon + fingerspelling) | Any Hinglish/English sentence is translated into ISL gloss tokens + captions + visual pictograms. Known signs play procedurally; unknown names/drugs/numbers fingerspell automatically (`FS:RAMESH`). |
| **Patient → Staff (Camera Input)** | **8 core clinic signs + 1–5 finger count** | Webcam tracks 21 hand landmarks locally via MediaPipe Hands and classifies `YES`, `NO`, `PAIN`, `FEVER`, `MEDICINE`, `ALLERGY`, `HELP`, `WATER`, plus `1–5` fingers (pain scale / days / dose). |
| **Patient → Staff (Safety Fallback)** | **Expandable clinic phrase grid** | If camera confidence is uncertain (`0.40–0.77`), the UI highlights the top 2 candidate clinic phrases for 1-tap selection instead of guessing. |

Restricting *camera recognition* to high-contrast clinic signs prevents dangerous medical misrecognition under varied hospital lighting, while keeping *avatar output* unconstrained.

---

## 3. Local-First Architecture & Dual-Mode AI

Everything runs from a single **Next.js (App Router) + TypeScript** app (`npm run dev` on `localhost:3000`):

```
┌─────────────────────────────────────────────────────────────────────────┐
│                     ISHAARA AI — COUNTER TABLET UI                      │
│                                                                         │
│  STAFF ZONE (Voice-First)              PATIENT ZONE (Visual & Tactile)  │
│  • Push-to-Talk / Auto-Listen Mic      • Procedural WebGL2 ISL Avatar   │
│  • Wispr Flow-ready Transcript Input   • Hindi + English Captions       │
│  • Voice Confirmation Banner           • Visual Tags (Morning/Night/Rx) │
│  • Voice-Filled OPD / Rx Form          • Live Webcam Sign Detector      │
│  • Readback & Issue Slip Trigger       • Confidence-Gated Tap Grid      │
└───────────────────┬──────────────────────────────────┬──────────────────┘
                    │                                  │
                    ▼                                  ▼
      ┌──────────────────────────┐       ┌──────────────────────────┐
      │  POST /api/voice-turn    │       │  100% In-Browser         │
      │  1. STT (optional audio) │       │  • WebGL2 SDF Hand Rig   │
      │  2. Structured JSON:     │       │  • MediaPipe Hand Track  │
      │     - formUpdates        │       │  • Web Speech TTS (en/hi)│
      │     - islGloss[]         │       └──────────────────────────┘
      │     - captions (hi/en)   │
      │     - visualTags[]       │
      └──────────────────────────┘
```

### Zero-Key Local Fallback + Cloud Upgrade
To guarantee smooth local testing and zero demo failures:
1. **Voice Input (STT):**
   - *With `GROQ_API_KEY` or `GEMINI_API_KEY` in `.env.local`:* Browser records mic audio (`MediaRecorder`) and `/api/voice-turn` transcribes Hindi/English/Hinglish accurately.
   - *Zero-Key Fallback:* Uses browser `SpeechRecognition` when available **plus** an auto-focused voice transcript bar compatible with OS-level **Wispr Flow** dictation.
2. **NLU, Form Filling & ISL Glossing:**
   - *With API key:* Single structured JSON LLM call extracts OPD/Rx fields and produces ISL gloss tokens (`Topic → Time → Object → Question/Negation`).
   - *Zero-Key Fallback:* Deterministic Hinglish/English clinical parser covering common OPD registration & pharmacy sentences (names, ages, departments, room numbers, timing like `kal subah khali pet`, dosages like `Paracetamol 500mg`).
3. **Voice Output (TTS):**
   - Browser `window.speechSynthesis` tuned for `en-IN` / `hi-IN` voices speaks patient replies, confirmation prompts, and final readbacks aloud with zero external latency.

---

## 4. Conversation & Confirmation State Machine

A strict client-side state machine keeps voice, avatar playback, camera detection, and form writes synchronized:

1. `IDLE` — Ready for staff speech (or demo preset).
2. `LISTENING_STAFF` — Capturing staff audio/dictation.
3. `SIGNING_TO_PATIENT` — WebGL2 avatar plays ISL gloss timeline; captions and visual icons display simultaneously.
4. `AWAITING_PATIENT_REPLY` — Camera sign classifier and clinic phrase tap grid are active.
5. `CONFIRMING_PATIENT_REPLY` — Triggered when patient holds a valid sign (`>= 0.78` confidence for `500ms`) or taps a phrase. App speaks aloud: *"Patient says: [phrase]. Correct?"* and listens for staff spoken `"Yes / Haan"` (commits to form) or `"No / Galat"` (discards and returns to `AWAITING_PATIENT_REPLY`). Tap buttons remain available as non-blocking backup.
6. `READBACK_FINAL` — Staff says *"Read back instructions"* (or clicks Readback). App summarizes key form fields (`Department`, `Room`, `Time`, `Medicine`, `Dose`) via both spoken voice and ISL avatar + visual cards, awaiting patient `YES` confirmation before marking the OPD slip confirmed.

---

## 5. Module Boundaries

- `src/lib/avatar/`:
  - `rig.ts`, `shader.ts`, `avatars.ts` — Ported procedural WebGL2 SDF hand/face engine from `reference/avatar-sign`.
  - `isl-lexicon.ts` — Extended Indian Hospital ISL pose definitions (`FEVER`, `ALLERGY`, `STOMACH`, `HEAD`, `MEDICINE`, `TABLET`, `MORNING`, `NIGHT`, `EMPTY-STOMACH`, `FOOD`, `WATER`, `DOCTOR`, `ROOM`, `DEPARTMENT`, `YES`, `NO`, `PAIN`, `HELP`, `NAME`, `WAIT`, `COME`, `TOMORROW`) using the pose DSL.
  - `timeline.ts`, `player.ts` — Timeline builder (`buildTimeline`, `unitsFor`, `createAvatarPlayer`) with fingerspelling fallback.
- `src/lib/vision/`:
  - `classifier.ts` — Pure function `classifyLandmarks(landmarks, history)` returning `{ label, confidence, candidates[] }` for the 8 clinic signs + 1–5 finger count.
  - `useSignDetector.ts` — MediaPipe `@mediapipe/tasks-vision` webcam loop with 500ms hold-dwell stability and `0.78` confidence gate.
- `src/lib/clinic/`:
  - `schema.ts` — Zod schemas for `OpdRecord`, `VoiceTurnResponse`, `VisualTag`, and `CounterMode` (`registration` | `pharmacy`).
  - `state-machine.ts` — Pure reducer `counterReducer(state, event)` governing all 6 conversation states.
  - `fallback-parser.ts` — Deterministic Hinglish/English form extractor and ISL gloss generator for zero-key local operation.
- `src/lib/voice/`:
  - `tts.ts` — `speakText(text, lang)` wrapper around `window.speechSynthesis`.
  - `useVoiceInput.ts` — Mic recording + Web Speech / Wispr-friendly transcript input + auto-listen for confirmation.
- `src/app/api/voice-turn/route.ts` — Server route accepting `{ transcript?, audioBase64?, mimeType?, currentRecord, mode }` and returning validated `VoiceTurnResponse`.
- `src/components/`:
  - Split-screen counter tablet workspace: `StaffPanel`, `OpdSlipCard`, `PatientPanel`, `AvatarStage`, `SignCameraCard`, `ClinicTapGrid`, `ReadbackBar`.

---

## 6. Verification Plan

Automated tests (unit + integration) covering pure logic before manual browser testing:
1. **Avatar Lexicon & Timeline Tests:** Every hospital ISL gloss resolves to valid finite poses; unknown words fall back to `FS:` fingerspelling without errors.
2. **State Machine Tests:** Transitions across `IDLE → LISTENING_STAFF → SIGNING_TO_PATIENT → AWAITING_PATIENT_REPLY → CONFIRMING_PATIENT_REPLY → READBACK_FINAL`, including rejection (`No / Galat`) discarding unconfirmed replies.
3. **Fallback Hinglish Parser Tests:** Extracts `name`, `age`, `department`, `room`, `timing` (`kal subah khali pet`), and `medicine` from realistic Hinglish staff utterances.
4. **Sign Classifier Tests:** Synthetic 21-point landmark fixtures verify all 8 clinic signs + finger counts and verify low-confidence inputs emit candidates instead of auto-confirming.
5. **Local Browser End-to-End Check:** Run `npm run dev`, walk through the full OPD Registration + Pharmacy voice-first loop at `http://localhost:3000`.
