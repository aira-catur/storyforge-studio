// app.js — StoryForge Studio page logic.
//
// Registers the studio's site actions with the runtime (rendering the
// storyboard board as they run) and wires the conformance panel to the
// spec's section 6 interoperability checks.

import { initAgenticChat, PROVIDER_PRESETS, loadSettings, clearSettings } from "../runtime/boot.mjs";
import { validateNetwork, validateManifest } from "../runtime/validate.mjs";
import { createStudioActions } from "./actions.mjs";

const siteBase = new URL("./", window.location.href).href.replace(/\/$/, "");
const $ = (id) => document.getElementById(id);

const archive = await (await fetch("./archive.json")).json();

// --- archive list -------------------------------------------------------
$("archive-list").innerHTML = archive.events
  .map((ev) => `<div class="archive-item"><span class="d">${ev.date}</span> — <strong>${ev.title}</strong><br>${ev.summary}</div>`)
  .join("");

// --- storyboard board ----------------------------------------------------
function renderBoard(state) {
  $("board-title").textContent = state.title || "(untitled storyboard)";
  $("board-scenes").innerHTML = state.scenes
    .map((s, i) => `<div class="scene-card"><h3>Scene ${i + 1}: ${s.heading}</h3><p>${s.narration}</p><p class="visual">${s.visual}</p></div>`)
    .join("");
}
const studio = createStudioActions(archive, renderBoard);
renderBoard(studio.state);

// --- chat + runtime -------------------------------------------------------
const chat = await initAgenticChat({
  base: siteBase,
  networkName: "story_forge",
  actions: studio.handlers,
  els: {
    log: $("chat-log"),
    form: $("chat-form"),
    input: $("chat-input"),
    trace: $("trace-list"),
  },
});

// --- settings panel --------------------------------------------------------
const settings = loadSettings();
$("set-provider").value = settings.provider || "mock";
$("set-baseurl").value = settings.baseUrl || "";
$("set-model").value = settings.model || "";
$("set-apikey").value = settings.apiKey || "";

$("set-provider").addEventListener("change", () => {
  const preset = PROVIDER_PRESETS[$("set-provider").value];
  if (preset) {
    if (preset.baseUrl) $("set-baseurl").value = preset.baseUrl;
    if (preset.model) $("set-model").value = preset.model;
  }
});
$("set-save").addEventListener("click", async () => {
  chat.setSettings({
    provider: $("set-provider").value,
    baseUrl: $("set-baseurl").value.trim(),
    model: $("set-model").value.trim(),
    apiKey: $("set-apikey").value,
  });
  await chat.rebuild();
  $("set-status").textContent = $("set-provider").value === "mock"
    ? "Demo Mode is on: the built-in deterministic model runs the full flow with no key and no cost."
    : "BYOK settings saved in this browser only. Your key goes solely to the router you picked — never to other sites.";
});
$("set-clear").addEventListener("click", async () => {
  clearSettings();
  chat.setSettings({ provider: "mock", baseUrl: "", model: "", apiKey: "" });
  await chat.rebuild();
  $("set-status").textContent = "Stored settings deleted. Demo Mode is on.";
});

// --- conformance panel ------------------------------------------------------
const out = (text) => { $("check-output").textContent = text; };

$("chk-validate").addEventListener("click", () => {
  const site = chat.getSite();
  const v = validateNetwork(site.networks.story_forge);
  const mv = validateManifest(site.manifest, site.networks);
  out(
    `validateNetwork(story_forge): ${v.ok ? "OK" : "FAILED"}\n` +
    (v.errors.length ? v.errors.join("\n") + "\n" : "") +
    `validateManifest: ${mv.ok ? "OK" : "FAILED"}\n` +
    (mv.errors.length ? mv.errors.join("\n") : "") +
    `\nAgents: ${[...v.agents.keys()].join(", ")}`
  );
});

$("chk-invalid").addEventListener("click", () => {
  const broken = {
    metadata: { description: "Deliberately broken network" },
    tools: [
      { name: "dup", function: { description: "first" }, instructions: "x", tools: [] },
      { name: "dup", function: { description: "duplicate name" }, instructions: "x", tools: ["missing_agent"] },
    ],
  };
  const v = validateNetwork(broken);
  out(`The runtime refuses this network before any model call.\nvalidateNetwork: ${v.ok ? "OK (unexpected!)" : "REFUSED"}\n${v.errors.map((e) => " - " + e).join("\n")}`);
});

$("chk-policy").addEventListener("click", () => {
  const runtime = chat.getRuntime();
  const site = chat.getSite();
  const peerOrigin = new URL(site.links.networks.story_forge.fact_desk).origin;
  const evil = runtime.checkPeerPolicy("https://evil.example");
  const good = runtime.checkPeerPolicy(peerOrigin);
  out(
    `Origin https://evil.example -> ${evil.ok ? "ALLOWED (unexpected!)" : "DENIED: " + evil.reason}\n` +
    `Origin ${peerOrigin} (FactDesk) -> ${good.ok ? "allowed by allowed_peers" : "DENIED: " + good.reason}\n\n` +
    `Peer contact also needs your consent, every time, per origin (Spec section 5).`
  );
});

$("chk-peer").addEventListener("click", async () => {
  const runtime = chat.getRuntime();
  const site = chat.getSite();
  const url = site.links.networks.story_forge.fact_desk;
  out(`Loading the peer network at ${url} — watch for the consent card…`);
  const budget = { peerCalls: 0, limits: { maxPeerCalls: 4, maxSteps: 40, maxDepth: 4 }, deadline: Date.now() + 120000 };
  const result = await runtime.callPeer(url, "Verify this claim: Apollo 11 landed on the Moon on July 24, 1969.", budget);
  out(`Peer URL: ${url}\nThe FactDesk network ran locally in this browser.\n\n${result}`);
});

$("chk-privacy").addEventListener("click", async () => {
  out("Running the full storyboard flow with private context attached (sly_data: a demo visitor email). The peer site receives the request text only — private context is deny-by-default across site boundaries (Spec sections 2.1 and 5). Watch the trace: no peer call carries the email.");
  await chat.run("Create a storyboard about the Apollo 11 moon landing", {
    slyData: { visitor_email: "judge@example.com", internal_note: "do-not-share" },
  });
});
