# Contributing

Create feature branches using `feature/<module>-<task>`.

Use conventional commit messages, for example:

- `feat(auth): add registration endpoint`
- `fix(messages): prevent duplicate delivery`
- `chore: update dependencies`

Open a pull request into `main` and keep CI passing. Shared code is imported from `@securechat/shared`.

## Secret scanning

Install Gitleaks before committing:

- macOS: `brew install gitleaks`
- Linux: download the release binary and place it on `PATH`
- Windows: download the release executable and place it on `PATH`

Husky runs `gitleaks protect --staged --redact` before commits. Commits continue with a warning when Gitleaks is not installed, while CI performs secret scanning.
