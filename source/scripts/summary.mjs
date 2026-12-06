// The short plain summary of each destination: the only thing the model writes.
//
// The model is given the counts and, for each kind of part, the map's own
// words (the feature's name, the grade, what differs and what closing the gap
// takes), and nothing from the composition: no part name, path, id or agent
// name, which come from somebody else's repository. So no text from outside
// reaches the model, and what it writes cannot change a count or an answer.
//
// What it writes is checked before it is kept: plain sentences, no list or
// code, not long, and every number in it is one of the counts it was given.
// A summary that does not check, or a model that cannot be reached, gives the
// rule-written summary below, and the assessment says which of the two it is
// (summary_by).
//
//   needs: node >= 22; the model's four settings (model-caller.mjs)
//   import { summarize, ruleSummary, checkSummary, promptFor } from "./summary.mjs"

import { STATUSES } from "./lookup.mjs";

export const MAX_SUMMARY_CHARS = 900;
const LABEL = { exact: "exact", close: "close", partial: "partial", workaround: "a workaround", not_known: "not known", not_in_map: "not in the map", gap: "a gap" };
const plain = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

/** What each kind of bound part came out as, by the map's words: [{ name, status, parts, differs, takes }]. */
export function groupsOf(destination) {
  const groups = new Map();
  for (const e of destination.parts) {
    if (e.status === "as_is") continue;
    const r = e.results[0];
    const name = e.results.length ? e.results.map((x) => x.feature_name).join(" and ") : "parts the map does not know";
    const key = `${e.status}|${name}`;
    if (!groups.has(key)) groups.set(key, { name, status: e.status, parts: 0, differs: plain(r?.answer?.differs), takes: plain(r?.answer?.takes), addons: (r?.addon_options ?? []).map((o) => o.name) });
    groups.get(key).parts += 1;
  }
  return [...groups.values()].sort((a, b) => STATUSES.indexOf(b.status) - STATUSES.indexOf(a.status) || b.parts - a.parts);
}

/** The numbers a summary may say: the counts, each group's size, the parts in all, and any sum of the counts (a model may add them up). */
export function allowedNumbers(destination, total = null) {
  const counts = Object.values(destination.counts).filter((n) => Number.isInteger(n) && n > 0);
  const n = new Set(Object.values(destination.counts).map(String));
  for (const g of groupsOf(destination)) n.add(String(g.parts));
  n.add(String(destination.parts.length));
  if (total !== null) n.add(String(total));
  // Every sum of some of the counts: at most 2^8 of them.
  let sums = [0];
  for (const c of counts) sums = [...sums, ...sums.map((x) => x + c)];
  for (const x of sums) if (x > 0) n.add(String(x));
  return n;
}

/**
 * The names a summary may call a destination by: its id, the aliases the map
 * gives it, its full name, the name without a parenthesis ("Agent Development
 * Kit"), what is inside the parenthesis ("ADK"), and the name without its
 * first word when two or more words are left ("Managed Agents"). All from the
 * map's own platform entry.
 */
export function namesOf(platform) {
  const out = new Set();
  const add = (x) => { const t = plain(x).toLowerCase(); if (t.length >= 3) out.add(t); };
  add(platform.id);
  for (const a of platform.aliases ?? []) add(a);
  const name = plain(platform.name);
  add(name);
  const paren = /\(([^)]+)\)/.exec(name);
  const bare = plain(name.replace(/\([^)]*\)/g, ""));
  add(bare);
  if (paren) add(paren[1]);
  const words = bare.split(" ");
  if (words.length >= 3) add(words.slice(1).join(" "));
  return [...out];
}

const escapeRx = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Whether a text names the destination by any of its names. */
export const namesDestination = (text, platform) => namesOf(platform).some((n) => new RegExp(`(?:^|[^a-z0-9])${escapeRx(n)}(?:$|[^a-z0-9])`, "i").test(text));

export function promptFor(destination, composition) {
  const k = destination.counts;
  const lines = groupsOf(destination).slice(0, 14).map((g) => `- ${g.name}: ${g.parts} part${g.parts === 1 ? "" : "s"}, ${LABEL[g.status]}.${g.differs ? ` What differs: ${g.differs}` : ""}${g.takes ? ` What it takes: ${g.takes}` : ""}${g.addons.length ? ` Add-ons that could do it: ${g.addons.slice(0, 4).join(", ")}.` : ""}`);
  return [
    `You are writing two to four plain sentences for a person deciding whether to move an agent to ${destination.platform.name}. The counts below come from AgentMesh's equivalence map, which was read by rule; you do not change or judge them.`,
    "",
    `Parts that move as they are: ${k.moves_as_is}. Bound parts: exact ${k.exact}, close ${k.close}, partial ${k.partial}, workaround ${k.workaround}, not known ${k.not_known} (the docs the map was made from do not settle it, which is not a gap), not in the map ${k.not_in_map}, gap ${k.gap}. The agent has ${composition.parts} parts in all.`,
    "",
    "What the bound parts came out as:",
    ...(lines.length ? lines : ["- none"]),
    "",
    "Write for a manager, in plain words. Say what moves as it is, what needs work and why, and what is not known. Use only the numbers given above. Say 'not known' for what is not known and never call it a gap. No lists, no headings, no code, no advice on whether to move.",
  ].join("\n");
}

/** Why a summary does not check, or "". */
export function checkSummary(text, destination, total = null) {
  const t = plain(text);
  if (!t) return "it is empty";
  if (t.length > MAX_SUMMARY_CHARS) return `it is longer than ${MAX_SUMMARY_CHARS} characters`;
  if (/^\s*(?:[-*#>]|\d+\.)\s/m.test(String(text)) || /```/.test(String(text))) return "it has a list, a heading or code";
  const allowed = allowedNumbers(destination, total);
  for (const m of t.matchAll(/\d[\d,]*/g)) if (!allowed.has(m[0].replace(/,/g, ""))) return `it says ${m[0]}, which is not a count it was given`;
  if (!namesDestination(t, destination.platform)) return "it does not name the destination";
  return "";
}

/** The summary written by rule, from the counts alone. */
export function ruleSummary(destination, composition) {
  const k = destination.counts;
  const bits = [];
  if (k.exact) bits.push(`${k.exact} exact`);
  if (k.close) bits.push(`${k.close} close`);
  if (k.partial) bits.push(`${k.partial} partial`);
  if (k.workaround) bits.push(`${k.workaround} needing a workaround`);
  let s = `Of the agent's ${composition.parts} parts, ${k.moves_as_is} move to ${destination.platform.name} as they are.`;
  s += bits.length ? ` Of the bound parts, ${bits.join(", ")}.` : " None of the bound parts has a graded answer.";
  if (k.not_known) s += ` For ${k.not_known} the docs the map was made from do not settle it, so it is not known.`;
  if (k.not_in_map) s += ` ${k.not_in_map} are not in the map.`;
  if (k.gap) s += ` ${k.gap} have nothing on ${destination.platform.name} that does them.`;
  return s;
}

/**
 * Add `summary` and `summary_by` to each destination: "model" with the model's
 * name, or "rule" with why. `ask` is the model caller's ask. Returns the usage.
 */
export async function summarize(assessment, { ask, canCall = true }) {
  const usage = { model_calls: 0, tokens_in: 0, tokens_out: 0, model: null };
  for (const d of assessment.destinations) {
    const fallback = (why) => { d.summary = ruleSummary(d, assessment.composition); d.summary_by = `rule: ${why}`; };
    if (!canCall || !ask) { fallback("no model is set up for this job"); continue; }
    try {
      const out = await ask(promptFor(d, assessment.composition), { maxOutputTokens: 600 });
      usage.model_calls += 1;
      usage.tokens_in += out.tokens_in ?? 0;
      usage.tokens_out += out.tokens_out ?? 0;
      usage.model = out.answered_by ?? out.model ?? usage.model;
      const why = checkSummary(out.text, d, assessment.composition.parts);
      if (why) {
        fallback(`the model's summary did not check (${why})`);
        // What the model wrote stays beside the reason, whole; the summary stays the rule-written one.
        d.summary_rejected = { text: String(out.text ?? ""), reason: why, model: out.answered_by ?? out.model ?? null };
      }
      else { d.summary = plain(out.text); d.summary_by = `model: ${out.answered_by ?? out.model}`; }
    } catch (e) {
      fallback(`the model could not be used (${String(e?.message ?? e).slice(0, 200)})`); // cut-ok: a reason in words, stated as one
    }
  }
  return usage;
}
