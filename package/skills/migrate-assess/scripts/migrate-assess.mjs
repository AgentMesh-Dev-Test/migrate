// Assess a move: for each part of an agent's composition that is bound to a
// harness, what it becomes on each destination platform, from AgentMesh's
// equivalence map. It changes nothing: there is no convert step.
//
// The steps, in order: read the request (request.mjs); read the map from the
// catalog, one GET (map-reader.mjs); for each bound part and each
// destination, find the platform feature, look up its equivalences, check
// each one's conditions against the composition and pick the best answer in
// the order native, standard, add-on, none (lookup.mjs, assess.mjs; all by
// rule); ask the model for a short plain summary of each destination, from
// counts and the map's own words only (summary.mjs); write assessment.json and
// assessment.md.
//
//   node migrate-assess.mjs --job <job_dir> --records <records> --work <work> --text-file <message.txt> [--file <path>::<type>]...
//
// It prints one JSON object, {"reply": "..."}, and on an assessment writes
// out/assessment.json and out/assessment.md and lists them in pieces.json.
// Exit 0 when it answered (an assessment or a refusal), 1 when the map could
// not be read, 2 when --job is not given.
//
//   needs: node >= 22; EQUIVALENCE_API; the model's four settings
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readRequest } from "./request.mjs";
import { fetchComposition, SourceFailed, urlOf } from "./composition-source.mjs";
import { MapFailed, readMap, readPlatforms } from "./map-reader.mjs";
import { assess, boundPlatforms, markdownOf } from "./assess.mjs";
import { summarize } from "./summary.mjs";
import { admit, askerOf } from "./limits.mjs";
import { callerFor, cannotCall } from "./model-caller.mjs";

export const VERSION = "0.1.1";
/** The step every piece comes from: the offering's own id. */
export const STEP = "migrate-assess";

/** One assessment: { code, reply, assessment?, markdown?, summaryUsage? }. */
export async function run({ text, files = [], env = process.env, fetchImpl = fetch, ask = null, read, now = () => new Date(), onStatus = () => {} }) {
  let req = readRequest(text, files, read);
  // A composition named by its address, when none came attached or in the message.
  const address = !req.ok && !req.composition ? urlOf(text) : "";
  if (address && !files.length) {
    try {
      const body = await fetchComposition(address, { fetchImpl });
      req = readRequest(text, [{ path: "composition-url", media_type: "application/json" }], () => body);
    } catch (e) {
      if (e instanceof SourceFailed) return { code: 0, reply: `Migrate could not read the composition: ${e.message}, so nothing was assessed.` };
      throw e;
    }
  }
  if (!req.ok) return { code: 0, reply: req.refusal };
  try {
    onStatus("Step 1 of 3: reading the equivalence map");
    const bound = boundPlatforms(req.composition);
    const map = await readMap({ from: bound.length ? bound : req.destinations, to: req.destinations, env, fetchImpl });
    const unknownDestinations = req.destinations.filter((d) => map.unknown?.includes(d));
    const destinations = map.to ?? [];
    if (!destinations.length) {
      const known = (await readPlatforms({ env, fetchImpl }).catch(() => [])).map((p) => p.id);
      return { code: 0, reply: `Migrate does not know ${unknownDestinations.join(", ") || "those platforms"} as destinations, so nothing was assessed.${known.length ? ` The platforms in the equivalence map are: ${known.join(", ")}.` : ""}` };
    }
    onStatus("Step 2 of 3: looking up each bound part");
    const sha = createHash("sha256").update(req.text).digest("hex");
    const assessment = assess({ composition: req.composition, map, destinations, compositionSha256: sha, now: now(), mapAddress: `${String(env.EQUIVALENCE_API).replace(/\/+$/, "")}/equivalence/map.json` });
    if (unknownDestinations.length) assessment.map.destinations_not_in_map = unknownDestinations;
    onStatus("Step 3 of 3: writing the summaries");
    const canCall = Boolean(ask) && !(env && cannotCall(env));
    const usage = await summarize(assessment, { ask, canCall });
    assessment.version = VERSION;
    assessment.used = usage;
    const markdown = markdownOf(assessment);
    const sentences = assessment.destinations.map((d) => `To ${d.platform.name}: ${d.summary}`);
    const note = unknownDestinations.length ? [`Not assessed, because they are not platforms of the map: ${unknownDestinations.join(", ")}.`] : [];
    return { code: 0, reply: [...sentences, ...note, "The assessment and its short Markdown are attached. Nothing was changed."].join("\n\n"), assessment, markdown };
  } catch (e) {
    if (e instanceof MapFailed) return { code: 1, reply: `Migrate could not read the equivalence map, so nothing was assessed: ${e.message}.` };
    throw e;
  }
}

/** Write what a job hands back under its folder: the two pieces and pieces.json. */
export function writeOutputs(jobDir, { assessment, markdown }) {
  mkdirSync(join(jobDir, "out"), { recursive: true });
  writeFileSync(join(jobDir, "out", "assessment.json"), `${JSON.stringify(assessment, null, 2)}\n`);
  writeFileSync(join(jobDir, "out", "assessment.md"), markdown);
  const pieces = [
    { name: "assessment", step: STEP, path: "out/assessment.json", media_type: "application/vnd.agentmesh.migration-assessment+json", about: "The assessment: for each destination, the counts of what moves as it is and how each bound part comes out, and for each bound part the chosen answer, its grade, what differs, what it takes, the conditions checked, the add-on options, and each answer's source and check date." },
    { name: "assessment-md", step: STEP, path: "out/assessment.md", media_type: "text/markdown", about: "The same assessment, short, for a person to read." },
  ];
  writeFileSync(join(jobDir, "pieces.json"), `${JSON.stringify(pieces, null, 2)}\n`);
}

function flagsOf(argv) {
  const out = { file: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const m = /^--([a-z-]+)$/.exec(argv[i]);
    if (m && i + 1 < argv.length) { if (m[1] === "file") out.file.push(argv[i + 1]); else out[m[1]] = argv[i + 1]; i += 1; }
  }
  return out;
}

const ranDirectly = Boolean(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (ranDirectly) {
  const flags = flagsOf(process.argv.slice(2));
  if (!flags.job) {
    process.stdout.write(`${JSON.stringify({ reply: "--job is required: the job's folder." })}\n`);
    process.exitCode = 2;
  } else {
    const jobDir = resolve(flags.job);
    const textFile = flags["text-file"] ?? join(jobDir, "message.txt");
    const text = existsSync(textFile) ? readFileSync(textFile, "utf8") : "";
    // Each attached file arrives as `<path>::<media type>`.
    const files = flags.file.map((f) => { const at = f.lastIndexOf("::"); return at > 0 ? { path: f.slice(0, at), media_type: f.slice(at + 2) } : { path: f, media_type: "application/octet-stream" }; });
    const recordsDir = flags.records ?? process.env.RECORDS ?? null;
    const asks = readRequest(text, files);
    const gate = recordsDir && (asks.ok || urlOf(text)) ? admit({ recordsDir: resolve(recordsDir), asker: askerOf(jobDir) }) : { ok: true };
    if (!gate.ok) {
      process.stdout.write(`${JSON.stringify({ reply: gate.refusal })}\n`);
    } else {
      const updates = join(jobDir, "updates.jsonl");
      const onStatus = (words) => { try { appendFileSync(updates, `${JSON.stringify({ progress: words })}\n`); } catch { /* the assessment still goes ahead */ } };
      let ask = null;
      try { ask = callerFor(process.env).ask; } catch { ask = null; }
      run({ text, files, ask, onStatus }).then((out) => {
        if (out.assessment) writeOutputs(jobDir, out);
        process.stdout.write(`${JSON.stringify({ reply: out.reply })}\n`);
        process.exitCode = out.code;
      }, (e) => {
        process.stdout.write(`${JSON.stringify({ reply: `Migrate stopped on an error of its own: ${e?.message ?? e}` })}\n`);
        process.exitCode = 1;
      });
    }
  }
}
