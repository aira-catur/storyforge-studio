# SUBMISSION DRAFT — Open Agentic Web Challenge

*Status 5 Dec 2026: everything that can be prepared without the demo
video is DONE and live (see "Production deployment & form status" below).
The Devpost form itself still has to be filled in a logged-in browser
session and saved as a draft — that step is pending, as is the video.
DO NOT press final submit until the video is attached.*

## Production deployment & form status (5 Dec 2026)

**Live URLs (all verified 5 Dec 2026):**

- StoryForge Studio (site to submit):
  https://aira-catur.github.io/storyforge-studio/site-a/
- FactDesk human page: https://aira-catur.github.io/factdesk/site-b/
- FactDesk machine endpoint (second origin, via jsDelivr CDN from the
  separate `factdesk` repo):
  https://cdn.jsdelivr.net/gh/aira-catur/factdesk@main/site-b/
- Code repositories (public):
  https://github.com/aira-catur/storyforge-studio ·
  https://github.com/aira-catur/factdesk

**Verification evidence:**

- Local suite after the production config change: **25 passed, 0 failed**
  (the storyboard flow in the suite now calls the *production* FactDesk
  endpoint; consent origin asserted from links.json). One earlier run
  hit a transient network stall and the runtime's 120 s execution budget
  stopped it fail-closed, exactly as designed; the re-run passed in ~2 s.
- AgentSite Lint against the live sites: **PASS** for StoryForge
  (GitHub Pages), FactDesk (jsDelivr) and FactDesk (GitHub Pages).
- Production end-to-end run (headless, live URLs): consent requested for
  origin `https://cdn.jsdelivr.net` exactly once, 1 peer call, title +
  3 scenes written, planted Apollo date corrected to July 20, 1969.
- Real-browser run (Chromium) against the live sites: storyboard board
  filled with the corrected date; FactDesk standalone corrected the claim
  with its NASA source. Screenshots in `~/workspace/open-agentic-web/screenshots/`:
  `storyforge-studio.png` (studio, initial), `storyforge-studio-demo.png`
  (studio after the full demo flow, trace shows the cross-origin consent),
  `factdesk.png` (FactDesk with its correction answer).

**Devpost form fields — status:**

| Field | Status |
|---|---|
| Project name | Ready (below) |
| Tagline | Ready (below) |
| Site URL | Ready — StoryForge production URL above |
| Text description | Ready — full English text below |
| Repository URL | Ready — storyforge-studio repo above |
| Screenshots | Ready — 3 PNGs in `~/workspace/open-agentic-web/screenshots/` |
| Demo video (<2 min, YouTube, public) | **MISSING — Catur must record it himself** (entrant explaining in person; AI-generated explanation is against the rules). Script ready: `~/workspace/open-agentic-web/SKRIP-VIDEO.md` (±45–60 s of speech) |
| Otari email + Otari problem note | Not applicable unless the final demo runs on Otari with a real key — the live demo runs in zero-key Demo Mode / BYOK, no Otari account was used |
| Final submit | **NOT pressed** — blocked on the video field |

**Remaining, in order:** (1) Catur records the video (script provided) and
uploads it to YouTube as public; (2) in a logged-in Devpost browser
session as `aira-catur`, open the Open Agentic Web Challenge project,
fill every field from this draft, attach screenshots + video link, save
draft; (3) review once, then submit — before 11 Jan 2027 16:00 UTC
(23:00 WIB).

## Project name

StoryForge Studio + FactDesk — an agentic production line with independent, cross-site fact-checking

## Tagline (for the submission form)

A content studio whose agents research and write — and an independent
fact-checking site whose agents verify. Two publishers, one browser, your
keys never leave home.

## Text description (draft, English as required)

**The problem.** Independent creators and small newsrooms produce short
educational content every day with a manual pipeline: research, verify,
write, storyboard. The step that gets skipped under time pressure is
verification — and that is how confident, wrong facts get published. On
today's web the writer and the checker are the same party. The agentic web
makes a better arrangement possible: verification can be delegated to an
independent site's agents, under the user's consent, with the user's
browser as referee.

**What we built.** Two open agentic websites that cooperate across origins:

- **StoryForge Studio** is a working studio page. Its agent network
  (`story_forge`: producer → researcher → fact-check coordinator →
  scriptwriter) takes a topic, searches the studio's archive through a
  registered site action, and builds a three-scene storyboard directly on
  the page — every write (title, scenes) is confirmed by the visitor with
  the exact arguments shown first.
- **FactDesk** is a second, independent site publishing a `fact_desk`
  network grounded in its own curated record archive. StoryForge's
  fact-checker delegates verification to it by URL, through the spec's peer
  protocol: the caller fetches FactDesk's `agent-manifest.json`, selects
  the network whose name matches exactly, validates it, asks the visitor
  for consent (origin and purpose shown), and runs it locally in the
  visitor's browser with the visitor's own model. The visitor's BYOK key
  is never sent to FactDesk; private context (sly_data) is not forwarded.
- The studio archive deliberately contains a famous wrong date (Apollo 11
  "landed" on the splashdown date). In the demo the researcher lifts it —
  and FactDesk corrects it to July 20, 1969, with its source, before the
  scriptwriter is allowed to write a single scene.

**Specification conformance (MVP Profile 0.3).** Both sites publish
CORS-enabled `agent-manifest.json` files and resolved, data-only network
definitions in the Neuro SAN data model; the studio also publishes a
`links.json` peer map. Our original browser runtime implements the spec's
minimum behaviors: fail-closed validation before any model call, the
agent loop with delegation and bounded execution, site actions with
confirmation for writes, consent before third-party contact, peer policy
from `allowed_peers`, pluggable inference (a zero-key deterministic Demo
Mode, plus BYOK for any OpenAI-compatible router such as Mozilla Otari),
and an observable execution trace. The studio page includes a conformance
panel that runs the spec's §6 interoperability checks live.

**Shared with the community.** **AgentSite Lint** (`tools/check_site.mjs`,
zero dependencies): point it at any agentic site's base URL and it
validates the published bundle against the spec's minimum rules —
manifest reachability and CORS, manifest/network validity, front-man
existence, tool-reference resolution and links.json binding resolution —
with a PASS/FAIL report. We used it on both of our sites throughout
development.

**Testing.** A headless suite (25 checks) serves both sites on two
origins and verifies the complete cross-origin flow, the consent and
confirmation behavior, the planted error being corrected by the peer,
fail-closed cases (invalid network, unlisted origin, delegation cycle),
and the linter. All passing.

## How it maps to the judging criteria

- **Technological Implementation:** full peer composition (the hardest
  part of the spec), consent, key isolation, sly_data denial, execution
  budgets, fail-closed validation — not a single-site chatbot.
- **Design:** a complete studio product (board, archive, trace,
  conformance panel, BYOK settings), not a proof-of-concept chat box.
- **Potential Impact:** a specific, real workflow for creators and small
  newsrooms (our own channel runs this pipeline daily), plus a reusable
  conformance tool shared with every participant.
- **Quality of the Idea:** the agentic web used for *trust through
  separation of duties* — the writer and the checker are different
  publishers, and the user's browser enforces the boundary.

## Checklist (updated 5 Dec 2026)

- [x] Public HTTPS hosting — GitHub Pages for both sites; FactDesk's
      network endpoint additionally served from a second origin
      (jsDelivr CDN, separate repo). `allowed_peers` + `links.json`
      point at the production FactDesk origin/URL.
- [x] Public GitHub repositories — `aira-catur/storyforge-studio` and
      `aira-catur/factdesk`.
- [ ] Demo video, under 2 minutes, on YouTube (public), showing the
      project running in a browser with the entrant explaining it in
      person — per the rules the explanation must not be AI-generated.
      Script written for Catur: `~/workspace/open-agentic-web/SKRIP-VIDEO.md`.
      Suggested flow: topic → archive hit → consent card → FactDesk
      correction → confirmed storyboard writes → conformance panel.
- [x] Screenshots of both sites — `~/workspace/open-agentic-web/screenshots/`
      (studio initial, studio after the demo flow, FactDesk).
- [x] Decide Otari usage: the live demo runs in Demo Mode / BYOK; no
      Otari account was used, so no Otari email/problem note is owed.
      (If Catur's recorded demo uses Otari with a real key, add the
      Otari account email + 1–2 sentences about a problem faced.)
- [ ] Fill the Devpost form from this draft in a logged-in browser
      session and save as draft (needs the video link first).
- [ ] Final decision to submit — main chat + Catur, before
      11 Jan 2027 16:00 UTC (23:00 WIB).
