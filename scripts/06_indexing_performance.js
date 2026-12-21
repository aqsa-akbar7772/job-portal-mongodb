// =====================================================================
//  06_indexing_performance.js — indexes + BEFORE/AFTER comparison with
//  explain("executionStats"), plus an evaluation of design alternatives.
//
//  Steps
//   1. remove performance indexes (unique/integrity indexes stay)
//   2. run 11 typical queries → record plan, keys/docs examined, time
//   3. create the performance indexes
//   4. run the same queries again → compare
//   5. index sizes (the cost side of indexing)
//   6. design experiments: extended reference vs $lookup, embedding
//      applications inside jobs vs a separate collection
//  Results are also saved in the collection `perf_results` (used by tests)
//  and in results/performance.json when run from the project folder.
// =====================================================================

db = db.getSiblingDB("jobPortalDB");
const NOW = new Date("2026-12-20T00:00:00Z");
const DAY = 24 * 3600 * 1000;
const RUNS = 7;          // each query is timed 7 times; the median is reported

// ---------------- the performance indexes (with the reason for each) ----------------
const PERF_INDEXES = [
  { coll: "jobs", key: { status: 1, category: 1, postedAt: -1 }, name: "ix_jobs_status_category_postedAt",
    why: "Job search page: filter status+category (Equality), sort newest (Sort) — ESR rule" },
  { coll: "jobs", key: { skillsRequired: 1, status: 1 }, name: "ix_jobs_skills_status",
    why: "Multikey index: search jobs by a skill" },
  { coll: "jobs", key: { "location.city": 1, "salary.max": -1 }, name: "ix_jobs_city_salaryMax",
    why: "Filter by city, range/sort on salary" },
  { coll: "jobs", key: { title: "text", description: "text", skillsRequired: "text" }, name: "ix_jobs_text",
    weights: { title: 10, skillsRequired: 5, description: 1 }, why: "Keyword search with relevance ranking" },
  { coll: "applications", key: { candidateId: 1, appliedAt: -1 }, name: "ix_apps_candidate_appliedAt",
    why: "'My applications' page; also makes a COVERED query possible" },
  { coll: "applications", key: { companyId: 1, status: 1, appliedAt: -1 }, name: "ix_apps_company_status_appliedAt",
    why: "Employer dashboard & company reports" },
  { coll: "applications", key: { jobId: 1, status: 1, appliedAt: -1 }, name: "ix_apps_job_status_appliedAt",
    why: "Recruiter screens applicants of one job by status" },
  { coll: "interviews", key: { result: 1, scheduledAt: 1 }, name: "ix_iv_result_scheduledAt",
    why: "Interview calendar: upcoming scheduled interviews" },
  { coll: "candidates", key: { skills: 1, "location.city": 1, experienceYears: 1 }, name: "ix_cand_skills_city_exp",
    why: "Recruiter talent search (skill + city equality, experience range)" }
];

function dropPerfIndexes() {
  PERF_INDEXES.forEach(ix => { try { db[ix.coll].dropIndex(ix.name); } catch (e) { /* not there */ } });
}
function createPerfIndexes() {
  PERF_INDEXES.forEach(ix => {
    const opts = { name: ix.name }; if (ix.weights) opts.weights = ix.weights;
    db[ix.coll].createIndex(ix.key, opts);
  });
}

// ---------------- reference values for the queries ----------------
const busyCandidate = db.applications.aggregate([{ $sortByCount: "$candidateId" }, { $limit: 1 }]).toArray()[0]._id;
const busyCompany = db.applications.aggregate([{ $sortByCount: "$companyId" }, { $limit: 1 }]).toArray()[0]._id;
const busyJob = db.applications.aggregate([{ $sortByCount: "$jobId" }, { $limit: 1 }]).toArray()[0]._id;

// ---------------- the workload ----------------
// type "find": {coll, filter, projection, sort, limit}; type "agg": {coll, pipeline}
const TESTS = [
  { id: "P1", title: "Open jobs in a category, newest first (top 20)", type: "find", coll: "jobs",
    filter: { status: "Open", category: "Data Science & AI" }, sort: { postedAt: -1 }, limit: 20 },
  { id: "P2", title: "Open jobs requiring 'MongoDB' (multikey)", type: "find", coll: "jobs",
    filter: { skillsRequired: "MongoDB", status: "Open" } },
  { id: "P3", title: "Karachi jobs paying >= 300k, highest first", type: "find", coll: "jobs",
    filter: { "location.city": "Karachi", "salary.max": { $gte: 300000 } }, sort: { "salary.max": -1 } },
  { id: "P4", title: "A candidate's applications, newest first", type: "find", coll: "applications",
    filter: { candidateId: busyCandidate }, sort: { appliedAt: -1 } },
  { id: "P5", title: "COVERED: candidate's application dates only", type: "find", coll: "applications",
    filter: { candidateId: busyCandidate }, projection: { _id: 0, candidateId: 1, appliedAt: 1 }, sort: { appliedAt: -1 } },
  { id: "P6", title: "A company's hired applications", type: "find", coll: "applications",
    filter: { companyId: busyCompany, status: "Hired" }, sort: { appliedAt: -1 } },
  { id: "P7", title: "Shortlisted applicants of one job", type: "find", coll: "applications",
    filter: { jobId: busyJob, status: "Shortlisted" }, sort: { appliedAt: -1 } },
  { id: "P8", title: "Upcoming interviews in next 7 days", type: "find", coll: "interviews",
    filter: { result: "Scheduled", scheduledAt: { $gte: NOW, $lt: new Date(NOW.getTime() + 7 * DAY) } }, sort: { scheduledAt: 1 } },
  { id: "P9", title: "Talent search: Python, Lahore, >= 3 yrs", type: "find", coll: "candidates",
    filter: { skills: "Python", "location.city": "Lahore", experienceYears: { $gte: 3 } } },
  { id: "P10", title: "Company report: applications by status (aggregate)", type: "agg", coll: "applications",
    pipeline: [{ $match: { companyId: busyCompany } }, { $group: { _id: "$status", n: { $sum: 1 } } }] },
  { id: "P11", title: "Keyword search 'machine learning' ($regex → $text)", type: "find", coll: "jobs",
    filter: { $or: [{ title: /machine learning/i }, { description: /machine learning/i }] },
    filterAfter: { $text: { $search: "\"machine learning\"" } } }
];

// ---------------- explain helpers ----------------
function stagesOf(plan, out = []) {
  if (!plan) return out;
  if (plan.queryPlan) return stagesOf(plan.queryPlan, out);
  if (plan.stage) out.push(plan.stage + (plan.indexName ? `(${plan.indexName})` : ""));
  if (plan.inputStage) stagesOf(plan.inputStage, out);
  (plan.inputStages || []).forEach(s => stagesOf(s, out));
  return out;
}
function cursorFor(t, phase) {
  const filter = phase === "after" && t.filterAfter ? t.filterAfter : t.filter;
  let c = db[t.coll].find(filter, t.projection || {});
  if (t.sort) c = c.sort(t.sort);
  if (t.limit) c = c.limit(t.limit);
  return c;
}
function measure(t, phase) {
  let ex, plan, stats;
  if (t.type === "agg") {
    ex = db[t.coll].explain("executionStats").aggregate(t.pipeline);
    const cur = ex.stages ? ex.stages[0].$cursor : ex;
    plan = cur.queryPlanner.winningPlan; stats = cur.executionStats;
  } else {
    ex = cursorFor(t, phase).explain("executionStats");
    plan = ex.queryPlanner.winningPlan; stats = ex.executionStats;
  }
  const times = [];
  for (let i = 0; i < RUNS; i++) {
    const t0 = Date.now();
    if (t.type === "agg") db[t.coll].aggregate(t.pipeline).toArray(); else cursorFor(t, phase).toArray();
    times.push(Date.now() - t0);
  }
  times.sort((a, b) => a - b);
  const stages = stagesOf(plan);
  return {
    plan: stages.join(" ← "),
    usesIndex: stages.some(s => /IXSCAN|TEXT|IDHACK|EXPRESS/.test(s)),
    collscan: stages.some(s => s.startsWith("COLLSCAN")),
    nReturned: stats.nReturned,
    keysExamined: stats.totalKeysExamined,
    docsExamined: stats.totalDocsExamined,
    explainMs: stats.executionTimeMillis,
    medianMs: times[Math.floor(RUNS / 2)]
  };
}

// =====================================================================
print("Step 1  removing performance indexes (unique integrity indexes are kept)...");
dropPerfIndexes();
// warm-up: load the collections into cache so the 'before' numbers are fair
["jobs", "applications", "interviews", "candidates"].forEach(c => db[c].find().itcount());

print("Step 2  measuring WITHOUT performance indexes...");
const before = {}; TESTS.forEach(t => (before[t.id] = measure(t, "before")));

print("Step 3  creating performance indexes...");
const tIdx = Date.now(); createPerfIndexes();
print(`        ${PERF_INDEXES.length} indexes built in ${Date.now() - tIdx} ms`);
PERF_INDEXES.forEach(ix => print(`        - ${ix.coll}.${ix.name}: ${ix.why}`));

print("Step 4  measuring WITH performance indexes...");
const after = {}; TESTS.forEach(t => (after[t.id] = measure(t, "after")));

// =====================================================================
print(`\n${"=".repeat(118)}\nBEFORE vs AFTER (median of ${RUNS} runs; keys/docs from explain("executionStats"))\n${"=".repeat(118)}`);
const hdr = ["ID", "Query", "Returned", "Keys B→A", "Docs examined B→A", "Time ms B→A", "Speed-up"];
const fmt = n => n.toLocaleString("en-US");
const rows = TESTS.map(t => {
  const b = before[t.id], a = after[t.id];
  const speed = a.medianMs === 0 ? (b.medianMs === 0 ? "≈1x" : `>${b.medianMs}x`) : `${(b.medianMs / a.medianMs).toFixed(1)}x`;
  return [t.id, t.title.slice(0, 46), fmt(a.nReturned), `${fmt(b.keysExamined)} → ${fmt(a.keysExamined)}`,
          `${fmt(b.docsExamined)} → ${fmt(a.docsExamined)}`, `${b.medianMs} → ${a.medianMs}`, speed];
});
const w = hdr.map((h, i) => Math.max(h.length, ...rows.map(r => String(r[i]).length)));
print(hdr.map((h, i) => h.padEnd(w[i])).join(" | "));
print(w.map(n => "-".repeat(n)).join("-+-"));
rows.forEach(r => print(r.map((c, i) => String(c).padEnd(w[i])).join(" | ")));

print("\nWinning plans:");
TESTS.forEach(t => {
  print(`  ${t.id.padEnd(4)} BEFORE: ${before[t.id].plan}`);
  print(`       AFTER : ${after[t.id].plan}`);
});

// =====================================================================
print(`\n${"=".repeat(70)}\nINDEX COST — storage used by indexes\n${"=".repeat(70)}`);
const sizeRows = [];
["jobs", "applications", "interviews", "candidates", "companies"].forEach(c => {
  const s = db.runCommand({ collStats: c, scale: 1024 });
  Object.entries(s.indexSizes).forEach(([name, kb]) => sizeRows.push({ coll: c, name, kb }));
  print(`  ${c.padEnd(13)} data ${String(Math.round(s.size)).padStart(7)} KB | all indexes ${String(Math.round(s.totalIndexSize)).padStart(6)} KB`);
});
sizeRows.forEach(r => print(`     ${(r.coll + "." + r.name).padEnd(50)} ${String(Math.round(r.kb)).padStart(6)} KB`));

// =====================================================================
print(`\n${"=".repeat(70)}\nDESIGN EXPERIMENT A — extended reference vs $lookup\n${"=".repeat(70)}`);
print("Task: list 500 most recent jobs with the company name (job board listing).");
function median(fn) { const ts = []; for (let i = 0; i < RUNS; i++) { const t0 = Date.now(); fn(); ts.push(Date.now() - t0); } ts.sort((a, b) => a - b); return ts[Math.floor(RUNS / 2)]; }
const msEmbedded = median(() => db.jobs.find({}, { title: 1, "company.name": 1 }).sort({ postedAt: -1 }).limit(500).toArray());
const msLookup = median(() => db.jobs.aggregate([
  { $sort: { postedAt: -1 } }, { $limit: 500 }, { $project: { title: 1, companyId: 1 } },
  { $lookup: { from: "companies", localField: "companyId", foreignField: "_id", as: "c", pipeline: [{ $project: { name: 1 } }] } },
  { $project: { title: 1, companyName: { $first: "$c.name" } } }]).toArray());
print(`  (A1) snapshot {name, industry} stored in job (chosen) : ${msEmbedded} ms, 1 collection read`);
print(`  (A2) pure reference + $lookup on companies           : ${msLookup} ms, 500 extra index lookups`);
print("  Trade-off: if a company renames itself, A1 needs one updateMany on jobs (rare event);");
print("             A2 needs a join on every listing request (very frequent event).");

print(`\n${"=".repeat(70)}\nDESIGN EXPERIMENT B — embed applications inside jobs?\n${"=".repeat(70)}`);
const maxApps = db.jobs.find({}, { "stats.applications": 1 }).sort({ "stats.applications": -1 }).limit(1).toArray()[0].stats.applications;
const avgAppBytes = db.applications.aggregate([{ $sample: { size: 2000 } },
  { $group: { _id: null, avg: { $avg: { $bsonSize: "$$ROOT" } } } }]).toArray()[0].avg;
const avgJobBytes = db.jobs.aggregate([{ $sample: { size: 2000 } },
  { $group: { _id: null, avg: { $avg: { $bsonSize: "$$ROOT" } } } }]).toArray()[0].avg;
const limitApps = Math.floor((16 * 1024 * 1024 - avgJobBytes) / avgAppBytes);
print(`  Average application document: ${avgAppBytes.toFixed(0)} bytes; average job document: ${avgJobBytes.toFixed(0)} bytes`);
print(`  Most-applied job in the dataset: ${maxApps} applications → embedded job document ≈ ${((avgJobBytes + maxApps * avgAppBytes) / 1024).toFixed(0)} KB`);
print(`  16 MB document limit would be hit at ≈ ${limitApps.toLocaleString()} applications for one job.`);
print("  Even below the limit, every status change would rewrite a large job document, the job");
print("  listing would load all applications, and 'my applications' for a candidate would have to");
print("  scan every job. → Applications are a SEPARATE collection referencing jobId and candidateId.");

// =====================================================================
// save results for the tests (07) and for the report
db.perf_results.drop();
db.perf_results.insertMany(TESTS.map(t => ({ _id: t.id, title: t.title, before: before[t.id], after: after[t.id], measuredAt: new Date() })));
db.perf_results.insertOne({ _id: "designA", embeddedMs: msEmbedded, lookupMs: msLookup });
db.perf_results.insertOne({ _id: "designB", maxApps, avgAppBytes, avgJobBytes, limitApps });
try {
  const fs = require("fs");
  if (fs.existsSync("results")) {
    fs.writeFileSync("results/performance.json", JSON.stringify({ before, after, tests: TESTS.map(t => ({ id: t.id, title: t.title })),
      designA: { msEmbedded, msLookup }, designB: { maxApps, avgAppBytes, avgJobBytes, limitApps }, indexes: PERF_INDEXES }, null, 2));
    print("\nSaved results/performance.json");
  }
} catch (e) { /* running outside the project folder (e.g. Compass shell) */ }
