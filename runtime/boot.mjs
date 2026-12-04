// boot.mjs — browser glue for an agentic site page.
//
// Loads the published site bundle, builds the runtime with the visitor's
// chosen inference settings (Demo Mode mock model by default, or a BYOK
// OpenAI-compatible router), and wires the consent card, the write-action
// confirmation dialog, the chat form and the execution trace to the page.
//
// The visitor's key is kept in this origin's localStorage only, is attached
// solely to model requests to the router the visitor picked, and can be
// deleted from the settings panel at any time (Spec section 4).

import { AgenticRuntime } from "./engine.mjs";
import { MockModel, OpenAICompatibleModel } from "./model.mjs";

const SETTINGS_KEY = "agentic-site-settings-v1";

export const PROVIDER_PRESETS = {
  mock: { label: "Demo Mode (no key, offline)", baseUrl: "", model: "" },
  otari: { label: "Mozilla Otari", baseUrl: "https://api.otari.ai/api/v1", model: "alibaba/qwen3.8-flash" },
  openrouter: { label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", model: "openai/gpt-4o-mini" },
  openai: { label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  custom: { label: "Custom OpenAI-compatible endpoint", baseUrl: "", model: "" },
};

export function loadSettings() {
  try {
    return { provider: "mock", baseUrl: "", model: "", apiKey: "", ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") };
  } catch {
    return { provider: "mock", baseUrl: "", model: "", apiKey: "" };
  }
}

export function saveSettings(s) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
}

export function clearSettings() {
  localStorage.removeItem(SETTINGS_KEY);
}

export function buildModel(settings) {
  if (!settings || settings.provider === "mock" || !settings.baseUrl) return new MockModel();
  return new OpenAICompatibleModel({ baseUrl: settings.baseUrl, model: settings.model, apiKey: settings.apiKey || "" });
}

function modal(root, title, bodyText, okLabel) {
  return new Promise((resolve) => {
    const wrap = document.createElement("div");
    wrap.className = "agentic-modal-backdrop";
    wrap.innerHTML = `
      <div class="agentic-modal" role="dialog" aria-modal="true">
        <h3></h3>
        <pre class="agentic-modal-body"></pre>
        <div class="agentic-modal-actions">
          <button type="button" class="agentic-btn agentic-btn-ghost" data-act="deny">Decline</button>
          <button type="button" class="agentic-btn agentic-btn-primary" data-act="ok"></button>
        </div>
      </div>`;
    wrap.querySelector("h3").textContent = title;
    wrap.querySelector(".agentic-modal-body").textContent = bodyText;
    wrap.querySelector('[data-act="ok"]').textContent = okLabel;
    wrap.addEventListener("click", (e) => {
      const act = e.target && e.target.dataset ? e.target.dataset.act : null;
      if (act === "ok" || act === "deny") {
        wrap.remove();
        resolve(act === "ok");
      }
    });
    (root || document.body).appendChild(wrap);
  });
}

// Initialise the chat on a page. `actions` maps site-action names to the
// page's handlers. `els` are DOM elements: { log, form, input, trace }.
export async function initAgenticChat({ base, networkName, actions = {}, els = {}, modalRoot = null, onReady = null }) {
  let settings = loadSettings();
  const trace = (ev) => {
    if (els.trace) {
      const li = document.createElement("li");
      li.textContent = `${ev.type}${ev.agent ? " · " + ev.agent : ""}${ev.action ? " · " + ev.action : ""}${ev.origin ? " · " + ev.origin : ""}${ev.networkName ? " · " + ev.networkName : ""}${ev.reason ? " · " + ev.reason : ""}`;
      els.trace.appendChild(li);
    }
    if (els.onTrace) els.onTrace(ev);
  };

  let runtime = null;
  let site = null;

  async function rebuild() {
    runtime = new AgenticRuntime({
      model: buildModel(settings),
      hooks: {
        trace,
        consent: ({ origin, networkName: n, purpose }) =>
          modal(modalRoot, "Contact another agentic site?", `${purpose}\n\nOrigin: ${origin}\nNetwork: ${n}\n\nThe network runs here in your browser with your own model settings. Your API key is never sent to that site.`, "Allow contact"),
        confirmAction: ({ action, args, effect, origin }) =>
          modal(modalRoot, effect === "irreversible" ? "Confirm an irreversible action" : "Confirm this action", `The agent wants to run "${action}" on ${origin} with these exact arguments:\n\n${JSON.stringify(args, null, 2)}\n\nNothing has happened yet.`, "Run it"),
        callSiteAction: async ({ action, args }) => {
          const handler = actions[action];
          if (!handler) throw new Error(`page has no handler for site action "${action}"`);
          return handler(args);
        },
      },
    });
    site = await runtime.loadSite(base);
    runtime.callerManifest = site.manifest;
    if (onReady) onReady({ runtime, site, settings });
    return { runtime, site };
  }

  function appendMessage(role, text) {
    if (!els.log) return;
    const div = document.createElement("div");
    div.className = `agentic-msg agentic-msg-${role}`;
    div.textContent = text;
    els.log.appendChild(div);
    els.log.scrollTop = els.log.scrollHeight;
  }

  async function run(request, opts = {}) {
    appendMessage("user", request);
    try {
      const { text } = await runtime.run(site, { networkName, request, slyData: opts.slyData || {} });
      appendMessage("assistant", text);
      return text;
    } catch (e) {
      appendMessage("error", `The run stopped: ${e.message}`);
      throw e;
    }
  }

  if (els.form && els.input) {
    els.form.addEventListener("submit", (e) => {
      e.preventDefault();
      const value = els.input.value.trim();
      if (!value) return;
      els.input.value = "";
      run(value).catch(() => { /* already rendered */ });
    });
  }

  await rebuild();

  return {
    run,
    rebuild,
    getRuntime: () => runtime,
    getSite: () => site,
    getSettings: () => settings,
    setSettings: (s) => { settings = { ...settings, ...s }; saveSettings(settings); },
  };
}
