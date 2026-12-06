# Migrate: build record

## 0.1.0 (2026-12-05)

The owner, Jeff Schneider, approved Migrate on 2026-12-05, through the coordinator: a new agent whose only offering is assess, built from the Agent Composition standard and AgentMesh's equivalence map (catalog migration 061, AgentMesh PR 1209). He said going through the Agent SDLC is not required: the harness (Claude Code) wrote the spec (spec.md), the tests and the scripts in this repository, in Inspect's layout (package/ and source/), as `.mjs` for node 22 with no dependency outside node and no Python.

- **Handle and price:** migrate.platform@agentmesh.ai and free, as Inspect's (the deploy ticket gives an agent filed as the platform's own address its name from the package, `<name>.platform@agentmesh.ai`; the package's price is free).
- **The model:** the install's four model settings through the shared model caller (model-caller.mjs, Inspect's, byte for byte), the same model Inspect uses on dev; never Opus. One call for each destination, for a short summary, from counts and the map's own words.
- **The composition:** attached, in the message, or at an https address on a composition-url: line (composition-source.mjs; a public https address only, three redirects at most, 8 MB at most, GET with no credential); the platform's test route takes 16 KB, so the proof sends the address of the composition.
- **The map:** one GET of the catalog's /equivalence/map.json at EQUIVALENCE_API (bound in AgentMesh's env/dev.json and on the dev fleet host's /opt/fleet/env/dev.json). Prod has no binding.
- **Tests:** `node --test test/*.test.mjs`. lookup.test.mjs (the lookup and the condition check against a fixture map; a bound part with no match; a part with no platform feature, listed as not in the map; unknown as not known; add-ons; standard) and assess.test.mjs (the Design agent's composition, test/fixtures/design-agent.composition.json, against a map of Claude Managed Agents and Google ADK made from the research seed of 2026-12-05, test/fixtures/map.seed-2026-12-05.json; the summary's checks; the request; whole runs with a fake map).
- **Packed** with the Common Agent packer (@common-agent/package 0.2.0) from source/ into package/.

## 0.1.1 (2026-12-05)

The adapter's input door refused the first proof message ("it needs composition (a JSON file), and the message does not carry it"), because the composition was a required file and the proof names it by address (the test route takes 16 KB). The composition is now optional, and a second optional input, `composition_url` (kind url), carries the address; the script still refuses, in words, a request with neither. Nothing else changed.

## 0.1.2 (2026-12-05)

The first proof of 0.1.1 on dev answered "the composition could not be fetched from raw.githubusercontent.com" with no reason, from the migrate-worker job (Cloud Run, us-south1) although the fleet host and a laptop fetch the same address. A failed fetch now says its name, its code and its cause, so the next answer says why. Nothing else changed.

## 0.1.3 (2026-12-05)

The 0.1.2 proof on dev read the map and wrote the assessment, but its summaries were the rule-written ones: the model (claude-sonnet-5-5 through the host's bridge) answered 400 to the request, which asked for no thinking (`effort: "off"`), and `summary_by` said so. Migrate now asks as Inspect does, with an output budget only. This was not run on dev again: the proof's two runs were used (the first could not fetch the composition, the second is the one above).
