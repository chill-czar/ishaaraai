# Ishaara AI

Voice-first hospital OPD registration and pharmacy counter assistant for Deaf patient communication.

Staff speak or dictate in English, Hindi, or Hinglish; **Ishaara AI** extracts structured OPD slip fields, translates instructions into Indian Sign Language (ISL) glosses rendered by a real-time procedural signing avatar (WebGL2 with an animated 2D canvas fallback), and captures patient sign replies via MediaPipe webcam detection or quick-tap cards.

## Local Setup

1. Install dependencies:

   ```bash
   pnpm install
   ```

2. (Optional) Configure cloud STT/NLU keys in `.env.local`:

   ```bash
   # Optional — if omitted, the app runs locally using browser speech/text input
   # and the built-in Hinglish fallback parser.
   GROQ_API_KEY=your_groq_api_key
   GEMINI_API_KEY=your_gemini_api_key
   ```

3. Start the development server:

   ```bash
   pnpm dev
   ```

   Open [http://localhost:3000](http://localhost:3000).

## Running Tests & Checks

```bash
pnpm test              # Vitest unit & route tests
pnpm exec tsc --noEmit # TypeScript typecheck
pnpm lint              # ESLint
pnpm build             # Production Next.js build
```

## Voice Input & Wispr Flow Compatibility

- **Browser Speech / Local Fallback:** Works out of the box without API keys using the Web Speech API (when supported by the browser) or typed/dictated text paired with the local Hinglish parser.
- **Cloud Audio Mode:** When `GROQ_API_KEY` or `GEMINI_API_KEY` is set in `.env.local`, enabling Cloud Audio in the staff console records audio and transcribes + parses it via `/api/voice-turn`.
- **Wispr Flow Compatible:** The staff transcript field is a standard focusable text input that automatically receives focus if browser speech capture is unavailable, allowing **Wispr Flow** (or any OS-level dictation tool) to dictate directly into the input box and submit with `Enter`.
