# Security Policy

## Supported versions

The project is pre-release. Only the latest commit on `main` receives fixes.

## Reporting a vulnerability

Please do not open a public issue. Report it privately through GitHub: open the **Security** tab of this repository and choose **Report a vulnerability**.

Include what you can of:

- the affected component (`rune-effect-js`, `rune-effect`, `@effect/ui-rune`, build or sync tooling),
- steps or a minimal app that reproduces it,
- the impact you expect.

You will get an acknowledgement within 7 days. Fixes are coordinated with you, and disclosed once a fix is on `main`, within 90 days at most.

## Scope

In scope: code under `effect/` and the workflows in `.github/workflows/effect-*.yml`.

Report issues in upstream projects to them directly:

- Rune (everything outside `effect/`): [anomalyco/rune](https://github.com/anomalyco/rune/issues)
- Effect and Effect UI: [Effect-TS/effect](https://github.com/Effect-TS/effect/security)
- QuickJS-ng: [quickjs-ng/quickjs](https://github.com/quickjs-ng/quickjs/security)

## Trust model

An app bundle runs with the same trust as the native binary that embeds it. The engine's time budget and heap limit protect the UI from runaway code, they are not a sandbox for untrusted scripts. Do not load JavaScript you would not compile into your app.
