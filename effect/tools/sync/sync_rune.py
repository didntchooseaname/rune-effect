#!/usr/bin/env python3
"""Merge anomalyco/rune `dev` into this fork and follow Rune's patch list."""
import argparse
import re
import subprocess
import sys
import tomllib
from pathlib import Path

EFFECT = Path(__file__).resolve().parents[2]
REPO = EFFECT.parent
OUT = EFFECT / "target" / "sync"
UPSTREAM = "https://github.com/anomalyco/rune.git"
BREAKING = re.compile(r"\bbreaking\s*(\([^)]*\))?\s*:", re.I)


def git(*args, check=True):
    r = subprocess.run(["git", *args], cwd=REPO, text=True, capture_output=True)
    if check and r.returncode != 0:
        sys.exit(f"git {' '.join(args)}\n{r.stdout}{r.stderr}")
    return r.stdout.strip()


def report(old, new):
    log = git("log", "--oneline", "--no-decorate", f"{old}..{new}")
    fragments = git("diff", "--name-only", "--diff-filter=A", old, new, "--", "changelog/unreleased").split()
    breaking = [f"- `{f}`: {git('show', f'{new}:{f}').strip()}" for f in fragments if BREAKING.search(git("show", f"{new}:{f}"))]
    breaking += [f"- CHANGELOG.md: {l[1:].strip()}" for l in git("diff", old, new, "--", "CHANGELOG.md").splitlines()
                 if l.startswith("+") and BREAKING.search(l)]
    lines = [f"# Rune {old[:9]} to {new[:9]}", "", f"{len(log.splitlines())} commits, {len(fragments)} changelog fragments.", "",
             "## Breaking", "", *(breaking or ["None marked upstream."]), "", "## Commits", "", "```", log, "```", ""]
    return "\n".join(lines), bool(breaking)


def follow_patches():
    rune = tomllib.loads((REPO / "Cargo.toml").read_text())
    entries = rune.get("patch", {}).get("crates-io", {})
    lines = "".join(f'{k} = {{ path = "../{v["path"]}" }}\n' for k, v in entries.items())
    path = EFFECT / "Cargo.toml"
    text = path.read_text()
    updated = re.sub(r"(\[patch\.crates-io\]\n)(?:[^\[]*)", lambda m: m.group(1) + lines, text, count=1, flags=re.S)
    if updated != text:
        path.write_text(updated)
    subprocess.run(["cargo", "metadata", "--format-version", "1"], cwd=EFFECT, stdout=subprocess.DEVNULL, check=True)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--commit", action="store_true", help="commit the patch-list and lockfile follow-up")
    args = ap.parse_args(argv)
    if "upstream" not in git("remote").split():
        git("remote", "add", "upstream", UPSTREAM)
    git("fetch", "--quiet", "upstream", "dev")
    old, new = git("merge-base", "HEAD", "upstream/dev"), git("rev-parse", "upstream/dev")
    if old == new:
        print(f"already at rune {new[:9]}")
        return 3
    OUT.mkdir(parents=True, exist_ok=True)
    text, breaking = report(old, new)
    (OUT / "rune-changes.md").write_text(text)
    merged = subprocess.run(["git", "merge", "--no-edit", "-m", f"chore(sync): merge rune {new[:9]}", "upstream/dev"], cwd=REPO)
    if merged.returncode != 0:
        git("merge", "--abort", check=False)
        sys.exit("merge conflict: a file outside effect/ was changed in this fork")
    follow_patches()
    if args.commit and git("status", "--porcelain", "--", "effect"):
        git("add", "effect/Cargo.toml", "effect/Cargo.lock")
        git("commit", "-m", "chore(sync): follow rune patch list and lockfile")
    print(f"rune {old[:9]} to {new[:9]}{' (breaking changes upstream)' if breaking else ''}; report in {OUT / 'rune-changes.md'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
