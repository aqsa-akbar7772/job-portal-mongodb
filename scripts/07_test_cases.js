// =====================================================================
//  07_test_cases.js — automated test suite
//   A. Duplicate records       (unique indexes, uniqueItems, $addToSet)
//   B. Invalid data            ($jsonSchema types, enums, patterns, ranges, $expr rules)
//   C. Missing fields          (required fields on insert AND on update)
//   D. Integrity & consistency (orphans, denormalised counters, snapshots)
//   E. Query performance       (index usage, covered query, hint comparison)
//  Error codes: 11000 = duplicate key, 121 = document failed validation
//  Run AFTER 01–06.  Results → console + results/test_results.json
// =====================================================================

db = db.getSiblingDB("jobPortalDB");
const NOW = new Date("2026-12-20T00:00:00Z");
const DAY = 24 * 3600 * 1000;
const results = [];

function errCode(e) {
  return e.code ?? e.writeErrors?.[0]?.code ?? e.writeErrors?.[0]?.err?.code ?? e.errInfo?.code ?? null;
}
// test that an operation is REJECTED with a given error code
function expectError(id, cat, desc, expectedCode, fn) {
  let actual, pass = false;
  try { fn(); actual = "accepted (no error)"; }
  catch (e) { const c = errCode(e); actual = `rejected, code ${c}`; pass = c === expectedCode; }
  results.push({ id, cat, desc, expected: `rejected, code ${expectedCode}`, actual, pass });
}
// test that a condition holds
function expectTrue(id, cat, desc, expected, fn) {
  let actual, pass = false;
  try { const r = fn(); pass = r.pass; actual = r.actual; }
  catch (e) { actual = "error: " + e.message; }
  results.push({ id, cat, desc, expected, actual, pass });
}

// ---------------- valid "template" documents; each test breaks exactly one rule ----------------
const anyCompany = db.companies.findOne({ registrationNo: { $ne: "SECP-999001" } });
const anyJob = db.jobs.findOne({ status: { $ne: "Draft" } });
const anyCand = db.candidates.findOne({ email: { $not: /^tc/ } });
const anyApp = db.applications.findOne({});
const anyIv = db.interviews.findOne({});

const validCandidate = (o = {}) => Object.assign({
  fullName: "Test Candidate", email: "tc.valid@example.com", phone: "+92-300-1234567",
  location: { city: "Faisalabad", country: "Pakistan" }, skills: ["MongoDB", "Python"],
  experienceYears: 1, isActive: true, createdAt: NOW }, o);
const validJob = (o = {}) => Object.assign({
  companyId: anyCompany._id, company: { name: anyCompany.name, industry: anyCompany.industry },
  title: "TC-Job", category: "Software Development", skillsRequired: ["MongoDB"],
  employmentType: "Full-time", workMode: "Onsite", location: { city: "Lahore", country: "Pakistan" },
  salary: { min: 100000, max: 150000, currency: "PKR" }, experienceRequired: { min: 0, max: 2 },
  openings: 1, status: "Open", postedAt: NOW, deadline: new Date(NOW.getTime() + 30 * DAY),
  stats: { applications: 0, views: 0 } }, o);
const validApp = (o = {}) => Object.assign({
  jobId: new ObjectId(), candidateId: new ObjectId(), companyId: anyCompany._id, status: "Applied",
  appliedAt: NOW, statusHistory: [{ status: "Applied", at: NOW }], updatedAt: NOW }, o);
const validCompany = (o = {}) => Object.assign({
  name: "TC Company", registrationNo: "SECP-999990", industry: "Information Technology", size: "11-50",
  headquarters: { city: "Lahore", country: "Pakistan" }, verified: false, createdAt: NOW }, o);

// clean leftovers from an earlier test run
const cleanup = () => {
  db.candidates.deleteMany({ email: /^tc[.0-9]/i });
  db.jobs.deleteMany({ title: /^TC-/ });
  db.companies.deleteMany({ registrationNo: /^SECP-9999/ });
  db.applications.deleteMany({ coverLetter: "TC" });
};
cleanup();

// =====================================================================
// A. DUPLICATE RECORDS
// =====================================================================
const A = "Duplicate";
expectError("TC01", A, "Register a candidate with an email that already exists", 11000,
  () => db.candidates.insertOne(validCandidate({ email: anyCand.email })));
expectError("TC02", A, "Same email in UPPER case (emails must be stored lower-case)", 121,
  () => db.candidates.insertOne(validCandidate({ email: anyCand.email.toUpperCase() })));
expectError("TC03", A, "Candidate applies twice to the same job", 11000,
  () => db.applications.insertOne(validApp({ jobId: anyApp.jobId, candidateId: anyApp.candidateId, coverLetter: "TC" })));
expectError("TC04", A, "Two companies with the same SECP registration number", 11000,
  () => db.companies.insertOne(validCompany({ registrationNo: anyCompany.registrationNo })));
expectError("TC05", A, "Two interviews with the same round for one application", 11000,
  () => db.interviews.insertOne({ applicationId: anyIv.applicationId, jobId: anyIv.jobId, candidateId: anyIv.candidateId,
                                  round: anyIv.round, scheduledAt: NOW, mode: "Video", result: "Scheduled" }));
expectError("TC06", A, "Duplicate value inside the skills array", 121,
  () => db.candidates.insertOne(validCandidate({ email: "tc.06@example.com", skills: ["MongoDB", "MongoDB"] })));
expectTrue("TC07", A, "$addToSet does not add a skill the candidate already has", "skills count unchanged", () => {
  const before = db.candidates.findOne({ _id: anyCand._id }).skills.length;
  db.candidates.updateOne({ _id: anyCand._id }, { $addToSet: { skills: anyCand.skills[0] } });
  const after = db.candidates.findOne({ _id: anyCand._id }).skills.length;
  return { pass: before === after, actual: `${before} → ${after}` };
});

// =====================================================================
// B. INVALID DATA
// =====================================================================
const B = "Invalid data";
expectError("TC08", B, "Invalid email format 'ali@@mail'", 121,
  () => db.candidates.insertOne(validCandidate({ email: "ali@@mail" })));
expectError("TC09", B, "Phone not in +92-3XX-XXXXXXX format", 121,
  () => db.candidates.insertOne(validCandidate({ email: "tc.09@example.com", phone: "03001234567" })));
expectError("TC10", B, "Negative minimum salary", 121,
  () => db.jobs.insertOne(validJob({ salary: { min: -5000, max: 100000, currency: "PKR" } })));
expectError("TC11", B, "salary.min greater than salary.max ($expr rule)", 121,
  () => db.jobs.insertOne(validJob({ salary: { min: 300000, max: 200000, currency: "PKR" } })));
expectError("TC12", B, "Deadline before the posting date ($expr rule)", 121,
  () => db.jobs.insertOne(validJob({ deadline: new Date(NOW.getTime() - DAY) })));
expectError("TC13", B, "workMode not in enum ('Work from beach')", 121,
  () => db.jobs.insertOne(validJob({ workMode: "Work from beach" })));
expectError("TC14", B, "Wrong data type: openings = 'five'", 121,
  () => db.jobs.insertOne(validJob({ openings: "five" })));
expectError("TC15", B, "CGPA 4.5 (allowed range 0–4)", 121,
  () => db.candidates.insertOne(validCandidate({ email: "tc.15@example.com",
    education: [{ degree: "BS", institute: "TUF", graduationYear: 2025, cgpa: 4.5 }] })));
expectError("TC16", B, "Application status 'Pending' (not in enum)", 121,
  () => db.applications.insertOne(validApp({ status: "Pending", coverLetter: "TC" })));
expectError("TC17", B, "UPDATE that would make a valid job invalid (salary.min = -1)", 121,
  () => db.jobs.updateOne({ _id: anyJob._id }, { $set: { "salary.min": -1 } }));
expectError("TC18", B, "Interview feedback rating 6 (allowed 1–5)", 121,
  () => db.interviews.insertOne({ applicationId: new ObjectId(), jobId: anyJob._id, candidateId: anyCand._id, round: 1,
    scheduledAt: NOW, mode: "Video", result: "Passed", feedback: { rating: 6 } }));
expectError("TC19", B, "experienceYears = 60 (allowed 0–50)", 121,
  () => db.candidates.insertOne(validCandidate({ email: "tc.19@example.com", experienceYears: 60 })));

// =====================================================================
// C. MISSING FIELDS
// =====================================================================
const C = "Missing fields";
expectError("TC20", C, "Job without a title", 121, () => { const j = validJob(); delete j.title; db.jobs.insertOne(j); });
expectError("TC21", C, "Candidate without an email", 121, () => { const c = validCandidate(); delete c.email; db.candidates.insertOne(c); });
expectError("TC22", C, "Application without jobId", 121, () => { const a = validApp({ coverLetter: "TC" }); delete a.jobId; db.applications.insertOne(a); });
expectError("TC23", C, "Company without registrationNo", 121, () => { const c = validCompany(); delete c.registrationNo; db.companies.insertOne(c); });
expectError("TC24", C, "$unset a required field (candidate phone) via update", 121,
  () => db.candidates.updateOne({ _id: anyCand._id }, { $unset: { phone: "" } }));
expectError("TC25", C, "Candidate with an empty skills array (minItems 1)", 121,
  () => db.candidates.insertOne(validCandidate({ email: "tc.25@example.com", skills: [] })));
expectError("TC26", C, "Application with an empty statusHistory", 121,
  () => db.applications.insertOne(validApp({ statusHistory: [], coverLetter: "TC" })));
expectTrue("TC27", C, "POSITIVE CONTROL: a fully valid job is accepted", "inserted", () => {
  const r = db.jobs.insertOne(validJob({ title: "TC-Valid Job" }));
  return { pass: !!r.insertedId, actual: r.insertedId ? "inserted" : "not inserted" };
});

// =====================================================================
// D. REFERENTIAL INTEGRITY & CONSISTENCY  (MongoDB has no foreign keys,
//    so the application must keep references consistent — we verify it)
// =====================================================================
const D = "Integrity";
const orphanCount = (coll, field, target) => db[coll].aggregate([
  { $lookup: { from: target, localField: field, foreignField: "_id", as: "t", pipeline: [{ $project: { _id: 1 } }] } },
  { $match: { t: { $size: 0 } } }, { $count: "n" }]).toArray()[0]?.n ?? 0;
expectTrue("TC28", D, "No application points to a missing job", "0 orphans",
  () => { const n = orphanCount("applications", "jobId", "jobs"); return { pass: n === 0, actual: `${n} orphans` }; });
expectTrue("TC29", D, "No application points to a missing candidate", "0 orphans",
  () => { const n = orphanCount("applications", "candidateId", "candidates"); return { pass: n === 0, actual: `${n} orphans` }; });
expectTrue("TC30", D, "No interview points to a missing application", "0 orphans",
  () => { const n = orphanCount("interviews", "applicationId", "applications"); return { pass: n === 0, actual: `${n} orphans` }; });
expectTrue("TC31", D, "jobs.stats.applications equals the real number of applications", "0 mismatches", () => {
  const n = db.jobs.aggregate([
    { $lookup: { from: "applications", localField: "_id", foreignField: "jobId", as: "a", pipeline: [{ $project: { _id: 1 } }] } },
    { $match: { $expr: { $ne: ["$stats.applications", { $size: "$a" }] } } }, { $count: "n" }]).toArray()[0]?.n ?? 0;
  return { pass: n === 0, actual: `${n} mismatches` };
});
expectTrue("TC32", D, "Company name snapshot in jobs matches companies.name", "0 mismatches", () => {
  const n = db.jobs.aggregate([
    { $lookup: { from: "companies", localField: "companyId", foreignField: "_id", as: "c", pipeline: [{ $project: { name: 1 } }] } },
    { $match: { $expr: { $ne: ["$company.name", { $first: "$c.name" }] } } }, { $count: "n" }]).toArray()[0]?.n ?? 0;
  return { pass: n === 0, actual: `${n} mismatches` };
});
expectTrue("TC33", D, "Each application's status equals its last statusHistory entry", "0 mismatches", () => {
  const n = db.applications.countDocuments({ $expr: { $ne: ["$status", { $last: "$statusHistory.status" }] } });
  return { pass: n === 0, actual: `${n} mismatches` };
});
expectTrue("TC34", D, "No candidate is hired by more than one company", "0 candidates", () => {
  const n = db.applications.aggregate([{ $match: { status: "Hired" } }, { $group: { _id: "$candidateId", n: { $sum: 1 } } },
    { $match: { n: { $gt: 1 } } }, { $count: "n" }]).toArray()[0]?.n ?? 0;
  return { pass: n === 0, actual: `${n} candidates` };
});

// =====================================================================
// E. QUERY PERFORMANCE
// =====================================================================
const E = "Performance";
const perf = db.perf_results.find({ _id: /^P/ }).toArray();
expectTrue("TC35", E, "After indexing, none of the 11 workload queries uses COLLSCAN", "0 COLLSCAN", () => {
  const bad = perf.filter(p => p.after.collscan).map(p => p._id);
  return { pass: perf.length === 11 && bad.length === 0, actual: bad.length ? `COLLSCAN in ${bad}` : `0 COLLSCAN (${perf.length} queries)` };
});
expectTrue("TC36", E, "Docs examined after indexing ≤ docs returned (P1–P9)", "ratio ≤ 1 for all", () => {
  const bad = perf.filter(p => /^P[1-9]$/.test(p._id) && p.after.docsExamined > p.after.nReturned).map(p => p._id);
  return { pass: bad.length === 0, actual: bad.length ? `worse in ${bad}` : "ratio ≤ 1 for all" };
});
expectTrue("TC37", E, "Covered query (P5) examines 0 documents", "0 docs examined", () => {
  const p = perf.find(x => x._id === "P5");
  return { pass: p.after.docsExamined === 0 && /PROJECTION_COVERED/.test(p.after.plan), actual: `${p.after.docsExamined} docs examined` };
});
expectTrue("TC38", E, "Total docs examined by the workload drops by more than 90%", "> 90% reduction", () => {
  const b = perf.reduce((s, p) => s + p.before.docsExamined, 0), a = perf.reduce((s, p) => s + p.after.docsExamined, 0);
  const pct = (1 - a / b) * 100;
  return { pass: pct > 90, actual: `${b.toLocaleString()} → ${a.toLocaleString()} (−${pct.toFixed(1)}%)` };
});
expectTrue("TC39", E, "LIVE: candidate-applications query uses the index now (explain)", "IXSCAN", () => {
  const cid = db.applications.findOne({}).candidateId;
  const ex = db.applications.find({ candidateId: cid }).sort({ appliedAt: -1 }).explain("executionStats");
  const s = JSON.stringify(ex.queryPlanner.winningPlan);
  return { pass: s.includes("IXSCAN") && s.includes("ix_apps_candidate_appliedAt"), actual: s.includes("IXSCAN") ? "IXSCAN" : "COLLSCAN" };
});
expectTrue("TC40", E, "LIVE: forced COLLSCAN ($natural hint) is slower than the index", "index faster", () => {
  const comp = db.applications.findOne({}).companyId;
  const q = { companyId: comp, status: "Hired" };
  const t = h => { const ts = []; for (let i = 0; i < 5; i++) { const t0 = Date.now(); db.applications.find(q).hint(h).toArray(); ts.push(Date.now() - t0); } return ts.sort((x, y) => x - y)[2]; };
  const scan = t({ $natural: 1 }), ix = t("ix_apps_company_status_appliedAt");
  return { pass: ix < scan, actual: `COLLSCAN ${scan} ms vs IXSCAN ${ix} ms` };
});

cleanup();

// =====================================================================
// REPORT
// =====================================================================
const cols = [["id", 5], ["cat", 14], ["desc", 62], ["expected", 22], ["actual", 34], ["pass", 6]];
print(cols.map(([c, w]) => (c === "pass" ? "RESULT" : c.toUpperCase()).padEnd(w)).join(" "));
print(cols.map(([, w]) => "-".repeat(w)).join(" "));
results.forEach(r => print(cols.map(([c, w]) => {
  const v = c === "pass" ? (r.pass ? "PASS" : "FAIL") : String(r[c]);
  return (v.length > w ? v.slice(0, w - 1) + "…" : v).padEnd(w);
}).join(" ")));
const passed = results.filter(r => r.pass).length;
print(`\n${passed}/${results.length} tests passed` + (passed === results.length ? " ✔" : " ✘"));
const byCat = {}; results.forEach(r => { byCat[r.cat] = byCat[r.cat] || [0, 0]; byCat[r.cat][1]++; if (r.pass) byCat[r.cat][0]++; });
Object.entries(byCat).forEach(([c, [p, t]]) => print(`   ${c.padEnd(15)} ${p}/${t}`));
try {
  const fs = require("fs");
  if (fs.existsSync("results")) fs.writeFileSync("results/test_results.json", JSON.stringify(results, null, 2));
} catch (e) {}
