#!/usr/bin/env node
// check_site.mjs — "AgentSite Lint": a conformance checker for the Open
// Agentic Web MVP Profile 0.3, shared as a community tool.
//
// Given the base URL of any agentic site, it fetches the published bundle
// and checks the minimum public files and schema rules of Spec sections
// 2.1, 3.2 and 3.3:
//   1. agent-manifest.json is reachable and sent with CORS enabled
//   2. the manifest is structurally valid (name / front_man / hocon)
//   3. every network definition is reachable, valid, and its front_man
//      exists in the definition
//   4. every tool reference in every network resolves (agent, site action,
//      links.json binding, or peer URL)
//   5. links.json bindings point at sites that really publish a network
//      with the bound name
//
// Usage: node tools/check_site.mjs <siteBaseUrl>
// Exit code 0 = all checks passed, 1 = at least one failure.

import { validateNetwork, validateManifest, validateToolReferences, splitPeerUrl } from "../runtime/validate.mjs";

const base = (process.argv[2] || "").replace(/\/+$/, "");
if (!base) {
  console.error("usage: node tools/check_site.mjs <siteBaseUrl>");
  process.exit(2);
}

let failures = 0;
function pass(msg) { console.log(`PASS  ${msg}`); }
function fail(msg) { failures += 1; console.log(`FAIL  ${msg}`); }
function info(msg) { console.log(`  ..  ${msg}`); }

async function getJson(url) {
  const res = await fetch(url);
  return { res, json: res.ok ? await res.json() : null };
}

console.log(`AgentSite Lint — checking ${base}\n`);

// 1 + 2: manifest reachable, CORS, structure
let manifest = null;
try {
  const { res, json } = await getJson(`${base}/agent-manifest.json`);
  if (!res.ok) fail(`agent-manifest.json returned HTTP ${res.status}`);
  else {
    pass("agent-manifest.json is publicly reachable");
    const cors = res.headers.get("access-control-allow-origin");
    if (cors) pass(`CORS header present on the manifest (${cors})`);
    else fail("no Access-Control-Allow-Origin header on agent-manifest.json (Spec 3.4 requires CORS on public artifacts)");
    manifest = json;
  }
} catch (e) {
  fail(`could not fetch agent-manifest.json: ${e.message}`);
}

if (manifest) {
  const networks = {};
  for (const entry of manifest.networks || []) {
    try {
      const url = new URL(entry.hocon, base + "/").toString();
      const { res, json } = await getJson(url);
      if (!res.ok) { fail(`network "${entry.name}" definition returned HTTP ${res.status} (${url})`); continue; }
      networks[entry.name] = json;
    } catch (e) {
      fail(`network "${entry.name}" definition could not be fetched: ${e.message}`);
    }
  }

  const mv = validateManifest(manifest, networks);
  if (mv.ok) pass("manifest structure is valid and every front_man exists in its network");
  else for (const e of mv.errors) fail(`manifest: ${e}`);

  // links.json (optional file, but bindings must be consistent when present)
  let links = null;
  try {
    const { res, json } = await getJson(`${base}/links.json`);
    if (res.ok) { links = json; info("links.json present"); }
  } catch { /* optional */ }

  // 3 + 4: each network definition
  const catalog = (manifest.actions && manifest.actions.agentTools) || [];
  for (const [name, def] of Object.entries(networks)) {
    const v = validateNetwork(def);
    if (v.ok) pass(`network "${name}" is a valid resolved network definition (${def.tools.length} agents)`);
    else for (const e of v.errors) fail(`network "${name}": ${e}`);
    for (const w of v.warnings) info(`network "${name}": ${w}`);
    const refErrors = validateToolReferences(def, { siteActions: catalog, links, networkName: name });
    if (refErrors.length === 0) pass(`network "${name}": every tool reference resolves`);
    else for (const e of refErrors) fail(`network "${name}": ${e}`);
  }

  // 5: links.json bindings resolve to real published networks
  if (links && links.networks) {
    for (const [netName, bindings] of Object.entries(links.networks)) {
      for (const [symbolic, peerUrl] of Object.entries(bindings || {})) {
        try {
          const { base: peerBase, name: peerName } = splitPeerUrl(peerUrl);
          const { res, json } = await getJson(`${peerBase}/agent-manifest.json`);
          if (!res.ok) { fail(`links.json binding "${symbolic}" -> ${peerUrl}: peer manifest HTTP ${res.status}`); continue; }
          const found = (json.networks || []).some((n) => n.name === peerName);
          if (found) pass(`links.json binding "${symbolic}" resolves to network "${peerName}" at ${peerBase}`);
          else fail(`links.json binding "${symbolic}" -> ${peerUrl}: peer publishes no network named "${peerName}"`);
        } catch (e) {
          fail(`links.json binding "${symbolic}": ${e.message}`);
        }
      }
    }
  }
}

console.log(failures === 0 ? "\nRESULT: PASS — the site conforms to the checked MVP rules" : `\nRESULT: FAIL — ${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
