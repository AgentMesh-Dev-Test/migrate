// Read the request: a composition, and the platforms to assess a move to.
//
// The composition comes as an attached file (an Inspect job's composition
// piece handed on by the platform arrives this way: --file path::type), or as
// the JSON itself in the message. The destinations come on a `destinations:`
// (or `destination:` or `to:`) line, as the platforms' ids or names, one or
// several, separated by commas or "and".
//
// The composition is checked only as far as this agent needs it: an object
// with a list of parts, each with an id and a kind, and a list of
// relationships when it has any. Its full check against the standard's schema
// is Inspect's, which wrote it. Nothing is fetched here.
//
//   needs: node >= 22. Nothing here makes a call.
//   import { readRequest, destinationNames, MAX_DESTINATIONS } from "./request.mjs"
import { readFileSync } from "node:fs";

export const MAX_DESTINATIONS = 6;
/** The most bytes of composition this agent reads. */
export const MAX_BYTES = 8 * 1024 * 1024;

const trim = (s) => String(s ?? "").trim();
/** A text without a byte-order mark at its start. */
const withoutMark = (s) => (s.charCodeAt(0) === 0xfeff ? s.slice(1) : s);

/** The destination names on the message's `destinations:` line, or []. */
export function destinationNames(text) {
  const m = /^[ \t]*(?:destinations?|to|move to|platforms?)[ \t]*:[ \t]*(\S.*?)[ \t]*$/im.exec(String(text ?? ""));
  if (!m) return [];
  return [...new Set(m[1].split(/\s*(?:,|;|\band\b|\+)\s*/i).map((s) => s.replace(/^["'`]|["'`.]$/g, "").trim()).filter(Boolean))];
}

/** The first whole JSON object in a text that holds a "parts" list, or null. */
function embeddedComposition(text) {
  const s = String(text);
  for (let i = s.indexOf("{"); i >= 0 && i < s.length; i = s.indexOf("{", i + 1)) {
    let depth = 0, inStr = false, esc = false, j = i;
    for (; j < s.length; j++) {
      const c = s[j];
      if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true;
      else if (c === "{") depth++;
      else if (c === "}" && --depth === 0) break;
    }
    if (depth !== 0) return null;
    try {
      const v = JSON.parse(s.slice(i, j + 1));
      if (v && typeof v === "object" && Array.isArray(v.parts)) return { value: v, text: s.slice(i, j + 1) };
    } catch { /* a brace in prose: look on */ }
    i = j;
  }
  return null;
}

/** Why a value is not a composition this agent can read, or "". */
export function compositionProblem(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return "it is not a JSON object";
  if (!Array.isArray(v.parts)) return "it has no list of parts";
  const bad = v.parts.findIndex((p) => !p || typeof p !== "object" || typeof p.id !== "string" || typeof p.kind !== "string");
  if (bad >= 0) return `part ${bad + 1} has no id or no kind`;
  if (v.relationships !== undefined && !Array.isArray(v.relationships)) return "its relationships are not a list";
  return "";
}

/**
 * The request: { ok: true, composition, text, destinations } or
 * { ok: false, refusal } in words. `files` are the attached files, as
 * [{ path, media_type }]; `read` reads one (a test hands its own).
 */
export function readRequest(message, files = [], read = (p) => readFileSync(p, "utf8")) {
  const words = String(message ?? "");
  const destinations = destinationNames(words);
  let found = null;
  const tried = [];
  for (const f of files) {
    let raw;
    try { raw = read(f.path); } catch (e) { tried.push(`the attached file could not be read (${e.message})`); continue; }
    if (Buffer.byteLength(raw) > MAX_BYTES) return { ok: false, refusal: `Migrate reads a composition of at most ${MAX_BYTES / 1024 / 1024} MB, and the attached one is larger, so nothing was assessed.` };
    try {
      const v = JSON.parse(withoutMark(String(raw)));
      const why = compositionProblem(v);
      if (!why) { found = { value: v, text: raw }; break; }
      tried.push(`the attached file is not a composition: ${why}`);
    } catch { tried.push("the attached file is not JSON"); }
  }
  if (!found && words.trim()) {
    if (Buffer.byteLength(words) > MAX_BYTES) return { ok: false, refusal: `Migrate reads a composition of at most ${MAX_BYTES / 1024 / 1024} MB, and the message is larger, so nothing was assessed.` };
    const e = embeddedComposition(words);
    if (e) {
      const why = compositionProblem(e.value);
      if (why) tried.push(`the composition in the message cannot be read: ${why}`);
      else found = e;
    }
  }
  if (!found) {
    return { ok: false, refusal: `Migrate needs the agent's composition (the composition.json an Inspect report comes with: attached, or its JSON in the message, or its https address on a composition-url: line) and the platforms to assess a move to, on a destinations: line, and it has no composition it can read${tried.length ? ` (${tried.join("; ")})` : ""}, so nothing was assessed.` };
  }
  if (!destinations.length) return { ok: false, refusal: "Migrate needs the platforms to assess a move to, on a destinations: line (for example: destinations: claude-managed-agents, google-adk), and the message names none, so nothing was assessed.", composition: found.value };
  if (destinations.length > MAX_DESTINATIONS) return { ok: false, refusal: `Migrate assesses at most ${MAX_DESTINATIONS} destinations at a time, and the message names ${destinations.length}, so nothing was assessed.` };
  return { ok: true, composition: found.value, text: found.text, destinations, trimmed: trim(words) };
}
