#!/usr/bin/env python3
"""Turn the card-office CSV into SQL that imports users and badge assignments.

Input columns: Last Name, First Name, NetID, Media Value, Device Type.

  * Keeps only physical cards (Device Type "Desfire"). Phone credentials use
    other prefixes and can't be tapped on the MT20.
  * Media Value is "748" + the 9 digits the reader types (e.g. 748000060647
    -> 000060647). The 9 digits, zeros included, become badge_assignments.uid,
    since the kiosk matches the typed value exactly.
  * Email is <netid>@utk.edu.

The SQL is safe to run again: existing users (matched by NetID, or by email if
they have no NetID yet) are linked rather than duplicated, and badges already
on file are left alone. Badges in the file that are assigned to someone else
are listed at the end instead of being moved.

Usage:
  python3 tools/import_badges.py data/MediaValueDataVetSchool.csv
  # writes data/MediaValueDataVetSchool.sql -> paste into Supabase SQL Editor
"""

import csv
import re
import sys
from pathlib import Path

CARD_TYPE = "desfire"
PREFIX = "748"
EMAIL_DOMAIN = "utk.edu"
MEDIA_RE = re.compile(r"^%s(\d{9})$" % PREFIX)


def sql_str(s):
    return "'" + s.replace("'", "''") + "'"


def load(path):
    keep, skipped = [], []
    seen_netid, seen_uid = {}, {}
    with open(path, newline="", encoding="utf-8-sig") as f:
        for line, row in enumerate(csv.DictReader(f), start=2):
            row = {k.strip(): (v or "").strip() for k, v in row.items()}
            netid = row["NetID"].lower()
            media = row["Media Value"]
            who = "line %d (%s)" % (line, netid or "no NetID")

            if row["Device Type"].lower() != CARD_TYPE:
                skipped.append("%s: device type %s" % (who, row["Device Type"] or "blank"))
                continue
            m = MEDIA_RE.match(media)
            if not netid or not m:
                skipped.append("%s: %s" % (who, "no NetID" if not netid
                                           else "media value %r isn't %s + 9 digits" % (media, PREFIX)))
                continue
            uid = m.group(1)
            if netid in seen_netid:
                skipped.append("%s: second card for this NetID (kept line %d)" % (who, seen_netid[netid]))
                continue
            if uid in seen_uid:
                skipped.append("%s: card %s already used on line %d" % (who, uid, seen_uid[uid]))
                continue
            seen_netid[netid], seen_uid[uid] = line, line
            name = " ".join(p for p in (row["First Name"], row["Last Name"]) if p)
            keep.append((netid, name or netid, "%s@%s" % (netid, EMAIL_DOMAIN), uid))
    return keep, skipped


def to_sql(rows, source):
    values = ",\n".join("  (%s, %s, %s, %s)" % tuple(sql_str(v) for v in r) for r in rows)
    return """-- Badge import generated from %(source)s (%(n)d cards).
-- Needs migration 003_users_netid.sql. Safe to run more than once.

begin;

drop table if exists pg_temp.import_rows;
create temp table import_rows (netid text, full_name text, email text, uid text);
insert into import_rows (netid, full_name, email, uid) values
%(values)s;

-- Give existing users without a NetID theirs, matching on email.
update public.users u
set netid = i.netid
from import_rows i
where u.netid is null and lower(u.email) = lower(i.email);

insert into public.users (netid, full_name, email, role, active)
select netid, full_name, email, 'attendee', true from import_rows
on conflict (netid) do nothing;

insert into public.badge_assignments (user_id, uid)
select u.id, i.uid
from import_rows i join public.users u on u.netid = i.netid
on conflict (uid) do nothing;

commit;

-- Cards in the file that belong to someone else in the database (not changed):
select i.uid, i.netid as file_netid, u.netid as assigned_netid, u.full_name as assigned_to
from import_rows i
join public.badge_assignments b on b.uid = i.uid
join public.users u on u.id = b.user_id
where u.netid is distinct from i.netid;
""" % {"source": source, "n": len(rows), "values": values}


def main():
    if len(sys.argv) != 2:
        sys.exit("usage: import_badges.py <csv file>")
    src = Path(sys.argv[1])
    rows, skipped = load(src)
    if not rows:
        sys.exit("No importable card rows found.")
    out = src.with_suffix(".sql")
    out.write_text(to_sql(rows, src.name))

    print("%d card(s) to import -> %s" % (len(rows), out))
    if skipped:
        print("%d row(s) skipped:" % len(skipped))
        for s in skipped:
            print("  " + s)
    print("\nRun supabase/migrations/003_users_netid.sql once, then paste %s into the "
          "Supabase SQL Editor." % out.name)


if __name__ == "__main__":
    main()
