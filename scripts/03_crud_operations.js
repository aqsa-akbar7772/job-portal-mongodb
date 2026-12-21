// =====================================================================
//  03_crud_operations.js — Create, Read, Update, Delete
//  Uses its own demo records (company "Lyallpur Data Labs") so it can be
//  run any number of times; the script cleans up old demo data first.
//
//  The "apply to job" and "delete candidate" operations touch several
//  collections. On a replica set they run inside a multi-document
//  TRANSACTION; on a standalone server they run as ordered steps.
// =====================================================================

db = db.getSiblingDB("jobPortalDB");
const NOW = new Date("2026-12-20T00:00:00Z");
const DAY = 24 * 3600 * 1000;
const line = t => print(`\n${"=".repeat(70)}\n${t}\n${"=".repeat(70)}`);
const show = (label, x) => { print(`\n-- ${label}`); printjson(x); };

const isReplicaSet = (() => { try { return !!db.hello().setName; } catch (e) { return false; } })();
print(`Server mode: ${isReplicaSet ? "replica set (transactions ON)" : "standalone (transactions OFF, ordered steps)"}`);

// runs fn(database) inside a transaction when possible
function withTransaction(fn) {
  if (!isReplicaSet) return fn(db);
  const session = db.getMongo().startSession();
  try {
    session.startTransaction({ readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } });
    const result = fn(session.getDatabase("jobPortalDB"));
    session.commitTransaction();
    return result;
  } catch (e) { session.abortTransaction(); throw e; }
  finally { session.endSession(); }
}

// ---------------- clean previous demo run ----------------
const DEMO_REG = "SECP-999001";
const DEMO_EMAILS = ["hira.nawaz.demo@example.com", "bilal.akhtar.demo@example.com"];
const oldCompany = db.companies.findOne({ registrationNo: DEMO_REG });
if (oldCompany) {
  const oldJobs = db.jobs.find({ companyId: oldCompany._id }, { _id: 1 }).toArray().map(j => j._id);
  db.interviews.deleteMany({ jobId: { $in: oldJobs } });
  db.applications.deleteMany({ jobId: { $in: oldJobs } });
  db.jobs.deleteMany({ companyId: oldCompany._id });
  db.companies.deleteOne({ _id: oldCompany._id });
}
db.candidates.deleteMany({ email: { $in: DEMO_EMAILS } });

// =====================================================================
line("CREATE");
// =====================================================================
const recruiterId = new ObjectId();
const companyRes = db.companies.insertOne({
  name: "Lyallpur Data Labs",
  registrationNo: DEMO_REG,
  industry: "Information Technology",
  size: "51-200",
  website: "https://www.lyallpurdatalabs.pk",
  headquarters: { city: "Faisalabad", country: "Pakistan" },
  verified: true,
  rating: 4.4,
  recruiters: [
    { recruiterId, name: "Sana Qureshi", email: "sana.qureshi@lyallpurdatalabs.pk", designation: "HR Manager" },
    { recruiterId: new ObjectId(), name: "Umar Farooq", email: "umar.farooq@lyallpurdatalabs.pk", designation: "Recruiter" }
  ],
  createdAt: NOW
});
const companyId = companyRes.insertedId;
show("insertOne(company) → insertedId", companyId);

const candRes = db.candidates.insertMany([
  {
    fullName: "Hira Nawaz", email: DEMO_EMAILS[0], phone: "+92-321-4567890",
    location: { city: "Faisalabad", country: "Pakistan" },
    headline: "Junior Data Analyst | Python, MongoDB",
    skills: ["Python", "MongoDB", "Pandas", "SQL", "Power BI"],
    experienceYears: 1,
    education: [{ degree: "BS", field: "Artificial Intelligence", institute: "The University of Faisalabad", graduationYear: 2025, cgpa: 3.62 }],
    workHistory: [{ company: "Textile Analytics", title: "Data Intern", from: new Date("2025-07-01"), to: null }],
    expectedSalary: 110000, preferredWorkMode: "Hybrid",
    resumeUrl: "https://cdn.jobportal.pk/resumes/hira-nawaz.pdf", isActive: true, createdAt: NOW
  },
  {
    fullName: "Bilal Akhtar", email: DEMO_EMAILS[1], phone: "+92-300-7654321",
    location: { city: "Lahore", country: "Pakistan" },
    headline: "Machine Learning Engineer",
    skills: ["Python", "Machine Learning", "TensorFlow", "MongoDB", "Docker"],
    experienceYears: 3,
    education: [{ degree: "BS", field: "Computer Science", institute: "FAST-NUCES", graduationYear: 2023, cgpa: 3.31 }],
    workHistory: [{ company: "Netsol", title: "ML Engineer", from: new Date("2023-08-01"), to: null }],
    expectedSalary: 260000, preferredWorkMode: "Remote", isActive: true, createdAt: NOW
  }
]);
const [hiraId, bilalId] = Object.values(candRes.insertedIds);
show("insertMany(candidates) → insertedIds", candRes.insertedIds);

const jobRes = db.jobs.insertOne({
  companyId,
  company: { name: "Lyallpur Data Labs", industry: "Information Technology" },
  postedBy: recruiterId,
  title: "Junior MongoDB Developer",
  description: "Design MongoDB schemas, write aggregation pipelines and optimise queries with indexes.",
  category: "Software Development",
  skillsRequired: ["MongoDB", "Node.js", "JavaScript", "REST APIs"],
  employmentType: "Full-time",
  workMode: "Hybrid",
  location: { city: "Faisalabad", country: "Pakistan" },
  salary: { min: 90000, max: 140000, currency: "PKR" },
  experienceRequired: { min: 0, max: 2 },
  openings: 2,
  status: "Open",
  postedAt: NOW,
  deadline: new Date(NOW.getTime() + 30 * DAY),
  stats: { applications: 0, views: 0 }
});
const jobId = jobRes.insertedId;
show("insertOne(job) → insertedId", jobId);

// Apply to a job: insert application + increment the job's counter (atomic on a replica set)
function applyToJob(candidateId, jobId, coverLetter) {
  return withTransaction(tdb => {
    const job = tdb.jobs.findOne({ _id: jobId, status: "Open" }, { companyId: 1 });
    if (!job) throw new Error("Job is not open for applications");
    const cand = tdb.candidates.findOne({ _id: candidateId, isActive: true }, { expectedSalary: 1 });
    if (!cand) throw new Error("Candidate not found or inactive");
    const at = new Date();
    const res = tdb.applications.insertOne({
      jobId, candidateId, companyId: job.companyId, status: "Applied", appliedAt: at,
      coverLetter, expectedSalary: cand.expectedSalary,
      statusHistory: [{ status: "Applied", at }], updatedAt: at
    });
    tdb.jobs.updateOne({ _id: jobId }, { $inc: { "stats.applications": 1 } });
    return res.insertedId;
  });
}
const hiraAppId = applyToJob(hiraId, jobId, "I have built MongoDB projects during my BS AI degree.");
const bilalAppId = applyToJob(bilalId, jobId, "Experienced with MongoDB in production ML pipelines.");
show("applyToJob() x2 → application ids", [hiraAppId, bilalAppId]);

// =====================================================================
line("READ");
// =====================================================================
show("findOne candidate by email (uses unique index)",
  db.candidates.findOne({ email: DEMO_EMAILS[0] }, { fullName: 1, skills: 1, "education.institute": 1, _id: 0 }));

show("find jobs of the company, projection + sort",
  db.jobs.find({ companyId }, { title: 1, status: 1, "salary.max": 1, "stats.applications": 1, _id: 0 })
    .sort({ postedAt: -1 }).toArray());

show("find applicants of the job, newest first",
  db.applications.find({ jobId }, { candidateId: 1, status: 1, appliedAt: 1, _id: 0 }).sort({ appliedAt: -1 }).toArray());

show("countDocuments: open jobs in Faisalabad",
  db.jobs.countDocuments({ status: "Open", "location.city": "Faisalabad" }));

// =====================================================================
line("UPDATE");
// =====================================================================
show("updateOne $set + $addToSet (add skill without duplicates)",
  db.candidates.updateOne({ _id: hiraId },
    { $set: { phone: "+92-333-1112223", headline: "Data Analyst | Python, MongoDB, Power BI" },
      $addToSet: { skills: { $each: ["Node.js", "MongoDB"] } } }));   // "MongoDB" already present → ignored

show("updateOne $push embedded education",
  db.candidates.updateOne({ _id: hiraId },
    { $push: { education: { degree: "Intermediate", field: "Pre-Engineering", institute: "Punjab College", graduationYear: 2021, cgpa: 3.8 } } }));

// Move an application through the hiring pipeline: change status + keep an audit trail
function changeApplicationStatus(appId, newStatus, note) {
  const at = new Date();
  return db.applications.findOneAndUpdate(
    { _id: appId, status: { $nin: ["Hired", "Rejected", "Withdrawn"] } },     // final states can't change
    { $set: { status: newStatus, updatedAt: at }, $push: { statusHistory: { status: newStatus, at, note } } },
    { returnDocument: "after", projection: { status: 1, statusHistory: 1, _id: 0 } }
  );
}
show("findOneAndUpdate: shortlist Hira (returns updated doc)", changeApplicationStatus(hiraAppId, "Shortlisted", "Strong MongoDB portfolio"));
changeApplicationStatus(hiraAppId, "Interview", "Technical round booked");

const ivRes = db.interviews.insertOne({
  applicationId: hiraAppId, jobId, candidateId: hiraId, round: 1,
  scheduledAt: new Date(NOW.getTime() + 3 * DAY), mode: "Onsite",
  interviewers: ["Tech Lead", "HR Manager"], durationMins: 60, result: "Scheduled"
});
show("interview scheduled", ivRes.insertedId);

show("updateOne with arrayFilters: promote one embedded recruiter",
  db.companies.updateOne({ _id: companyId },
    { $set: { "recruiters.$[r].designation": "Senior Recruiter" } },
    { arrayFilters: [{ "r.name": "Umar Farooq" }] }));

show("updateOne $inc views + $max (keep highest salary)",
  db.jobs.updateOne({ _id: jobId }, { $inc: { "stats.views": 25 }, $max: { "salary.max": 150000 } }));

show("upsert: create-or-update a company by registration number",
  db.companies.updateOne({ registrationNo: DEMO_REG },
    { $set: { rating: 4.6 }, $setOnInsert: { createdAt: NOW } }, { upsert: true }));

show("updateMany: close every Open job whose deadline has passed",
  db.jobs.updateMany({ status: "Open", deadline: { $lt: NOW } }, { $set: { status: "Closed" } }));

// =====================================================================
line("DELETE");
// =====================================================================
// Bilal withdraws: remove application and keep the counter consistent
function withdrawApplication(appId) {
  return withTransaction(tdb => {
    const app = tdb.applications.findOneAndDelete({ _id: appId, status: "Applied" });
    if (!app) throw new Error("Only un-processed applications can be deleted");
    tdb.jobs.updateOne({ _id: app.jobId }, { $inc: { "stats.applications": -1 } });
    tdb.interviews.deleteMany({ applicationId: appId });
    return app._id;
  });
}
show("withdrawApplication(Bilal) → deleted", withdrawApplication(bilalAppId));
show("job counter after withdraw", db.jobs.findOne({ _id: jobId }, { "stats.applications": 1, _id: 0 }));

// Delete a candidate account with CASCADE (MongoDB has no foreign keys,
// so referential integrity is enforced by the application layer)
function deleteCandidateCascade(candidateId) {
  return withTransaction(tdb => {
    const apps = tdb.applications.find({ candidateId }, { jobId: 1 }).toArray();
    apps.forEach(a => tdb.jobs.updateOne({ _id: a.jobId }, { $inc: { "stats.applications": -1 } }));
    const iv = tdb.interviews.deleteMany({ candidateId });
    const ap = tdb.applications.deleteMany({ candidateId });
    const c = tdb.candidates.deleteOne({ _id: candidateId });
    return { candidates: c.deletedCount, applications: ap.deletedCount, interviews: iv.deletedCount };
  });
}
show("deleteCandidateCascade(Bilal)", deleteCandidateCascade(bilalId));

print("\nDemo records kept for inspection in Compass: company 'Lyallpur Data Labs', candidate 'Hira Nawaz', job 'Junior MongoDB Developer'.");
print("(They are removed automatically the next time this script runs.)");
