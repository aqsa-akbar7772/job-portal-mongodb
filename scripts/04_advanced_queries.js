// =====================================================================
//  04_advanced_queries.js — complex data-retrieval requirements
//  Each query answers a real question a job-portal user would ask.
//  Operators used: $and/$or/$in/$nin, ranges, $all, $elemMatch, $size,
//  $expr, $setIntersection, $regex, $exists, dot notation on embedded
//  documents and arrays, projection, sort/skip/limit pagination, distinct.
// =====================================================================

db = db.getSiblingDB("jobPortalDB");
const NOW = new Date("2026-12-20T00:00:00Z");
const DAY = 24 * 3600 * 1000;

function printTable(rows, cols) {
  if (!rows.length) { print("   (no rows)"); return; }
  cols = cols || Object.keys(rows[0]);
  const val = (r, c) => { const v = c.split(".").reduce((o, k) => (o == null ? o : o[k]), r);
    return v instanceof Date ? v.toISOString().slice(0, 10) : Array.isArray(v) ? v.join(", ") : String(v); };
  const w = cols.map(c => Math.min(40, Math.max(c.length, ...rows.map(r => val(r, c).length))));
  const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
  print("   " + cols.map((c, i) => c.padEnd(w[i])).join(" | "));
  print("   " + w.map(n => "-".repeat(n)).join("-+-"));
  rows.forEach(r => print("   " + cols.map((c, i) => cut(val(r, c), w[i]).padEnd(w[i])).join(" | ")));
}
const q = (n, t) => print(`\n${"-".repeat(78)}\nQ${n}. ${t}\n${"-".repeat(78)}`);

// reference candidate used by the "matching" queries (first seeded candidate)
const me = db.candidates.findOne({ email: /\.0@example\.com$/ });
print(`Reference candidate: ${me.fullName} | ${me.location.city} | ${me.experienceYears} yrs | skills: ${me.skills.join(", ")}`);

// ---------------------------------------------------------------------
q(1, "Open Software/AI jobs in Lahore or Islamabad that are Remote or Hybrid and pay at least PKR 250k (max), newest first");
printTable(db.jobs.find({
  status: "Open",
  category: { $in: ["Software Development", "Data Science & AI"] },
  $or: [{ workMode: "Remote" }, { workMode: "Hybrid", "location.city": { $in: ["Lahore", "Islamabad"] } }],
  "salary.max": { $gte: 250000 }
}, { _id: 0, title: 1, "company.name": 1, workMode: 1, "location.city": 1, "salary.max": 1, postedAt: 1 })
  .sort({ postedAt: -1 }).limit(8).toArray(), ["title", "company.name", "workMode", "location.city", "salary.max", "postedAt"]);

// ---------------------------------------------------------------------
q(2, "Jobs that require BOTH MongoDB and Python ($all)");
printTable(db.jobs.find({ skillsRequired: { $all: ["MongoDB", "Python"] } },
  { _id: 0, title: 1, "company.name": 1, skillsRequired: 1, status: 1 }).limit(6).toArray(),
  ["title", "company.name", "status", "skillsRequired"]);
print("   total:", db.jobs.countDocuments({ skillsRequired: { $all: ["MongoDB", "Python"] } }));

// ---------------------------------------------------------------------
q(3, "Candidates with a BS in Computer Science with CGPA >= 3.7 AND 2–5 years of experience ($elemMatch on embedded array)");
const q3 = {
  education: { $elemMatch: { degree: "BS", field: "Computer Science", cgpa: { $gte: 3.7 } } },
  experienceYears: { $gte: 2, $lte: 5 },
  isActive: true
};
printTable(db.candidates.find(q3, { _id: 0, fullName: 1, "location.city": 1, experienceYears: 1, education: { $elemMatch: { degree: "BS" } } })
  .sort({ experienceYears: -1 }).limit(6).toArray().map(c => ({ ...c, cgpa: c.education[0].cgpa, institute: c.education[0].institute })),
  ["fullName", "location.city", "experienceYears", "cgpa", "institute"]);
print("   total:", db.candidates.countDocuments(q3));
print("   NOTE: without $elemMatch, {\"education.degree\":\"BS\",\"education.cgpa\":{$gte:3.7}} could match a BS from");
print("         one element and a 3.7 CGPA from a different element (e.g. the MS). $elemMatch keeps them together.");

// ---------------------------------------------------------------------
q(4, `Open jobs where the reference candidate has at least 3 of the required skills ($expr + $setIntersection)`);
printTable(db.jobs.find({
  status: "Open",
  $expr: { $gte: [{ $size: { $setIntersection: ["$skillsRequired", me.skills] } }, 3] }
}, { _id: 0, title: 1, "company.name": 1, skillsRequired: 1, "location.city": 1 }).limit(6).toArray(),
  ["title", "company.name", "location.city", "skillsRequired"]);

// ---------------------------------------------------------------------
q(5, "Jobs whose salary range fits the reference candidate's expectation and experience");
printTable(db.jobs.find({
  status: "Open",
  "salary.min": { $lte: me.expectedSalary },
  "salary.max": { $gte: me.expectedSalary },
  "experienceRequired.min": { $lte: me.experienceYears },
  "experienceRequired.max": { $gte: me.experienceYears }
}, { _id: 0, title: 1, "company.name": 1, salary: 1, experienceRequired: 1 }).limit(6).toArray(),
  ["title", "company.name", "salary.min", "salary.max", "experienceRequired.min", "experienceRequired.max"]);
print(`   (expected salary PKR ${me.expectedSalary.toLocaleString()}, experience ${me.experienceYears} yrs)`);

// ---------------------------------------------------------------------
q(6, "Open jobs closing in the next 7 days with more than one opening (deadline alert)");
printTable(db.jobs.find({ status: "Open", deadline: { $gte: NOW, $lt: new Date(NOW.getTime() + 7 * DAY) }, openings: { $gt: 1 } },
  { _id: 0, title: 1, "company.name": 1, openings: 1, deadline: 1 }).sort({ deadline: 1 }).limit(8).toArray(),
  ["title", "company.name", "openings", "deadline"]);

// ---------------------------------------------------------------------
q(7, "Pagination: page 3 (10 per page) of open jobs sorted by highest salary");
const page = 3, perPage = 10;
printTable(db.jobs.find({ status: "Open" }, { _id: 0, title: 1, "company.name": 1, "salary.max": 1 })
  .sort({ "salary.max": -1, _id: 1 }).skip((page - 1) * perPage).limit(perPage).toArray(),
  ["title", "company.name", "salary.max"]);

// ---------------------------------------------------------------------
q(8, "Applications that reached the Interview stage in the last 30 days ($elemMatch on statusHistory)");
const q8 = { statusHistory: { $elemMatch: { status: "Interview", at: { $gte: new Date(NOW.getTime() - 30 * DAY) } } } };
print("   count:", db.applications.countDocuments(q8));
printTable(db.applications.find(q8, { _id: 0, status: 1, appliedAt: 1, "statusHistory.status": 1 }).limit(5).toArray()
  .map(a => ({ status: a.status, appliedAt: a.appliedAt, path: a.statusHistory.map(h => h.status).join(" → ") })));

// ---------------------------------------------------------------------
q(9, "Verified companies that have an embedded recruiter with the designation 'HR Manager' and rating >= 4.5");
printTable(db.companies.find({ verified: true, rating: { $gte: 4.5 }, "recruiters.designation": "HR Manager" },
  { _id: 0, name: 1, industry: 1, rating: 1, "headquarters.city": 1 }).sort({ rating: -1 }).limit(6).toArray(),
  ["name", "industry", "headquarters.city", "rating"]);

// ---------------------------------------------------------------------
q(10, "Active candidates with NO resume uploaded ($exists) — to send a reminder");
print("   count:", db.candidates.countDocuments({ isActive: true, resumeUrl: { $exists: false } }));
printTable(db.candidates.find({ isActive: true, resumeUrl: { $exists: false } }, { _id: 0, fullName: 1, email: 1 }).limit(4).toArray());

// ---------------------------------------------------------------------
q(11, "Senior candidates (>= 8 yrs) with a large skill set (>= 8 skills) ($expr + $size)");
printTable(db.candidates.find({ experienceYears: { $gte: 8 }, $expr: { $gte: [{ $size: "$skills" }, 8] } },
  { _id: 0, fullName: 1, experienceYears: 1, headline: 1 }).limit(5).toArray(),
  ["fullName", "experienceYears", "headline"]);

// ---------------------------------------------------------------------
q(12, "Case-insensitive title search for 'machine learning' or 'data scientist' ($regex)");
printTable(db.jobs.find({ title: { $regex: /machine learning|data scientist/i }, status: "Open" },
  { _id: 0, title: 1, "company.name": 1, "location.city": 1 }).limit(6).toArray(),
  ["title", "company.name", "location.city"]);

// ---------------------------------------------------------------------
q(13, "Applications of the reference candidate that are still in progress ($nin) with job titles (manual join of 2 reads)");
const myApps = db.applications.find({ candidateId: me._id, status: { $nin: ["Rejected", "Withdrawn", "Hired"] } },
  { jobId: 1, status: 1, appliedAt: 1 }).toArray();
const titles = Object.fromEntries(db.jobs.find({ _id: { $in: myApps.map(a => a.jobId) } }, { title: 1 })
  .toArray().map(j => [j._id.toHexString(), j.title]));
printTable(myApps.map(a => ({ job: titles[a.jobId.toHexString()], status: a.status, appliedAt: a.appliedAt })));

// ---------------------------------------------------------------------
q(14, "distinct: cities with open jobs, and skills demanded by Cyber Security jobs");
print("   cities:", db.jobs.distinct("location.city", { status: "Open" }).sort().join(", "));
print("   cyber security skills:", db.jobs.distinct("skillsRequired", { category: "Cyber Security" }).sort().join(", "));
