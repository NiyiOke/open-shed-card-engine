# Open Shed Session 5 verification

Authoring date: 29 September 2026. Scope: standalone local MCP teaching asset, not a full course release.

The first source rehearsal used the existing Node 22.14.0 executable on macOS arm64 and existing pinned dependencies, with no network/provider calls, credentials, package downloads or production changes. Setup reported `ready: true`; the 38 core tests passed with zero failed/skipped. Tests include genuine client/server processes and wire frames, four actual disk rule reads, bounded cancellation and unavailable-server failure.

The completed package rehearsal is recorded separately in the trainer-only receipt. The learner practice intentionally starts with 2 passes/1 failure; its reference repair is applied only to a disposable extracted copy. The runtime never imports the practice helper.

Not verified: clean network dependency installation, Windows/Linux execution, beginner timing, real learner understanding, Hub assessment/feedback/resubmission, integrated Coach or game behaviour, hosted authentication, provider/model behaviour, CI or deployment. No real player information is processed.
