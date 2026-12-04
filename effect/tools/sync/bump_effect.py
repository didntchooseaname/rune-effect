#!/usr/bin/env python3
"""Bump the pinned Effect commit (effect, effect/ui and @effect/vitest from pkg.pr.new).

    python3 tools/sync/bump_effect.py              # to the tip of Effect-TS/effect main
    python3 tools/sync/bump_effect.py --sha <sha>  # to a given commit
    python3 tools/sync/bump_effect.py --check-only # report what changed upstream, change nothing

Effect UI lives in the Effect monorepo (`packages/effect/src/ui`, hosts in `packages/ui/*`) and
isn't in an npm release yet, so `rune-effect` pins every `@effect` package to one commit's
pkg.pr.new snapshot. This script:

1. resolves the new commit: the newest on main whose pkg.pr.new snapshot exists for every pinned
   package (snapshots appear after Effect's CI, and not every commit gets one);
2. diffs the **host contract** between the two snapshots: the `.d.ts` of `effect/ui`'s
   Renderer, View, Component, Command, Subscription, Mount and testing modules, which
   `@effect/ui-rune` implements; and lists the upstream commits touching `packages/effect/src/ui`
   and `packages/ui` (the reference hosts) into `target/sync/effect-changes.md`;
3. rewrites the SHA in every package.json, then `bun install`.

Run the checks after (CI does): `bunx tsc -p packages/ui-rune`, `bunx vitest run`,
`cargo test -p rune-effect-js -p rune-effect -p example-counter`.
Python 3.11+, standard library only. Exit 3 when already up to date.
"""
import argparse
import difflib
import io
import json
import os
import re
import subprocess
import sys
import tarfile
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "target" / "sync"
REPO = "https://github.com/Effect-TS/effect"
SNAPSHOT = "https://pkg.pr.new/Effect-TS/effect/{package}@{sha}"
PIN = re.compile(r"https://pkg\.pr\.new/Effect-TS/effect/(@effect/[a-z-]+|effect)@([0-9a-f]{7,40})")
LIMIT = 60_000
CONTRACT = [
    "dist/ui/Renderer.d.ts",
    "dist/ui/View.d.ts",
    "dist/ui/Component.d.ts",
    "dist/ui/Command.d.ts",
    "dist/ui/Subscription.d.ts",
    "dist/ui/Mount.d.ts",
    "dist/ui/testing/TestHost.d.ts",
    "dist/ui/testing/Play.d.ts",
]

def manifests():
    return [p for p in ROOT.glob("**/package.json") if "node_modules" not in p.parts and "target" not in p.parts]

def current_sha():
    shas = {m.group(2) for p in manifests() for m in PIN.finditer(p.read_text())}
    if len(shas) != 1:
        sys.exit(f"expected one pinned Effect commit across package.json files, found {sorted(shas)}")
    return shas.pop()

def pinned_packages():
    return sorted({m.group(1) for p in manifests() for m in PIN.finditer(p.read_text())})

def fetch(url, method="GET"):
    req = urllib.request.Request(url, method=method, headers={"User-Agent": "rune-effect-sync"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()

def has_snapshot(sha, packages):
    try:
        for package in packages:
            fetch(SNAPSHOT.format(package=package, sha=sha), method="HEAD")
    except urllib.error.HTTPError:
        return False
    return True

def recent_commits():
    req = urllib.request.Request(
        "https://api.github.com/repos/Effect-TS/effect/commits?sha=main&per_page=50",
        headers={"User-Agent": "rune-effect-sync", "Accept": "application/vnd.github+json"},
    )
    token = os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    with urllib.request.urlopen(req, timeout=120) as r:
        return [c["sha"] for c in json.load(r)]

def newest_snapshot(old, packages):
    """The newest commit on main, past `old`, with a snapshot of every pinned package."""
    for sha in recent_commits():
        if sha.startswith(old) or old.startswith(sha):
            return None
        if has_snapshot(sha, packages):
            return sha
    return None

def contract(sha):
    data = fetch(SNAPSHOT.format(package="effect", sha=sha))
    files = {}
    with tarfile.open(fileobj=io.BytesIO(data)) as tar:
        for name in CONTRACT:
            member = f"package/{name}"
            try:
                files[name] = tar.extractfile(member).read().decode()
            except KeyError:
                files[name] = ""
    return files

def declarations(text):
    """Only the declarations: doc comments change too often to review."""
    text = re.sub(r"/\*\*.*?\*/", "", text, flags=re.S)
    return [line.rstrip() for line in text.splitlines() if line.strip()]

def upstream_log(old, new):
    try:
        out = subprocess.run(
            ["gh", "api", f"repos/Effect-TS/effect/compare/{old}...{new}", "--jq",
             '.commits[] | select(.commit.message) | "\\(.sha[0:9]) \\(.commit.message | split("\\n")[0])"'],
            capture_output=True, text=True, timeout=120,
        )
        return out.stdout.strip() if out.returncode == 0 else "(gh not available: see the compare view)"
    except FileNotFoundError:
        return "(gh not available: see the compare view)"

def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    ap.add_argument("--sha", help="commit to pin (default: tip of main)")
    ap.add_argument("--check-only", action="store_true")
    args = ap.parse_args(argv)

    old = current_sha()
    packages = pinned_packages()
    if args.sha:
        new = args.sha
        if not has_snapshot(new, packages):
            sys.exit(f"pkg.pr.new has no snapshot of {', '.join(packages)} at {new[:9]}")
    else:
        new = newest_snapshot(old, packages)
        if new is None:
            print(f"Effect at {old[:9]}: no newer commit on main has a snapshot yet")
            return 3
    if new.startswith(old) or old.startswith(new):
        print(f"Effect already at {old[:9]}")
        return 3
    OUT.mkdir(parents=True, exist_ok=True)
    print(f"Effect {old[:9]} → {new[:9]}: diffing the host contract…")
    before, after = contract(old), contract(new)
    report = [f"# Effect {old[:9]} → {new[:9]}", "", f"Compare: {REPO}/compare/{old}...{new}", "", "## Host contract (declarations)", ""]
    changed = False
    for name in CONTRACT:
        diff = list(difflib.unified_diff(declarations(before[name]), declarations(after[name]), f"{old[:9]}/{name}", f"{new[:9]}/{name}", lineterm="", n=1))
        if diff:
            changed = True
            report += [f"### {name}", "", "```diff", *diff, "```", ""]
    if not changed:
        report += ["No declaration changes.", ""]
    report += ["## Upstream commits", "", "```", upstream_log(old, new), "```", ""]
    text = "\n".join(report)
    # A pull request body holds at most 65,536 characters.
    if len(text) > LIMIT:
        (OUT / "effect-changes-full.md").write_text(text)
        text = text[:LIMIT].rsplit("\n", 1)[0] + "\n\n(Truncated: run `python3 tools/sync/bump_effect.py --check-only` for the full report.)\n"
    (OUT / "effect-changes.md").write_text(text)
    print(f"report: {OUT / 'effect-changes.md'}{' (host contract changed)' if changed else ''}")
    if args.check_only:
        return 0
    for p in manifests():
        text = p.read_text()
        updated = PIN.sub(lambda m: m.group(0).replace(m.group(2), new), text)
        if updated != text:
            json.loads(updated)
            p.write_text(updated)
    subprocess.run(["bun", "install"], cwd=ROOT, check=True)
    return 0

if __name__ == "__main__":
    sys.exit(main())
