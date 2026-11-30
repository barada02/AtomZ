# Lab findings

Measured on 2026-12-01 with the [test lab](../src/). Single runs unless noted, so treat the numbers as rough.

**Setup:** MacBook Air M1, 8 GB RAM; Chrome 158 with `#gemma4-for-built-in-ai` on; Chrome chose `gemma4_gpu_low_tier_model` (2.5 GB, GPU, performance class Medium). Firebase JS SDK 13.4.0; cloud model `gemini-3.5-flash-lite`.

## What works

| Test | Result |
|---|---|
| Firebase `prefer_on_device`, text and JSON | Answered `on_device` (Gemini Nano 4 through Firebase AI Logic) |
| Firebase `only_in_cloud`, text and JSON | Answered `in_cloud` after registering the App Check debug token |
| JSON output with a schema | Valid in all 7 runs (local and cloud) |
| Local image + prompt (PNG) | Correct description, including the text in the image |

## Speed

| Path | Time to first output | Notes |
|---|---|---|
| Local, model warm | about 0.5 s | short prompts |
| Local, model cold | about 5–6.5 s | the first run, or after the model is unloaded |
| Firebase `prefer_on_device` | 0.5–6.6 s | often cold: the lab creates a new model object for every run |
| Cloud through Firebase | 1.5–1.9 s | the reply arrived in one chunk |

## Input length (local)

The context window is **9,216 tokens**. A code was placed at the start of growing filler text, and the model was asked to repeat it.

| Words | Input tokens | First output | Recalled the code? |
|---|---|---|---|
| 500 | 609 | 1.4 s | yes |
| 1,000 | 1,170 | 1.6 s | yes |
| 2,000 | 2,309 | 2.9 s | yes |
| 3,000 | 3,431 | 4.1 s | yes |
| 4,000 | 4,570 | 5.6 s | **no** |
| 6,000 | 6,831 | 9.2 s | yes |
| 8,000 | 9,109 | 12.3 s | yes |

Waiting time grows with input: roughly 1.3 s per 1,000 input tokens. Recall failed once, at 4,570 tokens, then worked at larger sizes, so even inputs that fit can be unreliable.

## Quality

A production incident ("checkout database at 100% CPU ... what should our next step be?") was classified by the local model as `other`, urgent, with generic advice in the summary. The schema had no fitting category, and the task needed reasoning beyond classification.

## Consequences for the router

1. **Local:** short, narrow tasks with a fixed output schema: classify, extract, check an image.
2. **Cloud:** long inputs (above about 3,000 tokens, leaving margin), open-ended reasoning, and anything the local result fails to validate.
3. **Keep one model object alive** and warm it after a user click, to avoid the 5–6 s cold start.
4. **Validate local output** (schema plus app rules) before trusting it; escalate when it fails.
5. **Local-only data** goes through [`guard.ts`](../src/lib/guard.ts) and never reaches the cloud.
