## Summary

<!-- Briefly describe what this pull request changes and why. -->

Closes #

## Type of Change

- [ ] Bug fix (non-breaking change that fixes an issue)
- [ ] New feature (non-breaking change that adds functionality)
- [ ] Performance optimization
- [ ] Refactor / code quality improvement
- [ ] Documentation or localization update
- [ ] Tests / CI / build tooling

## Key Changes

-
-

## Screenshots / Screen Recordings (if UI changed)

<!-- Include before/after screenshots or short clips for desktop and/or mobile UI changes. -->

## Verification Checklist

- [ ] Read [CONTRIBUTING.md](CONTRIBUTING.md) and agree to [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- [ ] Ran `bun run verify` (`bun run typecheck && bun test && bun run build:web`) and all checks exit with code `0`
- [ ] Added or updated unit tests (using isolated temp `DATA_DIR` for any SQLite tests)
- [ ] Bumped `"version"` in `package.json`
- [ ] Updated `CHANGELOG.md` and ran `bun run sync:changelog` so `docs/docs/reference/changelog/index.html` stays in sync
- [ ] Updated `README.md` / `docs/` / `shared/i18n/locales/` if user-facing behavior, commands, settings, or UI strings changed
- [ ] Verified no `data/` files, secrets, or unrelated changes are included in the diff
