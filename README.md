# Job Portal & Recruitment System — MongoDB

**Course:** Advanced Database Management Systems · **Instructor:** M. Waleed Ashraf

**Programme:** BS Software Engineering · Faculty of Information Technology, The University of Faisalabad

**Assessment:** Complex Computing Problem (CCP) — *MongoDB-Based Complex Database Solution*

A MongoDB database for an online job portal (like Rozee.pk or LinkedIn Jobs) where **companies** post **jobs**,
**candidates** apply, recruiters move **applications** through a hiring pipeline, and **interviews** are scheduled.
The project covers data modeling (embedding vs referencing), schema validation, CRUD, advanced queries,
aggregation reports, indexing with `explain()` comparisons, and an automated test suite.

![Database design](docs/database_design.png)

## Results at a glance

| Item | Result |
|---|---|
| Sample dataset | 250 companies · 20,000 candidates · 10,000 jobs · 150,000 applications · 50,705 interviews |
| Validation | `$jsonSchema` + `$expr` business rules on all 5 collections (`validationLevel: strict`) |
| Integrity | 4 unique indexes (no duplicate emails, companies, applications or interview rounds) |
| Performance | 9 indexes; documents examined by the 11-query workload fell from **710,788 to 3,631 (−99.5%)** |
| Biggest gain | A candidate's applications: 150,001 docs scanned → 20, **68 ms → 2 ms** |
| Tests | **40 / 40 passed** (duplicates, invalid data, missing fields, integrity, performance) |

## Project structure

```
job-portal-mongodb/
├── scripts/
│   ├── 01_schema_validation.js     create DB, 5 collections, validators, unique indexes
│   ├── 02_seed_data.js             generate the repeatable sample dataset (fixed seed)
│   ├── 03_crud_operations.js       Create / Read / Update / Delete (+ transactions on a replica set)
│   ├── 04_advanced_queries.js      14 advanced queries
│   ├── 05_aggregation_reports.js   11 aggregation reports, $merge output, a view
│   ├── 06_indexing_performance.js  indexes, before/after explain(), design experiments
│   ├── 07_test_cases.js            40 automated test cases
│   └── 08_export_sample_data.js    export 50 documents per collection to data/
├── data/                           sample documents (Extended JSON) + dataset summary
├── docs/
│   ├── database_design.drawio      editable diagram: open app.diagrams.net → File → Open from → Device
│   ├── database_design.drawio.png  same diagram as a normal image that Draw.io can also edit
│   ├── database_design.png / .svg  exported diagram (view only)
│   └── make_diagram.py             script that produced the diagram
├── results/                        console output of every script + performance.json + test_results.json
├── run_all.sh                      run everything (Linux / macOS / Git Bash)
└── run_all.bat                     run everything (Windows)
```

## How to run

**Requirements:** MongoDB Community Server 7.0 or 8.0, mongosh 2.x. MongoDB Compass is optional and is used for viewing the data.

```bash
# Windows: start MongoDB (it usually runs as a service), then double-click run_all.bat
# Linux / macOS:
./run_all.sh                          # uses mongodb://127.0.0.1:27017
# or run one script at a time:
mongosh --quiet scripts/01_schema_validation.js
mongosh --quiet scripts/02_seed_data.js
...
```

Run the scripts **in order** from the project folder. `01` drops and recreates `jobPortalDB`.
`02` takes about 10–30 seconds. On a slow laptop, set `SCALE = 0.2` in `02_seed_data.js` to load a smaller dataset.

**Transactions (optional):** On a standalone server, the multi-collection operations in `03` run as ordered steps.
On a replica set they run inside a real transaction:
```bash
mongod --replSet rs0 --dbpath <path>      # then in mongosh: rs.initiate()
```

## Design decisions (summary)

| Relationship | Decision | Why |
|---|---|---|
| company → recruiters | **Embed** (≤ 25) | Small, bounded, always shown with the company |
| candidate → education, work history, skills | **Embed** | Owned by the candidate, bounded, read together on the profile page |
| application → status history | **Embed** | Audit trail of ≤ 20 entries, always read with the application |
| company → jobs | **Reference** `jobs.companyId` + snapshot `{name, industry}` | Jobs are queried on their own; the snapshot avoids a `$lookup` on every listing (13 ms vs 37 ms) |
| job ↔ candidate (applications) | **Separate collection** with `jobId` and `candidateId` | Many-to-many and unbounded. Embedding in a job would hit the 16 MB limit at ~55k applications and make "my applications" impossible to index |
| application → interviews | **Reference** | Interviews are queried by date across all applications (recruiter calendar) and can have several rounds |

The full analysis, including requirements, alternatives, reports, the performance study and the test cases, is in the final report.

## Tools

MongoDB Community Server 8.0 · mongosh 2.x · MongoDB Compass · VS Code · Draw.io · Git/GitHub
