# ProofPass (AtomZ)

**Photo evidence, right the first time.** A hybrid AI web app built with [Firebase AI Logic hybrid inference](https://firebase.google.com/docs/ai-logic/hybrid): each evidence photo is checked **on device** as it is taken, photos with personal details **never leave the device**, and the **cloud** writes the reviewer's summary.

## The problem

Insurance claims, returns, rental move-outs and field-service jobs all depend on photos, and many get sent back: the photo is blurry, misses the damage, or the serial number can't be read. Each round trip costs days. The photos can also expose things nobody meant to share, such as a home address on a shipping label, a face or a card.

## How ProofPass works

1. **Pick a checklist.** Damaged item claim, rental move-out, job completion proof or vehicle damage report. Each lists the photos a reviewer needs. Checklists are data ([`src/lib/templates.ts`](src/lib/templates.ts)), so a new industry needs no code.
2. **Take each photo.** Two checks run through Firebase AI Logic:
   - **Privacy scan, on device only.** Finds addresses, faces, cards and plates. It runs behind [`guard.ts`](src/lib/guard.ts), so it can never fall back to the cloud. Flagged photos are kept on the device.
   - **Shot check, on device first.** Sharp? Right subject? Does it show what this shot must prove? You get an instant fix-it tip. If the local answer fails schema validation, and you allowed it, the check is retried in the cloud. Private photos are never retried there.
3. **Send for review.** The full set is checked against the policy and summarised for the reviewer. This needs several photos plus reasoning, which is above the measured on-device limits, so the router sends it to the **cloud**, with your OK. Private photos are described by their check results only. If you decline, or you're offline, a text-only draft is made **on device**.

Every AI step appears in the **AI activity** panel, showing where it ran, how long it took, and the router's reason.

| Step | Runs | Why |
|---|---|---|
| Privacy scan | On device only | The point is to catch personal details before anything leaves the device |
| Shot check | On device, then cloud if invalid | Narrow, schema-bound, about 0.5–1 s warm, free, works offline |
| Evidence review | Cloud (on-device text draft if declined) | Several photos, long policy text and reasoning |

Firebase products: **AI Logic** (hybrid inference), **App Check**.

## Pages

| URL | Contents |
|---|---|
| `/` | The ProofPass app |
| `/lab.html` | Test lab: device check, local vs Firebase hybrid runs, input-length ladder |
| `/accuracy.html` | Photo-check accuracy test, on device vs cloud |

---

## Background: the hybrid AI test lab

### Status

ProofPass app UI built on the router and engine below. Next: Firestore for checklists and submissions, Remote Config for router limits, anonymous Authentication, Hosting.

### Approach

Test the technology first, then choose a use case where a hybrid app is clearly the right answer. The first target is the web (desktop Chrome).

### Plan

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
npm test                 # router and evidence-task unit tests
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
| [`src/app.ts`](src/app.ts) | ProofPass app |
| [`src/lib/`](src/lib/) | Router, engine, guard, checklists and AI tasks ([`tasks/evidence.ts`](src/lib/tasks/evidence.ts)), plus the lab's local and hybrid runs |
| [`scripts/`](scripts/) | Routing check |
| [`docs/`](docs/) | Lab findings and the app plan |
| `accuracy.html` | Photo-check accuracy test, local vs cloud |
| [`hackathoninfo/`](hackathoninfo/) | Saved notes from the #BuildHybridAI 2026 hackathon pages |

## License

[Apache 2.0](LICENSE)
