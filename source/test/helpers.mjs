// Shared by the tests: a small hand-made equivalence map in the shape of the
// catalog's /equivalence/map.json, and the composition of the Design agent.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const HERE = dirname(fileURLToPath(import.meta.url));
export const designComposition = () => JSON.parse(readFileSync(join(HERE, "fixtures", "design-agent.composition.json"), "utf8"));
export const seedMap = () => JSON.parse(readFileSync(join(HERE, "fixtures", "map.seed-2026-12-05.json"), "utf8"));

const plat = (id, name, aliases = []) => ({ id, provider: "Test", name, kind: "framework", aliases, checked_on: "2026-12-01" });
const pf = (platform_id, feature_id, feature_name, native_name, support = "full", aliases = []) => ({ platform_id, feature_id, feature_name, composition_part: "tool", native_name, support, aliases, confidence: "docs" });
const eq = (o) => ({ to_native_name: null, to_support: null, addon_name: null, conditions: [], source: "fixture", checked_on: "2026-12-01", confidence: "docs", variant: "", grade: "close", ...o });

/** Platforms: src (the platform the parts are bound to), dst, other. */
export function smallMap() {
  return {
    from: ["src"], to: ["dst", "other"], unknown: [],
    platforms: [plat("src", "Source", ["srcfw"]), plat("dst", "Destination"), plat("other", "Other")],
    platform_features: [
      pf("src", "helpers", "Helpers", "SubAgent"),
      pf("src", "memory", "Memory", "memory", "full", ["BaseStore"]),
      pf("src", "channels", "Channels", "channel"),
      pf("src", "schedules_background", "Schedules", "schedule"),
      pf("src", "a2a", "A2A", "a2a"),
      pf("src", "mcp_client", "MCP", "mcp"),
      pf("dst", "helpers", "Helpers", "callable agent"),
      pf("dst", "memory", "Memory", "memory store"),
      pf("dst", "channels", "Channels", null, "unknown"),
      pf("other", "helpers", "Helpers", "sub_agents"),
    ],
    equivalences: [
      // helpers to dst: a close answer that holds only without parallel work, and a partial one for the rest
      eq({ from_platform: "src", from_feature: "helpers", to_platform: "dst", answer_kind: "native", to_feature: "helpers", variant: "sequential", grade: "close", differs: "one after another", takes: "redeclare each", conditions: [{ text: "if no part runs in parallel", when: { not: { parts: { kind: "tool", native_has: "parallel" } } } }] }),
      eq({ from_platform: "src", from_feature: "helpers", to_platform: "dst", answer_kind: "native", to_feature: "helpers", variant: "parallel", grade: "partial", differs: "no parallel work", takes: "make the work sequential" }),
      eq({ from_platform: "src", from_feature: "helpers", to_platform: "other", answer_kind: "native", to_feature: "helpers", grade: "exact", same: "everything" }),
      // memory to dst: close only when the memory is per agent; the composition decides
      eq({ from_platform: "src", from_feature: "memory", to_platform: "dst", answer_kind: "native", to_feature: "memory", variant: "agent", grade: "close", conditions: [{ text: "if only per-agent memory", when: { not: { parts: { native_has: "per-person" } } } }] }),
      eq({ from_platform: "src", from_feature: "memory", to_platform: "dst", answer_kind: "native", to_feature: "memory", variant: "person", grade: "workaround", takes: "keep it in a store of your own", conditions: [{ text: "if there is per-person memory", when: { parts: { native_has: "per-person" } } }] }),
      // channels to dst: native unknown, and an add-on
      eq({ from_platform: "src", from_feature: "channels", to_platform: "dst", answer_kind: "native", to_feature: "channels", grade: "unknown", takes: "read the docs" }),
      eq({ from_platform: "src", from_feature: "channels", to_platform: "dst", answer_kind: "addon", addon_id: "slack-bridge", addon_name: "Slack Bridge", addon_vendor: "V", addon_category: "channels", grade: "workaround", takes: "attach the bridge" }),
      // schedules to dst: no native, no standard: two add-ons, the better one first
      eq({ from_platform: "src", from_feature: "schedules_background", to_platform: "dst", answer_kind: "addon", addon_id: "cron-b", addon_name: "Cron B", grade: "workaround" }),
      eq({ from_platform: "src", from_feature: "schedules_background", to_platform: "dst", answer_kind: "addon", addon_id: "cron-a", addon_name: "Cron A", grade: "partial" }),
      // a2a to dst: nothing does it
      eq({ from_platform: "src", from_feature: "a2a", to_platform: "dst", answer_kind: "none", grade: "none", differs: "no A2A" }),
      // mcp: a standard answer beats an add-on
      eq({ from_platform: "src", from_feature: "mcp_client", to_platform: "dst", answer_kind: "standard", standard: "MCP", grade: "partial" }),
      eq({ from_platform: "src", from_feature: "mcp_client", to_platform: "dst", answer_kind: "addon", addon_id: "mcp-proxy", addon_name: "MCP proxy", grade: "workaround" }),
    ],
  };
}

export const part = (id, kind, native, bound = "src", extra = {}) => ({ id, kind, native, bound, ...extra });
export const comp = (parts, extra = {}) => ({ agent: { name: "test-agent", version: "1" }, parts, relationships: [], ...extra });
