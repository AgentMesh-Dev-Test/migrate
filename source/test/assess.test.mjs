import { test } from "node:test";
import assert from "node:assert/strict";
import { assess, markdownOf, COUNT_KEYS } from "../scripts/assess.mjs";
import { checkSummary, promptFor, ruleSummary, summarize } from "../scripts/summary.mjs";
import { readRequest, destinationNames } from "../scripts/request.mjs";
import { run } from "../scripts/migrate-assess.mjs";
import { designComposition, seedMap, comp, part, smallMap } from "./helpers.mjs";

const design = () => assess({ composition: designComposition(), map: seedMap(), destinations: ["claude-managed-agents", "google-adk"], now: new Date("2026-12-05T20:00:00Z") });

test("the Design agent's composition, against Claude Managed Agents and Google ADK: every bound part is listed and counted once", () => {
  const a = design();
  assert.equal(a.composition.parts, 898);
  assert.equal(a.composition.bound, 40);
  assert.equal(a.composition.portable, 848);
  assert.deepEqual(a.composition.bound_to, ["deepagents", "langsmith"]);
  assert.deepEqual(a.destinations.map((d) => d.platform.id), ["claude-managed-agents", "google-adk"]);
  for (const d of a.destinations) {
    assert.equal(d.parts.length, 40, "no bound part is dropped");
    assert.equal(d.counts.moves_as_is, 848);
    assert.equal(Object.values(d.counts).reduce((x, y) => x + y, 0), 848 + 40);
    assert.deepEqual(Object.keys(d.counts), COUNT_KEYS);
    for (const e of d.parts) assert.ok(e.status && e.part.id, "each part carries its answer");
  }
});

test("the 30 code tools, 6 sub-agents and the memory part find their platform features and their answers", () => {
  const d = design().destinations[0];
  const by = (kind, native) => d.parts.filter((e) => e.part.kind === kind && e.part.native === native);
  const tools = by("tool", "code tool");
  assert.equal(tools.length, 30);
  assert.ok(tools.every((e) => e.results[0].feature === "custom_code_tools" && e.status === "close"));
  const helpers = by("helper", "SubAgent");
  assert.equal(helpers.length, 6);
  assert.ok(helpers.every((e) => e.results[0].feature === "helpers"));
  const memory = d.parts.find((e) => e.part.native?.includes("AsyncPostgresSaver"));
  assert.deepEqual(memory.results.map((r) => r.feature), ["memory"]);
  assert.ok(memory.results[0].answer.source.length > 0 && memory.results[0].answer.checked_on === "2026-12-05");
});

test("what the map does not know is reported, not dropped: the LangSmith service has no row to these destinations", () => {
  const d = design().destinations[0];
  const ls = d.parts.find((e) => e.part.bound === "langsmith");
  assert.equal(ls.status, "not_in_map");
  assert.ok(ls.why || ls.results[0].why);
  assert.ok(d.counts.not_in_map >= 1);
});

test("unknown grades are 'not known', never counted as gaps", () => {
  const a = design();
  const adk = a.destinations[1];
  const unknown = adk.parts.filter((e) => e.status === "not_known");
  assert.ok(unknown.length >= 1);
  assert.equal(adk.counts.not_known, unknown.length);
  assert.equal(adk.counts.gap, 0);
  const md = markdownOf(a);
  assert.match(md, /not known/);
  assert.doesNotMatch(md, /gap\.\s*\n- \*\*Schedules/);
});

test("the Markdown is short and says nothing was changed", () => {
  const md = markdownOf(design());
  assert.ok(md.length < 8000, `the Markdown is ${md.length} characters`);
  assert.match(md, /^# Assessment of moving design-agent/);
  assert.match(md, /Nothing was changed/);
  assert.match(md, /## To Claude Managed Agents/);
  assert.match(md, /## To Agent Development Kit/);
});

test("the summary is checked: a number that is not a count is refused, and the rule summary stands in", async () => {
  const a = design();
  const d = a.destinations[0];
  assert.equal(checkSummary(ruleSummary(d, a.composition), d, a.composition.parts), "");
  assert.match(checkSummary("Claude Managed Agents takes 77 parts.", d, a.composition.parts), /77/);
  assert.match(checkSummary("- one\n- two\nClaude", d), /list/);
  const prompt = promptFor(d, a.composition);
  assert.doesNotMatch(prompt, /design-agent|langchain|src\/design_agent/i, "nothing from the repository reaches the model");
  const bad = await summarize(a, { ask: async () => ({ text: "About 77 things move to Claude Managed Agents." }), canCall: true });
  assert.equal(bad.model_calls, 2);
  assert.match(a.destinations[0].summary_by, /^rule: the model's summary did not check/);
  const good = design();
  await summarize(good, { ask: async () => ({ text: "Most of the agent moves to Claude Managed Agents as it is, and the rest is close.", answered_by: "m1", tokens_in: 5, tokens_out: 7 }), canCall: true });
  assert.equal(good.destinations[0].summary_by, "model: m1");
  const off = design();
  await summarize(off, { ask: null, canCall: false });
  assert.match(off.destinations[0].summary_by, /^rule: no model/);
  const broke = design();
  await summarize(broke, { ask: async () => { throw new Error("the model service answered 503"); }, canCall: true });
  assert.match(broke.destinations[0].summary_by, /503/);
});

test("the request: a composition attached or in the message, and the destinations on one line", () => {
  assert.deepEqual(destinationNames("destinations: claude-managed-agents, google-adk and aws-agentcore"), ["claude-managed-agents", "google-adk", "aws-agentcore"]);
  const c = JSON.stringify(comp([part("a", "tool", "x")]));
  const inMessage = readRequest(`destinations: google-adk\ncomposition:\n${c}\n`);
  assert.equal(inMessage.ok, true);
  assert.equal(inMessage.composition.parts.length, 1);
  const attached = readRequest("destinations: google-adk", [{ path: "x.json", media_type: "application/json" }], () => c);
  assert.equal(attached.ok, true);
  assert.equal(readRequest("destinations: google-adk").ok, false);
  assert.match(readRequest(`composition: ${c}`).refusal, /destinations/);
  assert.match(readRequest("destinations: a", [{ path: "x" }], () => "not json").refusal, /not JSON|no composition/);
  assert.match(readRequest("destinations: a", [{ path: "x" }], () => '{"parts": [{"kind": "tool"}]}').refusal, /no id or no kind/);
  assert.equal(readRequest(`destinations: ${"a,b,c,d,e,f,g"}\n${c}`).ok, false);
});

const fakeFetch = (map) => async (url) => {
  assert.match(String(url), /\/equivalence\/(map|platforms)\.json/);
  return { ok: true, status: 200, json: async () => (String(url).includes("platforms") ? { platforms: map.platforms } : map) };
};

test("a whole run, from the message to the pieces, with the map read by one GET and no model", async () => {
  const text = `destinations: claude-managed-agents, google-adk\n${JSON.stringify(designComposition())}`;
  const out = await run({ text, env: { EQUIVALENCE_API: "https://catalog.example/" }, fetchImpl: fakeFetch(seedMap()), ask: null, now: () => new Date("2026-12-05T20:00:00Z") });
  assert.equal(out.code, 0);
  assert.equal(out.assessment.destinations.length, 2);
  assert.match(out.reply, /Nothing was changed/);
  assert.equal(out.assessment.map.address, "https://catalog.example/equivalence/map.json");
  assert.match(out.assessment.composition.sha256, /^[0-9a-f]{64}$/);
});

test("a destination the map does not know is named; with none known nothing is assessed", async () => {
  const m = { ...smallMap(), to: ["dst"], unknown: ["moon-agents"] };
  const some = await run({ text: `destinations: dst, moon-agents\n${JSON.stringify(comp([part("h", "helper", "SubAgent")]))}`, env: { EQUIVALENCE_API: "https://c" }, fetchImpl: fakeFetch(m) });
  assert.equal(some.assessment.destinations.length, 1);
  assert.deepEqual(some.assessment.map.destinations_not_in_map, ["moon-agents"]);
  assert.match(some.reply, /moon-agents/);
  const none = await run({ text: `destinations: moon-agents\n${JSON.stringify(comp([]))}`, env: { EQUIVALENCE_API: "https://c" }, fetchImpl: fakeFetch({ ...smallMap(), to: [], unknown: ["moon-agents"] }) });
  assert.equal(none.assessment, undefined);
  assert.match(none.reply, /does not know moon-agents.*platforms in the equivalence map are: src, dst, other/);
});

test("the map unreachable, or no address set, is said and nothing is assessed", async () => {
  const text = `destinations: dst\n${JSON.stringify(comp([]))}`;
  const unset = await run({ text, env: {}, fetchImpl: fakeFetch(smallMap()) });
  assert.equal(unset.code, 1);
  assert.match(unset.reply, /EQUIVALENCE_API is not set/);
  const down = await run({ text, env: { EQUIVALENCE_API: "https://c" }, fetchImpl: async () => ({ ok: false, status: 503 }) });
  assert.equal(down.code, 1);
  assert.match(down.reply, /answered 503/);
});

test("nothing is changed: the assessment names no write, and the run makes only GET calls", async () => {
  const calls = [];
  const f = async (url, init) => { calls.push(init?.method); return fakeFetch(seedMap())(url); };
  await run({ text: `destinations: google-adk\n${JSON.stringify(designComposition())}`, env: { EQUIVALENCE_API: "https://c" }, fetchImpl: f });
  assert.deepEqual([...new Set(calls)], ["GET"]);
});
