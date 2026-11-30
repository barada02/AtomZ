# AtomZ

Exploring **hybrid AI** web apps with [Firebase AI Logic hybrid inference](https://firebase.google.com/docs/ai-logic/hybrid): prompts run on-device in Chrome when possible, and in the cloud when they need to.

## Status

**Research and planning.** There is no application code yet.

## Approach

Test the technology first, then choose a use case where a hybrid app is clearly the right answer. The first target is the web (desktop Chrome).

## Plan

- [ ] **Step 0: Check the hardware.** Confirm that Chrome's on-device model runs on the development machine.
- [ ] **Step 1: Set up Firebase.** AI Logic with App Check.
- [ ] **Step 2: Build a test lab.** Measure routing, input limits, latency, output quality, structured output and offline behaviour.
- [ ] **Step 3: Build a router.** Have the app decide where each request runs, based on privacy, input type, input length and output quality.
- [ ] **Step 4: Choose the use case.**

## What makes a good hybrid use case

- Cloud-only falls short on privacy, connectivity, speed or cost.
- On-device-only falls short on difficulty, input length or input type.
- Clear rules in code can decide when to use the cloud.
- The on-device task is narrow enough to pass an accuracy test.
- There is a specific user with a specific problem.

## Repository layout

| Path | Contents |
|---|---|
| [`hackathoninfo/`](hackathoninfo/) | Saved notes from the #BuildHybridAI 2026 hackathon pages |
