# Migrate

Assess a move. Migrate reads an agent's composition (the `composition.json` that an Inspect report comes with, written to the [Agent Composition](https://commonagent.net/composition/spec.html) standard) and, for each platform you name, says what each part bound to a harness would become there, by AgentMesh's equivalence map: how close it is, what is the same, what differs, what closing the gap takes, the conditions it checked against the composition and the add-ons that could fill it. It changes nothing and converts nothing; assess is its only offering.

- `package/` is the agent a harness runs (made with the Common Agent packer from `source/`).
- `source/` is what it was built from: the scripts (`.mjs`, node 22, no dependency), the tests (`node --test test/*.test.mjs`), the descriptor and the build record.

The map is AgentMesh's own reference data, read from the catalog (`/equivalence/map.json`) at the address in the setting `EQUIVALENCE_API`. Rules do the lookup; a model writes only a short plain summary of each destination, from counts and the map's own words.
