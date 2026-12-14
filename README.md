# TaniPlan — Planting Desk for Small Farms

An open agentic website built for the
[Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/)
(Cognizant × MIT NANDA × Mozilla × AWS), conforming to the
[Worldwide Agentic Web MVP Profile 0.3](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md).

TaniPlan helps small farmers and extension workers plan planting:
choose a crop, a coarse region, a plot size and a date, and a network of
browser agents reads live weather, computes seed, fertilizer, water and
budget needs with deterministic site actions, and asks a peer rain desk on a
second origin to judge the planting window. Code decides every number;
the model only explains. Private context (farm name, budget cap) never
leaves the visitor's browser.

## What is in this repository

| Path | What it is |
|---|---|
| `site/` | The TaniPlan agentic website (static bundle): `agent-manifest.json`, `taniplan.network.json`, `links.json`, runtime, UI, crop dataset |
| `peer/` | CuacaDesk, the peer rain-desk agentic website (second origin) |
| `site/runtime/runtime.js` | Original dependency-free runtime: validation, local deterministic engine, BYOK tool loop, consent, peer loading, MCP client, sly_data filtering, budgets, hash-chained receipts |
| `site/runtime/site-actions.js` | Registered local site actions (Open-Meteo forecast, crop lookup, input math, budget math, confirmed save) |
| `validator/validate.mjs` | Zero-dependency conformance checker for static agentic bundles — shared for the community |
| `tests/` | Test suite (32 checks) + a tiny CORS static server for local two-origin testing |
| `SPEC-CHECKLIST.md` | Pass/fail checklist mapped to spec sections |
| `CONCEPT.md` | Concept selection and rationale |
| `PLAN.md` | Schedule to the 11 Jan 2027 deadline, hosting plan, video script |

## Run locally

Requires Node.js 22+ (no dependencies to install).

```sh
node tools/build.mjs            # copy shared runtime into the peer bundle + validate
node tests/run-tests.mjs        # full test suite
node tests/static-server.mjs site 8080 &
node tests/static-server.mjs peer 8081 &
```

Open http://127.0.0.1:8080/ and build a plan. For the local peer demo,
set the peer URL in the "Load a peer network" box to
`http://127.0.0.1:8081/cuaca_desk`, or edit `site/links.json` to that URL
before serving (loopback HTTP is allowed for local development by the spec).

Validate any bundle:

```sh
node validator/validate.mjs site peer
```

## How it maps to the spec

- **Portable network (Tenet 1):** `taniplan.network.json` is a fully resolved
  JSON serialization of the Neuro SAN data model: four agents with JSON
  Schema inputs, instructions, toolbox site actions, and explicit
  `allow.sly_data` rules. No includes, no substitutions, no credentials.
- **Browser execution (Tenet 2):** the runtime validates before any model
  call, runs the agent loop with finite budgets, dispatches registered site
  actions after schema validation, confirms writes with the visitor, and
  loads peer networks by exact manifest name match after a consent card
  that names the origin, purpose and request preview.
- **Pluggable inference (Tenet 3):** default path is a local deterministic
  engine (no key, works on a phone). Visitors may bring an
  OpenAI-compatible key (default router: hosted Otari,
  `https://api.otari.ai/api/v1`, model `alibaba/qwen3.8-flash`). The key is
  stored only on this origin and sent only to the chosen router.
- **Privacy & safety:** sly_data is deny-by-default; the peer receives only
  crop name, coarse region, rain series and water need. Every run produces
  an observable trace and a SHA-256 hash-chained receipt. Invalid networks,
  denied origins and over-budget runs stop with visible errors.
- **MCP:** the runtime includes an MCP client (initialize, tools/list,
  tools/call over HTTP JSON-RPC) gated by the same consent flow.

## Data honesty

Weather is live from the public [Open-Meteo](https://open-meteo.com) API
(no key). Crop figures are general planning ranges stored in
`site/data/crops.json` as editable assumptions — TaniPlan is a planning
aid, not official agronomy advice. Verify locally before spending.

## License

MIT. The runtime and validator are original work for this challenge;
the spec and format references belong to their respective owners.
