import { test } from "node:test";
import assert from "node:assert/strict";
import { assessPart, chooseFor, conditionsOf, indexMap, matchPart, resolvePlatform } from "../scripts/lookup.mjs";
import { assess } from "../scripts/assess.mjs";
import { comp, part, smallMap } from "./helpers.mjs";

const idx = indexMap(smallMap());
const dst = resolvePlatform(idx, "dst");
const other = resolvePlatform(idx, "other");

test("a part's harness is found by id or by alias, and an unknown one is not found", () => {
  assert.equal(resolvePlatform(idx, "SRC").id, "src");
  assert.equal(resolvePlatform(idx, "srcfw").id, "src");
  assert.equal(resolvePlatform(idx, "nowhere"), null);
});

test("a native name is matched to a platform feature by its own name, its aliases and the vocabulary", () => {
  const src = resolvePlatform(idx, "src");
  assert.deepEqual(matchPart(idx, src, part("a", "helper", "SubAgent")).features.map((f) => f.feature), ["helpers"]);
  assert.deepEqual(matchPart(idx, src, part("b", "tool", "BaseStore, InMemorySaver, checkpointer")).features.map((f) => f.feature), ["memory"]);
  const none = matchPart(idx, src, part("c", "tool", "quantum flux"));
  assert.deepEqual(none.features, []);
  assert.deepEqual(none.unmatched, ["quantum flux"]);
});

test("a part that names two features is assessed for both and comes out as the worse", () => {
  const p = part("m", "tool", "memory, schedule");
  const e = assessPart(idx, p, dst, comp([p]));
  assert.deepEqual(e.results.map((r) => r.feature), ["memory", "schedules_background"]);
  assert.equal(e.status, "partial");
});

test("native is chosen over an add-on, the better grade first, and a condition decides between two rows", () => {
  const p = part("h", "helper", "SubAgent");
  const seq = chooseFor(idx, resolvePlatform(idx, "src"), "helpers", dst, comp([p]), p);
  assert.equal(seq.status, "close");
  assert.equal(seq.answer.variant, "sequential");
  assert.equal(seq.answer.conditions[0].result, "holds");
  // with a part that shows parallel work the close answer's condition does not hold, so it is set aside
  const par = part("t", "tool", "parallel runner");
  const c2 = comp([p, par]);
  const out = chooseFor(idx, resolvePlatform(idx, "src"), "helpers", dst, c2, p);
  assert.equal(out.status, "partial");
  assert.equal(out.answer.variant, "parallel");
  assert.equal(out.set_aside.length, 1);
  assert.match(out.set_aside[0].reason, /if no part runs in parallel/);
});

test("the condition 'if only per-person memory' is checked against what the composition shows", () => {
  const mem = part("mem", "tool", "memory");
  const person = part("pp", "tool", "per-person memory");
  const src = resolvePlatform(idx, "src");
  const alone = chooseFor(idx, src, "memory", dst, comp([mem]), mem);
  assert.equal(alone.status, "close");
  assert.equal(alone.answer.conditions[0].result, "holds");
  const withPerson = chooseFor(idx, src, "memory", dst, comp([mem, person]), mem);
  assert.equal(withPerson.status, "workaround");
  assert.equal(withPerson.answer.variant, "person");
  assert.equal(withPerson.answer.conditions[0].result, "holds");
  assert.equal(withPerson.set_aside[0].reason.includes("if only per-agent memory"), true);
});

test("a condition with no check is said as one the composition cannot answer, and does not set the answer aside", () => {
  const row = { conditions: ["Holds if the agent only relies on: background."] };
  assert.deepEqual(conditionsOf(row, comp([]), part("x", "tool", "x")), [{ text: "Holds if the agent only relies on: background.", result: "cannot be told", detail: "the composition does not show it" }]);
  const broken = { conditions: [{ text: "odd", when: { wat: 1 } }] };
  assert.equal(conditionsOf(broken, comp([]), part("x", "tool", "x"))[0].result, "cannot be told");
});

test("an unknown native answer is not known, never a gap, and the add-on options are listed beside it", () => {
  const p = part("ch", "tool", "channel");
  const r = chooseFor(idx, resolvePlatform(idx, "src"), "channels", dst, comp([p]), p);
  assert.equal(r.status, "not_known");
  assert.equal(r.answer.grade, "unknown");
  assert.deepEqual(r.addon_options.map((o) => o.addon), ["slack-bridge"]);
});

test("with no native or standard answer the add-ons are the answer, best grade first, all listed", () => {
  const p = part("s", "tool", "schedule");
  const r = chooseFor(idx, resolvePlatform(idx, "src"), "schedules_background", dst, comp([p]), p);
  assert.equal(r.status, "partial");
  assert.equal(r.answer.target.addon, "cron-a");
  assert.deepEqual(r.addon_options.map((o) => o.addon), ["cron-a", "cron-b"]);
});

test("a standard answer beats an add-on", () => {
  const p = part("mc", "tool", "mcp");
  const r = chooseFor(idx, resolvePlatform(idx, "src"), "mcp_client", dst, comp([p]), p);
  assert.equal(r.answer.answer_kind, "standard");
  assert.equal(r.answer.target.standard, "MCP");
  assert.equal(r.addon_options.length, 1);
});

test("a bound part with no answer on the destination is a gap only when the map says none does it", () => {
  const a2a = part("a", "tool", "a2a");
  assert.equal(assessPart(idx, a2a, dst, comp([a2a])).status, "gap");
  // the map has no row from src to other for a2a: not in the map, which is not a gap
  assert.equal(assessPart(idx, a2a, other, comp([a2a])).status, "not_in_map");
});

test("a part with no platform feature is reported as not in the map, and so is a platform the map does not have", () => {
  const odd = part("odd", "tool", "quantum flux");
  const e = assessPart(idx, odd, dst, comp([odd]));
  assert.equal(e.status, "not_in_map");
  assert.match(e.why, /no feature in the map/);
  const lost = part("lost", "tool", "memory", "mystery-harness");
  assert.equal(assessPart(idx, lost, dst, comp([lost])).status, "not_in_map");
});

test("a part already on the destination moves as it is", () => {
  const p = part("same", "helper", "SubAgent", "dst");
  assert.equal(assessPart(idx, p, dst, comp([p])).status, "as_is");
});

test("counts: portable parts move as they are, every bound part is counted once, none is dropped", () => {
  const parts = [
    { id: "i", kind: "instructions", portable: true },
    { id: "k", kind: "skill", portable: true },
    part("h", "helper", "SubAgent"),
    part("ch", "tool", "channel"),
    part("odd", "tool", "quantum flux"),
    part("a2a", "tool", "a2a"),
    { id: "m", kind: "model" },
  ];
  const a = assess({ composition: comp(parts), map: smallMap(), destinations: ["dst", "other"] });
  const d = a.destinations[0];
  assert.deepEqual(d.counts, { moves_as_is: 2, exact: 0, close: 1, partial: 0, workaround: 0, not_known: 1, not_in_map: 1, gap: 1 });
  assert.equal(d.parts.length, 4);
  assert.equal(Object.values(d.counts).reduce((x, y) => x + y, 0), 2 + 4);
  assert.equal(a.composition.needs.model, 1);
  assert.equal(a.destinations[1].counts.exact, 1);
  assert.equal(a.destinations[1].counts.not_in_map, 3);
});
