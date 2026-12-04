# SUBMISSION DRAFT — Open Agentic Web Challenge (DO NOT SUBMIT YET)

*Draft only. Submission is a closing step to be decided by the main chat
together with Catur. Checklist of what is still missing is at the bottom.*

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

## Still missing before submission (checklist)

- [ ] Public HTTPS hosting for the project folder (e.g. GitHub Pages);
      update `allowed_peers` + `links.json` to the production FactDesk URL.
- [ ] Public GitHub repository for the code (open source, as the
      challenge intends).
- [ ] Demo video, under 2 minutes, on YouTube (public), showing the
      project running in a browser with the entrant explaining it in
      person — per the rules the explanation must not be AI-generated.
      Suggested flow: topic → archive hit → consent card → FactDesk
      correction → confirmed storyboard writes → conformance panel.
- [ ] Screenshots of both sites for the submission form.
- [ ] Decide Otari usage: if the final demo runs on Otari with a real
      key, the form also needs the Otari account email and a sentence or
      two about a problem faced using Otari.
- [ ] Final decision to submit — main chat + Catur, before
      11 Jan 2027 16:00 UTC (23:00 WIB).
