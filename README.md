# AtomZ

Exploring **hybrid AI** web apps with [Firebase AI Logic hybrid inference](https://firebase.google.com/docs/ai-logic/hybrid): prompts run on-device in Chrome when possible, and in the cloud when they need to.

## Status

**Testing local photo checks.** Gemini Nano 4 runs through Firebase AI Logic on the development machine; the next question is whether its photo judgements are accurate enough.

## Approach

Test the technology first, then choose a use case where a hybrid app is clearly the right answer. The first target is the web (desktop Chrome).

## Plan

- [x] **Step 0: Check the hardware.** Confirm that Chrome's on-device model runs on the development machine.
- [x] **Step 1: Set up Firebase.** AI Logic with App Check.
- [x] **Step 2: Build a test lab.** Results: [docs/findings.md](docs/findings.md). Measure routing, input limits, latency, output quality, structured output and offline behaviour.
- [ ] **Step 3: Build a router** (router, warm engine and photo-check accuracy test built). Have the app decide where each request runs, based on privacy, input type, input length and output quality.
- [x] **Step 4: Choose the use case:** an evidence check for damaged-item claims. See [docs/plan.md](docs/plan.md).

## Chrome setup for Gemini Nano 4

The app calls Firebase AI Logic hybrid inference (`getGenerativeModel(ai, { mode: InferenceMode.PREFER_ON_DEVICE, ... })`). Firebase passes on-device requests to Chrome's Prompt API, and **Chrome** decides which local model answers. The SDK has no setting to choose it.

Chrome 158 serves the Gemma 4–based model (Gemini Nano 4) only when this flag is on. Without it, Chrome uses its earlier Nano model.

| `chrome://flags` entry | Setting | Purpose |
|---|---|---|
| `#gemma4-for-built-in-ai` | Enabled | "Enables all built-in AI APIs (Prompt, Summarizer, Writer, etc.) to use the Gemma 4 model." |
| `#prompt-api-for-gemini-nano-multimodal-input` | Enabled | Image input, as the Firebase web guide asks |

Restart Chrome, then open `chrome://on-device-internals` to see which model is installed. JavaScript cannot read the model version.

Requirements: desktop Chrome 158 or later on a machine that meets Chrome's built-in AI hardware requirements, and about 22 GB of free disk space for the download.

## Run the lab

```bash
npm install
npm run dev              # open http://localhost:5173 in desktop Chrome
npm test                 # router unit tests
```

The on-device sections work without Firebase. For the hybrid section, copy `.env.example` to `.env.local`, fill it in and restart the dev server. App Check prints a debug token in the browser console; register it in the Firebase console.

The Firebase 13.4.0 packages declare Node 24.12 or later. Installing on Node 22 shows engine warnings; the build still succeeded.

## Finding: `ONLY_ON_DEVICE` can send prompts to the cloud

In the Firebase **13.4.0** browser build, if the browser has no `LanguageModel` API, a request in `ONLY_ON_DEVICE` mode is sent to the cloud endpoint. When the API exists but reports `unavailable`, nothing is sent.

```bash
npm run verify:routing   # network calls are stubbed, so nothing leaves the machine
```

So the mode alone is not a privacy guarantee. [`src/lib/guard.ts`](src/lib/guard.ts) checks that the on-device model is available before any local-only request, and blocks the request otherwise. The SDK's `main` branch appears to handle this case already; rerun the check after upgrading.

## What makes a good hybrid use case

- Cloud-only falls short on privacy, connectivity, speed or cost.
- On-device-only falls short on difficulty, input length or input type.
- Clear rules in code can decide when to use the cloud.
- The on-device task is narrow enough to pass an accuracy test.
- There is a specific user with a specific problem.

## Repository layout

| Path | Contents |
|---|---|
| [`src/`](src/) | Test lab. `lib/` holds the local runs, hybrid runs, guard and result log |
| [`scripts/`](scripts/) | Routing check |
| [`docs/`](docs/) | Lab findings and the app plan |
| `accuracy.html` | Photo-check accuracy test, local vs cloud |
| [`hackathoninfo/`](hackathoninfo/) | Saved notes from the #BuildHybridAI 2026 hackathon pages |
