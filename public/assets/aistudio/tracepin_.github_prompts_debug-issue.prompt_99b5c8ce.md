---
mode: agent
description: Reproduce, diagnose, fix, and verify a Tracepin bug with a focused regression check.
---

Investigate and fix this Tracepin issue:

**Observed behavior:** ${input:observed:What happened?}
**Expected behavior:** ${input:expected:What should happen?}
**Reproduction:** ${input:reproduction:Steps, route, or test command}
**Evidence:** ${input:evidence:Sanitized error, stack excerpt, or relevant test output}

Follow the repository's `AGENTS.md` and any more specific agent instructions.

1. Check the worktree and inspect the relevant implementation, call sites, and tests. Do not overwrite unrelated changes.
2. Reproduce the issue with the narrowest existing test or a minimal local fixture. If the report is incomplete, inspect for a deterministic reproduction before asking for more detail.
3. Trace the data/control flow to the root cause. Check boundary types and neighboring behavior; do not infer a cause from a stack trace alone.
4. Make the smallest maintainable fix and add or update a focused regression test.
5. Run the focused test, then the directly relevant typecheck or build. Expand verification only if the change crosses app boundaries or the focused checks reveal a wider impact.

Do not expose secrets, `.data/`, raw recordings or unredacted telemetry. Use synthetic data and sanitized evidence. Do not send recordings to external services.

Finish with:

- **Cause:** the verified root cause, or what remains uncertain.
- **Fix:** the behavior changed and the files touched.
- **Verification:** exact commands and pass/fail results.
- **Remaining:** any relevant limitation or follow-up that could not be verified.

Do not claim success for checks you did not run. If the issue cannot be reproduced, report what you inspected and the smallest missing evidence needed to continue; do not make a speculative change.