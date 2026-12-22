#!/usr/bin/env python3
"""List GPUI's recent commits that an app's user could feel, as Markdown.

    python3 tools/watch/gpui.py [--days 7] [--out FILE]

Reads the commits of https://github.com/zed-industries/gpui and the newest version on crates.io.
Commits are kept by what their title says: speed, frames, text, scrolling, input, animation, memory.
Python 3.11+, standard library only. Uses GH_TOKEN when set. Exit 3 when there is nothing to say.
"""
import argparse
import datetime
import json
import os
import re
import sys
import urllib.request

REPO = "zed-industries/gpui"
TOPICS = {
    "Speed and memory": r"perf|faster|speed|latency|cache|caching|retain|reuse|alloc|memory|batch|throttl|power|battery|idle|benchmark",
    "Frames and drawing": r"frames?\b|vsync|present(?:ation|ed)?\b|render|draw|paint|scene|shader|gpu\b|blur|shadow|paths?\b|layout",
    "Motion and input": r"anim|transition|spring|scroll|gesture|touch|drag|input|ime|keyboard|pointer|hover",
    "Text": r"text|font|glyph|shap|emoji|wrap",
}
# Titles about these say nothing of what a person sees, whatever else they mention.
SKIP = r"^(release_notes|docs?|ci|test|tests|chore|build)\b|\btests?\b|\bbump\b"


def get(url, token=None):
    headers = {"User-Agent": "effect-gpui-watch", "Accept": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=30) as r:
        return json.load(r)


def commits(since, token):
    out = []
    for page in range(1, 11):
        got = get(f"https://api.github.com/repos/{REPO}/commits?since={since}&per_page=100&page={page}", token)
        out += [(c["sha"], c["commit"]["message"].split("\n")[0]) for c in got]
        if len(got) < 100:
            break
    return out


def sorted_by_topic(found):
    """Each commit under the first topic its title names; titles that name none are left out."""
    topics = {name: [] for name in TOPICS}
    for sha, title in found:
        if re.search(SKIP, title, re.I):
            continue
        # Without the crate it starts with, which holds "gpu" and often "renderer".
        said = re.sub(r"^[\w, ]+: ", "", title)
        for name, words in TOPICS.items():
            if re.search(rf"\b(?:{words})", said, re.I):
                topics[name].append((sha, title))
                break
    return {name: list_ for name, list_ in topics.items() if list_}


def markdown(topics, total, version, updated, since):
    kept = sum(map(len, topics.values()))
    lines = [
        f"## GPUI since {since}",
        "",
        f"{kept} of {total} commits, by what their title says. Newest release: {version} ({updated}).",
        "Compare with `effect/docs/gpui-parity.md`, and measure before following.",
        "",
    ]
    for name, list_ in topics.items():
        # In a code block, titles written elsewhere mention nobody and link to nothing.
        lines += [f"### {name}", "", "```", *(f"{sha[:10]} {title.replace('`', chr(39))}" for sha, title in list_), "```", ""]
    lines.append(f"https://github.com/{REPO}/commits")
    return "\n".join(lines) + "\n"


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--days", type=int, default=7)
    p.add_argument("--out")
    a = p.parse_args()
    since = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=a.days)).strftime("%Y-%m-%d")
    found = commits(f"{since}T00:00:00Z", os.environ.get("GH_TOKEN"))
    topics = sorted_by_topic(found)
    if not topics:
        print(f"nothing since {since}", file=sys.stderr)
        sys.exit(3)
    crate = get("https://crates.io/api/v1/crates/gpui")["crate"]
    text = markdown(topics, len(found), crate["max_stable_version"], crate["updated_at"][:10], since)
    print(text)
    if a.out:
        with open(a.out, "w", encoding="utf-8") as f:
            f.write(text)


if __name__ == "__main__":
    main()
