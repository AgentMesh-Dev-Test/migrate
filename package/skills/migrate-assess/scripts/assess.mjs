// The assessment: a composition, the equivalence map, and the destinations,
// to assessment.json and its short Markdown. All by rule (lookup.mjs); the
// model writes only the short summary of each destination (summary.mjs),
// which is added afterwards and never changes a count.
//
// Portable parts are counted as moving as they are. Each bound part is
// assessed for each destination and counted once, under how it came out:
//
//   moves_as_is   portable parts, and bound parts already on the destination
//   exact, close, partial, workaround   the grade of the answer chosen
//   not_known     the map's best answer is "unknown": the docs it was made
//                 from do not settle it; this is not a gap
//   not_in_map    the part, or the destination, has no row in the map; this
//                 is not a gap either, and the part is listed
//   gap           the map says nothing on the destination does it
//
// A part that names several features counts once, under the worst of them.
//
//   needs: node >= 22
//   import { assess, markdownOf, FORMAT } from "./assess.mjs"

import { assessPart, indexMap, STATUSES } from "./lookup.mjs";

export const FORMAT = "migration-assessment-v1";
export const COUNT_KEYS = ["moves_as_is", "exact", "close", "partial", "workaround", "not_known", "not_in_map", "gap"];

/** The parts of a composition that name a harness. */
export const isBound = (p) => typeof p?.bound === "string" && p.bound.trim() !== "";
const NEEDS = ["model", "compute", "key", "material"];

/** The harness ids a composition's bound parts name, in order of first use. */
export function boundPlatforms(composition) {
  const out = [];
  for (const p of composition?.parts ?? []) if (isBound(p) && !out.includes(p.bound)) out.push(p.bound);
  return out;
}

/**
 * The assessment, without the summaries. `map` is the catalog's map.json;
 * `destinations` are the platform ids it resolved, in the order asked.
 */
export function assess({ composition, map, destinations, compositionSha256, now = new Date(), mapAddress = null }) {
  const index = indexMap(map);
  const parts = Array.isArray(composition?.parts) ? composition.parts : [];
  const bound = parts.filter(isBound);
  const portable = parts.filter((p) => p?.portable === true);
  const needs = Object.fromEntries(NEEDS.map((k) => [k, parts.filter((p) => p?.kind === k).length]));
  const out = destinations.map((id) => {
    const platform = index.platforms.get(id);
    const entries = bound.map((p) => assessPart(index, p, platform, composition));
    const counts = Object.fromEntries(COUNT_KEYS.map((k) => [k, 0]));
    counts.moves_as_is = portable.length;
    for (const e of entries) {
      if (e.status === "as_is") counts.moves_as_is += 1;
      else counts[e.status] += 1;
    }
    return {
      platform: { id: platform.id, name: platform.name, aliases: platform.aliases ?? [], provider: platform.provider, kind: platform.kind, docs_url: platform.docs_url ?? null, checked_on: platform.checked_on ?? null },
      counts,
      parts: entries,
    };
  });
  const checked = [...index.platforms.values()].map((p) => p.checked_on).filter(Boolean).sort();
  return {
    format: FORMAT,
    assessed_at: now.toISOString(),
    composition: {
      name: composition?.agent?.name ?? null,
      version: composition?.agent?.version ?? null,
      source: composition?.agent?.source ?? null,
      sha256: compositionSha256 ?? null,
      parts: parts.length,
      portable: portable.length,
      bound: bound.length,
      needs,
      bound_to: boundPlatforms(composition),
    },
    map: {
      about: "AgentMesh's equivalence map (the catalog's /equivalence/map.json): its own reference data, not part of any standard. Every answer carries its source, the date it was checked and how sure it is (docs read, tested, or inferred).",
      address: mapAddress,
      unknown_names: index.unknown,
      newest_check: checked.length ? checked[checked.length - 1] : null,
    },
    counts_mean: {
      moves_as_is: "portable parts, and bound parts already on that platform",
      exact: "the map's answer is exact", close: "the map's answer is close", partial: "partial", workaround: "a workaround, often with an add-on",
      not_known: "the docs the map was made from do not settle it; not a gap",
      not_in_map: "the part, or this destination, has no row in the map; not a gap",
      gap: "the map says nothing on the destination does it",
    },
    destinations: out,
  };
}

const plain = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const cut = (s, n) => { const t = plain(s); return t.length > n ? `${t.slice(0, n - 1)}…` : t; }; // cut-ok: Markdown overview only; assessment.json carries the whole text

/** The short Markdown: each destination's counts and summary, the parts that need a person's attention, and where the add-ons are. */
export function markdownOf(a) {
  const L = [];
  const c = a.composition;
  L.push(`# Assessment of moving ${c.name ?? "the agent"}`, "");
  L.push(`${c.parts} parts: ${c.portable} portable, ${c.bound} bound to ${c.bound_to.join(", ") || "no harness"}. By AgentMesh's equivalence map, checked as of ${a.map.newest_check ?? "an unknown date"}. Nothing was changed.`, "");
  for (const d of a.destinations) {
    const k = d.counts;
    L.push(`## To ${d.platform.name}`, "");
    if (d.summary) L.push(plain(d.summary), "");
    L.push(`| Moves as it is | Exact | Close | Partial | Workaround | Not known | Not in the map | Gap |`, `|---|---|---|---|---|---|---|---|`,
      `| ${k.moves_as_is} | ${k.exact} | ${k.close} | ${k.partial} | ${k.workaround} | ${k.not_known} | ${k.not_in_map} | ${k.gap} |`, "");
    // One line for each kind of bound part and how it came out, not one for each part.
    const groups = new Map();
    for (const e of d.parts) {
      if (e.status === "as_is") continue;
      const name = e.results.length ? e.results.map((r) => r.feature_name).join(" and ") : `${e.part.native ?? e.part.kind} (${e.part.bound})`;
      const key = `${e.status}|${name}`;
      if (!groups.has(key)) groups.set(key, { status: e.status, name, ids: [], e });
      groups.get(key).ids.push(e.part.id);
    }
    const order = [...groups.values()].sort((x, y) => STATUSES.indexOf(y.status) - STATUSES.indexOf(x.status) || y.ids.length - x.ids.length);
    for (const g of order) {
      const r = g.e.results[0];
      const label = { exact: "exact", close: "close", partial: "partial", workaround: "workaround", not_known: "not known", not_in_map: "not in the map", gap: "gap" }[g.status];
      let line = `- **${g.name}** (${g.ids.length} part${g.ids.length === 1 ? "" : "s"}): ${label}.`;
      if (r?.answer?.differs) line += ` Differs: ${cut(r.answer.differs, 240)}`;
      if (r?.answer?.takes) line += ` Takes: ${cut(r.answer.takes, 240)}`;
      if (g.status === "not_in_map") line += ` ${cut(g.e.why ?? "", 200)}`;
      if (r?.addon_options?.length) line += ` Add-ons: ${r.addon_options.map((o) => o.name).join(", ")}.`;
      L.push(line);
    }
    L.push("");
  }
  L.push("Each answer's source, check date, confidence and the conditions it was checked against are in assessment.json.", "");
  return L.join("\n");
}
