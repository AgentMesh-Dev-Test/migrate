// A composition named by its address: `composition-url: https://...` in the
// message, for a composition that is too large to send in one (an Inspect
// report's composition.json is hundreds of kilobytes) and has no way to be
// attached. One GET, no credential sent, nothing written.
//
// An address a job fetches from comes from whoever sent the message, so it is
// held to what a public file is: https on the standard port, a public host
// name (never an address in numbers, a name with no dot, localhost or a name
// ending in .local, .internal or .localdomain), no user or password in it;
// each redirect is held to the same, at most three; and the file is read to
// the size limit (request.mjs MAX_BYTES) and no further, a larger one refused
// in words rather than cut.
//
//   needs: node >= 22
//   import { urlOf, publicAddress, fetchComposition, SourceFailed } from "./composition-source.mjs"

import { MAX_BYTES } from "./request.mjs";

export class SourceFailed extends Error {}

/** A failed call, in words: its name and message, and the cause's name, code and message, and the codes of each error an aggregate holds. */
export function describe(e) {
  const c = e?.cause;
  const codes = (c?.errors ?? []).map((x) => x?.code).filter(Boolean);
  return [e?.name, e?.message, c ? `cause ${[c.name, c.code, c.message].filter(Boolean).join(" ")}` : "", codes.length ? `(${codes.join(", ")})` : ""].filter(Boolean).join(": ").replace(/: cause/, " (cause");
}

/** The address on a `composition-url:` line, or on a `composition:` line that holds one; "" when none. */
export function urlOf(text) {
  const m = /^[ \t]*composition(?:[-_ ]url)?[ \t]*:[ \t]*(https?:\/\/\S+)[ \t]*$/im.exec(String(text ?? ""));
  return m ? m[1] : "";
}

/** Why an address is not one a job may fetch from, or "". */
export function publicAddress(address) {
  let u;
  try { u = new URL(address); } catch { return "it is not an address"; }
  if (u.protocol !== "https:") return "it is not an https address";
  if (u.username || u.password) return "it carries a user or password";
  if (u.port && u.port !== "443") return "it names a port other than the standard one";
  const h = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!h.includes(".")) return "its host name has no dot";
  if (/^[\d.]+$/.test(h) || h.includes(":") || h.startsWith("[")) return "its host is an address in numbers";
  if (h === "localhost" || /\.(local|localhost|internal|localdomain|lan|home|corp)$/.test(h)) return "its host is not a public name";
  return "";
}

/** The composition at an address: its text, read whole. Throws SourceFailed in words. */
export async function fetchComposition(address, { fetchImpl = fetch, maxBytes = MAX_BYTES } = {}) {
  let at = address;
  for (let hop = 0; hop <= 3; hop += 1) {
    const why = publicAddress(at);
    if (why) throw new SourceFailed(`the composition's address is not one Migrate fetches from (${why})`);
    let r;
    try { r = await fetchImpl(at, { method: "GET", redirect: "manual", headers: { accept: "application/json" }, signal: AbortSignal.timeout(30_000) }); }
    catch (e) { throw new SourceFailed(`the composition could not be fetched from ${new URL(at).host}: ${describe(e)}`); }
    if (r.status >= 300 && r.status < 400) {
      const next = r.headers?.get?.("location");
      if (!next) throw new SourceFailed(`${new URL(at).host} answered ${r.status} with nowhere to go`);
      at = new URL(next, at).toString();
      continue;
    }
    if (!r.ok) throw new SourceFailed(`${new URL(at).host} answered ${r.status} for the composition`);
    const said = Number(r.headers?.get?.("content-length"));
    if (Number.isFinite(said) && said > maxBytes) throw new SourceFailed(`the composition is ${said} bytes, and Migrate reads at most ${maxBytes}`);
    const body = Buffer.from(await r.arrayBuffer());
    if (body.length > maxBytes) throw new SourceFailed(`the composition is ${body.length} bytes, and Migrate reads at most ${maxBytes}`);
    return body.toString("utf8");
  }
  throw new SourceFailed("the composition's address redirected more than three times");
}
