// app.js — FactDesk page logic: render the record archive and register the
// lookup_record site action (the same deterministic lookup the runtime uses
// when this network runs as a peer inside a caller's browser).

import { initAgenticChat, PROVIDER_PRESETS, loadSettings, clearSettings } from "../runtime/boot.mjs";
import { lookupInRecords } from "../runtime/engine.mjs";

const siteBase = new URL("./", window.location.href).href.replace(/\/$/, "");
const $ = (id) => document.getElementById(id);

const recordsDoc = await (await fetch("./fact-records.json")).json();

$("records-body").innerHTML = recordsDoc.records
  .map((r) => `<tr><td>${r.claim}</td><td class="verdict-${r.verdict}">${r.verdict}</td><td>${r.source}</td></tr>`)
  .join("");

const chat = await initAgenticChat({
  base: siteBase,
  networkName: "fact_desk",
  actions: {
    lookup_record: async (args) => lookupInRecords(recordsDoc, args),
  },
  els: {
    log: $("chat-log"),
    form: $("chat-form"),
    input: $("chat-input"),
    trace: $("trace-list"),
  },
});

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
  $("set-status").textContent = "Settings saved in this browser only.";
});
$("set-clear").addEventListener("click", async () => {
  clearSettings();
  chat.setSettings({ provider: "mock", baseUrl: "", model: "", apiKey: "" });
  await chat.rebuild();
  $("set-status").textContent = "Stored settings deleted. Demo Mode is on.";
});
