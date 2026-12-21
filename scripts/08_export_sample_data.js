// =====================================================================
//  08_export_sample_data.js — writes a small sample of every collection
//  to data/*.json (Extended JSON arrays) so the dataset can be viewed on
//  GitHub or imported with Compass (Add Data → Import JSON) or:
//    mongoimport --db jobPortalDB --collection jobs --jsonArray --file data/jobs.sample.json
//  The FULL dataset is always re-created by 02_seed_data.js (fixed seed).
// =====================================================================
db = db.getSiblingDB("jobPortalDB");
const fs = require("fs");
if (!fs.existsSync("data")) fs.mkdirSync("data");
const N = 50;
["companies", "candidates", "jobs", "applications", "interviews"].forEach(c => {
  const docs = db[c].find().sort({ _id: 1 }).limit(N).toArray();
  fs.writeFileSync(`data/${c}.sample.json`, EJSON.stringify(docs, null, 2, { relaxed: false }));
  print(`data/${c}.sample.json  (${docs.length} documents)`);
});
const counts = {};
["companies", "candidates", "jobs", "applications", "interviews"].forEach(c => (counts[c] = db[c].countDocuments()));
fs.writeFileSync("data/dataset_summary.json", JSON.stringify({ generatedBy: "scripts/02_seed_data.js", seed: 20261221, counts }, null, 2));
print("data/dataset_summary.json");
