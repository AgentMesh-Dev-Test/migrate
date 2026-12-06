// The lookup: for one bound part of a composition and one destination,
// what the equivalence map says it becomes. Deterministic code, no model.
//
//   1. matchPart:  the part's harness and native name -> platform features
//   2. rowsFor:    the equivalences from that feature to the destination
//   3. conditionsOf: each equivalence's conditions against the composition
//   4. choose:     the best answer in the order native, standard, add-on, none
//
// The map is the answer of the catalog's GET /equivalence/map.json
// (AgentMesh's own reference data, never part of a standard); this file reads
// nothing else and makes no call.
//
// "unknown" is a value of the map, not a gap: a support or a grade of unknown
// means the docs the map was made from did not settle it, and it is reported
// as "not known". A part whose platform feature is not in the map is "not in
// the map". Neither is ever dropped, and neither is counted as a gap.
//
//   needs: node >= 22
//   import { indexMap, resolvePlatform, matchPart, assessPart, STATUSES } from "./lookup.mjs"

/** How a part comes out, from best to worst. */
export const STATUSES = ["exact", "close", "partial", "workaround", "not_known", "not_in_map", "gap"];

const GRADE_RANK = { exact: 1, close: 2, partial: 3, workaround: 4 };
const KIND_ORDER = ["native", "standard", "addon", "none"];
const lower = (s) => String(s ?? "").trim().toLowerCase();

/**
 * What a token of a composition's native name stands for, by rule: the
 * features of the map (by their ids) the words name. The first rule that
 * matches wins, so the order is the precedence. A token that no rule names is
 * still tried against the platform's own native names (matchPart).
 */
export const VOCABULARY = [
  ["tracing_evaluation", /langsmith|\btrac(?:e|es|ing)\b|evaluat|observab|telemetry/],
  ["helpers", /sub-?\s?agent|\bhelpers?\b|task tool/],
  ["mcp_client", /\bmcp\b/],
  ["agent_skills", /\bskills?\b/],
  ["schedules_background", /schedul|\bcron\b|background (?:job|task|run)/],
  ["channels", /\bchannels?\b/],
  ["sandbox_code_execution", /sandbox|interpreter|\bexecute\b/],
  ["a2a", /\ba2a\b|agent2agent/],
  ["memory", /memor|\bstores?\b|basestore|saver|checkpoint|backend/],
  ["custom_code_tools", /(?:code|function|custom|python|js|typescript) tool|structuredtool|^tool$|@tool/],
  ["instructions", /instruction|system prompt|agents\.md/],
  ["model_choice", /\bmodel\b/],
];

/** The map's lists, indexed for the lookups below. */
export function indexMap(map) {
  const platforms = new Map();
  for (const p of map?.platforms ?? []) platforms.set(p.id, p);
  const features = new Map();
  for (const f of map?.platform_features ?? []) {
    features.set(`${f.platform_id}/${f.feature_id}`, f);
  }
  const rows = new Map();
  for (const e of map?.equivalences ?? []) {
    const k = `${e.from_platform}/${e.from_feature}>${e.to_platform}`;
    if (!rows.has(k)) rows.set(k, []);
    rows.get(k).push(e);
  }
  return { platforms, features, rows, unknown: map?.unknown ?? [], map };
}

/** The map's platform a composition's `bound` names, by id or by alias; null when none. */
export function resolvePlatform(index, name) {
  const n = lower(name);
  if (!n) return null;
  for (const p of index.platforms.values()) if (lower(p.id) === n) return p;
  for (const p of index.platforms.values()) if ((p.aliases ?? []).some((a) => lower(a) === n)) return p;
  return null;
}

/** The names a part carries: its native name split at commas and semicolons. */
export function tokensOf(part) {
  return String(part?.native ?? "").split(/[,;]/).map((t) => t.trim()).filter(Boolean);
}

/**
 * The features of the part's platform that its native name stands for.
 * Returns { features: [{feature, via}], unmatched: [token] }. `via` says how
 * it matched, in words, for the assessment's reader.
 */
export function matchPart(index, platform, part) {
  const have = [...index.features.values()].filter((f) => f.platform_id === platform.id);
  const found = new Map();
  const unmatched = [];
  const tokens = tokensOf(part);
  for (const token of tokens.length ? tokens : [""]) {
    const t = lower(token);
    let hit = null;
    // The platform's own name for it, or its id, or the feature's name.
    for (const f of have) {
      const names = [f.native_name, f.feature_id, f.feature_name, ...(f.aliases ?? [])].filter(Boolean).map(lower);
      if (t && names.some((n) => n === t)) { hit = { feature: f.feature_id, via: `the platform's own name "${f.native_name ?? f.feature_name}"` }; break; }
    }
    if (!hit && t) {
      for (const [feature, rx] of VOCABULARY) {
        if (rx.test(t) && have.some((f) => f.feature_id === feature)) { hit = { feature, via: `"${token}" names ${feature.replace(/_/g, " ")}` }; break; }
      }
    }
    if (!hit && t) {
      for (const f of have) {
        const n = lower(f.native_name);
        if (n && n.length >= 4 && (n.includes(t) || t.includes(n))) { hit = { feature: f.feature_id, via: `"${token}" is within the platform's name "${f.native_name}"` }; break; }
      }
    }
    if (hit) { if (!found.has(hit.feature)) found.set(hit.feature, hit); }
    else if (token) unmatched.push(token);
  }
  return { features: [...found.values()], unmatched };
}

// ── conditions ──
//
// A condition is { text, when? }. `when` is a check over the composition:
//   { parts: { kind?, bound?, native_has?, id_has?, path_has? }, min?, max? }  how many parts match (min 1 unless said)
//   { self: { same filters } }                                                 the part being assessed
//   { all: [..] }  { any: [..] }  { not: .. }
// A condition without a `when` cannot be told from a composition: it is said
// in the assessment and never taken as holding.

function matches(p, f) {
  if (!p || typeof p !== "object") return false;
  if (f.kind !== undefined && lower(p.kind) !== lower(f.kind)) return false;
  if (f.bound !== undefined && lower(p.bound) !== lower(f.bound)) return false;
  if (f.native_has !== undefined && !lower(p.native).includes(lower(f.native_has))) return false;
  if (f.id_has !== undefined && !lower(p.id).includes(lower(f.id_has))) return false;
  if (f.path_has !== undefined && !lower(p.path).includes(lower(f.path_has))) return false;
  return true;
}

function evaluate(when, composition, part) {
  if (!when || typeof when !== "object") throw new Error("a condition's `when` is an object");
  if (Array.isArray(when.all)) return when.all.every((w) => evaluate(w, composition, part));
  if (Array.isArray(when.any)) return when.any.some((w) => evaluate(w, composition, part));
  if (when.not !== undefined) return !evaluate(when.not, composition, part);
  if (when.self !== undefined) return matches(part, when.self);
  if (when.parts !== undefined) {
    const n = (composition?.parts ?? []).filter((p) => matches(p, when.parts)).length;
    const min = Number.isInteger(when.min) ? when.min : 1;
    return n >= min && (!Number.isInteger(when.max) || n <= when.max);
  }
  throw new Error("a condition's `when` says all, any, not, self or parts");
}

/** Each condition of an equivalence against the composition:
 *  [{ text, result: "holds" | "does not hold" | "cannot be told", detail? }]. */
export function conditionsOf(row, composition, part) {
  const list = Array.isArray(row?.conditions) ? row.conditions : [];
  return list.map((c) => {
    const text = typeof c === "string" ? c : String(c?.text ?? "");
    if (!c || typeof c !== "object" || c.when === undefined) return { text, result: "cannot be told", detail: "the composition does not show it" };
    try {
      return evaluate(c.when, composition, part) ? { text, result: "holds" } : { text, result: "does not hold" };
    } catch (e) {
      return { text, result: "cannot be told", detail: `its check could not be read: ${e.message}` };
    }
  });
}

const SOURCE_FIELDS = (row) => ({ source: row.source ?? null, checked_on: row.checked_on ?? null, confidence: row.confidence ?? null });

/** What an equivalence points at, in words and fields. */
function targetOf(row, index) {
  if (row.answer_kind === "native") {
    const f = index.features.get(`${row.to_platform}/${row.to_feature}`);
    return { kind: "native", feature: row.to_feature, native_name: row.to_native_name ?? f?.native_name ?? null, support: row.to_support ?? f?.support ?? null };
  }
  if (row.answer_kind === "standard") return { kind: "standard", standard: row.standard };
  if (row.answer_kind === "addon") return { kind: "addon", addon: row.addon_id, name: row.addon_name ?? null };
  return { kind: "none" };
}

const answerOf = (row, index, checked) => ({
  answer_kind: row.answer_kind,
  grade: row.grade,
  target: targetOf(row, index),
  same: row.same ?? null,
  differs: row.differs ?? null,
  not_confirmed: row.not_confirmed ?? null,
  takes: row.takes ?? null,
  dims_compared: row.dims_compared ?? null,
  dims_total: row.dims_total ?? null,
  conditions: checked,
  split_merge: row.split_merge ?? null,
  ...(row.variant ? { variant: row.variant } : {}),
  ...(row.fallbacks ? { fallbacks: row.fallbacks } : {}),
  ...SOURCE_FIELDS(row),
  ...(row.confidence_note ? { confidence_note: row.confidence_note } : {}),
});

const addonOption = (row, checked) => ({
  addon: row.addon_id,
  name: row.addon_name ?? row.addon_id,
  vendor: row.addon_vendor ?? null,
  category: row.addon_category ?? null,
  attaches: row.addon_attaches ?? null,
  hosting: row.addon_hosting ?? null,
  license: row.addon_license ?? null,
  cost_model: row.addon_cost_model ?? null,
  docs_url: row.addon_docs_url ?? null,
  grade: row.grade,
  takes: row.takes ?? null,
  differs: row.differs ?? null,
  conditions: checked,
  ...SOURCE_FIELDS(row),
});

const byGrade = (a, b) => (GRADE_RANK[a.grade] ?? 9) - (GRADE_RANK[b.grade] ?? 9);

/**
 * One feature of one part, to one destination. Returns
 * { status, answer?, addon_options, set_aside, why }.
 *
 *   status is a grade (exact, close, partial, workaround) when the map gives a
 *   usable answer; "not_known" when the best it has is unknown; "gap" when the
 *   map says nothing does it; "not_in_map" when it has no row at all.
 */
export function chooseFor(index, fromPlatform, feature, toPlatform, composition, part) {
  const rows = index.rows.get(`${fromPlatform.id}/${feature}>${toPlatform.id}`) ?? [];
  if (!rows.length) return { status: "not_in_map", why: `the map has no answer for ${feature.replace(/_/g, " ")} from ${fromPlatform.name} to ${toPlatform.name}`, addon_options: [], set_aside: [] };
  const set_aside = [];
  const live = [];
  for (const row of rows) {
    const checked = conditionsOf(row, composition, part);
    const failed = checked.filter((c) => c.result === "does not hold");
    if (failed.length) set_aside.push({ answer_kind: row.answer_kind, grade: row.grade, ...(row.variant ? { variant: row.variant } : {}), reason: `its condition does not hold here: ${failed.map((c) => c.text).join("; ")}` });
    else live.push({ row, checked });
  }
  const inKind = (k) => live.filter((l) => l.row.answer_kind === k);
  const usable = (l) => l.row.grade in GRADE_RANK;
  const addonRows = inKind("addon").filter(usable).sort((a, b) => byGrade(a.row, b.row));
  const addon_options = addonRows.map((l) => addonOption(l.row, l.checked));
  // Native, then standard: the first kind with a graded answer wins.
  for (const k of ["native", "standard"]) {
    const best = inKind(k).filter(usable).sort((a, b) => byGrade(a.row, b.row))[0];
    if (best) return { status: best.row.grade, answer: answerOf(best.row, index, best.checked), addon_options, set_aside };
  }
  // A native or standard answer the map has but cannot grade: not known, never a gap.
  const unknown = [...inKind("native"), ...inKind("standard")].find((l) => l.row.grade === "unknown");
  if (unknown) return { status: "not_known", answer: answerOf(unknown.row, index, unknown.checked), addon_options, set_aside, why: "the docs the map was made from do not settle it" };
  if (addonRows.length) {
    const best = addonRows[0];
    return { status: best.row.grade, answer: answerOf(best.row, index, best.checked), addon_options, set_aside };
  }
  const unknownAddon = inKind("addon").find((l) => l.row.grade === "unknown");
  if (unknownAddon) return { status: "not_known", answer: answerOf(unknownAddon.row, index, unknownAddon.checked), addon_options, set_aside, why: "the docs the map was made from do not settle it" };
  const none = live.find((l) => l.row.answer_kind === "none" || l.row.grade === "none");
  if (none) return { status: "gap", answer: answerOf(none.row, index, none.checked), addon_options, set_aside, why: "the map says nothing on the destination does it" };
  return { status: "gap", addon_options, set_aside, why: set_aside.length ? "every answer the map has depends on a condition this agent does not meet" : "the map has no usable answer" };
}

const worst = (statuses) => statuses.reduce((w, s) => (STATUSES.indexOf(s) > STATUSES.indexOf(w) ? s : w), "exact");

/**
 * A bound part, assessed for one destination. Returns the entry the
 * assessment lists: { part, platform, status, results: [...], unmatched }.
 * A part already on the destination moves as it is (status "as_is").
 */
export function assessPart(index, part, destination, composition) {
  const entry = { part: { id: part.id, kind: part.kind, ...(part.native ? { native: part.native } : {}), bound: part.bound, ...(part.path ? { path: part.path } : {}) } };
  const from = resolvePlatform(index, part.bound);
  if (!from) return { ...entry, status: "not_in_map", why: `${part.bound} is not a platform of the map`, results: [], unmatched: tokensOf(part) };
  entry.platform = { id: from.id, name: from.name };
  if (from.id === destination.id) return { ...entry, status: "as_is", why: `it is already on ${destination.name}`, results: [], unmatched: [] };
  const { features, unmatched } = matchPart(index, from, part);
  if (!features.length) return { ...entry, status: "not_in_map", why: `${from.name} has no feature in the map that "${part.native ?? part.kind}" names`, results: [], unmatched };
  const results = features.map(({ feature, via }) => {
    const f = [...index.features.values()].find((x) => x.platform_id === from.id && x.feature_id === feature);
    const r = chooseFor(index, from, feature, destination, composition, part);
    return { feature, feature_name: f?.feature_name ?? feature, matched: via, from_native_name: f?.native_name ?? null, from_support: f?.support ?? null, ...r };
  });
  return { ...entry, status: worst(results.map((r) => r.status)), results, unmatched };
}
