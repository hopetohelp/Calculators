#!/usr/bin/env python3
"""בדיקת העותק של הערכה האחידה באתר (site-kit).

רצה בריפו של האתר, בלי גישה לריפו shared-skills. משווה כל קובץ שהועתק
מהערכה לטביעה (sha256) שנרשמה ב-kit-lock.json בזמן הסנכרון האחרון.

כשל אומר שמישהו שינה באתר קובץ של הערכה. שינוי כזה נכנס קודם ל-site-kit
בריפו shared-skills, ומשם מגיע לכל האתרים בסנכרון.

שימוש (משורש הריפו של האתר):
  python3 site-kit/tools/kit_check.py [--lock PATH]

ברירת המחדל ל-lock: kit-lock.json בתיקייה שמעל tools/ (כלומר site-kit/kit-lock.json).
"""

import argparse
import hashlib
import json
import sys
from pathlib import Path

IGNORED = {".DS_Store", "Thumbs.db"}


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def expected_files(lock):
    """מחזיר {נתיב מקומי: (נתיב בערכה, טביעה)} לכל העתקה ב-lock."""
    out = {}
    files = lock.get("files", {})
    for m in lock.get("copies", []):
        src = m["from"].strip("/")
        dst = m["to"].strip("/")
        for kit_path, digest in files.items():
            if src == "":
                rel = kit_path
            elif kit_path == src:
                rel = ""
            elif kit_path.startswith(src + "/"):
                rel = kit_path[len(src) + 1:]
            else:
                continue
            local = dst if rel == "" else f"{dst}/{rel}"
            out[local] = (kit_path, digest)
    return out


def verify(root, lock_path):
    root = Path(root)
    lock = json.loads(Path(lock_path).read_text(encoding="utf-8"))
    lock_rel = Path(lock_path).resolve().relative_to(root.resolve()).as_posix()
    problems = []
    exp = expected_files(lock)
    for local, (kit_path, digest) in sorted(exp.items()):
        p = root / local
        if not p.is_file():
            problems.append(("missing", local, kit_path))
        elif sha256(p) != digest:
            problems.append(("changed", local, kit_path))
    for m in lock.get("copies", []):
        dst = root / m["to"].strip("/")
        if not dst.is_dir():
            continue
        for p in sorted(dst.rglob("*")):
            if not p.is_file() or p.name in IGNORED or "__pycache__" in p.parts:
                continue
            rel = p.relative_to(root).as_posix()
            if rel == lock_rel or rel in exp:
                continue
            problems.append(("extra", rel, None))
    return lock, problems


MESSAGES = {
    "changed": "שונה באתר. השינוי צריך להיכנס קודם ל-site-kit בריפו shared-skills (changed locally)",
    "missing": "חסר. הסנכרון הבא יחזיר אותו (missing)",
    "extra": "לא קיים בערכה. קובץ של האתר עצמו שמים מחוץ לתיקיית הערכה (not part of the kit)",
}


def main(argv=None):
    here = Path(__file__).resolve().parent
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--lock", default=str(here.parent / "kit-lock.json"))
    ap.add_argument("--root", default=".")
    a = ap.parse_args(argv)
    if not Path(a.lock).is_file():
        print(f"אין {a.lock}: העותק עוד לא סונכרן מ-shared-skills.")
        return 1
    lock, problems = verify(a.root, a.lock)
    commit = (lock.get("kit_commit") or "")[:12]
    if not problems:
        print(f"העותק של הערכה תקין ({len(expected_files(lock))} קבצים, גרסה {commit}).")
        return 0
    print(f"העותק של הערכה לא תואם לגרסה {commit} ({len(problems)} בעיות):")
    for kind, local, _ in problems:
        print(f"  {local}: {MESSAGES[kind]}")
    print("\nאיך מתקנים: מעבירים את השינוי ל-site-kit בריפו shared-skills."
          " משם נפתח PR סנכרון לכל האתרים, כולל זה.")
    return 1


if __name__ == "__main__":
    sys.exit(main())
