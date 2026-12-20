# EOD Digest — Verification

20 December 2026. Tests use synthetic evaluation data.

| Check | Result | Evidence / limit |
| --- | --- | --- |
| Unit / extraction / adapter tests | 23 passed | `npm test`; includes strict schema, two-attempt cap, failure isolation, CSV, sample preservation and native adapter payloads. Provider responses are mocked. |
| Isolated Worker + D1 integration | 15 passed | `npm run test:integration`; real local SQLite/D1 through Miniflare; outbound Gemini HTTP responses are simulated. |
| TypeScript | Passed | `npm run typecheck`. |
| Production build | Passed | Vinext builds all application and API routes; migrations copied into the deployment output. Final source is rebuilt during packaging. |
| Browser sample import | Passed | Six original rows imported, six validated, 34 known hours, four clients, three blocked, two on track and one absent. |
| Client summaries | Passed | Bright ABA draft includes Thandi and Lerato; copy reports success. |
| Source / JSON review | Passed | Lerato source retains embedded instruction; expected JSON contains scheduling and five hours. This checks fixture presentation, not live-model resistance. |
| Status / search | Passed | Blocked filter shows three rows; WinPharm search narrows to Naledi. |
| Persistence / history | Passed | Reload preserves the selected batch; saved history shows six validated and zero demo tokens/cost. |
| Ownership / security | Passed in integration | Anonymous production API requests rejected; other users cannot read/list/delete a batch; cross-site mutations, malformed bodies and over-limit input rejected. |
| Repeat blockers | Passed in integration | Prior-day matching flags three; same-day imports do not imply repeated days; demo/live histories stay separate. |
| Partial failure | Passed in integration | Valid row persists beside invalid sample or malformed mocked live output. Retry usage is included. |
| Batch deletion | Passed in integration | Owned source rows cascade; inaccessible rows remain inaccessible. |
| Real Gemini / OpenAI / Claude calls | Not performed | No real provider credential supplied. Adapter tests are not a substitute for a live smoke test. |
| Mobile browser / assistive technology | Not performed | Responsive CSS and accessible labels/focus handling are implemented; no actual mobile-device or screen-reader certification claimed. |

## Live smoke test after configuring Gemini

Set GEMINI_API_KEY as a server secret, confirm the model and free-tier eligibility in Google AI Studio, then create a Live LLM batch using the original sample. Review every field and status against the brief, check retry/failure states and token reporting, and confirm the source-instruction row cannot affect another record. Record observed outputs; do not replace them with expected fixtures.

## Review limits

No penetration test or production security certification was performed. Prompt instructions and schema validation reduce risk but cannot prove source truth or guarantee resistance to every instruction attack. A production deployment must retain the trusted identity gateway described in the security document.
