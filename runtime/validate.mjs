// validate.mjs — validation for Open Agentic Web MVP Profile 0.3 artifacts.
// Pure functions, no DOM, no I/O. Used by the browser runtime, the Node
// conformance checker (tools/check_site.mjs) and the test suite.
//
// Implements the fail-closed checks required by Spec section 3.1:
// reject malformed networks, duplicate or missing agent references and an
// invalid front agent BEFORE any model call is made.

export function isPeerUrl(ref) {
  return typeof ref === "string" && /^https?:\/\//i.test(ref);
}

function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

// Validate a resolved network definition (Neuro SAN data model, JSON form).
// Returns { ok, errors: string[], warnings: string[], agents: Map }
export function validateNetwork(network) {
  const errors = [];
  const warnings = [];
  const agents = new Map();

  if (!isPlainObject(network)) {
    return { ok: false, errors: ["network definition is not a JSON object"], warnings, agents };
  }
  if (!isPlainObject(network.metadata) || typeof network.metadata.description !== "string" || !network.metadata.description.trim()) {
    errors.push("metadata.description is missing or empty");
  }
  if (!Array.isArray(network.tools) || network.tools.length === 0) {
    errors.push("tools[] is missing or empty: a network needs at least one agent");
    return { ok: false, errors, warnings, agents };
  }

  for (const [i, tool] of network.tools.entries()) {
    const where = `tools[${i}]`;
    if (!isPlainObject(tool)) { errors.push(`${where} is not an object`); continue; }
    if (typeof tool.name !== "string" || !tool.name.trim()) { errors.push(`${where}.name is missing`); continue; }
    if (agents.has(tool.name)) errors.push(`duplicate agent name "${tool.name}"`);
    agents.set(tool.name, tool);
    if (!isPlainObject(tool.function) || typeof tool.function.description !== "string" || !tool.function.description.trim()) {
      errors.push(`agent "${tool.name}" has no function.description`);
    }
    if (tool.function && tool.function.parameters !== undefined && !isPlainObject(tool.function.parameters)) {
      errors.push(`agent "${tool.name}" function.parameters is not a JSON Schema object`);
    }
    if (typeof tool.instructions !== "string" || !tool.instructions.trim()) {
      warnings.push(`agent "${tool.name}" has no instructions (allowed only for non-LLM agents)`);
    }
    if (tool.tools !== undefined && !Array.isArray(tool.tools)) {
      errors.push(`agent "${tool.name}" tools is not an array`);
    }
  }

  // Reference integrity: every non-URL tool reference must be either an agent
  // in this network or a symbolic name resolvable through links.json
  // (checked by validateLinks) or a site action (checked at runtime against
  // the manifest action catalog). Here we only flag references that are
  // neither agents nor URLs and not declared as site actions.
  return { ok: errors.length === 0, errors, warnings, agents };
}

// Check that every internal (non-URL, non-agent) tool reference of every
// agent is accounted for: either a declared site action or a links.json
// binding. Returns errors[].
export function validateToolReferences(network, { siteActions = [], links = null, networkName = null } = {}) {
  const errors = [];
  const agentNames = new Set((network.tools || []).map((t) => t.name));
  const actionSet = new Set(siteActions);
  const bound = new Set();
  if (links && networkName && links.networks && links.networks[networkName]) {
    for (const k of Object.keys(links.networks[networkName])) bound.add(k);
  }
  if (links && links.networks) {
    // links.json may also bind names at top level per network; accept any.
    for (const net of Object.values(links.networks)) {
      if (net && typeof net === "object") for (const k of Object.keys(net)) bound.add(k);
    }
  }
  for (const tool of network.tools || []) {
    for (const ref of tool.tools || []) {
      if (typeof ref !== "string") { errors.push(`agent "${tool.name}" has a non-string tool reference`); continue; }
      if (isPeerUrl(ref)) continue;
      if (agentNames.has(ref)) continue;
      if (actionSet.has(ref)) continue;
      if (bound.has(ref)) continue;
      errors.push(`agent "${tool.name}" references unknown tool "${ref}" (not an agent, not a site action, not a links.json binding, not a URL)`);
    }
  }
  return errors;
}

// Validate an agent-manifest.json. If the referenced network definition is
// provided, also verify front_man exists in it (Spec section 3.3).
export function validateManifest(manifest, networksByName = {}) {
  const errors = [];
  const warnings = [];
  if (!isPlainObject(manifest)) return { ok: false, errors: ["manifest is not a JSON object"], warnings };
  if (!Array.isArray(manifest.networks) || manifest.networks.length === 0) {
    errors.push("manifest.networks is missing or empty");
    return { ok: false, errors, warnings };
  }
  const seen = new Set();
  for (const [i, n] of manifest.networks.entries()) {
    const where = `networks[${i}]`;
    if (!isPlainObject(n)) { errors.push(`${where} is not an object`); continue; }
    if (typeof n.name !== "string" || !n.name.trim()) errors.push(`${where}.name is missing`);
    if (typeof n.front_man !== "string" || !n.front_man.trim()) errors.push(`${where}.front_man is missing`);
    if (typeof n.hocon !== "string" || !n.hocon.trim()) errors.push(`${where}.hocon is missing`);
    if (n.name && seen.has(n.name)) errors.push(`duplicate network name "${n.name}" in manifest`);
    if (n.name) seen.add(n.name);
    const def = n.name ? networksByName[n.name] : null;
    if (def) {
      const names = new Set((def.tools || []).map((t) => t.name));
      if (n.front_man && !names.has(n.front_man)) {
        errors.push(`network "${n.name}" front_man "${n.front_man}" is not an agent in its network definition`);
      }
    }
  }
  if (manifest.peer_policy !== undefined && !isPlainObject(manifest.peer_policy)) {
    errors.push("manifest.peer_policy is not an object");
  }
  if (manifest.allowed_peers !== undefined && !Array.isArray(manifest.allowed_peers)) {
    errors.push("manifest.allowed_peers is not an array");
  }
  return { ok: errors.length === 0, errors, warnings };
}

// Resolve a peer network URL into { base, name } per Spec section 3.2 step 1:
// the final path component is the network name, the preceding path is the
// site base that serves agent-manifest.json.
export function splitPeerUrl(peerUrl) {
  const u = new URL(peerUrl);
  const parts = u.pathname.split("/").filter((p) => p.length > 0);
  if (parts.length === 0) throw new Error(`peer URL "${peerUrl}" has no network name in its path`);
  const name = decodeURIComponent(parts[parts.length - 1]);
  const basePath = parts.slice(0, -1).join("/");
  const base = u.origin + (basePath ? "/" + basePath : "");
  return { base, name, origin: u.origin };
}

export function originOf(url) {
  return new URL(url).origin;
}
