# Source lineage

Edition: `open-shed-session-05-mcp-v1`.

The stdio client/server, strict schemas, confined reader and 30 baseline test patterns were adapted from the existing `course-production/release-candidate/session-05/lab-candidate` teaching asset. The old hospitality source, tool and cases were replaced with Open Shed rule lookups. No private marking guide or application code is included.

The exact four source texts, identifiers, guide/rules versions and upstream labels were copied from `course-production/open-shed-v1/coach-lab/src/fixtures.mjs`. This lab adds their recorded upstream commit to every result. The source commit is `f20a5c15bfb2b1aa943f61f8b17bcbd27f185c40`; the package does not claim a new inspection of later game code.

The server actually reads the selected `fixtures/*.txt` file. `src/rules.mjs` is the trusted approval inventory, used to label/check content. Tests replace a disk source with different text and show that the real returned bytes change and admission stops; the server does not substitute expected text when a file differs.

Dependency versions and integrity entries are retained from the existing installed legacy lockfile. New authoring/rehearsal used those already installed packages through a local dependency link, without downloads or registry changes. Dependency supply-chain auditing, a fresh network installation and other platforms were not verified.

Only four explanatory teaching rules are present. The deterministic Open Shed engine remains authoritative for moves. This package does not import any game state or perform a move.
