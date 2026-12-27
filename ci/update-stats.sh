#!/bin/sh
# update-stats.sh — Auto-compute codebase stats and inject into about.html.
# Run during the build step so the about page always shows accurate numbers.
# Replaces placeholder tokens like {{STAT_JS_FILES}} with computed values.

set -eu

DIST="${1:-dist}"
ABOUT="$DIST/about.html"

if [ ! -f "$ABOUT" ]; then
  echo "No about.html found in $DIST, skipping stats update"
  exit 0
fi

# Count source files by type
JS_FILES=$(find src/js -name '*.js' | wc -l | tr -d ' ')
CSS_FILES=$(find src/css -name '*.css' | wc -l | tr -d ' ')
TEST_FILES=$(find tests -name '*.test.js' | wc -l | tr -d ' ')

# Count lines of code (excluding blank lines)
JS_LINES=$(find src/js -name '*.js' -exec cat {} + | grep -cv '^$')
CSS_LINES=$(find src/css -name '*.css' -exec cat {} + | grep -cv '^$')
HTML_LINES=$(find src -maxdepth 1 -name '*.html' -exec cat {} + | grep -cv '^$')
TEST_LINES=$(find tests -name '*.test.js' -exec cat {} + | grep -cv '^$')
CI_LINES=$(find ci -name '*.sh' -exec cat {} + | grep -cv '^$')
TOTAL_LINES=$((JS_LINES + CSS_LINES + HTML_LINES + TEST_LINES + CI_LINES))

# Count core and view modules
CORE_MODULES=$(find src/js/core -name '*.js' | wc -l | tr -d ' ')
VIEW_MODULES=$(find src/js/views -name '*.js' | wc -l | tr -d ' ')

# The runner counts dynamically declared tests accurately, but its failure
# must not be hidden by sed or a fallback count and then published as success.
REPORT=$(mktemp)
trap 'rm -f "$REPORT"' 0
trap 'exit 1' HUP INT TERM
node --test --test-reporter=tap 'tests/*.test.js' > "$REPORT"
TEST_COUNT=$(sed -n 's/^# tests \([0-9][0-9]*\)$/\1/p' "$REPORT")
case "$TEST_COUNT" in
  ''|*[!0-9]*) echo "ERROR: missing test count" >&2; exit 1 ;;
esac
[ "$TEST_COUNT" -gt 0 ] || { echo "ERROR: no tests ran" >&2; exit 1; }

# Portable replacement keeps local verification consistent with Linux CI.
replace_stat() {
  sed "s/{{$1}}/$2/g" "$ABOUT" > "$ABOUT.tmp"
  mv "$ABOUT.tmp" "$ABOUT"
}

# Inject stats into about.html (replace tokens if present)
replace_stat STAT_JS_FILES "$JS_FILES"
replace_stat STAT_CSS_FILES "$CSS_FILES"
replace_stat STAT_TEST_FILES "$TEST_FILES"
replace_stat STAT_JS_LINES "$JS_LINES"
replace_stat STAT_CSS_LINES "$CSS_LINES"
replace_stat STAT_HTML_LINES "$HTML_LINES"
replace_stat STAT_TEST_LINES "$TEST_LINES"
replace_stat STAT_CI_LINES "$CI_LINES"
replace_stat STAT_TOTAL_LINES "$TOTAL_LINES"
replace_stat STAT_CORE_MODULES "$CORE_MODULES"
replace_stat STAT_VIEW_MODULES "$VIEW_MODULES"
replace_stat STAT_TEST_COUNT "$TEST_COUNT"

# A token this script does not know about would ship to users as literal
# "{{STAT_...}}" text, so treat a leftover as a build failure.
if grep -q '{{STAT_' "$ABOUT"; then
  echo "ERROR: unreplaced stat token(s) in $ABOUT:" >&2
  grep -o '{{STAT_[A-Z_]*}}' "$ABOUT" | sort -u >&2
  exit 1
fi

echo "Stats injected: ${JS_FILES} JS files, ${CSS_FILES} CSS files, ${JS_LINES} JS lines, ${TEST_FILES} test files"
