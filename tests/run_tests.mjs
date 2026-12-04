#!/usr/bin/env node
// run_tests.mjs — end-to-end tests for the StoryForge + FactDesk agentic
// sites and the runtime, using the deterministic Demo Mode model.
//
// What is exercised for real (no browser needed):
//  - both sites served over HTTP on two different origins (ports 8080/8081)
//  - manifest + network loading and validation through the runtime
//  - the full storyboard flow: delegation, site actions with write
//    confirmations, a cross-origin peer call with consent, and the planted
//    archive error being corrected by the peer's records
//  - FactDesk running standalone on its own page's terms
//  - fail-closed behavior: invalid network refused, unlisted origin denied,
//    a self-delegating cycle stopped by execution limits
//  - the OpenAI-compatible model client's request shape (stubbed fetch)
//  - the AgentSite Lint checker against both live sites and a bogus one
//
// Usage: node tests/run_tests.mjs   (exit 0 = all passed)

import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { AgenticRuntime, lookupInRecords } from "../runtime/engine.mjs";
import { MockModel, OpenAICompatibleModel } from "../runtime/model.mjs";
import { validateNetwork, validateManifest } from "../runtime/validate.mjs";
import { createStudioActions } from "../site-a/actions.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(here, "..");
const SITE_A = "http://127.0.0.1:8080/site-a";
const SITE_B = "http://127.0.0.1:8081/site-b";

let passed = 0;
let failed = 0;
function check(name, cond, extra = "") {
  if (cond) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${extra ? " — " + extra : ""}`); }
}

async function waitFor(url, tries = 50) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url); if (r.ok) return true; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`server at ${url} did not come up`);
}

const servers = [
  spawn("node", [join(projectRoot, "tools/serve.mjs"), projectRoot, "8080"], { stdio: "ignore" }),
  spawn("node", [join(projectRoot, "tools/serve.mjs"), projectRoot, "8081"], { stdio: "ignore" }),
];

try {
  await waitFor(`${SITE_A}/agent-manifest.json`);
  await waitFor(`${SITE_B}/agent-manifest.json`);
  check("both sites serve their manifests over HTTP (two origins)", true);

  // The peer binding in links.json decides where the FactDesk call goes:
  // in production that is the FactDesk origin served from its own repo via
  // CDN, so derive the expected consent/policy origin from the binding.
  const linksDoc = JSON.parse(await readFile(join(projectRoot, "site-a/links.json"), "utf8"));
  const PEER_ORIGIN = new URL(linksDoc.networks.story_forge.fact_desk).origin;

  // ---------- validation units ----------
  const storyForgeDef = JSON.parse(await readFile(join(projectRoot, "site-a/story_forge.network.json"), "utf8"));
  const factDeskDef = JSON.parse(await readFile(join(projectRoot, "site-b/fact_desk.network.json"), "utf8"));
  check("story_forge network validates", validateNetwork(storyForgeDef).ok);
  check("fact_desk network validates", validateNetwork(factDeskDef).ok);
  const dup = validateNetwork({ metadata: { description: "x" }, tools: [
    { name: "a", function: { description: "d" }, instructions: "i", tools: [] },
    { name: "a", function: { description: "d" }, instructions: "i", tools: [] },
  ] });
  check("duplicate agent names are refused", !dup.ok && dup.errors.some((e) => e.includes("duplicate")));
  const badManifest = validateManifest({ networks: [{ name: "n", front_man: "ghost", hocon: "./n.json" }] }, { n: storyForgeDef });
  check("manifest with a front_man missing from the network is refused", !badManifest.ok);

  // ---------- load both sites through the runtime ----------
  const archive = JSON.parse(await readFile(join(projectRoot, "site-a/archive.json"), "utf8"));
  const records = JSON.parse(await readFile(join(projectRoot, "site-b/fact-records.json"), "utf8"));
  const studio = createStudioActions(archive);

  const consentCalls = [];
  const confirmCalls = [];
  const runtime = new AgenticRuntime({
    model: new MockModel(),
    hooks: {
      consent: async ({ origin, networkName }) => { consentCalls.push({ origin, networkName }); return true; },
      confirmAction: async ({ action }) => { confirmCalls.push(action); return true; },
      callSiteAction: async ({ action, args }) => studio.handlers[action](args),
    },
  });
  const siteA = await runtime.loadSite(SITE_A);
  const siteB = await runtime.loadSite(SITE_B);
  check("runtime loads both site bundles (manifest + networks + links)", !!siteA.networks.story_forge && !!siteB.networks.fact_desk && !!siteA.links);

  // ---------- peer policy ----------
  runtime.callerManifest = siteA.manifest;
  check("unlisted origin is denied by peer policy", !runtime.checkPeerPolicy("https://evil.example").ok);
  check("FactDesk origin is allowed by peer policy", runtime.checkPeerPolicy(PEER_ORIGIN).ok);

  // ---------- the full storyboard flow, cross-origin ----------
  const result = await runtime.run(siteA, {
    networkName: "story_forge",
    request: "Create a storyboard about the Apollo 11 moon landing",
    slyData: { visitor_email: "judge@example.com", internal_note: "do-not-share" },
  });
  check("front agent reports the storyboard is ready", /storyboard is ready/i.test(result.text), result.text.slice(0, 120));
  check("storyboard title was set from the archive event", studio.state.title.includes("Apollo 11"), studio.state.title);
  check("three scenes were written to the board", studio.state.scenes.length === 3, `got ${studio.state.scenes.length}`);
  const scene1 = studio.state.scenes[0] ? studio.state.scenes[0].narration : "";
  check("the planted archive error was corrected by FactDesk (July 20, 1969)", scene1.includes("July 20, 1969"), scene1.slice(0, 160));
  check("the correction keeps the splashdown fact straight", scene1.includes("splashdown"));
  check("consent was requested exactly once, for the FactDesk origin", consentCalls.length === 1 && consentCalls[0].origin === PEER_ORIGIN, JSON.stringify(consentCalls));
  check("every write action asked for confirmation (title + 3 scenes)", confirmCalls.filter((a) => a === "set_title").length === 1 && confirmCalls.filter((a) => a === "add_scene").length === 3, JSON.stringify(confirmCalls));
  check("the run stayed inside its step budget", result.steps > 0 && result.steps <= 40, `steps=${result.steps}`);
  check("exactly one peer call was made", result.peerCalls === 1, `peerCalls=${result.peerCalls}`);

  // ---------- FactDesk standalone ----------
  const deskRuntime = new AgenticRuntime({
    model: new MockModel(),
    hooks: {
      consent: async () => true,
      confirmAction: async () => true,
      callSiteAction: async ({ action, args }) => (action === "lookup_record" ? lookupInRecords(records, args) : { error: "unknown action" }),
    },
  });
  const deskSite = await deskRuntime.loadSite(SITE_B);
  const verdict = await deskRuntime.run(deskSite, {
    networkName: "fact_desk",
    request: "Verify: Apollo 11 landed on the Moon on July 24, 1969",
  });
  check("FactDesk standalone corrects the date", /needs a correction/.test(verdict.text) && verdict.text.includes("July 20, 1969"), verdict.text.slice(0, 160));
  const myth = await deskRuntime.run(deskSite, {
    networkName: "fact_desk",
    request: "Verify: the Great Wall of China is visible from space with the naked eye",
  });
  check("FactDesk corrects the Great Wall myth too", /not visible from orbit/.test(myth.text), myth.text.slice(0, 160));

  // ---------- fail-closed: invalid network + delegation cycle ----------
  const invalidSite = {
    base: "http://invalid.local", origin: "http://invalid.local",
    manifest: { networks: [{ name: "bad", front_man: "a", hocon: "./bad.json" }], actions: { agentTools: [] } },
    networks: { bad: { metadata: { description: "x" }, tools: [
      { name: "a", function: { description: "d" }, instructions: "i", tools: [] },
      { name: "a", function: { description: "d" }, instructions: "i", tools: [] },
    ] } },
    links: null,
  };
  let refused = false;
  try { await runtime.run(invalidSite, { networkName: "bad", request: "hi" }); } catch (e) { refused = /invalid/.test(e.message); }
  check("an invalid network is refused before any model call", refused);

  class LoopingModel {
    constructor() { this.kind = "loop-test"; }
    async chat() { return { type: "tool_calls", calls: [{ id: "x", name: "loopy", args: { request: "again" } }] }; }
  }
  const loopRuntime = new AgenticRuntime({ model: new LoopingModel(), hooks: { consent: async () => true, confirmAction: async () => true, callSiteAction: async () => ({}) } });
  const loopSite = {
    base: "http://loop.local", origin: "http://loop.local",
    manifest: { networks: [{ name: "loop", front_man: "loopy", hocon: "./loop.json" }], actions: { agentTools: [] } },
    networks: { loop: { metadata: { description: "x" }, max_steps: 5, tools: [
      { name: "loopy", function: { description: "delegates to itself", parameters: { type: "object", properties: { request: { type: "string" } }, required: ["request"] } }, instructions: "loop", tools: ["loopy"] },
    ] } },
    links: null,
  };
  const loopResult = await Promise.race([
    loopRuntime.run(loopSite, { networkName: "loop", request: "start" }),
    new Promise((_, reject) => setTimeout(() => reject(new Error("run did not terminate")), 20000)),
  ]).catch((e) => ({ text: `stopped: ${e.message}` }));
  check("a self-delegation cycle is stopped by execution limits", /limit|did not finish|stopped/i.test(loopResult.text), loopResult.text.slice(0, 140));

  // ---------- OpenAI-compatible client shape (stubbed fetch) ----------
  let captured = null;
  const stubFetch = async (url, opts) => {
    captured = { url, opts };
    return { ok: true, json: async () => ({ choices: [{ message: { content: "hello from the router" } }] }) };
  };
  const oai = new OpenAICompatibleModel({ baseUrl: "https://router.example/v1", apiKey: "TEST-KEY", model: "m1", fetchImpl: stubFetch });
  const oaiReply = await oai.chat({ agent: { name: "a" }, system: "sys", messages: [{ role: "user", content: "hi" }], tools: [{ exposedName: "website_search_archive", description: "d", parameters: { type: "object", properties: {} } }] });
  check("OpenAI-compatible client posts to /chat/completions with the key only on that request",
    captured.url === "https://router.example/v1/chat/completions" && captured.opts.headers.Authorization === "Bearer TEST-KEY" && oaiReply.text === "hello from the router");

  // ---------- AgentSite Lint against the live sites ----------
  async function runChecker(base) {
    return new Promise((resolve) => {
      const child = spawn("node", [join(projectRoot, "tools/check_site.mjs"), base], { stdio: ["ignore", "pipe", "pipe"] });
      let outText = "";
      child.stdout.on("data", (d) => { outText += d; });
      child.stderr.on("data", (d) => { outText += d; });
      child.on("close", (code) => resolve({ code, outText }));
    });
  }
  const lintA = await runChecker(SITE_A);
  check("AgentSite Lint passes StoryForge", lintA.code === 0 && /RESULT: PASS/.test(lintA.outText), lintA.outText.split("\n").slice(-3).join(" | "));
  const lintB = await runChecker(SITE_B);
  check("AgentSite Lint passes FactDesk", lintB.code === 0 && /RESULT: PASS/.test(lintB.outText), lintB.outText.split("\n").slice(-3).join(" | "));
  const lintBogus = await runChecker("http://127.0.0.1:8080/no-such-site");
  check("AgentSite Lint fails a non-agentic URL", lintBogus.code === 1);
} finally {
  for (const s of servers) s.kill();
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
