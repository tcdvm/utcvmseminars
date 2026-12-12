#!/usr/bin/env python3
"""Bench-test a keyboard-wedge badge reader (e.g. Schlage MT20) without the web app.

The MT20 shows up as a USB keyboard: on each badge tap it "types" the
credential number and (usually) a terminator key. This tool captures those
keystrokes in the terminal with per-key timing and reports, for each scan:

  * the raw text and the UID the kiosk would submit (trimmed, upper-cased)
  * which terminator was sent -- the kiosk only submits on Enter
  * typing speed, to tell reader output from a human typing
  * the value read as hex/decimal and byte-reversed, to spot format mismatches
    with UIDs already stored in badge_assignments
  * repeat taps of the same badge and the gap since the last one

Standard library only; runs on the macOS system Python (3.9+).

Usage:
  python3 reader_test.py                     # capture and report
  python3 reader_test.py --log scans.csv     # also append each scan to a CSV
  python3 reader_test.py --submit EVENT_ID
      # also POST each scan to the submit-checkin Edge Function.
      # Needs SUPABASE_URL and SUPABASE_KEY in the environment. This records
      # real attendance, so use a test event.
"""

import argparse
import csv
import json
import os
import select
import sys
import termios
import time
import tty
import urllib.error
import urllib.request
from datetime import datetime

# A scan with no terminator ends after this much silence.
IDLE_END_S = 0.25
# Mean gap between keys below this reads as machine typing.
READER_MAX_GAP_MS = 30.0

TERMINATORS = {"\n": "Enter", "\r": "Enter", "\t": "Tab"}

GREEN, YELLOW, RED, DIM, BOLD, RESET = (
    "\033[32m", "\033[33m", "\033[31m", "\033[2m", "\033[1m", "\033[0m"
)


def interpretations(uid):
    """Other ways the same credential might be written, for matching stored UIDs."""
    out = []
    is_dec = uid.isdigit()
    is_hex = all(c in "0123456789ABCDEF" for c in uid)
    if is_dec:
        n = int(uid)
        out.append(("as hex", format(n, "X")))
    if is_hex:
        n = int(uid, 16)
        if not is_dec:
            out.append(("hex as decimal", str(n)))
        if len(uid) % 2 == 0 and len(uid) >= 4:
            rev = "".join(reversed([uid[i:i + 2] for i in range(0, len(uid), 2)]))
            out.append(("byte-reversed", rev))
            out.append(("byte-reversed as decimal", str(int(rev, 16))))
    return out


def read_scan(fd):
    """Block until a scan arrives; return (text, terminator, key_times)."""
    chars, times = [], []
    while True:
        timeout = IDLE_END_S if chars else None
        ready, _, _ = select.select([fd], [], [], timeout)
        if not ready:
            return "".join(chars), None, times
        ch = os.read(fd, 1).decode("utf-8", "replace")
        now = time.monotonic()
        if ch in TERMINATORS:
            if chars:
                return "".join(chars), TERMINATORS[ch], times
            continue  # stray terminator between scans
        if ch == "\x1b" or not ch.isprintable():
            continue
        chars.append(ch)
        times.append(now)


def submit(uid, event_id):
    base = os.environ["SUPABASE_URL"].rstrip("/")
    key = os.environ["SUPABASE_KEY"]
    body = json.dumps({"uid": uid, "event_id": event_id}).encode()
    req = urllib.request.Request(
        base + "/functions/v1/submit-checkin",
        data=body,
        headers={"Content-Type": "application/json", "apikey": key,
                 "Authorization": "Bearer " + key},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            return json.load(resp)
    except urllib.error.HTTPError as e:
        return {"status": "http_%d" % e.code, "message": e.read().decode(errors="replace")}
    except urllib.error.URLError as e:
        return {"status": "network_error", "message": str(e.reason)}


def report(n, raw, term, times, last_seen, counts):
    uid = raw.strip().upper()
    gaps = [(b - a) * 1000 for a, b in zip(times, times[1:])]
    mean_gap = sum(gaps) / len(gaps) if gaps else 0.0
    source = "reader" if gaps and mean_gap < READER_MAX_GAP_MS else "typed?"
    now = time.monotonic()
    counts[uid] = counts.get(uid, 0) + 1

    print("%s#%d  %s%s" % (BOLD, n, datetime.now().strftime("%H:%M:%S"), RESET))
    print("  raw        %r  (%d chars)" % (raw, len(raw)))
    print("  kiosk UID  %s%s%s" % (BOLD, uid, RESET))
    if term == "Enter":
        print("  terminator %sEnter%s (kiosk will submit)" % (GREEN, RESET))
    elif term:
        print("  terminator %s%s -- kiosk only submits on Enter%s" % (YELLOW, term, RESET))
    else:
        print("  terminator %snone -- kiosk will never submit this scan%s" % (RED, RESET))
    if gaps:
        print("  timing     %.0f ms total, %.1f ms/key mean, %.1f max  -> %s"
              % ((times[-1] - times[0]) * 1000, mean_gap, max(gaps), source))
    for label, value in interpretations(uid):
        print("  %s%-25s %s%s" % (DIM, label, value, RESET))
    if uid in last_seen:
        print("  %srepeat     seen %dx, %.1f s since last tap%s"
              % (YELLOW, counts[uid], now - last_seen[uid], RESET))
    last_seen[uid] = now
    return uid, term, mean_gap, source


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--log", help="append scans to this CSV file")
    ap.add_argument("--submit", metavar="EVENT_ID",
                    help="POST each scan to submit-checkin for this event")
    args = ap.parse_args()

    if args.submit and not (os.environ.get("SUPABASE_URL") and os.environ.get("SUPABASE_KEY")):
        sys.exit("--submit needs SUPABASE_URL and SUPABASE_KEY set in the environment")
    if not sys.stdin.isatty():
        sys.exit("Run this in an interactive terminal.")

    log = None
    if args.log:
        new = not os.path.exists(args.log)
        log_file = open(args.log, "a", newline="")
        log = csv.writer(log_file)
        if new:
            log.writerow(["time", "raw", "uid", "terminator", "mean_gap_ms", "source",
                          "submit_status"])

    print("Tap a badge on the reader (keep this window focused). Ctrl-C to quit.")
    if args.submit:
        print("%sSubmitting scans to event %s -- this records real attendance.%s"
              % (YELLOW, args.submit, RESET))
    print()

    fd = sys.stdin.fileno()
    saved = termios.tcgetattr(fd)
    last_seen, counts, n = {}, {}, 0
    try:
        tty.setcbreak(fd)  # per-key input, no echo; Ctrl-C still works
        while True:
            raw, term, times = read_scan(fd)
            n += 1
            uid, term, mean_gap, source = report(n, raw, term, times, last_seen, counts)
            status = ""
            if args.submit:
                result = submit(uid, args.submit)
                status = result.get("status", "?")
                print("  submit     %s  %s" % (status, result.get("message", "")))
            if log:
                log.writerow([datetime.now().isoformat(timespec="seconds"), raw, uid,
                              term or "", "%.1f" % mean_gap, source, status])
                log_file.flush()
            print()
    except KeyboardInterrupt:
        print("\n%d scan(s), %d distinct UID(s)." % (n, len(counts)))
    finally:
        termios.tcsetattr(fd, termios.TCSADRAIN, saved)
        if log:
            log_file.close()


if __name__ == "__main__":
    main()
