// actions.mjs — StoryForge Studio site actions.
//
// These are the site-owned capabilities registered with the runtime and
// offered to the model as website_* tools (Spec section 2.1 / 3.1). The same
// module backs the browser page (which renders the storyboard board) and
// the headless Node tests: handlers operate on a plain state object and an
// optional onChange callback renders/observes mutations.

const STOPWORDS = new Set(["the", "a", "an", "of", "on", "in", "at", "to", "and", "or", "first", "about", "create", "make", "storyboard", "story", "video"]);

export function tokenize(text) {
  return String(text || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 2 && !STOPWORDS.has(t));
}

export function searchArchive(archive, query) {
  const tokens = tokenize(query);
  const scored = (archive.events || []).map((ev) => {
    const hay = `${ev.title} ${ev.summary} ${ev.people} ${ev.date}`.toLowerCase();
    let score = 0;
    for (const t of tokens) if (hay.includes(t)) score += 1;
    return { ev, score };
  }).filter((s) => s.score > 0);
  scored.sort((a, b) => b.score - a.score);
  return { query, results: scored.slice(0, 3).map((s) => s.ev) };
}

export function createStudioActions(archive, onChange = null) {
  const state = { title: "", scenes: [] };
  const emit = () => { if (onChange) onChange(state); };
  const handlers = {
    search_archive: async (args) => searchArchive(archive, args.query || args.request || ""),
    set_title: async (args) => {
      state.title = String(args.title || "");
      emit();
      return { status: "succeeded", title: state.title };
    },
    add_scene: async (args) => {
      state.scenes.push({
        heading: String(args.heading || ""),
        narration: String(args.narration || ""),
        visual: String(args.visual || ""),
      });
      emit();
      return { status: "succeeded", scene_number: state.scenes.length };
    },
    get_storyboard: async () => ({ title: state.title, scenes: state.scenes }),
  };
  return { state, handlers };
}
