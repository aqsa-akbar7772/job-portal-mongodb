@echo off
REM Runs the whole project in order on Windows and saves outputs in results\
REM Usage: run_all.bat            (local MongoDB on 27017)
cd /d "%~dp0"
if not exist results mkdir results
for %%s in (01_schema_validation 02_seed_data 03_crud_operations 04_advanced_queries 05_aggregation_reports 06_indexing_performance 07_test_cases) do (
  echo ^>^>^> %%s
  mongosh "mongodb://127.0.0.1:27017" --quiet scripts\%%s.js > results\%%s.txt
  type results\%%s.txt
)
echo All outputs saved in results\
pause
