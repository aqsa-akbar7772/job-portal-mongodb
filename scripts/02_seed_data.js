// =====================================================================
//  02_seed_data.js — generates a realistic, REPEATABLE sample dataset
//  (fixed random seed → the same data every run, so results in the
//  report can be reproduced).
//
//   companies     250
//   candidates    20,000
//   jobs          10,000
//   applications  ~150,000
//   interviews    ~50,000
//
//  Run:  mongosh --quiet scripts/02_seed_data.js     (takes ~30-60 s)
//  Smaller run for a slow laptop: change SCALE below to 0.2
// =====================================================================

db = db.getSiblingDB("jobPortalDB");

const SCALE = 1.0;
const N_COMPANIES = Math.round(250 * SCALE);
const N_CANDIDATES = Math.round(20000 * SCALE);
const N_JOBS = Math.round(10000 * SCALE);
const N_APPLICATIONS = Math.round(150000 * SCALE);

// Fixed "today" for the project so that dates and reports are reproducible
const NOW = new Date("2026-12-20T00:00:00Z");
const DAY = 24 * 3600 * 1000;

// ---------------- deterministic random generator (mulberry32) ----------------
let _seed = 20261221;
function rand() {
  _seed |= 0; _seed = (_seed + 0x6D2B79F5) | 0;
  let t = Math.imul(_seed ^ (_seed >>> 15), 1 | _seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const randInt = (a, b) => a + Math.floor(rand() * (b - a + 1));
const pick = arr => arr[Math.floor(rand() * arr.length)];
function pickWeighted(items) {             // items = [[value, weight], ...]
  const total = items.reduce((s, x) => s + x[1], 0);
  let r = rand() * total;
  for (const [v, w] of items) { if ((r -= w) < 0) return v; }
  return items[items.length - 1][0];
}
function sample(arr, k) {                  // k distinct elements
  const copy = arr.slice(); const out = [];
  while (out.length < k && copy.length) out.push(copy.splice(Math.floor(rand() * copy.length), 1)[0]);
  return out;
}
const round1000 = x => Math.round(x / 1000) * 1000;

// ---------------- reference data ----------------
const CITIES = [["Lahore", 24], ["Karachi", 24], ["Islamabad", 18], ["Rawalpindi", 8], ["Faisalabad", 9],
                ["Multan", 5], ["Peshawar", 5], ["Sialkot", 3], ["Hyderabad", 2], ["Quetta", 2]];
const SKILLS = {
  "Software Development": ["JavaScript", "TypeScript", "Node.js", "React", "Angular", "Java", "Spring Boot", "C#",
                           ".NET", "Python", "Django", "PHP", "Laravel", "MongoDB", "MySQL", "PostgreSQL", "Git",
                           "REST APIs", "GraphQL", "Flutter"],
  "Data Science & AI": ["Python", "Machine Learning", "Deep Learning", "TensorFlow", "PyTorch", "Pandas", "NumPy",
                        "SQL", "MongoDB", "Power BI", "Statistics", "NLP", "Computer Vision", "LLMs", "Scikit-learn",
                        "Data Visualization", "Spark"],
  "DevOps & Cloud": ["AWS", "Azure", "GCP", "Docker", "Kubernetes", "Terraform", "Linux", "CI/CD", "Jenkins",
                     "Ansible", "Bash", "Prometheus", "Git", "Networking", "Python"],
  "Cyber Security": ["Network Security", "SIEM", "Penetration Testing", "Linux", "Firewalls", "ISO 27001",
                     "Incident Response", "Python", "Cloud Security", "Vulnerability Assessment", "SOC"],
  "UI/UX Design": ["Figma", "Adobe XD", "Wireframing", "Prototyping", "User Research", "Photoshop", "Illustrator",
                   "HTML", "CSS", "Design Systems", "Usability Testing"],
  "Digital Marketing": ["SEO", "Google Ads", "Facebook Ads", "Content Writing", "Social Media", "Google Analytics",
                        "Email Marketing", "Copywriting", "Canva", "HubSpot"],
  "Finance & Accounting": ["Accounting", "Excel", "QuickBooks", "SAP", "Financial Reporting", "Taxation", "Auditing",
                           "IFRS", "Budgeting", "Power BI"],
  "Human Resources": ["Recruitment", "Payroll", "HRIS", "Employee Relations", "Training", "Labour Law", "Excel",
                      "Performance Management", "Onboarding"],
  "Sales": ["B2B Sales", "Negotiation", "CRM", "Lead Generation", "Salesforce", "Communication", "Cold Calling",
            "Market Research", "Excel"],
  "Customer Support": ["Communication", "Zendesk", "CRM", "Problem Solving", "English", "Urdu", "Call Handling",
                       "Ticketing Systems", "Excel"]
};
const CATEGORY_WEIGHTS = [["Software Development", 28], ["Data Science & AI", 14], ["DevOps & Cloud", 8],
  ["Cyber Security", 5], ["UI/UX Design", 6], ["Digital Marketing", 10], ["Finance & Accounting", 9],
  ["Human Resources", 6], ["Sales", 8], ["Customer Support", 6]];
const TITLES = {
  "Software Development": ["Software Engineer", "Backend Developer", "Frontend Developer", "Full Stack Developer",
                           "Mobile App Developer", "MERN Stack Developer", "Java Developer", ".NET Developer"],
  "Data Science & AI": ["Data Scientist", "Machine Learning Engineer", "Data Analyst", "AI Engineer",
                        "NLP Engineer", "Computer Vision Engineer", "Business Intelligence Analyst"],
  "DevOps & Cloud": ["DevOps Engineer", "Cloud Engineer", "Site Reliability Engineer", "Platform Engineer"],
  "Cyber Security": ["Security Analyst", "SOC Analyst", "Penetration Tester", "Information Security Officer"],
  "UI/UX Design": ["UI/UX Designer", "Product Designer", "UX Researcher", "Graphic Designer"],
  "Digital Marketing": ["Digital Marketing Executive", "SEO Specialist", "Social Media Manager", "Content Writer"],
  "Finance & Accounting": ["Accountant", "Financial Analyst", "Audit Associate", "Tax Consultant"],
  "Human Resources": ["HR Executive", "Talent Acquisition Specialist", "HR Business Partner", "Payroll Officer"],
  "Sales": ["Sales Executive", "Business Development Manager", "Account Manager", "Sales Coordinator"],
  "Customer Support": ["Customer Support Representative", "Call Centre Agent", "Customer Success Associate"]
};
const SALARY_BASE = { // monthly PKR, entry level
  "Software Development": 120000, "Data Science & AI": 140000, "DevOps & Cloud": 150000, "Cyber Security": 140000,
  "UI/UX Design": 100000, "Digital Marketing": 70000, "Finance & Accounting": 80000, "Human Resources": 70000,
  "Sales": 65000, "Customer Support": 55000
};
const CITY_FACTOR = { Lahore: 1.0, Karachi: 1.05, Islamabad: 1.1, Rawalpindi: 0.92, Faisalabad: 0.85,
  Multan: 0.8, Peshawar: 0.8, Sialkot: 0.85, Hyderabad: 0.78, Quetta: 0.78 };
const INDUSTRIES = [["Information Technology", 40], ["Software House", 20], ["Banking & Finance", 10], ["Telecom", 6],
  ["E-commerce", 8], ["Textile", 6], ["Healthcare", 4], ["Education", 3], ["FMCG", 3]];
const COMPANY_WORDS1 = ["Tech", "Data", "Cloud", "Code", "Soft", "Net", "Smart", "Digi", "Info", "Nova", "Pak",
  "Indus", "Ravi", "Margalla", "Crescent", "Zeta", "Bright", "Apex", "Blue", "Green", "Swift", "Prime", "Vertex", "Orbit"];
const COMPANY_WORDS2 = ["Solutions", "Systems", "Labs", "Technologies", "Works", "Logic", "Ventures", "Global",
  "Digital", "Consulting", "Group", "Innovations"];
const FIRST_M = ["Ali", "Ahmed", "Muhammad", "Hassan", "Usman", "Bilal", "Hamza", "Umar", "Saad", "Zain", "Faisal",
  "Imran", "Kashif", "Waleed", "Talha", "Asad", "Shahzaib", "Danish", "Haris", "Abdullah", "Fahad", "Junaid"];
const FIRST_F = ["Ayesha", "Fatima", "Zainab", "Hira", "Maryam", "Sana", "Iqra", "Mahnoor", "Areeba", "Rabia",
  "Noor", "Amna", "Kiran", "Sidra", "Laiba", "Anum", "Hafsa", "Esha", "Mehwish", "Saba"];
const LAST = ["Khan", "Ahmed", "Malik", "Butt", "Chaudhry", "Sheikh", "Qureshi", "Raza", "Hussain", "Iqbal",
  "Javed", "Aslam", "Farooq", "Siddiqui", "Mirza", "Abbasi", "Rana", "Akhtar", "Nawaz", "Tariq", "Saleem", "Anwar"];
const INSTITUTES = ["The University of Faisalabad", "FAST-NUCES", "LUMS", "NUST", "COMSATS", "UET Lahore",
  "University of the Punjab", "GC University Faisalabad", "IBA Karachi", "Air University", "Bahria University",
  "University of Agriculture Faisalabad", "NED University", "Riphah International University"];
const FIELDS_BY_CAT = {
  "Software Development": "Computer Science", "Data Science & AI": "Artificial Intelligence",
  "DevOps & Cloud": "Software Engineering", "Cyber Security": "Cyber Security", "UI/UX Design": "Design",
  "Digital Marketing": "Marketing", "Finance & Accounting": "Accounting & Finance",
  "Human Resources": "Human Resource Management", "Sales": "Business Administration",
  "Customer Support": "Business Administration"
};

function randomDate(from, to) { return new Date(from.getTime() + rand() * (to.getTime() - from.getTime())); }

// =====================================================================
// 1. companies
// =====================================================================
const companies = [];
const usedNames = new Set();
for (let i = 0; i < N_COMPANIES; i++) {
  let name;
  do { name = `${pick(COMPANY_WORDS1)}${pick(COMPANY_WORDS1).toLowerCase()} ${pick(COMPANY_WORDS2)}`; }
  while (usedNames.has(name));
  usedNames.add(name);
  const hqCity = pickWeighted(CITIES);
  const recruiters = [];
  const nRec = randInt(1, 4);
  const slug = name.toLowerCase().replace(/[^a-z]/g, "");
  for (let r = 0; r < nRec; r++) {
    const first = pick(rand() < 0.5 ? FIRST_M : FIRST_F), last = pick(LAST);
    recruiters.push({
      recruiterId: new ObjectId(),
      name: `${first} ${last}`,
      email: `${first}.${last}${r}@${slug}.pk`.toLowerCase(),
      designation: pick(["HR Manager", "Talent Acquisition Lead", "Recruiter", "HR Executive"])
    });
  }
  companies.push({
    _id: new ObjectId(),
    name,
    registrationNo: "SECP-" + String(100000 + i * 37).padStart(6, "0"),
    industry: pickWeighted(INDUSTRIES),
    size: pickWeighted([["1-10", 10], ["11-50", 30], ["51-200", 30], ["201-1000", 20], ["1000+", 10]]),
    website: `https://www.${slug}.pk`,
    headquarters: { city: hqCity, country: "Pakistan" },
    verified: rand() < 0.8,
    rating: Math.round((2.8 + rand() * 2.2) * 10) / 10,
    recruiters,
    createdAt: randomDate(new Date("2022-01-01"), new Date("2024-12-31"))
  });
}

// =====================================================================
// 2. candidates
// =====================================================================
const candidates = [];
const candidatesByCategory = {};   // used so most people apply in their own field
for (let i = 0; i < N_CANDIDATES; i++) {
  const female = rand() < 0.42;
  const first = pick(female ? FIRST_F : FIRST_M), last = pick(LAST);
  const cat = pickWeighted(CATEGORY_WEIGHTS);
  const exp = pickWeighted([[0, 18], [1, 16], [2, 14], [3, 12], [4, 9], [5, 8], [6, 6], [7, 5], [8, 4], [10, 4], [12, 2], [15, 2]]);
  const ownSkills = sample(SKILLS[cat], randInt(3, 9));
  if (rand() < 0.5) ownSkills.push(...sample(["Communication", "Teamwork", "English", "Excel", "Git", "Problem Solving"]
    .filter(s => !ownSkills.includes(s)), randInt(1, 2)));
  const gradYear = 2026 - exp - randInt(0, 1);
  const education = [{
    degree: pickWeighted([["BS", 70], ["BBA", 15], ["Intermediate", 5], ["MS", 10]]),
    field: FIELDS_BY_CAT[cat],
    institute: pick(INSTITUTES),
    graduationYear: gradYear,
    cgpa: Math.round((2.3 + rand() * 1.7) * 100) / 100
  }];
  if (education[0].degree === "MS")
    education.unshift({ degree: "BS", field: FIELDS_BY_CAT[cat], institute: pick(INSTITUTES),
      graduationYear: gradYear - 2, cgpa: Math.round((2.5 + rand() * 1.5) * 100) / 100 });
  const workHistory = [];
  let cursor = new Date(Date.UTC(gradYear, 6, 1));
  let remaining = exp;
  while (remaining > 0) {
    const yrs = Math.min(remaining, randInt(1, 4));
    const to = new Date(cursor.getTime() + yrs * 365 * DAY);
    workHistory.push({ company: `${pick(COMPANY_WORDS1)} ${pick(COMPANY_WORDS2)}`, title: pick(TITLES[cat]),
                       from: cursor, to: remaining - yrs > 0 ? to : null });
    cursor = to; remaining -= yrs;
  }
  const city = pickWeighted(CITIES);
  const doc = {
    _id: new ObjectId(),
    fullName: `${first} ${last}`,
    email: `${first}.${last}.${i}@example.com`.toLowerCase(),
    phone: `+92-3${randInt(0, 4)}${randInt(0, 9)}-${String(randInt(0, 9999999)).padStart(7, "0")}`,
    location: { city, country: "Pakistan" },
    headline: `${pick(TITLES[cat])} | ${exp} yrs experience`,
    skills: [...new Set(ownSkills)],
    experienceYears: exp,
    education,
    workHistory,
    expectedSalary: round1000(SALARY_BASE[cat] * (1 + exp * 0.18) * CITY_FACTOR[city] * (0.85 + rand() * 0.4)),
    preferredWorkMode: pickWeighted([["Onsite", 45], ["Hybrid", 35], ["Remote", 20]]),
    isActive: rand() < 0.93,
    createdAt: randomDate(new Date("2024-01-01"), new Date("2026-11-30"))
  };
  if (rand() < 0.88) doc.resumeUrl = `https://cdn.jobportal.pk/resumes/${doc._id.toHexString()}.pdf`;
  candidates.push(doc);
  (candidatesByCategory[cat] = candidatesByCategory[cat] || []).push(doc);
}

// =====================================================================
// 3. jobs
// =====================================================================
const jobs = [];
for (let i = 0; i < N_JOBS; i++) {
  const comp = pick(companies);
  const cat = pickWeighted(CATEGORY_WEIGHTS);
  const workMode = pickWeighted([["Onsite", 55], ["Hybrid", 28], ["Remote", 17]]);
  const city = rand() < 0.6 ? comp.headquarters.city : pickWeighted(CITIES);
  const expMin = pickWeighted([[0, 30], [1, 25], [2, 20], [3, 12], [5, 10], [8, 3]]);
  const expMax = expMin + randInt(1, 4);
  const empType = pickWeighted([["Full-time", 75], ["Contract", 10], ["Part-time", 5], ["Internship", 10]]);
  let base = SALARY_BASE[cat] * (1 + expMin * 0.2) * CITY_FACTOR[city] * (0.85 + rand() * 0.35);
  if (empType === "Internship") base *= 0.3;
  const salMin = round1000(base);
  const salMax = round1000(base * (1.25 + rand() * 0.35));
  const postedAt = randomDate(new Date("2025-01-01"), new Date("2026-12-15"));
  const deadline = new Date(postedAt.getTime() + randInt(14, 45) * DAY);
  const skills = sample(SKILLS[cat], randInt(3, 7));
  const title = (expMin >= 5 ? "Senior " : expMin === 0 ? (empType === "Internship" ? "Intern " : "Junior ") : "") + pick(TITLES[cat]);
  const status = rand() < 0.02 ? "Draft" : (deadline > NOW ? "Open" : "Closed");
  jobs.push({
    _id: new ObjectId(),
    companyId: comp._id,
    company: { name: comp.name, industry: comp.industry },       // extended reference
    postedBy: pick(comp.recruiters).recruiterId,
    title,
    description: `${comp.name} is hiring a ${title} in ${city}. You will work with ${skills.slice(0, 3).join(", ")} ` +
                 `and collaborate with a ${cat.toLowerCase()} team. ${expMin}-${expMax} years of experience required.`,
    category: cat,
    skillsRequired: skills,
    employmentType: empType,
    workMode,
    location: { city: workMode === "Remote" ? "Remote" : city, country: "Pakistan" },
    salary: { min: salMin, max: salMax, currency: "PKR" },
    experienceRequired: { min: expMin, max: expMax },
    openings: pickWeighted([[1, 60], [2, 20], [3, 10], [5, 7], [10, 3]]),
    status,
    postedAt,
    deadline,
    stats: { applications: 0, views: 0 }
  });
}

// =====================================================================
// 4. applications (+ statusHistory)  &  5. interviews
// =====================================================================
const applications = [];
const interviews = [];
const appKeys = new Set();
const hiredCandidates = new Set();
// popularity: some jobs attract many more applicants (long-tail distribution)
const openable = jobs.filter(j => j.status !== "Draft");
const weights = openable.map(() => Math.pow(rand(), 3) * 10 + 0.2);
const cumulative = []; weights.reduce((s, w, i) => (cumulative[i] = s + w), 0);
const totalW = cumulative[cumulative.length - 1];
function pickJob() {
  const r = rand() * totalW; let lo = 0, hi = cumulative.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (cumulative[mid] < r) lo = mid + 1; else hi = mid; }
  return openable[lo];
}
const PATHS = [
  [["Applied"], 44],
  [["Applied", "Withdrawn"], 2],
  [["Applied", "Rejected"], 20],
  [["Applied", "Shortlisted", "Rejected"], 7],
  [["Applied", "Shortlisted", "Interview", "Rejected"], 5],
  [["Applied", "Shortlisted"], 10],
  [["Applied", "Shortlisted", "Interview"], 6],
  [["Applied", "Shortlisted", "Interview", "Offered"], 2.5],
  [["Applied", "Shortlisted", "Interview", "Offered", "Hired"], 3.5]
];
const INTERVIEWERS = ["Tech Lead", "Engineering Manager", "HR Manager", "CTO", "Team Lead", "Department Head"];

let attempts = 0;
while (applications.length < N_APPLICATIONS && attempts < N_APPLICATIONS * 3) {
  attempts++;
  const job = pickJob();
  // 80% of applicants come from the job's own field, 20% are career-switchers / random applicants
  const cand = rand() < 0.8 && candidatesByCategory[job.category]
    ? pick(candidatesByCategory[job.category])
    : candidates[Math.floor(rand() * candidates.length)];
  const key = job._id.toHexString() + cand._id.toHexString();
  if (appKeys.has(key)) continue;                     // never generate duplicates
  appKeys.add(key);

  const windowEnd = Math.min(job.deadline.getTime(), NOW.getTime());
  const appliedAt = new Date(job.postedAt.getTime() + rand() * (windowEnd - job.postedAt.getTime()));
  // recent applications have not progressed far yet
  let path = pickWeighted(PATHS);
  const ageDays = (NOW - appliedAt) / DAY;
  if (ageDays < 5) path = ["Applied"];
  else if (ageDays < 15 && path.length > 3) path = path.slice(0, 3);

  const history = [];
  let t = appliedAt.getTime();
  for (const st of path) {
    if (history.length) t += randInt(1, 9) * DAY + randInt(0, 23) * 3600 * 1000;
    if (t > NOW.getTime()) t = NOW.getTime() - randInt(1, 20) * 3600 * 1000;
    history.push({ status: st, at: new Date(t) });
  }
  // a person can accept only one job: later offers to an already-hired candidate are declined
  if (path[path.length - 1] === "Hired") {
    if (hiredCandidates.has(cand._id.toHexString())) { path = path.slice(0, -1); history.pop(); }
    else hiredCandidates.add(cand._id.toHexString());
  }
  const status = path[path.length - 1];
  const app = {
    _id: new ObjectId(),
    jobId: job._id,
    candidateId: cand._id,
    companyId: job.companyId,
    status,
    appliedAt,
    expectedSalary: cand.expectedSalary,
    statusHistory: history,
    updatedAt: history[history.length - 1].at
  };
  if (rand() < 0.35) app.coverLetter = `Dear Hiring Manager, I am excited to apply for the ${job.title} role at ${job.company.name}.`;
  applications.push(app);
  job.stats.applications++;

  // interviews for applications that reached the Interview stage
  const ivIdx = path.indexOf("Interview");
  if (ivIdx >= 0) {
    const rounds = randInt(1, 3);
    let when = history[ivIdx].at.getTime();
    for (let r = 1; r <= rounds; r++) {
      when += randInt(1, 6) * DAY;
      const last = r === rounds;
      let result;
      if (!last) result = "Passed";
      else if (status === "Rejected") result = pickWeighted([["Failed", 85], ["NoShow", 15]]);
      else if (status === "Interview") result = when > NOW.getTime() ? "Scheduled" : pickWeighted([["Passed", 60], ["Scheduled", 40]]);
      else result = "Passed";
      const scheduledAt = result === "Scheduled" ? new Date(NOW.getTime() + randInt(1, 14) * DAY + randInt(9, 17) * 3600 * 1000)
                                                 : new Date(Math.min(when, NOW.getTime() - DAY));
      const iv = {
        _id: new ObjectId(), applicationId: app._id, jobId: job._id, candidateId: cand._id,
        round: r, scheduledAt,
        mode: pickWeighted([["Video", 50], ["Onsite", 40], ["Phone", 10]]),
        interviewers: sample(INTERVIEWERS, randInt(1, 3)),
        durationMins: pick([30, 45, 60, 90]),
        result
      };
      if (["Passed", "Failed"].includes(result))
        iv.feedback = { rating: result === "Passed" ? randInt(3, 5) : randInt(1, 3),
                        comments: result === "Passed" ? "Good technical and communication skills." : "Did not meet the technical bar." };
      interviews.push(iv);
    }
  }
}
jobs.forEach(j => { j.stats.views = j.stats.applications * randInt(4, 12) + randInt(0, 200); });

// =====================================================================
// insert in batches
// =====================================================================
function insertBatches(coll, docs, size = 5000) {
  for (let i = 0; i < docs.length; i += size) db[coll].insertMany(docs.slice(i, i + size), { ordered: false });
  print(`  ${coll.padEnd(13)} ${db[coll].countDocuments().toLocaleString()}`);
}
print("Inserting sample data...");
const t0 = Date.now();
insertBatches("companies", companies);
insertBatches("candidates", candidates);
insertBatches("jobs", jobs);
insertBatches("applications", applications);
insertBatches("interviews", interviews);
print(`Done in ${((Date.now() - t0) / 1000).toFixed(1)} s`);

// ---------------- a few well-known demo records used by later scripts ----------------
// (the first candidate / company / job are referenced by name in 03-07)
print("\nDemo records for the other scripts:");
print("  candidate:", candidates[0].fullName, "<" + candidates[0].email + ">");
print("  company  :", companies[0].name, companies[0].registrationNo);
