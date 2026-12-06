# The systems this agent needs

Named by what the work needs rather than by product. The access level
is the most this work needs; a deployment that grants more is granting
more than the job requires.

| System | Kind | Access | What the access is for |
|---|---|---|---|
| equivalence-map | service | read | To read AgentMesh's equivalence map from the catalog, one GET of its map for the platforms the composition is bound to and the destinations, which changes nothing. |
| composition-source | service | read | To read a composition from the https address the sender names on a composition-url: line, one GET with no credential, held to a public https address and to the size limit; only when the composition is neither attached nor in the message. |
| text-reasoning | model | trigger | To write a short plain summary of each destination from its counts and the map's own words; nothing from the composition reaches it. |

Whoever deploys this agent binds these systems to their own,
and places any named credential. Nothing here names a product.
