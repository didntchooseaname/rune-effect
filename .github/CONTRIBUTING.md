# Contributing

Thanks for helping. Bug reports, fixes, new elements and platform work are all welcome.

## Setup

```sh
git clone https://github.com/didntchooseaname/rune-effect
cd rune-effect/effect
bun install
cargo test
```

You need [Rust](https://rustup.rs) and [Bun](https://bun.sh); on Linux also `libxkbcommon-dev` and `libwayland-dev`. The toolchain version comes from Rune's `rust-toolchain.toml`.

## Before opening a pull request

Run from `effect/`:

```sh
bun run check
bun run test
cargo clippy --all-targets --no-deps -- -D warnings
cargo test
```

UI changes need a headless test (see `examples/counter/src/tests.rs`). If you change a tag, prop, event or call in `crates/rune-effect/src/protocol/`, regenerate the TypeScript side:

```sh
RUNE_EFFECT_BLESS=1 cargo test -p rune-effect protocol
```

## Ground rules

- Only change files under `effect/` and our files in `.github/`. Everything else is Rune, merged from upstream as is. Problems in Rune go to [anomalyco/rune](https://github.com/anomalyco/rune/issues).
- Keep Rust files under 800 lines and tests in a sibling `tests.rs` or `*_tests.rs`, as Rune does.
- Comments are short, in English, and explain why, not what.
- Commits follow [Conventional Commits](https://www.conventionalcommits.org): `feat:`, `fix:`, `refactor:`, `test:`, `docs:`, `ci:`, `chore:`.
- One topic per pull request. Describe what changed and how you tested it.

## Layout

| Path | Contents |
| --- | --- |
| `effect/crates/rune-effect-js` | Embedded JavaScript engine and web globals |
| `effect/crates/rune-effect` | Rust host: protocol, mirror tree, styles, events |
| `effect/crates/rune-effect-build` | `build.rs` helper that bundles an app |
| `effect/packages/ui-rune` | `@effect/ui-rune`: vocabulary and `RuneHost` |
| `effect/examples` | Example apps with headless tests |
| `effect/tools` | Bundler, app generator, upstream sync |

## License

By contributing you agree that your contributions are licensed under the [MIT License](../effect/LICENSE).
