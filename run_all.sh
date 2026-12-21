#!/usr/bin/env bash
# Runs the whole project in order and saves every output in results/
# Usage:  ./run_all.sh                      (local MongoDB on 27017)
#         ./run_all.sh "mongodb://host:port"
set -e
URI="${1:-mongodb://127.0.0.1:27017}"
cd "$(dirname "$0")"
mkdir -p results
for s in 01_schema_validation 02_seed_data 03_crud_operations 04_advanced_queries \
         05_aggregation_reports 06_indexing_performance 07_test_cases; do
  echo ">>> $s"
  mongosh "$URI" --quiet "scripts/$s.js" | tee "results/$s.txt"
done
echo "All outputs saved in results/"
