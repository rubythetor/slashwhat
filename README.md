# slashwhat

**Free visual subnet calculator and CIDR planner.**

Split and join subnets interactively with color-coded tables. No signup, no
backend — runs entirely in your browser.

**Live at [slashwhat.net](https://slashwhat.net)**

![slashwhat screenshot](src/img/og-image.png)

## Features

- **Interactive split/join** — click to divide any subnet into two equal halves, click to merge siblings back
- **IPv4 & IPv6** — full dual-stack support with correct address math for both
- **Multiple trees** — add multiple CIDR blocks side by side, each with independent split/join trees
- **Color-coded tables** — 17 themes (Pastel, Neon, Forest, Ocean, and more) across 7 color modes (Sibling, Cousins, Cycle, Alternating, Zebra, Manual, None)
- **VLAN macro language** — auto-assign VLAN IDs with expressions like `100+{o3}`, with 6 built-in presets
- **Naming** — hierarchical name labels with automatic or manual mode and separator inheritance
- **Description & Notes** — per-subnet free-text fields for documenting purpose and details
- **Undo/redo** — 8-level snapshot stack, Ctrl+Z / Ctrl+Shift+Z (Cmd on Mac)
- **Save/load** — JSON configs with schema validation, plus localStorage autosave
- **CSV export** — visible columns with current display settings, formula-injection safe
- **Column controls** — 12 columns, reorderable, individually hideable and restorable
- **Simple/Advanced modes** — clean defaults for beginners, full column control for power users
- **Dark/light themes** — toggle in the header, respects system preference
- **Zero dependencies** — vanilla JS, no framework, no npm runtime dependencies

## Documentation

- [Getting Started](https://slashwhat.net/getting-started.html) — CIDR notation tutorial and first-split walkthrough
- [Documentation](https://slashwhat.net/docs.html) — column reference, VLAN macros, color modes, keyboard shortcuts, save/export
- [Subnetting Strategy](https://slashwhat.net/strategy.html) — real-world recipes for offices, campuses, cloud (AWS/Azure/GCP), and data centers
- [About](https://slashwhat.net/about.html) — how the project was built, architecture, testing, and the Brewery Story

## Quick start

### Prerequisites

- **Git** — [git-scm.com/downloads](https://git-scm.com/downloads)
- **Docker Desktop** — [docker.com/get-started](https://www.docker.com/get-started/) (includes Docker Compose)

### Steps

```sh
# 1. Clone the repository
git clone https://github.com/rubythetor/slashwhat.git
cd slashwhat

# 2. Build and start the container
docker compose up --build -d

# 3. Open in your browser
open http://localhost:8080        # macOS
# xdg-open http://localhost:8080  # Linux
# start http://localhost:8080     # Windows
```

The app is now running. Type a CIDR block (e.g. `10.0.0.0/16`) and start
splitting.

```sh
# Stop the container when done
docker compose down

# Rebuild after making changes to src/
docker compose up --build -d
```

No `npm install`, no build step, no Node.js required for local development.
Source files use native ES modules loaded directly by the browser. Docker
provides nginx to serve the static files — that's all it does.

## Architecture

```text
src/
├── js/
│   ├── core/    Pure logic (subnet math, tree ops, config). No DOM.
│   ├── views/   DOM rendering, scoped updates, dialogs and events.
│   ├── api/     Shared commands, queries, history and revisions.
│   ├── ai/      JSON console for clients without page JavaScript access.
│   └── ui/      Shared theme, page, HTML, toast, mode, and preferences.
├── css/         Source modules plus three production entry bundles.
└── *.html        Planner and guides. The build also renders ai/index.html.
```

All planning runs locally in the browser. Any static file
server can serve the HTML, CSS and JavaScript.

### Browser API and /ai

The editor and the JSON console use the same application instance. In the
planner tab, call `window.slashwhat.help()` for commands and `getSubnets()`
for leaf IDs. The header links to `/ai`, a native HTML console with a required
preview. Instructions opens the script-free `/ai-instructions` guide in a separate tab. Follow Planner or use browser Back and Forward
in the same tab to keep the working plan and its undo/redo stacks. A full reload
can restore the local autosave, but history is in memory only.

Save downloads a restorable JSON configuration. Load validates a local file
and may request a VLAN migration review. Export downloads a CSV report of leaf
subnets using the visible columns. None of these operations uploads the plan.
The browser API exposes the same downloads through `saveConfig()` and
`exportCsv()`, returning the file text and name. Use `loadConfig(configOrJsonText,
{expectedRevision})` for validated replacement. A pending VLAN review requires
a decision before replacement. `reset()` retains the confirmation prompt and clears
history. Call file methods separately from commands. Use `setDisplay` to preview global
column order, visibility, palette, number and range formats, notes and spacing.
The [agent guide](src/ai-instructions/index.html) lists the supported settings.

Both views offer **Share**. After Apply, call `await window.slashwhat.createLink()`
or choose **Copy link**. The per-link snapshot uses native gzip and a versioned
`#p1=` fragment. Anyone with the link can read hidden fields and notes. The
recipient reviews the plan before an undoable replacement. Later edits stay local.
Links over 2,000 characters carry a warning. Use Save for links over 8,000
characters or browsers without gzip. JSON and CSV downloads stay portable.

The discovery files are `/llms.txt`, `/ai/schema.json` and `/ai/examples.json`.
Both Docker and the static build render the agent page from the planner HTML with
`sh ci/build-dist.sh --agent-page`. Scripts with page access can use either view. SlashWhat sends no plan to a model or backend.
An external agent can read what you give it access to.

```js
const api = window.slashwhat;
const current = api.inspect();
const request = {action: "add", cidr: "2001:db8::/63", name: "Site"};
const review = api.propose(request, {expectedRevision: current.revision});
if (!review.proposalId) throw Error(review.error?.message ?? "No changes");
const candidate = api.details(review.proposalId);
// Review candidate and wait for permission before calling apply().
const apply = () => api.apply(review.proposalId);
```

Browser contract v3 supports the same subnet edits as Planner. Choose the
prefix yourself. After applying the example, read the new nodeId with
getSubnets() and propose a split without a prefix to create two /64s.
The console blocks new overlaps unless explicitly allowed for one preview.
Use Full preview to inspect every change. Save and Load still use the same
v3 configuration. Export produces a CSV report of the visible columns except Join.

Use the Docs page’s Browser API tab for field types, error handling and limits.

### Core modules

| Module | Purpose |
|--------|---------|
| `subnet.js` | Subnet class: address math, masks, host counts |
| `splitter.js` | Binary tree model: build, split, merge, traverse |
| `forest.js` | Multi-tree container: add, remove, reorder, overlap detection |
| `naming.js` | Hierarchical name labels and separator inheritance |
| `parse.js` | Input parsing and display formatting |
| `config.js` | Serialize/deserialize forest state for save/load/undo |
| `magic-link.js` | Compact plan snapshots and validated fragment decoding |
| `config-validate.js` | Schema validation for saved config JSON |
| `config-limits.js` | Shared editor/save/load capacity and lossless file encoding |
| `bitmask.js` | Bitwise IP address operations (AND, OR, shifts) |
| `ipv4.js` | IPv4 parsing, formatting, arithmetic |
| `ipv6.js` | IPv6 parsing, formatting, expansion |
| `constants.js` | Shared constants (RFC ranges, reserved blocks) |
| `color-assign.js` | Per-row color assignment from theme palettes |
| `color-themes.js` | 18 color theme definitions and palette lookups |
| `undo.js` | Undo/redo manager with 8-level snapshot stack |
| `vlan-macro.js` | VLAN ID template expansion and preset definitions |

## Testing

```sh
# Run tests with coverage (via Docker, no local Node required)
docker run --rm -v "$(pwd):/app" -w /app node:22-alpine \
  sh ci/test-coverage.sh
```

The unit suite uses `node:test` + `node:assert` with zero dependencies.
The coverage tests require 95% line coverage across all production JavaScript, plus 95% lines
and 90% branches for core logic. An inventory check rejects omitted source
modules. The built About page reports the current test count automatically.
Optional isolated browser checks are documented in `tests/browser/README.md`.

Plans support up to 4,095 total tree nodes (including split parents) and 8 MiB
of JSON. Editing, Save, Load, and autosave share these limits; rejected edits
leave the last valid plan intact. Accepted text is never silently shortened.
`views/layout-state.js` preserves Advanced preferences through Simple mode and
history, while `ui/preferences.js` makes browser preference storage best-effort.
Browser storage quotas can be lower than the file limit; use Save for a portable
backup when the app warns that autosave failed.

## Self-hosting

For a ready-to-run local copy, follow the Docker instructions above.
To host the app elsewhere, serve the generated static files at the site root
over HTTPS. Enable directory indexes for `/ai/` and `/ai-instructions/` and
serve JavaScript modules with a JavaScript MIME type. The sample nginx
configuration shows the response headers. Review the allowed origins for
your own site. The planner works without analytics.

After setup, open the planner and the AI console. Split a sample network,
save it as JSON and load it again. Check that a shared plan opens a preview
before replacing the current plan.

## Credits

This project is 100% written by AI. A network engineer and an AI coding agent
(Claude) built it from scratch using natural language prompts.

Inspired by [davidc.net](https://www.davidc.net/sites/default/subnets/subnets.html).
Also recommends [visualsubnetcalc.com](https://visualsubnetcalc.com).

## License

[MIT](LICENSE) — © 2026 slashwhat
