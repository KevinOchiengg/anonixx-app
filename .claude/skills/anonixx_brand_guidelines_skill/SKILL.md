---
name: anonixx_brand_guidelines_skill
description: Anonixx brand guidelines (voice, vocabulary, name and logo, colour, typography, icons, imagery, UI, motion, safety, marketing). Use before creating or changing anything user-facing for Anonixx — copy (buttons, toasts, empty states, notifications, emails), UI and design on web or app, marketing and content (social posts, official drops, ads, store listings, landing pages) — and in every Anonixx agent task that produces such work.
---

# Anonixx brand guidelines

Read `guidelines.md` in this folder before you create, then make the work follow it. It is the local copy of the live doc: https://claude.ai/artifact/WDoyrNSE2pPAgYgwgNp3xj

## Before you hand work back

- Copy: one short line in the voice, product words exactly as in Vocabulary, nothing from "Words to avoid".
- UI: palette tokens only (`Frontend/src/utils/theme.js`, `Web/app/globals.css`), Lucide icons at stroke 2, the two type roles, same change on web and app.
- Marketing: the post formula and the "We never" list.
- Safety: adults only, anonymity, consent, no selling a person, invisible algorithm.

## When a request conflicts with the guidelines

The founder's request wins. Do what was asked, say in one line which guideline it changes, then update both copies so they stay in step:

1. Edit `guidelines.md` here.
2. Edit the same section of the live doc through the Claude Docs connector (doc id `eca2e621-be4e-4d92-ac19-ac76ece415f0`, tab `c0f2d392-ef80`).

If the live doc can't be reached, update `guidelines.md` and tell the founder the online doc still needs the change. Agents without the connector update `guidelines.md` only and say so in their report.

## When the live doc changes

When the founder says the online guidelines changed, export the tab as markdown through the connector and replace `guidelines.md` with it.
