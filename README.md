# StoryForge Studio + FactDesk — an agentic web production line

Two cooperating **open agentic websites**, built for the
[Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/), plus
**AgentSite Lint**, a conformance checker shared with the community.

- **StoryForge Studio** (`site-a/`) is a working content studio. Give it a
  historical topic and its agent network — a producer, a researcher, a
  fact-check coordinator and a scriptwriter — searches the studio archive,
  gets the facts **independently verified by a second site**, and builds a
  storyboard for a short educational video directly on the page.
- **FactDesk** (`site-b/`) is that second site: an independent verification
  desk, published by a "different publisher". Its agent network answers
  verification requests only from its own curated record archive. When
  StoryForge calls it, the FactDesk network is loaded and run **locally in
  the visitor's browser**, after the visitor approves the contact, using the
  visitor's own model settings. The visitor's API key is never sent to
  FactDesk, and private context never crosses the boundary.
- The studio archive deliberately contains one famous wrong date. In the
  demo, the researcher picks it up — and FactDesk catches it. That is the
  point of the agentic web: trust through separation of duties, with the
  user's browser as the referee.

Both sites conform to the **Open Agentic Web MVP Specification, Profile
0.3**: each publishes a CORS-enabled `agent-manifest.json`, a resolved
data-only network definition in the Neuro SAN data model
(`*.network.json`), and (for the studio) a `links.json` peer map. The
browser runtime in `runtime/` is an original implementation written against
the specification — it validates networks fail-closed before any model
call, runs the agent loop with delegation, site actions (`website_*`,
with user confirmation for writes) and peer networks, enforces consent,
peer policy and execution budgets, and supports pluggable inference:
a deterministic **Demo Mode** that needs no key at all, or **BYOK** with
any OpenAI-compatible router (Otari, OpenRouter, OpenAI, custom).

## Run the demo locally (two origins, as the peer protocol intends)

```bash
node tools/serve.mjs . 8080    # StoryForge Studio at http://127.0.0.1:8080/site-a/
node tools/serve.mjs . 8081    # FactDesk at          http://127.0.0.1:8081/site-b/
```

Open the studio and ask: **“Create a storyboard about the Apollo 11 moon
landing.”** Approve the write confirmations, approve the consent card for
the FactDesk origin, and watch the storyboard fill in — with the corrected
landing date. The studio page also carries a conformance panel that runs
the spec's §6 checks live (validation, invalid-network refusal, peer
policy, peer loading, private-context isolation).

For production hosting, serve the whole folder from any static HTTPS host
and update `site-a/agent-manifest.json` (`allowed_peers`) and
`site-a/links.json` to FactDesk's real origin/URL.

## Check any agentic site (community tool)

```bash
node tools/check_site.mjs http://127.0.0.1:8080/site-a
node tools/check_site.mjs https://your-agentic-site.example
```

AgentSite Lint fetches a site's published bundle and reports PASS/FAIL per
rule of Spec §§2.1/3.2/3.3: manifest reachability and CORS, manifest and
network validity, front-man existence, tool-reference resolution, and
links.json binding resolution.

## Tests

```bash
node tests/run_tests.mjs
```

25 checks, all headless: both sites served on two origins, the full
cross-origin storyboard flow with consent and write confirmations, the
planted error corrected by the peer, FactDesk standalone, fail-closed
cases (invalid network, unlisted origin, delegation cycle), the BYOK
client's request shape, and AgentSite Lint against both sites and a bogus
URL.

## Layout

```
runtime/    the browser runtime (engine, validator, model clients, boot)
site-a/     StoryForge Studio: page, manifest, network, links, archive, actions
site-b/     FactDesk: page, manifest, network, fact records
tools/      serve.mjs (CORS static server), check_site.mjs (AgentSite Lint)
tests/      run_tests.mjs
```

## Notes on conformance choices

- Network definitions follow the documented Neuro SAN data model, so the
  published artifacts stay portable; the runtime is ours, which Spec §1
  explicitly permits ("an implementation MAY use different internal
  libraries… and it conforms when it produces and consumes the same public
  artifacts and observable behaviors").
- Cross-site *action* execution is outside the MVP profile, so peer
  networks here use read-only actions backed by the peer's own published
  data file; peer write actions are refused, fail-closed.
- Demo Mode's deterministic model exists so anyone — judges included —
  can run the complete flow with zero keys and zero cost. With a real
  model the same networks, runtime and pages are used unchanged.
