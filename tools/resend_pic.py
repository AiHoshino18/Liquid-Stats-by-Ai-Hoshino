#!/usr/bin/env python3
"""Liquid Stats workflow helper: a resend.txt in a picture folder sends that folder's newest picture again
(a new stamp in its latest.json, so every phone shows it once more). Usage: resend_pic.py <folder>"""
import json, os, sys, time

d = sys.argv[1] if len(sys.argv) > 1 else ""
lj = os.path.join(d, "latest.json")
if d.endswith("-pic") and os.path.exists(lj):
    o = json.load(open(lj, encoding="utf-8"))
    o["stamp"] = max(int(time.time()), int(o.get("stamp", 0)) + 1)
    with open(lj, "w", encoding="utf-8") as f: json.dump(o, f, ensure_ascii=False, indent=1)
    print("sent again:", d)
