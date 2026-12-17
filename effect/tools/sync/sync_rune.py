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
LIMIT = 60000
BREAKING = re.compile(r"\bbreaking\s*(\([^)]*\))?\s*:", re.I)


def git(*args, check=True):
    r = subprocess.run(["git", *args], cwd=REPO, text=True, capture_output=True)
    if check and r.returncode != 0:
        sys.exit(f"git {' '.join(args)}\n{r.stdout}{r.stderr}")
    return r.stdout.strip()


def clip(text, limit=600):
    text = " ".join(text.split())
    return text if len(text) <= limit else text[: limit - 3] + "..."


def report(old, new):
    log = git("log", "--oneline", "--no-decorate", f"{old}..{new}").splitlines()
    fragments = git("diff", "--name-only", "--diff-filter=A", old, new, "--", "changelog/unreleased").split()
    breaking = [f"- `{f}`: {clip(git('show', f'{new}:{f}'))}" for f in fragments if BREAKING.search(git("show", f"{new}:{f}"))]
    breaking += [f"- CHANGELOG.md: {clip(l[1:])}" for l in git("diff", old, new, "--", "CHANGELOG.md").splitlines()
                 if l.startswith("+") and BREAKING.search(l)]
    head = [f"# Rune {old[:9]} to {new[:9]}", "", f"Compare: {UPSTREAM.removesuffix('.git')}/compare/{old}...{new}", "",
            f"{len(log)} commits, {len(fragments)} changelog fragments.", "", "## Breaking", "", *(breaking or ["None marked upstream."]),
            "", "## Commits", "", "```"]
    # A pull request body holds at most 65,536 characters.
    budget = LIMIT - len("\n".join(head)) - 200
    shown = []
    for line in log:
        budget -= len(line) + 1
        if budget < 0:
            break
        shown.append(line)
    rest = [f"... and {len(log) - len(shown)} more"] if len(shown) < len(log) else []
    return "\n".join([*head, *shown, *rest, "```", ""]), bool(breaking)


PATCHES = "# Rune's [patch.crates-io] list (a dependency's patches don't apply to other workspaces).\n[patch.crates-io]\n"
# The block this script owns: its comment, header and entries, up to the next table or the end.
PATCH_BLOCK = re.compile(r"\n*(?:# Rune's \[patch\.crates-io\][^\n]*\n)?\[patch\.crates-io\]\n[^\[]*", re.S)


def follow_patches():
    """Mirror Rune's `[patch.crates-io]` into effect/Cargo.toml; drop the block when Rune has none."""
    rune = tomllib.loads((REPO / "Cargo.toml").read_text())
    entries = rune.get("patch", {}).get("crates-io", {})
    if any(set(v) != {"path"} for v in entries.values()):
        sys.exit(f"Rune patches a crate other than by path; extend follow_patches: {entries}")
    path = EFFECT / "Cargo.toml"
    text = path.read_text()
    updated = PATCH_BLOCK.sub(lambda m: "\n\n" if m.end() < len(text) else "\n", text, count=1).rstrip("\n") + "\n"
    if entries:
        updated += "\n" + PATCHES + "".join(f'{k} = {{ path = "../{v["path"]}" }}\n' for k, v in entries.items())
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
