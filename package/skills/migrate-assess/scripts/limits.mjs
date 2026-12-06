// How many assessments Migrate starts in a day.
//
// Each assessment makes at most one call of the model for each destination
// (summary.mjs), so a cap on assessments is a cap on what the model is asked
// for: PER_ASKER for one asker and PER_DAY for everyone, by UTC day. They are
// checked before anything is read or asked, so a refusal comes at the door,
// with the reason and when to try again.
//
// The counts live in the records folder the host keeps from one job to the
// next (RECORDS, or --records), in one small file: the day, the total, and a
// count for each asker under a digest of the account or agent that asked,
// never its name. A new day starts the file again. Two assessments that start
// in the same moment may both read the same count, so a cap can let one more
// through; it never lets many. (The counter is Inspect's limits.mjs, with
// Migrate's names and numbers.)
//
//   needs: node >= 22. Reads and writes one file in the records folder.
import { createHash } from "node:crypto";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** The most assessments one asker starts in a UTC day. */
export const PER_ASKER = 30;
/** The most assessments Migrate starts in a UTC day, for everyone. */
export const PER_DAY = 300;
/** The file in the records folder that holds the day's counts. */
export const COUNTS_FILE = "migrate-daily.json";

const day = (now) => now.toISOString().slice(0, 10);
/** Whole hours until the next UTC day, at least one. */
const hoursLeft = (now) => {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(1, Math.ceil((next - now.getTime()) / 3_600_000));
};
const inHours = (n) => `${n} ${n === 1 ? "hour" : "hours"}`;

/** Who asked, from the job folder's message.json, as a digest: the account
 *  when the host names it, else the agent that sent the message; null when
 *  neither is there. */
export function askerOf(jobDir) {
  let m = null;
  try { m = JSON.parse(readFileSync(join(jobDir, "message.json"), "utf8")); } catch { return null; }
  const acct = typeof m?.acct === "string" ? m.acct : m?.acct?.id ?? m?.acct?.account ?? null;
  const who = String(acct ?? m?.from ?? "").trim();
  return who ? createHash("sha256").update(who).digest("hex").slice(0, 16) : null;
}

/**
 * Whether one more assessment may start now: {ok: true, total, mine} with
 * the counts taken, or {ok: false, refusal} in words. A folder or file that
 * cannot be read or written refuses too: a cap that cannot count is no cap.
 */
/** The file calls admit makes, handed in by a test. */
const FS = { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync };
/** A stale handle on the mounted bucket (ESTALE, -116): the object changed
 *  under the host's cache. Tried again after a short wait, at most twice (0.5.2). */
const stale = (e) => e?.code === "ESTALE" || e?.errno === -116 || /\b-116\b|ESTALE/.test(String(e?.message ?? ""));
function again(fn, tries = 3) {
  for (let i = 1; ; i += 1) {
    try { return fn(); } catch (e) {
      if (!stale(e) || i >= tries) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300 * i);
    }
  }
}

export function admit({ recordsDir, asker, now = new Date(), perAsker = PER_ASKER, perDay = PER_DAY, fs = FS } = {}) {
  const file = join(recordsDir, COUNTS_FILE);
  let c = { day: day(now), total: 0, by: {} };
  try {
    if (fs.existsSync(file)) {
      const read = JSON.parse(again(() => fs.readFileSync(file, "utf8")));
      if (read?.day === day(now)) c = { day: read.day, total: Number(read.total) || 0, by: read.by && typeof read.by === "object" ? read.by : {} };
    }
  } catch (e) {
    return { ok: false, refusal: `Migrate cannot read today's count of its assessments here (${String(e?.message ?? e)}), so it did not start one; try again later.` };
  }
  const who = asker || "unknown";
  const mine = Number(c.by[who]) || 0;
  if (c.total >= perDay) return { ok: false, refusal: `Migrate has made the ${perDay} assessments it makes in a day, so it did not start this one. Try again in ${inHours(hoursLeft(now))}.` };
  if (mine >= perAsker) return { ok: false, refusal: `You have asked for the ${perAsker} assessments one asker may have in a day, so Migrate did not start this one. Try again in ${inHours(hoursLeft(now))}.` };
  c.total += 1;
  c.by[who] = mine + 1;
  try {
    fs.mkdirSync(recordsDir, { recursive: true });
    // 0.5.2: a name no other job writes. Job containers share a process id,
    // so a name made of it alone was one object for jobs started together,
    // and the mounted bucket answered ESTALE to all but one.
    const tmp = `${file}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
    again(() => fs.writeFileSync(tmp, `${JSON.stringify(c)}\n`));
    again(() => fs.renameSync(tmp, file));
  } catch (e) {
    return { ok: false, refusal: `Migrate cannot keep today's count of its assessments here (${String(e?.message ?? e)}), so it did not start one; try again later.` };
  }
  return { ok: true, total: c.total, mine: c.by[who] };
}
