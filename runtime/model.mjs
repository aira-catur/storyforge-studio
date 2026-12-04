// model.mjs — inference clients for the runtime.
//
// The agent graph is independent of the inference service (Spec section 4,
// "Pluggable Inference"). Two clients implement the same interface:
//
//   chat({ agent, system, messages, tools }) ->
//     { type: "text", text } | { type: "tool_calls", calls: [{ id, name, args }] }
//
// - OpenAICompatibleModel: talks to any OpenAI-compatible chat-completions
//   endpoint (the visitor's BYOK router: Otari, OpenRouter, OpenAI, a local
//   server, ...). The API key is attached ONLY to requests to that endpoint.
// - MockModel: a deterministic, offline planner used by Demo Mode and by the
//   automated tests. It needs no key and no network, and it drives the exact
//   same engine code paths (delegation, site actions, peer calls) as a real
//   model would.

export class OpenAICompatibleModel {
  constructor({ baseUrl, apiKey = "", model, fetchImpl } = {}) {
    if (!baseUrl) throw new Error("OpenAICompatibleModel: baseUrl is required");
    if (!model) throw new Error("OpenAICompatibleModel: model is required");
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.apiKey = apiKey;
    this.model = model;
    this.fetchImpl = fetchImpl || ((...a) => fetch(...a));
    this.kind = "openai-compatible";
  }

  toWireMessages(system, messages) {
    const out = [{ role: "system", content: system }];
    for (const m of messages) {
      if (m.role === "tool") {
        out.push({ role: "tool", tool_call_id: m.toolCallId, content: String(m.content ?? "") });
      } else if (m.role === "assistant" && m.toolCalls) {
        out.push({
          role: "assistant",
          content: m.content || "",
          tool_calls: m.toolCalls.map((c) => ({
            id: c.id,
            type: "function",
            function: { name: c.name, arguments: JSON.stringify(c.args || {}) },
          })),
        });
      } else {
        out.push({ role: m.role, content: String(m.content ?? "") });
      }
    }
    return out;
  }

  async chat({ system, messages, tools }) {
    const body = {
      model: this.model,
      messages: this.toWireMessages(system, messages),
      tools: tools.map((t) => ({
        type: "function",
        function: { name: t.exposedName, description: t.description || "", parameters: t.parameters || { type: "object", properties: { request: { type: "string" } }, required: ["request"] } },
      })),
    };
    const headers = { "Content-Type": "application/json" };
    if (this.apiKey) headers["Authorization"] = `Bearer ${this.apiKey}`;
    const res = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`model router ${this.baseUrl} returned HTTP ${res.status}: ${text.slice(0, 200)}`);
    }
    const data = await res.json();
    const msg = data.choices && data.choices[0] && data.choices[0].message;
    if (!msg) throw new Error("model router returned no message");
    if (Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
      return {
        type: "tool_calls",
        calls: msg.tool_calls.map((c) => {
          let args = {};
          try { args = JSON.parse(c.function.arguments || "{}"); } catch { args = {}; }
          return { id: c.id || `call_${Math.random().toString(36).slice(2, 9)}`, name: c.function.name, args };
        }),
      };
    }
    return { type: "text", text: msg.content || "" };
  }
}

// ---------- deterministic demo / test model ----------

function calledCounts(messages) {
  const counts = new Map();
  for (const m of messages) {
    if (m.role === "assistant" && Array.isArray(m.toolCalls)) {
      for (const c of m.toolCalls) counts.set(c.name, (counts.get(c.name) || 0) + 1);
    }
  }
  return counts;
}

function lastToolResult(messages, exposedName) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === "tool" && m.name === exposedName) return String(m.content ?? "");
  }
  return null;
}

function firstUserText(messages) {
  const u = messages.find((m) => m.role === "user");
  return u ? String(u.content ?? "") : "";
}

function parseJsonLoose(text) {
  if (typeof text !== "string") return null;
  try { return JSON.parse(text); } catch { /* fall through */ }
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try { return JSON.parse(text.slice(start, end + 1)); } catch { return null; }
  }
  return null;
}

function call(name, args) {
  return { type: "tool_calls", calls: [{ id: `mock_${name}_${Math.random().toString(36).slice(2, 8)}`, name, args }] };
}

export class MockModel {
  constructor() { this.kind = "mock-demo"; }

  async chat({ agent, messages, tools }) {
    const byKind = (k) => tools.filter((t) => t.kind === k);
    const counts = calledCounts(messages);
    const called = (exposed) => (counts.get(exposed) || 0) > 0;
    const userText = firstUserText(messages);
    const name = agent.name;

    // --- front agent of StoryForge: orchestrate the three specialists ---
    if (name === "story_forge") {
      const deleg = byKind("delegation").map((t) => t.exposedName);
      const order = ["researcher", "fact_checker", "scriptwriter"].filter((d) => deleg.includes(d));
      for (const d of order) {
        if (!called(d)) {
          let request = userText;
          if (d === "fact_checker") request = `${userText}\n\nResearch findings to verify:\n${lastToolResult(messages, "researcher") || ""}`;
          if (d === "scriptwriter") request = `${userText}\n\nResearch findings:\n${lastToolResult(messages, "researcher") || ""}\n\nFact-check result:\n${lastToolResult(messages, "fact_checker") || ""}`;
          return call(d, { request });
        }
      }
      const script = lastToolResult(messages, "scriptwriter") || "";
      return { type: "text", text: `Your storyboard is ready on the studio board. ${script}`.trim() };
    }

    // --- researcher: one archive search, then hand the data back verbatim ---
    if (name === "researcher") {
      const action = byKind("action")[0];
      if (action && !called(action.exposedName)) {
        const query = userText
          .replace(/^(please\s+)?(create|make|build|research|find|search for|look up)\s+/i, "")
          .replace(/^(a\s+)?(storyboard|story|video)\s+(about|on)\s+/i, "")
          .replace(/^about\s+/i, "")
          .trim();
        return call(action.exposedName, { query: query || userText });
      }
      return { type: "text", text: lastToolResult(messages, action ? action.exposedName : "") || "No archive results." };
    }

    // --- fact_checker on the caller site: delegate to the peer network ---
    if (name === "fact_checker") {
      const peer = byKind("peer")[0];
      if (peer && !called(peer.exposedName)) return call(peer.exposedName, { request: userText });
      return { type: "text", text: lastToolResult(messages, peer ? peer.exposedName : "") || "No verification result." };
    }

    // --- scriptwriter: title, three scenes, then read the board back ---
    if (name === "scriptwriter") {
      const research = parseJsonLoose(userText) || parseJsonLoose(lastToolResult(messages, "website_set_title") || "") || {};
      // The research JSON travels inside the request text; recover it.
      const researchJson = (() => {
        const m = userText.match(/\{[\s\S]*\}/);
        if (m) { try { return JSON.parse(m[0]); } catch { return null; } }
        return null;
      })();
      const event = researchJson && Array.isArray(researchJson.results) && researchJson.results[0] ? researchJson.results[0] : null;
      const corrected = (() => {
        // The fact-check section of the request carries the peer's verdict in
        // prose: "... needs a correction. <corrected fact> (Source: ...)".
        const seg = userText.split("Fact-check result:")[1] || "";
        if (!/needs a correction/i.test(seg)) return null;
        const m = seg.match(/needs a correction\.\s*([\s\S]*?)\s*\(Source:/i);
        return m ? m[1].trim() : null;
      })();
      const title = event ? event.title : "Untitled Story";
      if (!called("website_set_title")) return call("website_set_title", { title });
      const scenes = [
        {
          heading: "The Event",
          narration: corrected || (event ? event.summary : "The event unfolds."),
          visual: event ? `Archival visual: ${event.title}` : "Archival visual",
        },
        {
          heading: "The People",
          narration: event ? `${event.people}. ${event.summary}` : "The people behind the event.",
          visual: "Portrait and archival photo montage",
        },
        {
          heading: "Why It Matters",
          narration: event ? event.significance : "Its impact is still felt today.",
          visual: "Present-day location, then the channel end card",
        },
      ];
      const sceneCount = counts.get("website_add_scene") || 0;
      if (sceneCount < scenes.length) return call("website_add_scene", scenes[sceneCount]);
      if (!called("website_get_storyboard")) return call("website_get_storyboard", {});
      const board = parseJsonLoose(lastToolResult(messages, "website_get_storyboard") || "");
      const n = board && Array.isArray(board.scenes) ? board.scenes.length : scenes.length;
      return { type: "text", text: `Storyboard built: "${title}" with ${n} scenes, using the independently verified facts.` };
    }

    // --- FactDesk front agent: one record lookup, then report the verdict ---
    if (name === "fact_desk") {
      const action = byKind("action")[0];
      if (action && !called(action.exposedName)) return call(action.exposedName, { claim: userText });
      const raw = lastToolResult(messages, action ? action.exposedName : "") || "";
      const rec = parseJsonLoose(raw);
      if (rec && rec.match) {
        if (rec.verdict === "corrected") {
          return { type: "text", text: `Verification result: the claim needs a correction. ${rec.corrected_fact} (Source: ${rec.source})` };
        }
        return { type: "text", text: `Verification result: confirmed. ${rec.corrected_fact || rec.claim} (Source: ${rec.source})` };
      }
      return { type: "text", text: "Verification result: no matching record in the FactDesk archive; the claim could not be verified." };
    }

    // --- generic fallback for any other agent ---
    const anyTool = tools[0];
    if (anyTool && !called(anyTool.exposedName)) {
      return call(anyTool.exposedName, { request: userText });
    }
    const last = [...messages].reverse().find((m) => m.role === "tool");
    return { type: "text", text: last ? String(last.content) : "Done." };
  }
}
