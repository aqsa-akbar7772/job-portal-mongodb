// =====================================================================
//  Job Portal & Recruitment System — MongoDB
//  01_schema_validation.js
//  Creates the database, all 5 collections with $jsonSchema validators,
//  and the UNIQUE indexes that enforce data integrity.
//
//  Run:  mongosh --quiet scripts/01_schema_validation.js
//  WARNING: drops and recreates the jobPortalDB database.
// =====================================================================

db = db.getSiblingDB("jobPortalDB");
db.dropDatabase();
print("Dropped and recreated database: jobPortalDB");

// ---------- shared enums (kept in one place so they stay consistent) ----------
const CATEGORIES = [
  "Software Development", "Data Science & AI", "DevOps & Cloud", "Cyber Security",
  "UI/UX Design", "Digital Marketing", "Finance & Accounting", "Human Resources",
  "Sales", "Customer Support"
];
const EMPLOYMENT_TYPES = ["Full-time", "Part-time", "Contract", "Internship"];
const WORK_MODES = ["Onsite", "Remote", "Hybrid"];
const JOB_STATUS = ["Draft", "Open", "Closed"];
const APP_STATUS = ["Applied", "Shortlisted", "Interview", "Offered", "Hired", "Rejected", "Withdrawn"];
const COMPANY_SIZES = ["1-10", "11-50", "51-200", "201-1000", "1000+"];
const EMAIL_PATTERN = "^[a-z0-9._%+-]+@[a-z0-9.-]+\\.[a-z]{2,}$"; // lower-case only

const location = {
  bsonType: "object",
  required: ["city", "country"],
  properties: {
    city: { bsonType: "string", minLength: 2 },
    country: { bsonType: "string", minLength: 2 }
  }
};

// =====================================================================
// 1) companies  — recruiters are EMBEDDED (small, bounded, always read
//                 together with the company)
// =====================================================================
db.createCollection("companies", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      title: "Company",
      required: ["name", "registrationNo", "industry", "size", "headquarters", "verified", "createdAt"],
      properties: {
        name: { bsonType: "string", minLength: 2, maxLength: 120 },
        registrationNo: { bsonType: "string", pattern: "^SECP-[0-9]{6}$",
                          description: "SECP registration number, e.g. SECP-004521" },
        industry: { bsonType: "string" },
        size: { enum: COMPANY_SIZES },
        website: { bsonType: "string", pattern: "^https?://" },
        headquarters: location,
        verified: { bsonType: "bool" },
        rating: { bsonType: ["double", "int"], minimum: 0, maximum: 5 },
        recruiters: {
          bsonType: "array",
          maxItems: 25,                       // keeps the embedded array bounded
          items: {
            bsonType: "object",
            required: ["recruiterId", "name", "email"],
            properties: {
              recruiterId: { bsonType: "objectId" },
              name: { bsonType: "string", minLength: 2 },
              email: { bsonType: "string", pattern: EMAIL_PATTERN },
              designation: { bsonType: "string" }
            }
          }
        },
        createdAt: { bsonType: "date" }
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

// =====================================================================
// 2) candidates — education & work history are EMBEDDED (owned by the
//                 candidate, bounded, displayed on the profile page)
// =====================================================================
db.createCollection("candidates", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      title: "Candidate",
      required: ["fullName", "email", "phone", "location", "skills", "experienceYears", "isActive", "createdAt"],
      properties: {
        fullName: { bsonType: "string", minLength: 3, maxLength: 80 },
        email: { bsonType: "string", pattern: EMAIL_PATTERN },
        phone: { bsonType: "string", pattern: "^\\+92-3[0-9]{2}-[0-9]{7}$",
                 description: "Pakistani mobile format +92-3XX-XXXXXXX" },
        location: location,
        headline: { bsonType: "string", maxLength: 150 },
        skills: { bsonType: "array", minItems: 1, maxItems: 30, uniqueItems: true,
                  items: { bsonType: "string" } },
        experienceYears: { bsonType: ["int", "double"], minimum: 0, maximum: 50 },
        education: {
          bsonType: "array",
          maxItems: 10,
          items: {
            bsonType: "object",
            required: ["degree", "institute", "graduationYear"],
            properties: {
              degree: { enum: ["Intermediate", "BS", "BBA", "MBA", "MS", "PhD"] },
              field: { bsonType: "string" },
              institute: { bsonType: "string" },
              graduationYear: { bsonType: "int", minimum: 1970, maximum: 2035 },
              cgpa: { bsonType: ["double", "int"], minimum: 0, maximum: 4 }
            }
          }
        },
        workHistory: {
          bsonType: "array",
          maxItems: 20,
          items: {
            bsonType: "object",
            required: ["company", "title", "from"],
            properties: {
              company: { bsonType: "string" },
              title: { bsonType: "string" },
              from: { bsonType: "date" },
              to: { bsonType: ["date", "null"] }
            }
          }
        },
        expectedSalary: { bsonType: ["int", "double"], minimum: 0 },
        preferredWorkMode: { enum: WORK_MODES },
        resumeUrl: { bsonType: "string" },
        isActive: { bsonType: "bool" },
        createdAt: { bsonType: "date" }
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

// =====================================================================
// 3) jobs — REFERENCES the company (companyId) and keeps a small
//           "extended reference" snapshot {name, industry} for listings.
//           Cross-field rules use $expr (min <= max, deadline > postedAt).
// =====================================================================
db.createCollection("jobs", {
  validator: {
    $and: [
      {
        $jsonSchema: {
          bsonType: "object",
          title: "Job",
          required: ["companyId", "company", "title", "category", "skillsRequired", "employmentType",
                     "workMode", "location", "salary", "experienceRequired", "openings", "status",
                     "postedAt", "deadline", "stats"],
          properties: {
            companyId: { bsonType: "objectId" },
            company: {
              bsonType: "object",
              required: ["name", "industry"],
              properties: { name: { bsonType: "string" }, industry: { bsonType: "string" } }
            },
            postedBy: { bsonType: "objectId" },
            title: { bsonType: "string", minLength: 3, maxLength: 120 },
            description: { bsonType: "string", maxLength: 5000 },
            category: { enum: CATEGORIES },
            skillsRequired: { bsonType: "array", minItems: 1, maxItems: 20, uniqueItems: true,
                              items: { bsonType: "string" } },
            employmentType: { enum: EMPLOYMENT_TYPES },
            workMode: { enum: WORK_MODES },
            location: location,
            salary: {
              bsonType: "object",
              required: ["min", "max", "currency"],
              properties: {
                min: { bsonType: ["int", "double"], minimum: 0 },
                max: { bsonType: ["int", "double"], minimum: 0 },
                currency: { enum: ["PKR", "USD"] }
              }
            },
            experienceRequired: {
              bsonType: "object",
              required: ["min", "max"],
              properties: {
                min: { bsonType: "int", minimum: 0, maximum: 40 },
                max: { bsonType: "int", minimum: 0, maximum: 40 }
              }
            },
            openings: { bsonType: "int", minimum: 1, maximum: 500 },
            status: { enum: JOB_STATUS },
            postedAt: { bsonType: "date" },
            deadline: { bsonType: "date" },
            stats: {
              bsonType: "object",
              required: ["applications", "views"],
              properties: {
                applications: { bsonType: "int", minimum: 0 },
                views: { bsonType: "int", minimum: 0 }
              }
            }
          }
        }
      },
      // cross-field business rules
      { $expr: { $lte: ["$salary.min", "$salary.max"] } },
      { $expr: { $lte: ["$experienceRequired.min", "$experienceRequired.max"] } },
      { $expr: { $gt: ["$deadline", "$postedAt"] } }
    ]
  },
  validationLevel: "strict",
  validationAction: "error"
});

// =====================================================================
// 4) applications — the many-to-many link between candidates and jobs.
//    Separate collection because it is UNBOUNDED (one popular job can
//    receive thousands of applications). statusHistory is EMBEDDED.
// =====================================================================
db.createCollection("applications", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      title: "Application",
      required: ["jobId", "candidateId", "companyId", "status", "appliedAt", "statusHistory", "updatedAt"],
      properties: {
        jobId: { bsonType: "objectId" },
        candidateId: { bsonType: "objectId" },
        companyId: { bsonType: "objectId" },
        status: { enum: APP_STATUS },
        appliedAt: { bsonType: "date" },
        coverLetter: { bsonType: "string", maxLength: 3000 },
        expectedSalary: { bsonType: ["int", "double"], minimum: 0 },
        statusHistory: {
          bsonType: "array",
          minItems: 1,
          maxItems: 20,
          items: {
            bsonType: "object",
            required: ["status", "at"],
            properties: {
              status: { enum: APP_STATUS },
              at: { bsonType: "date" },
              note: { bsonType: "string" }
            }
          }
        },
        updatedAt: { bsonType: "date" }
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

// =====================================================================
// 5) interviews — REFERENCES the application, job and candidate.
//    Separate because interviews are scheduled/queried by date across
//    all applications (recruiter calendar) and can have several rounds.
// =====================================================================
db.createCollection("interviews", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      title: "Interview",
      required: ["applicationId", "jobId", "candidateId", "round", "scheduledAt", "mode", "result"],
      properties: {
        applicationId: { bsonType: "objectId" },
        jobId: { bsonType: "objectId" },
        candidateId: { bsonType: "objectId" },
        round: { bsonType: "int", minimum: 1, maximum: 5 },
        scheduledAt: { bsonType: "date" },
        mode: { enum: ["Onsite", "Video", "Phone"] },
        interviewers: { bsonType: "array", items: { bsonType: "string" } },
        durationMins: { bsonType: "int", minimum: 10, maximum: 240 },
        result: { enum: ["Scheduled", "Passed", "Failed", "NoShow", "Cancelled"] },
        feedback: {
          bsonType: "object",
          properties: {
            rating: { bsonType: "int", minimum: 1, maximum: 5 },
            comments: { bsonType: "string", maxLength: 1000 }
          }
        }
      }
    }
  },
  validationLevel: "strict",
  validationAction: "error"
});

// =====================================================================
// UNIQUE indexes = integrity rules (no duplicate records)
// (performance indexes are created later in 06_indexing_performance.js
//  so that we can measure "before" vs "after")
// =====================================================================
db.companies.createIndex({ registrationNo: 1 }, { unique: true, name: "uq_company_regNo" });
db.candidates.createIndex({ email: 1 }, { unique: true, name: "uq_candidate_email" });
db.applications.createIndex({ jobId: 1, candidateId: 1 }, { unique: true, name: "uq_application_job_candidate" });
db.interviews.createIndex({ applicationId: 1, round: 1 }, { unique: true, name: "uq_interview_app_round" });

print("\nCollections created with validators:");
db.getCollectionInfos().forEach(c =>
  print(`  - ${c.name.padEnd(13)} validationLevel=${c.options.validationLevel}, action=${c.options.validationAction}`));
print("\nUnique (integrity) indexes:");
["companies", "candidates", "applications", "interviews"].forEach(c =>
  db[c].getIndexes().filter(i => i.unique).forEach(i => print(`  - ${c}.${i.name} ${JSON.stringify(i.key)}`)));
