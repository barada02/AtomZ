# Plan: evidence check for damaged-item claims

## Problem

People filing a return, warranty or shipping-damage claim often upload blurry photos, photos that don't show the damage, or no photo of the serial number or label. The claim bounces back, and both sides lose days. Their photos can also show things they didn't mean to share, such as a home address on a shipping label or a face.

## Users

- **Claimant:** checks the photos while still holding the item, before submitting.
- **Reviewer** (a seller or support agent): receives complete claims with a summary.

## Why hybrid

| Step | Runs | Why |
|---|---|---|
| Check each photo as it is taken: sharp? item visible? damage visible? label readable? | **On device** (Nano 4) | Instant feedback (about 0.5 s warm), free, works on poor connections; measured image checks work locally |
| Spot personal details in a photo (address label, face, card number) | **On device only**, behind the guard | The point is to catch them before anything leaves the device |
| Fill the claim form from photos: product type, damage type, serial if readable | **On device**, schema-checked | Fixed JSON schema; valid in every lab run |
| Review the whole claim against the return policy and write the reviewer summary | **Cloud** | Several photos plus long policy text exceed the reliable local input size, and it needs reasoning |
| Local result fails validation, or the device has no local model | **Cloud**, only with the user's OK | Hybrid fallback the user can see |

Each result shows where it ran.

## Firebase products

- **AI Logic** hybrid inference (required), with **App Check** (required).
- **Authentication** (anonymous sign-in), so each claim belongs to someone.
- **Firestore** for claims: form fields, check results and summary. No full-size photos.
- **Remote Config** for the cloud model name and router thresholds.

Cloud Storage is left out for now: new storage buckets may need the paid Blaze plan (not checked).

## Build order

1. Keep one hybrid model object loaded, and warm it after the first click.
2. Router module, with tests, using the limits in [findings.md](findings.md).
3. Photo capture or upload, then the local check with JSON results.
4. Personal-details check behind the guard.
5. Claim form filled from the photos.
6. Cloud review and reviewer summary.
7. Auth, Firestore and Remote Config.
8. Hosting, then the demo video and the submission text.

## Risks to test first

- **Local judgement accuracy:** make 20–30 test photos with known answers (sharp or blurry, damage or none, label or none) and measure local against cloud before building the UI around them.
- Cold start after the model is unloaded.
- Photo size: the lab's image run used 277 tokens; several photos should still fit, but this is untested.
