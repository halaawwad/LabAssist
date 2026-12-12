# Project analysis

Set `GEMINI_API_KEY` in the backend environment (the root `.env` is loaded by the API). Optionally set `GEMINI_MODEL`; the default is `gemini-3.1-flash-lite`. Never put the key in a `VITE_` variable. The Student Web uses its existing API URL and student sign-in. Open My Project → Components to analyze an idea. Suggestions are generated on demand and are not saved to the BOM.

Recommendations not in the catalog are exact, commercially identifiable models (or fully specified standard passives). The backend checks every identity deterministically, sends generic ones back to Gemini once for correction and reports the rest in `unresolved`; `recommendations` carries manufacturer, model number, specifications and catalog status. Analysis never searches, downloads or generates: a student starts component generation explicitly (`POST /v1/catalog/resolve`), which uses `TAVILY_API_KEY` for source discovery. See `docs/SPRINT-6-PART-1-AI-DISCOVERY.md`.
