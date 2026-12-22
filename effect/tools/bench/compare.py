#!/usr/bin/env python3
"""Compare two builds of the bench app, run in turns so a busy machine slows them alike.

    cargo build --profile perf -p example-bench      # once per version; copy target/perf/bench
    tools/bench/compare.py old/bench new/bench [--rounds 5] [--runs 5] [--only NAME]... [--markdown FILE]

Prints the CPU milliseconds of each step (median, and 99th percentile where there are enough
steps) and the JavaScript heap. Exits 1 when something got slower by more than `--alert` percent
in nearly every round.
"""
import argparse
import json
import statistics
import subprocess
import sys
from pathlib import Path

# Smaller changes than this are lost in the timer and the scheduler, whatever their percentage.
FLOOR_MS = 0.1
FLOOR_KIB = 256


def run(binary, runs, only):
    out = {"times": {}, "heap": {}}
    for name in only or [None]:
        command = [str(binary), "--runs", str(runs), "--json", *(["--only", name] if name else [])]
        r = subprocess.run(command, text=True, capture_output=True)
        if r.returncode != 0:
            sys.exit(f"{' '.join(command)}\n{r.stderr}")
        got = json.loads(r.stdout)
        failed = [n for n, t in got["times"].items() if t["failed"]]
        if failed:
            sys.exit(f"{binary}: wrong result in {', '.join(failed)}")
        out["times"].update(got["times"])
        out["heap"].update(got["heap"])
    return out


def slower(old, new, alert, floor):
    """Whether `new` is worse than `old` by more than `alert` percent, by median and in most rounds."""
    worse = lambda a, b: b > a * (1 + alert / 100) and b - a > floor
    agree = sum(worse(a, b) for a, b in zip(old, new))
    return worse(statistics.median(old), statistics.median(new)) and agree >= max(1, len(old) * 0.75)


def rows(rounds, alert):
    """`(label, unit, old, new, change in percent, regressed)` for each figure both builds report."""
    out = []
    first_old, first_new = rounds[0]
    for name in first_old["times"]:
        if name not in first_new["times"]:
            continue
        columns = [("", "cpu")] + ([(", p99", "p99")] if first_old["times"][name]["steps"] >= 50 else [])
        for suffix, column in columns:
            old = [o["times"][name][column] for o, _ in rounds]
            new = [n["times"][name][column] for _, n in rounds]
            # The 99th percentile of a few hundred steps is one hiccup: shown, never an alert.
            out.append((name + suffix, "ms", old, new, column == "cpu" and slower(old, new, alert, FLOOR_MS)))
    for name in first_old["heap"]:
        if name in first_new["heap"]:
            old = [o["heap"][name] for o, _ in rounds]
            new = [n["heap"][name] for _, n in rounds]
            out.append((name, "KiB", old, new, slower(old, new, alert, FLOOR_KIB)))
    return out


def markdown(figures):
    lines = ["| | Before | After | Change |", "| --- | ---: | ---: | ---: |"]
    for label, unit, old, new, regressed in figures:
        a, b = statistics.median(old), statistics.median(new)
        digits = 0 if unit == "KiB" else 1 if a >= 100 else 2
        change = f"{(b / a - 1) * 100:+.0f} %" if a else "n/a"
        mark = " (slower)" if regressed and unit == "ms" else " (larger)" if regressed else ""
        lines.append(f"| {label} | {a:.{digits}f} {unit} | {b:.{digits}f} {unit} | {change}{mark} |")
    return "\n".join(lines) + "\n"


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("old", type=Path)
    p.add_argument("new", type=Path)
    p.add_argument("--rounds", type=int, default=5)
    p.add_argument("--runs", type=int, default=5)
    p.add_argument("--only", action="append", default=[])
    p.add_argument("--alert", type=float, default=10.0, help="percent slower that counts as a regression")
    p.add_argument("--markdown", type=Path, help="also write the table here")
    a = p.parse_args()
    rounds = []
    for i in range(a.rounds):
        # Either build goes first in turn: the second one finds warmer caches.
        pair = [a.old.resolve(), a.new.resolve()]
        got = [run(b, a.runs, a.only) for b in (pair if i % 2 == 0 else reversed(pair))]
        rounds.append(tuple(got if i % 2 == 0 else reversed(got)))
        print(f"round {i + 1} of {a.rounds}", file=sys.stderr)
    figures = rows(rounds, a.alert)
    table = markdown(figures)
    print(table)
    if a.markdown:
        a.markdown.write_text(table)
    sys.exit(1 if any(regressed for *_, regressed in figures) else 0)


if __name__ == "__main__":
    main()
