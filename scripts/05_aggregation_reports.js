// =====================================================================
//  05_aggregation_reports.js — management reports using aggregation
//  pipelines. Stages used: $match, $group, $project, $addFields, $unwind,
//  $lookup (simple + pipeline), $unionWith, $facet, $bucket, $sortByCount,
//  $setWindowFields, $dateTrunc, $merge, plus a read-only view.
// =====================================================================

db = db.getSiblingDB("jobPortalDB");
const NOW = new Date("2026-12-20T00:00:00Z");
const DAY = 24 * 3600 * 1000;

function printTable(rows, cols) {
  if (!rows.length) { print("   (no rows)"); return; }
  cols = cols || Object.keys(rows[0]);
  const val = (r, c) => { const v = c.split(".").reduce((o, k) => (o == null ? o : o[k]), r);
    if (v == null) return "-";
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    if (Array.isArray(v)) return v.join(", ");
    if (typeof v === "number") return Number.isInteger(v) ? v.toLocaleString("en-US") : v.toFixed(2);
    return String(v); };
  const w = cols.map(c => Math.min(42, Math.max(c.length, ...rows.map(r => val(r, c).length))));
  const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
  print("   " + cols.map((c, i) => c.padEnd(w[i])).join(" | "));
  print("   " + w.map(n => "-".repeat(n)).join("-+-"));
  rows.forEach(r => print("   " + cols.map((c, i) => cut(val(r, c), w[i]).padEnd(w[i])).join(" | ")));
}
const report = (n, t) => print(`\n${"=".repeat(80)}\nREPORT ${n}: ${t}\n${"=".repeat(80)}`);
const reached = s => ({ $sum: { $cond: [{ $in: [s, "$statusHistory.status"] }, 1, 0] } });

// ---------------------------------------------------------------------
report(1, "Hiring funnel by job category (how many applications reached each stage)");
// ---------------------------------------------------------------------
printTable(db.applications.aggregate([
  { $lookup: { from: "jobs", localField: "jobId", foreignField: "_id", as: "job",
               pipeline: [{ $project: { _id: 0, category: 1 } }] } },
  { $unwind: "$job" },
  { $group: {
      _id: "$job.category",
      applied: { $sum: 1 },
      shortlisted: reached("Shortlisted"),
      interviewed: reached("Interview"),
      offered: reached("Offered"),
      hired: reached("Hired")
  } },
  { $project: {
      _id: 0, category: "$_id", applied: 1, shortlisted: 1, interviewed: 1, offered: 1, hired: 1,
      "shortlist%": { $round: [{ $multiply: [{ $divide: ["$shortlisted", "$applied"] }, 100] }, 1] },
      "hire%": { $round: [{ $multiply: [{ $divide: ["$hired", "$applied"] }, 100] }, 2] },
      "offer→hire%": { $round: [{ $multiply: [{ $divide: ["$hired", { $max: ["$offered", 1] }] }, 100] }, 1] }
  } },
  { $sort: { applied: -1 } }
]).toArray(), ["category", "applied", "shortlisted", "interviewed", "offered", "hired", "shortlist%", "hire%", "offer→hire%"]);

// ---------------------------------------------------------------------
report(2, "Skill-gap analysis: demand (open jobs) vs supply (active candidates) — $unionWith");
// ---------------------------------------------------------------------
printTable(db.jobs.aggregate([
  { $match: { status: "Open" } },
  { $unwind: "$skillsRequired" },
  { $group: { _id: "$skillsRequired", demand: { $sum: 1 }, supply: { $sum: 0 } } },
  { $unionWith: { coll: "candidates", pipeline: [
      { $match: { isActive: true } },
      { $unwind: "$skills" },
      { $group: { _id: "$skills", demand: { $sum: 0 }, supply: { $sum: 1 } } }
  ] } },
  { $group: { _id: "$_id", demand: { $sum: "$demand" }, supply: { $sum: "$supply" } } },
  { $match: { demand: { $gte: 15 } } },
  { $project: { _id: 0, skill: "$_id", openJobsNeedingIt: "$demand", candidatesWithIt: "$supply",
                candidatesPerJob: { $round: [{ $divide: ["$supply", "$demand"] }, 1] } } },
  { $sort: { candidatesPerJob: 1 } },                 // scarcest skills first
  { $limit: 12 }
]).toArray());
print("   → lower 'candidatesPerJob' = scarcer skill = higher hiring difficulty.");

// ---------------------------------------------------------------------
report(3, "Average monthly salary (mid-point, PKR) by category and city — pivot table");
// ---------------------------------------------------------------------
const cityAvg = c => ({ $avg: { $cond: [{ $eq: ["$location.city", c] }, "$mid", null] } });
printTable(db.jobs.aggregate([
  { $match: { employmentType: "Full-time", status: { $ne: "Draft" } } },
  { $addFields: { mid: { $avg: ["$salary.min", "$salary.max"] } } },
  { $group: { _id: "$category", jobs: { $sum: 1 }, Overall: { $avg: "$mid" },
              Islamabad: cityAvg("Islamabad"), Karachi: cityAvg("Karachi"), Lahore: cityAvg("Lahore"),
              Faisalabad: cityAvg("Faisalabad"), Remote: cityAvg("Remote") } },
  { $project: { _id: 0, category: "$_id", jobs: 1,
      Overall: { $round: ["$Overall", -3] }, Islamabad: { $round: ["$Islamabad", -3] }, Karachi: { $round: ["$Karachi", -3] },
      Lahore: { $round: ["$Lahore", -3] }, Faisalabad: { $round: ["$Faisalabad", -3] }, Remote: { $round: ["$Remote", -3] } } },
  { $sort: { Overall: -1 } }
]).toArray(), ["category", "jobs", "Overall", "Islamabad", "Karachi", "Lahore", "Faisalabad", "Remote"]);

// ---------------------------------------------------------------------
report(4, "Company hiring performance → saved with $merge into 'company_hiring_stats'");
// ---------------------------------------------------------------------
db.applications.aggregate([
  { $group: {
      _id: "$companyId",
      applications: { $sum: 1 },
      hires: { $sum: { $cond: [{ $eq: ["$status", "Hired"] }, 1, 0] } },
      rejected: { $sum: { $cond: [{ $eq: ["$status", "Rejected"] }, 1, 0] } },
      pending: { $sum: { $cond: [{ $eq: ["$status", "Applied"] }, 1, 0] } },
      // days from application to hire (only for hired applications)
      avgDaysToHire: { $avg: { $cond: [{ $eq: ["$status", "Hired"] },
          { $dateDiff: { startDate: "$appliedAt", endDate: { $last: "$statusHistory.at" }, unit: "day" } }, null] } }
  } },
  { $lookup: { from: "companies", localField: "_id", foreignField: "_id", as: "c",
               pipeline: [{ $project: { name: 1, industry: 1, size: 1, verified: 1 } }] } },
  { $unwind: "$c" },
  { $lookup: { from: "jobs", localField: "_id", foreignField: "companyId", as: "jobsPosted",
               pipeline: [{ $count: "n" }] } },
  { $project: {
      _id: 1, company: "$c.name", industry: "$c.industry", size: "$c.size", verified: "$c.verified",
      jobsPosted: { $ifNull: [{ $first: "$jobsPosted.n" }, 0] },
      applications: 1, hires: 1, rejected: 1, pending: 1,
      hireRatePct: { $round: [{ $multiply: [{ $divide: ["$hires", "$applications"] }, 100] }, 2] },
      unprocessedPct: { $round: [{ $multiply: [{ $divide: ["$pending", "$applications"] }, 100] }, 1] },
      avgDaysToHire: { $round: ["$avgDaysToHire", 1] },
      generatedAt: NOW
  } },
  { $merge: { into: "company_hiring_stats", on: "_id", whenMatched: "replace", whenNotMatched: "insert" } }
]);
print(`   company_hiring_stats now holds ${db.company_hiring_stats.countDocuments()} documents (materialised report).`);
print("   Top 10 companies by number of hires:");
printTable(db.company_hiring_stats.find({}, { _id: 0 }).sort({ hires: -1, hireRatePct: -1 }).limit(10).toArray(),
  ["company", "industry", "jobsPosted", "applications", "hires", "hireRatePct", "avgDaysToHire", "unprocessedPct"]);

// ---------------------------------------------------------------------
report(5, "Monthly application trend (2026) with month-over-month growth and 3-month moving average — $setWindowFields");
// ---------------------------------------------------------------------
printTable(db.applications.aggregate([
  { $match: { appliedAt: { $gte: new Date("2025-12-01"), $lt: new Date("2026-12-01") } } },
  { $group: { _id: { $dateTrunc: { date: "$appliedAt", unit: "month" } }, applications: { $sum: 1 },
              hiredLater: { $sum: { $cond: [{ $eq: ["$status", "Hired"] }, 1, 0] } } } },
  { $sort: { _id: 1 } },
  { $setWindowFields: { sortBy: { _id: 1 }, output: {
      prev: { $shift: { output: "$applications", by: -1 } },
      movingAvg3: { $avg: "$applications", window: { documents: [-2, 0] } } } } },
  { $match: { _id: { $gte: new Date("2026-01-01") } } },
  { $project: { _id: 0, month: { $dateToString: { date: "$_id", format: "%Y-%m" } }, applications: 1, hiredLater: 1,
      "growth%": { $round: [{ $multiply: [{ $divide: [{ $subtract: ["$applications", "$prev"] }, "$prev"] }, 100] }, 1] },
      movingAvg3: { $round: ["$movingAvg3", 0] } } }
]).toArray(), ["month", "applications", "growth%", "movingAvg3", "hiredLater"]);

// ---------------------------------------------------------------------
const me = db.candidates.findOne({ email: /\.0@example\.com$/ });
report(6, `Job recommendations for ${me.fullName} (weighted match score)`);
// ---------------------------------------------------------------------
// score = 60% skill overlap + 20% experience fit + 20% salary fit (+ small bonus for same city)
printTable(db.jobs.aggregate([
  { $match: { status: "Open", skillsRequired: { $in: me.skills } } },
  { $addFields: {
      matched: { $setIntersection: ["$skillsRequired", me.skills] },
      expFit: { $cond: [{ $and: [{ $lte: ["$experienceRequired.min", me.experienceYears] },
                                  { $gte: ["$experienceRequired.max", me.experienceYears] }] }, 1, 0] },
      salFit: { $cond: [{ $gte: ["$salary.max", me.expectedSalary] }, 1, 0] },
      cityBonus: { $cond: [{ $in: ["$location.city", [me.location.city, "Remote"]] }, 5, 0] } } },
  { $addFields: { score: { $round: [{ $add: [
      { $multiply: [{ $divide: [{ $size: "$matched" }, { $size: "$skillsRequired" }] }, 60] },
      { $multiply: ["$expFit", 20] }, { $multiply: ["$salFit", 20] }, "$cityBonus"] }, 1] } } },
  { $sort: { score: -1, "salary.max": -1 } },
  { $limit: 8 },
  { $project: { _id: 0, title: 1, company: "$company.name", city: "$location.city", score: 1, matched: 1, "salary.max": 1 } }
]).toArray(), ["score", "title", "company", "city", "salary.max", "matched"]);

// ---------------------------------------------------------------------
report(7, "Salary distribution of open full-time jobs — $bucket");
// ---------------------------------------------------------------------
printTable(db.jobs.aggregate([
  { $match: { status: "Open", employmentType: "Full-time" } },
  { $bucket: { groupBy: "$salary.max", boundaries: [0, 100000, 150000, 200000, 300000, 400000, 600000],
      default: "600k+", output: { jobs: { $sum: 1 }, avgOpenings: { $avg: "$openings" } } } },
  { $project: { _id: 0, lowerBound: "$_id", jobs: 1, avgOpenings: { $round: ["$avgOpenings", 2] } } }
]).toArray().map(b => {
  const bounds = [0, 100000, 150000, 200000, 300000, 400000, 600000];
  const i = bounds.indexOf(b.lowerBound);
  return { "salaryMax range (PKR)": i < 0 ? "600k +" : `${bounds[i] / 1000}k – ${bounds[i + 1] / 1000}k`, jobs: b.jobs, avgOpenings: b.avgOpenings };
}));

// ---------------------------------------------------------------------
report(8, "Admin dashboard in ONE query — $facet");
// ---------------------------------------------------------------------
const dash = db.jobs.aggregate([
  { $match: { status: "Open" } },
  { $facet: {
      totals: [{ $group: { _id: null, openJobs: { $sum: 1 }, openings: { $sum: "$openings" },
                           avgApplicants: { $avg: "$stats.applications" } } }, { $project: { _id: 0 } }],
      byWorkMode: [{ $sortByCount: "$workMode" }],
      byEmploymentType: [{ $sortByCount: "$employmentType" }],
      topCities: [{ $sortByCount: "$location.city" }, { $limit: 5 }],
      mostCompetitive: [{ $project: { _id: 0, title: 1, company: "$company.name",
          applicantsPerOpening: { $round: [{ $divide: ["$stats.applications", "$openings"] }, 1] } } },
        { $sort: { applicantsPerOpening: -1 } }, { $limit: 5 }]
  } }
]).toArray()[0];
const t = dash.totals[0];
print(`   Open jobs: ${t.openJobs} | total openings: ${t.openings} | avg applicants per job: ${t.avgApplicants.toFixed(1)}`);
print("   By work mode:        " + dash.byWorkMode.map(x => `${x._id} ${x.count}`).join(" | "));
print("   By employment type:  " + dash.byEmploymentType.map(x => `${x._id} ${x.count}`).join(" | "));
print("   Top cities:          " + dash.topCities.map(x => `${x._id} ${x.count}`).join(" | "));
print("   Most competitive open jobs:");
printTable(dash.mostCompetitive);

// ---------------------------------------------------------------------
report(9, "Interview analytics: pass rate and average rating by round and mode");
// ---------------------------------------------------------------------
printTable(db.interviews.aggregate([
  { $match: { result: { $in: ["Passed", "Failed", "NoShow"] } } },
  { $group: { _id: { round: "$round", mode: "$mode" }, interviews: { $sum: 1 },
      passed: { $sum: { $cond: [{ $eq: ["$result", "Passed"] }, 1, 0] } },
      noShows: { $sum: { $cond: [{ $eq: ["$result", "NoShow"] }, 1, 0] } },
      avgRating: { $avg: "$feedback.rating" } } },
  { $project: { _id: 0, round: "$_id.round", mode: "$_id.mode", interviews: 1,
      "pass%": { $round: [{ $multiply: [{ $divide: ["$passed", "$interviews"] }, 100] }, 1] },
      "noShow%": { $round: [{ $multiply: [{ $divide: ["$noShows", "$interviews"] }, 100] }, 1] },
      avgRating: { $round: ["$avgRating", 2] } } },
  { $sort: { round: 1, mode: 1 } }
]).toArray(), ["round", "mode", "interviews", "pass%", "noShow%", "avgRating"]);
print(`   Upcoming (scheduled) interviews in the next 14 days: ${db.interviews.countDocuments(
  { result: "Scheduled", scheduledAt: { $gte: NOW, $lt: new Date(NOW.getTime() + 14 * DAY) } })}`);

// ---------------------------------------------------------------------
report(10, "Most successful candidates (2+ offers) — $lookup to candidates");
// ---------------------------------------------------------------------
printTable(db.applications.aggregate([
  { $match: { status: { $in: ["Offered", "Hired"] } } },
  { $group: { _id: "$candidateId", offers: { $sum: 1 }, hired: { $sum: { $cond: [{ $eq: ["$status", "Hired"] }, 1, 0] } } } },
  { $match: { offers: { $gte: 2 } } },
  { $sort: { offers: -1, hired: -1 } },
  { $limit: 8 },
  { $lookup: { from: "candidates", localField: "_id", foreignField: "_id", as: "c",
               pipeline: [{ $project: { fullName: 1, experienceYears: 1, "location.city": 1, skills: { $size: "$skills" } } }] } },
  { $unwind: "$c" },
  { $project: { _id: 0, candidate: "$c.fullName", city: "$c.location.city", experience: "$c.experienceYears",
                skills: "$c.skills", offers: 1, hired: 1 } }
]).toArray(), ["candidate", "city", "experience", "skills", "offers", "hired"]);

// ---------------------------------------------------------------------
report(11, "Read-only VIEW for the public job board: v_open_jobs");
// ---------------------------------------------------------------------
db.v_open_jobs.drop();
db.createView("v_open_jobs", "jobs", [
  { $match: { status: "Open" } },
  { $project: { _id: 1, title: 1, company: "$company.name", category: 1, city: "$location.city", workMode: 1,
                employmentType: 1, salaryRange: { $concat: [{ $toString: "$salary.min" }, " - ", { $toString: "$salary.max" }, " PKR"] },
                skillsRequired: 1, deadline: 1 } }
]);
print(`   View created. It exposes ${db.v_open_jobs.countDocuments()} open jobs without internal fields (companyId, postedBy, stats).`);
printTable(db.v_open_jobs.find({ city: "Faisalabad" }, { _id: 0, title: 1, company: 1, salaryRange: 1, deadline: 1 }).limit(4).toArray());
