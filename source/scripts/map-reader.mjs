// Read AgentMesh's equivalence map from the catalog, with GET only.
//
// The address is the setting EQUIVALENCE_API (the catalog's base address,
// bound by the install); nothing is read from anywhere else. One call,
// /equivalence/map.json, answers everything an assessment needs: the
// platforms the composition is bound to and the destinations, what each has of
// each feature, and every equivalence between them. Names the map does not
// know come back in `unknown`.
//
//   needs: node >= 22; EQUIVALENCE_API
//   import { readMap, readPlatforms, MapFailed } from "./map-reader.mjs"

export class MapFailed extends Error {}

const describe = (e) => {
  const c = e?.cause;
  return [e?.name, e?.message, c ? `cause ${[c.name, c.code, c.message].filter(Boolean).join(" ")}` : ""].filter(Boolean).join(": ");
};

const base = (env) => String(env?.EQUIVALENCE_API ?? "").trim().replace(/\/+$/, "");

function address(env, path) {
  const b = base(env);
  if (!b) throw new MapFailed("EQUIVALENCE_API is not set, so there is nowhere to read the equivalence map: the install places the catalog's address as that setting");
  let u;
  try { u = new URL(b); } catch { u = null; }
  if (!u || (u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password) throw new MapFailed("EQUIVALENCE_API is not a plain http or https address");
  return `${b}${path}`;
}

async function get(url, fetchImpl) {
  let r;
  try { r = await fetchImpl(url, { method: "GET", headers: { accept: "application/json" }, signal: AbortSignal.timeout(30_000) }); }
  catch (e) { throw new MapFailed(`the equivalence map could not be reached at ${new URL(url).host}: ${describe(e)}`); }
  if (!r.ok) throw new MapFailed(`the equivalence map at ${new URL(url).host} answered ${r.status}`);
  try { return await r.json(); } catch { throw new MapFailed("the equivalence map answered with something that is not JSON"); }
}

/** The map for these platforms (composition side) and destinations: the catalog's map.json. */
export async function readMap({ from, to, env = process.env, fetchImpl = fetch }) {
  const q = `from=${encodeURIComponent(from.join(","))}&to=${encodeURIComponent(to.join(","))}`;
  const map = await get(address(env, `/equivalence/map.json?${q}`), fetchImpl);
  if (!map || !Array.isArray(map.platforms) || !Array.isArray(map.equivalences)) throw new MapFailed("the equivalence map answered in a shape this agent does not read");
  return map;
}

/** The platforms of the map, for a refusal that says which to ask for. */
export async function readPlatforms({ env = process.env, fetchImpl = fetch }) {
  const out = await get(address(env, "/equivalence/platforms.json"), fetchImpl);
  return Array.isArray(out?.platforms) ? out.platforms : [];
}
