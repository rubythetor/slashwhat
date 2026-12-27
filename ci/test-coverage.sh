#!/bin/sh
# Keep the core branch contract while measuring all shipped JavaScript separately.
set -eu
node --test --experimental-test-coverage --test-coverage-include='src/js/core/*.js' --test-coverage-lines=95 --test-coverage-branches=90 'tests/*.test.js'
report=$(mktemp)
trap 'rm -f "$report"' EXIT HUP INT TERM
node --test --experimental-test-coverage --test-coverage-include='src/js/**/*.js' --test-coverage-lines=95 --test-reporter=spec --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination="$report" 'tests/*.test.js'
node ci/check-coverage-files.js "$report"
