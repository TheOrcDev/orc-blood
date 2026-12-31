## Summary

<!-- Describe what this pull request changes and why. -->

Issue: #

## Checklist

- [ ] Targets `next` and addresses a single issue
- [ ] `packages/` is untouched
- [ ] Added or updated tests for the change
- [ ] Relevant test suites pass (`node tools/test-packages.mjs ...` shows both `failed=0` and `refused=0`; `node tools/test-cli.mjs ...` ends without failures and without `MISSING`)
- [ ] If shaders changed, `node kit/plain/make-shader.mjs --check` exits 0
- [ ] Looked at a picture (`orc see` on a game outside this repo) when the change can be seen
- [ ] Updated `CHANGELOG.md` under `## Unreleased` (and `kit/README.md` + `skills/orc-blood/references/kit-and-conventions.md` if public `kit` APIs changed)
- [ ] `node tools/guard.mjs` exits 0 (hooks enabled, no `--no-verify`)
- [ ] Deterministic (same input gives bit-identical plays), zero cost when unused, and invalid/`NaN` inputs handled cleanly
- [ ] No generated files, build outputs, or unlisted non-text files committed
