# Migrate 0.1.0: the spec

One offering, `migrate-assess` (Assess a move). Inputs: `composition` (application/json, required; attached or in the message) and `destinations` (text, required; platform ids of the equivalence map on a `destinations:` line, at most 6). Outputs: `assessment` (application/vnd.agentmesh.migration-assessment+json) and `assessment-md` (text/markdown).

## Rules

- R1. Every part of a composition that names a harness (`bound`) is assessed for each destination and counted once. Portable parts, and bound parts already on the destination, are counted as moving as they are. No part is dropped.
- R2. A part's platform is found from `bound` by the map's platform ids and aliases. Its platform features are found from its native name, split at commas, by the platform's own names and aliases, then by a fixed vocabulary (lookup.mjs VOCABULARY), then by a name inside the platform's own. A part with no match is `not_in_map`, with the names that matched nothing.
- R3. For each (platform feature, destination) the equivalences are read from the map. Each equivalence's conditions are checked against the composition: a condition with a `when` is true, false or unreadable; one without cannot be told from a composition, is said so, and never sets an answer aside. An equivalence with a condition that does not hold is set aside, with why.
- R4. The answer is the best of what is left in the order native, standard, add-on, none, the best grade first within a kind. When no native or standard answer is graded, the add-ons are the answer and all are listed. A native or standard answer the map grades `unknown` is `not_known` (the add-on options are listed beside it). When the map says nothing does it, it is a `gap`. When it has no row, it is `not_in_map`. Unknown is never a gap.
- R5. The counts per destination are moves_as_is, exact, close, partial, workaround, not_known, not_in_map and gap; they add up to the parts that are portable or bound. A part naming several features counts once, under the worst.
- R6. Each answer carries its source, the date it was checked and its confidence; the conditions checked and how each came out; what is the same, what differs, what closing the gap takes, and split or merge notes.
- R7. The model writes only a short summary of each destination. It is given counts and the map's own words, never anything from the composition. The summary is checked (no list or code, at most 900 characters, names the destination, every number is a count it was given); one that fails, or no model, gives the rule-written summary, and `summary_by` says which.
- R8. It changes nothing. The only call it makes outside the job is GET of the equivalence map; the only model call is R7.
- R9. A request that cannot be read (no composition, no destinations, a composition over 8 MB, more than 6 destinations, a day's cap) is refused in words and nothing is assessed. A destination the map does not have is named and the others are assessed.
