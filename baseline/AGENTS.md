# Open Shed Session 5 learner lab

Read README.md first. Use Node 22.14.0 and the pinned dependencies. Only approved synthetic rule files belong here.

- Runtime is local stdio MCP. No model/provider, network endpoint, credentials, game state or move execution is needed.
- Keep strict tool input/output validation, exact rule/version/content binding, read allowlists, finite timeouts and child cleanup.
- The public core tests must pass; the separate practice helper intentionally starts with a failing test.
- Do not change tests or runtime safeguards to hide a failure. The practice helper is not imported by the server.
- Work only in this learner copy. Do not read trainer-private answers, app source, real player information or secrets.
- No commit, push, deployment, dependency upgrade or publication is part of this exercise.
