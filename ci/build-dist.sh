#!/bin/sh
# build-dist.sh — Bundle and minify src/ into dist/ for deployment.
# Copies the full src/ tree, bundles page JS entrypoints via esbuild, and
# produces three shared/page-specific CSS bundles.
# HTML, images, and other assets are copied unchanged.
# Content hashes are injected into filenames so nginx immutable caching
# never serves stale assets.

set -eu

# Render both URLs from one planner document. Docker uses this same filter
# without Node, and CI runs it after stamping the version and hashing assets.
agent_page() {
  sed -E '
    s|<title>.*</title>|<title>SlashWhat — AI agent interface</title>|
    s@(<meta (name="description"|property="og:description"|name="twitter:description") content=").*">@\1Plan IPv4 and IPv6 subnets using local JavaScript or JSON commands.">@
    s@(<meta (property="og:title"|name="twitter:title") content=").*">@\1SlashWhat — AI agent interface">@
    s@href="https://slashwhat.net/"@href="https://slashwhat.net/ai"@
    s@content="https://slashwhat.net/"@content="https://slashwhat.net/ai"@
    s@((href|src)=")(assets/|css/|js/|img/|[a-z-]+\.html)@\1/\3@g
    s|<body>|<body class="ai-mode">|
    s|id="ai-link" [^>]*>AI</a>|id="ai-link" href="/">Planner</a>|
    s|href="#splitter-table-container" class="skip-link">Skip to table|href="#ai-panel" class="skip-link">Skip to console|
    /id="ai-panel"/s/ hidden>/>/
    /id="splitter"/s/>/ hidden>/
  '
}

if [ "${1:-}" = --agent-page ]; then
  agent_page
  exit 0
fi

DIST="dist"

rm -rf "$DIST"
cp -r src "$DIST"

# Stamp the version from the latest git tag into the footer.
# In local dev the HTML says "dev"; in CI this becomes the real tag (e.g. "v1.0.0").
# A shallow checkout may omit tags.
VERSION=$(git describe --tags --abbrev=0 2>/dev/null || echo "dev")
# Git tag names can contain HTML and sed metacharacters; neither belongs in
# the version label. Fail before interpolation rather than publishing markup.
case "$VERSION" in
  *[!A-Za-z0-9._+-]*|'') echo "ERROR: unsafe version label" >&2; exit 1 ;;
esac
echo "Version: $VERSION"
sed "s|>dev</span>|>$VERSION</span>|" "$DIST/index.html" > "$DIST/index.tmp"
mv "$DIST/index.tmp" "$DIST/index.html"

COPYRIGHT='/*! (c) 2026 slashwhat. MIT License. */'

# Bundle all JS into a single file — esbuild resolves ES module imports
# at build time, so production serves one
# request instead of ~40. Source files stay as native ES modules for local dev.
esbuild "$DIST/js/main.js" --bundle --minify --format=esm \
  --banner:js="$COPYRIGHT" --outfile="$DIST/js/_bundle.js"
mv "$DIST/js/_bundle.js" "$DIST/js/main.js"

# Preserve raw source files for the about page's code viewer before cleanup.
mkdir -p "$DIST/source/js"
cp -r src/js/api "$DIST/source/js/api"
cp -r src/js/ai "$DIST/source/js/ai"
cp -r src/js/core "$DIST/source/js/core"
cp -r src/js/views "$DIST/source/js/views"
cp -r src/js/ui "$DIST/source/js/ui"

# Bundle secondary-page scripts BEFORE deleting individual modules.
# These files use ES module imports (e.g. page-utils.js), so esbuild must
# resolve and inline those imports while the full module tree is still present.
for standalone in about.js page-shell.js; do
    esbuild "$DIST/js/$standalone" --bundle --minify --format=esm \
      --banner:js="$COPYRIGHT" --allow-overwrite --outfile="$DIST/js/$standalone"
done

# Remove individual module files now inlined into the bundles.
# Keep page entry scripts — each is referenced directly from HTML.
find "$DIST/js" -name '*.js' \
  ! -name 'main.js' \
  ! -name 'about.js' \
  ! -name 'page-shell.js' \
  -delete
find "$DIST/js" -type d -empty -delete

# Bundle three CSS entrypoints so pages load shared + page-specific styles only.
for stylesheet in shared.css app.css guide.css; do
  esbuild "$DIST/css/$stylesheet" --bundle --minify \
    --banner:css="$COPYRIGHT" --allow-overwrite --outfile="$DIST/css/$stylesheet"
done

# Component files remain readable in src/ but production only ships bundles.
find "$DIST/css" -name '*.css' \
  ! -name 'shared.css' \
  ! -name 'app.css' \
  ! -name 'guide.css' \
  -delete

css_count=$(find "$DIST/css" -name '*.css' | wc -l | tr -d ' ')
if [ "$css_count" -ne 3 ]; then
  echo "ERROR: expected 3 production CSS bundles, found $css_count"
  exit 1
fi

# --- Auto-compute about page stats ---
sh ci/update-stats.sh "$DIST"

# --- Content hashing ---
# Rename minified assets with content hashes and update all HTML references.
# The content hash IS the cache buster.

# Do not let a successful cut hide a failed hashing command under POSIX sh.
hash_file() {
  digest=$(sha256sum "$1") || return 1
  digest=${digest%% *}
  [ "${#digest}" -eq 64 ] || return 1
  printf '%.8s\n' "$digest"
}

# Hash and rename JS files, updating references in all HTML files.
for js in "$DIST/js"/*.js; do
  base=$(basename "$js" .js)
  hash=$(hash_file "$js")
  hashed="${base}-${hash}.js"
  mv "$js" "$DIST/js/${hashed}"
  # Replace references like js/main.js → js/main-HASH.js
  for html in "$DIST"/*.html; do
    sed "s|js/${base}\.js[^\"]*|js/${hashed}|g" "$html" > "$html.tmp"
    mv "$html.tmp" "$html"
  done
done

# Hash and rename CSS files, updating references in all HTML files.
for css in "$DIST/css"/*.css; do
  base=$(basename "$css" .css)
  hash=$(hash_file "$css")
  hashed="${base}-${hash}.css"
  mv "$css" "$DIST/css/${hashed}"
  # Replace references like css/shared.css → css/shared-HASH.css
  for html in "$DIST"/*.html; do
    sed "s|css/${base}\.css[^\"]*|css/${base}-${hash}.css|g" "$html" > "$html.tmp"
    mv "$html.tmp" "$html"
  done
done

# A real directory index works on static servers without a catch-all.
agent_page < "$DIST/index.html" > "$DIST/ai/index.html"
grep -q 'id="ai-panel" aria-label="SlashWhat console" tabindex="-1">' "$DIST/ai/index.html"
grep -q 'id="splitter".* hidden>' "$DIST/ai/index.html"

# Print size comparison so the build log shows the savings
src_bytes=$(find src -type f \( -name '*.js' -o -name '*.css' \) -exec cat {} + | wc -c | tr -d ' ')
# Count only shipped bundles; the optional About source viewer intentionally
# publishes readable source copies that are not part of initial page delivery.
dist_bytes=$(find "$DIST/js" "$DIST/css" -type f \( -name '*.js' -o -name '*.css' \) -exec cat {} + | wc -c | tr -d ' ')

echo ""
echo "=== Build Summary ==="
echo "  Source JS+CSS: ${src_bytes} bytes"
echo "  Minified:      ${dist_bytes} bytes"

if [ "$src_bytes" -gt 0 ]; then
  saved=$((src_bytes - dist_bytes))
  pct=$((saved * 100 / src_bytes))
  echo "  Saved:         ${saved} bytes (${pct}%)"
fi

echo "  Output:        ${DIST}/"
echo "  Hashed assets: $(ls "$DIST"/js/*.js "$DIST"/css/*.css 2>/dev/null | wc -l | tr -d ' ') files"
echo "=== Build Complete ==="
