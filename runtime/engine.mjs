// engine.mjs — a browser agent runtime implementing the Open Agentic Web
// MVP Profile 0.3 minimum behaviors (Spec sections 3.1, 3.2, 4, 5):
//
//  - parse + validate a published network BEFORE any model call (fail closed)
//  - run the agent loop: model calls, agent-to-agent delegation, site
//    actions exposed as website_* tools, and peer-network tools by URL
//  - peer protocol: resolve <base>/agent-manifest.json, select the network
//    whose name matches EXACTLY, fetch + validate its definition, then run
//    it locally in the caller's browser with the caller's model
//  - consent before contacting a third-party origin; peer policy enforced
//    from the caller manifest (allowed_peers / peer_policy)
//  - the visitor's BYOK key lives only inside the model client; it is never
//    placed in prompts, tool arguments, traces or peer requests
//  - private context (sly_data) is deny-by-default across site boundaries:
//    a peer invocation receives the request text and nothing else
//  - bounded execution: max steps, max delegation depth, max peer calls,
//    wall-clock deadline; exceeding a budget stops with a visible error
//  - write / irreversible site actions require user confirmation showing
//    the exact arguments before anything executes
//
// The engine is environment-agnostic: the browser boot module and the Node
// tests inject fetch, consent, confirmation and action handlers as hooks.

import { validateNetwork, validateManifest, validateToolReferences, isPeerUrl, splitPeerUrl } from "./validate.mjs";

const DEFAULT_LIMITS = { maxSteps: 40, maxDepth: 4, maxPeerCalls: 4, timeoutMs: 120000 };

function applyReplacements(text, network) {
  const reps = network && network.commondefs && network.commondefs.replacement_strings;
  if (!reps || typeof text !== "string") return text || "";
  return text.replace(/\{([a-zA-Z0-9_]+)\}/g, (m, k) => (k in reps ? reps[k] : m));
}

function sanitizeToolName(name) {
  return name.replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 64) || "peer";
}

export class AgenticRuntime {
  constructor({ model, fetchImpl, hooks = {} } = {}) {
    if (!model) throw new Error("AgenticRuntime: a model client is required");
    this.model = model;
    this.fetchImpl = fetchImpl || ((...a) => fetch(...a));
    this.hooks = hooks;
    this.approvedOrigins = new Set(); // session-scoped consent memory (Spec 5)
    this.callerManifest = null; // set by run() for peer policy checks
  }

  trace(type, data) {
    if (this.hooks.trace) {
      try { this.hooks.trace({ type, at: new Date().toISOString(), ...data }); } catch { /* tracing must never break a run */ }
    }
  }

  async fetchJson(url) {
    const res = await this.fetchImpl(url);
    if (!res.ok) throw new Error(`GET ${url} -> HTTP ${res.status}`);
    return res.json();
  }

  // Load a published site bundle (manifest + network definitions + links).
  async loadSite(base) {
    const cleanBase = base.replace(/\/+$/, "");
    const manifest = await this.fetchJson(`${cleanBase}/agent-manifest.json`);
    const networks = {};
    for (const entry of manifest.networks || []) {
      const defUrl = new URL(entry.hocon, cleanBase + "/").toString();
      networks[entry.name] = await this.fetchJson(defUrl);
    }
    let links = null;
    try { links = await this.fetchJson(`${cleanBase}/links.json`); } catch { links = null; }
    const mv = validateManifest(manifest, networks);
    if (!mv.ok) throw new Error(`invalid manifest at ${cleanBase}: ${mv.errors.join("; ")}`);
    return { base: cleanBase, origin: new URL(cleanBase).origin, manifest, networks, links };
  }

  actionCatalog(site) {
    const a = (site.manifest && site.manifest.actions) || {};
    return { names: a.agentTools || [], details: a.details || {} };
  }

  buildToolDescriptors(site, network, agent) {
    const agentByName = new Map((network.tools || []).map((t) => [t.name, t]));
    const catalog = this.actionCatalog(site);
    const descriptors = [];
    for (const ref of agent.tools || []) {
      if (typeof ref !== "string") continue;
      if (agentByName.has(ref)) {
        const target = agentByName.get(ref);
        descriptors.push({
          kind: "delegation", name: ref, exposedName: ref,
          description: (target.function && target.function.description) || "",
          parameters: (target.function && target.function.parameters) || { type: "object", properties: { request: { type: "string" } }, required: ["request"] },
        });
      } else if (isPeerUrl(ref)) {
        let peerName = ref;
        try { peerName = splitPeerUrl(ref).name; } catch { /* keep url */ }
        descriptors.push({
          kind: "peer", name: ref, exposedName: sanitizeToolName(peerName),
          description: `Ask the "${peerName}" agent network published at ${ref}. It runs locally in this browser after the visitor approves contact.`,
          parameters: { type: "object", properties: { request: { type: "string", description: "The request in plain language." } }, required: ["request"] },
        });
      } else if (site.links && site.links.networks) {
        // symbolic peer reference resolved through links.json
        let boundUrl = null;
        for (const net of Object.values(site.links.networks)) {
          if (net && typeof net === "object" && typeof net[ref] === "string") { boundUrl = net[ref]; break; }
        }
        if (boundUrl) {
          descriptors.push({
            kind: "peer", name: boundUrl, exposedName: sanitizeToolName(ref),
            description: `Ask the linked agent network "${ref}" (${boundUrl}) after the visitor approves contact.`,
            parameters: { type: "object", properties: { request: { type: "string" } }, required: ["request"] },
          });
        } else {
          descriptors.push(this.actionDescriptor(catalog, ref));
        }
      } else {
        descriptors.push(this.actionDescriptor(catalog, ref));
      }
    }
    return descriptors;
  }

  actionDescriptor(catalog, ref) {
    const d = catalog.details[ref] || {};
    return {
      kind: "action", name: ref, exposedName: `website_${ref}`,
      description: d.description || `Site action ${ref}`,
      parameters: d.parameters || { type: "object", properties: { request: { type: "string" } } },
      effect: d.effect || "read",
    };
  }

  checkPeerPolicy(origin) {
    const m = this.callerManifest || {};
    const policy = m.peer_policy || { mode: "closed" };
    const deny = (policy.deny_origins || []);
    if (deny.includes(origin)) return { ok: false, reason: `origin ${origin} is in the caller site's deny list` };
    if (policy.mode === "open") return { ok: true };
    const allowed = m.allowed_peers || [];
    if (allowed.includes(origin)) return { ok: true };
    return { ok: false, reason: `origin ${origin} is not in the caller site's allowed_peers (peer_policy is closed)` };
  }

  async ensureConsent(origin, networkName) {
    if (this.approvedOrigins.has(origin)) return true;
    if (!this.hooks.consent) return false; // no consent mechanism: fail closed
    const ok = await this.hooks.consent({ origin, networkName, purpose: `Load and run the "${networkName}" agent network from ${origin} in your browser, using your own model settings.` });
    if (ok) this.approvedOrigins.add(origin);
    this.trace("consent", { origin, networkName, granted: !!ok });
    return !!ok;
  }

  // Load a peer network by URL and run its front agent locally.
  async callPeer(peerUrl, requestText, budget) {
    const { base, name, origin } = splitPeerUrl(peerUrl);
    if (budget.peerCalls >= budget.limits.maxPeerCalls) {
      return `Error from tool: peer call budget exhausted (${budget.limits.maxPeerCalls})`;
    }
    const policy = this.checkPeerPolicy(origin);
    if (!policy.ok) {
      this.trace("peer-denied", { origin, networkName: name, reason: policy.reason });
      return `Error from tool: ${policy.reason}`;
    }
    const granted = await this.ensureConsent(origin, name);
    if (!granted) return "The user declined to contact the peer site, so it did not answer.";
    budget.peerCalls += 1;
    this.trace("peer-load", { origin, networkName: name, base });
    let manifest;
    try {
      manifest = await this.fetchJson(`${base}/agent-manifest.json`);
    } catch (e) {
      return `Error from tool: could not load the peer manifest at ${base}/agent-manifest.json (${e.message})`;
    }
    const entry = (manifest.networks || []).find((n) => n.name === name);
    if (!entry) return `Error from tool: the site at ${base} does not publish a network named "${name}"`;
    let def;
    try {
      def = await this.fetchJson(new URL(entry.hocon, base + "/").toString());
    } catch (e) {
      return `Error from tool: could not load the peer network definition (${e.message})`;
    }
    const v = validateNetwork(def);
    if (!v.ok) return `Error from tool: the peer network "${name}" is invalid and was refused: ${v.errors.join("; ")}`;
    const peerSite = { base, origin, manifest, networks: { [name]: def }, links: null };
    // Private context is NOT forwarded: the peer receives the request text only.
    return this.invokeAgent(peerSite, def, entry.front_man, requestText, { depth: 1, budget, slyData: {} });
  }

  // Execute one site action. Local (caller-site) actions go through the
  // injected handler. Peer-network read actions backed by a published data
  // file are executed by the runtime over that public data; peer write
  // actions are refused (cross-site action transport is outside the MVP).
  async executeAction(site, descriptor, args, budget) {
    const detail = this.actionCatalog(site).details[descriptor.name] || {};
    const effect = detail.effect || descriptor.effect || "read";
    if (effect === "write" || effect === "irreversible") {
      const confirmed = this.hooks.confirmAction
        ? await this.hooks.confirmAction({ action: descriptor.name, args, effect, origin: site.origin })
        : false;
      this.trace("confirm", { action: descriptor.name, effect, confirmed: !!confirmed });
      if (!confirmed) return JSON.stringify({ status: "cancelled", reason: "the visitor declined this action; nothing changed" });
    }
    const isLocal = this.callerSite && site.base === this.callerSite.base;
    if (isLocal) {
      if (!this.hooks.callSiteAction) return `Error from tool: no handler registered for site action "${descriptor.name}"`;
      const result = await this.hooks.callSiteAction({ action: descriptor.name, args, site });
      this.trace("action", { action: descriptor.name, effect, origin: site.origin });
      return typeof result === "string" ? result : JSON.stringify(result);
    }
    if (detail.data_url && effect === "read") {
      const dataUrl = new URL(detail.data_url, site.base + "/").toString();
      const data = await this.fetchJson(dataUrl);
      const result = lookupInRecords(data, args);
      this.trace("action", { action: descriptor.name, effect, origin: site.origin, via: "peer-data" });
      return JSON.stringify(result);
    }
    return `Error from tool: site action "${descriptor.name}" belongs to ${site.origin}; cross-site action execution is not part of the MVP profile and was refused`;
  }

  async invokeAgent(site, network, agentName, requestText, { depth = 0, budget, slyData = {} } = {}) {
    const agent = (network.tools || []).find((t) => t.name === agentName);
    if (!agent) throw new Error(`agent "${agentName}" is not in network`);
    if (depth > budget.limits.maxDepth) {
      return `Error from tool: delegation depth limit (${budget.limits.maxDepth}) reached at agent "${agentName}"`;
    }
    const descriptors = this.buildToolDescriptors(site, network, agent);
    const byExposed = new Map(descriptors.map((d) => [d.exposedName, d]));
    const system = applyReplacements(agent.instructions || "", network);
    const messages = [{ role: "user", content: requestText }];
    const maxTurns = network.max_steps || 12;
    for (let turn = 0; turn < maxTurns; turn++) {
      if (Date.now() > budget.deadline) throw new Error(`execution time budget exceeded while agent "${agentName}" was working`);
      budget.steps += 1;
      if (budget.steps > budget.limits.maxSteps) throw new Error(`step budget (${budget.limits.maxSteps}) exceeded; the run was stopped`);
      this.trace("model-call", { agent: agentName, turn, model: this.model.kind });
      const reply = await this.model.chat({ agent, system, messages, tools: descriptors });
      if (reply.type === "text") {
        this.trace("agent-reply", { agent: agentName, chars: reply.text.length });
        return reply.text;
      }
      messages.push({ role: "assistant", content: "", toolCalls: reply.calls });
      for (const callReq of reply.calls) {
        const descriptor = byExposed.get(callReq.name);
        let resultText;
        if (!descriptor) {
          resultText = `Error from tool: unknown tool "${callReq.name}"`;
        } else if (descriptor.kind === "delegation") {
          this.trace("delegation", { from: agentName, to: descriptor.name, depth: depth + 1 });
          resultText = await this.invokeAgent(site, network, descriptor.name, String(callReq.args.request ?? JSON.stringify(callReq.args)), { depth: depth + 1, budget, slyData });
        } else if (descriptor.kind === "peer") {
          resultText = await this.callPeer(descriptor.name, String(callReq.args.request ?? ""), budget);
        } else {
          resultText = await this.executeAction(site, descriptor, callReq.args || {}, budget);
        }
        messages.push({ role: "tool", name: callReq.name, toolCallId: callReq.id, content: String(resultText) });
      }
    }
    return `Error from tool: agent "${agentName}" did not finish within ${maxTurns} turns`;
  }

  // Top-level entry: run one published network of a loaded site.
  async run(site, { networkName, request, slyData = {}, limits = {} } = {}) {
    const entry = (site.manifest.networks || []).find((n) => n.name === networkName) || (site.manifest.networks || [])[0];
    if (!entry) throw new Error("the site manifest publishes no networks");
    const network = site.networks[entry.name];
    if (!network) throw new Error(`network definition for "${entry.name}" was not loaded`);
    this.callerManifest = site.manifest;
    this.callerSite = site;
    const v = validateNetwork(network);
    if (!v.ok) {
      this.trace("validate-failed", { network: entry.name, errors: v.errors });
      throw new Error(`network "${entry.name}" is invalid and was refused before any model call: ${v.errors.join("; ")}`);
    }
    const refErrors = validateToolReferences(network, {
      siteActions: this.actionCatalog(site).names,
      links: site.links,
      networkName: entry.name,
    });
    if (refErrors.length > 0) {
      this.trace("validate-failed", { network: entry.name, errors: refErrors });
      throw new Error(`network "${entry.name}" has unresolved tool references: ${refErrors.join("; ")}`);
    }
    this.trace("validate-ok", { network: entry.name, frontMan: entry.front_man });
    const budget = {
      steps: 0,
      peerCalls: 0,
      deadline: Date.now() + (limits.timeoutMs || DEFAULT_LIMITS.timeoutMs),
      limits: { ...DEFAULT_LIMITS, ...limits },
    };
    const text = await this.invokeAgent(site, network, entry.front_man, request, { depth: 0, budget, slyData });
    this.trace("result", { network: entry.name, steps: budget.steps, peerCalls: budget.peerCalls });
    return { text, steps: budget.steps, peerCalls: budget.peerCalls };
  }
}

// Deterministic keyword lookup over a published records file. Used for
// read-only peer actions backed by public data (see executeAction).
export function lookupInRecords(data, args) {
  const records = Array.isArray(data) ? data : data.records || [];
  const claim = String(args.claim || args.query || args.request || "");
  const tokens = claim.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 2);
  let best = null;
  let bestScore = 0;
  for (const rec of records) {
    const hay = `${rec.claim || ""} ${(rec.keywords || []).join(" ")}`.toLowerCase();
    let score = 0;
    for (const t of tokens) if (hay.includes(t)) score += 1;
    if (score > bestScore) { bestScore = score; best = rec; }
  }
  if (!best || bestScore < 2) return { match: false, reason: "no record matched the claim" };
  return { match: true, verdict: best.verdict, claim: best.claim, corrected_fact: best.corrected_fact, source: best.source };
}
