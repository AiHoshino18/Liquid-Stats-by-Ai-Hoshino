#!/usr/bin/env python3
"""Liquid Stats workflow helper: for every picture folder, the NEWEST picture (by commit time) becomes <folder>/latest.json,
which every phone reads. A new picture (or a re-send) gets a new stamp, so phones show it once more.
Usage: pics.py [folder-to-resend | all | nothing]   Prints the folders that changed."""
import json, os, subprocess, sys, time

FOLDERS = ["notification-popup-gif-pic", "update-popup-gif-pic", "splash-pic", "background-allow-gif-pic", "credit-gif-pic", "app-logo-pic",
           "notification-access-gif-pic", "background-activity-gif-pic", "stats-banner-gif-pic"]
NAMES = {"notification popup": "notification-popup-gif-pic", "update popup": "update-popup-gif-pic", "splash": "splash-pic",
         "background allow": "background-allow-gif-pic", "credits": "credit-gif-pic", "app logo": "app-logo-pic",
         "notification access": "notification-access-gif-pic", "background activity": "background-activity-gif-pic", "stats banner": "stats-banner-gif-pic"}
EXT = (".gif", ".png", ".jpg", ".jpeg", ".webp")

def git(*a):
    return subprocess.run(["git", *a], capture_output=True, text=True).stdout.strip()

def main():
    resend = sys.argv[1] if len(sys.argv) > 1 else "nothing"
    resend_dirs = set(FOLDERS) if resend == "all" else ({NAMES[resend]} if resend in NAMES else set())
    changed = []
    now = int(time.time())
    for d in FOLDERS:
        os.makedirs(d, exist_ok=True)
        pics = [f for f in os.listdir(d) if f.lower().endswith(EXT) and os.path.isfile(os.path.join(d, f))]
        lj = os.path.join(d, "latest.json")
        old = {}
        if os.path.exists(lj):
            try: old = json.load(open(lj, encoding="utf-8"))
            except Exception: old = {}
        if not pics:
            if os.path.exists(lj): os.remove(lj); changed.append(d)
            continue
        def ctime(f):
            t = git("log", "-1", "--format=%ct", "--", os.path.join(d, f))
            return int(t) if t.isdigit() else int(os.path.getmtime(os.path.join(d, f)))
        newest = sorted(pics, key=lambda f: (ctime(f), f))[-1]
        blob = git("hash-object", os.path.join(d, newest))
        msg = ""
        mt = os.path.join(d, "message.txt")
        if os.path.exists(mt): msg = open(mt, encoding="utf-8").read().strip()[:500]
        new = {"file": newest, "sha": blob, "message": msg}
        same = all(old.get(k) == v for k, v in new.items()) and old.get("stamp", 0) > 0
        if same and d not in resend_dirs: continue
        new["stamp"] = max(now, int(old.get("stamp", 0)) + 1)
        with open(lj, "w", encoding="utf-8") as f: json.dump(new, f, ensure_ascii=False, indent=1)
        changed.append(d)
    # pics.json: every folder's newest picture in ONE small file; open apps read it every second, so a new upload shows right away
    index = {}
    for d in FOLDERS:
        lj = os.path.join(d, "latest.json")
        if os.path.exists(lj):
            try: index[d] = json.load(open(lj, encoding="utf-8"))
            except Exception: pass
    old_index = None
    if os.path.exists("pics.json"):
        try: old_index = json.load(open("pics.json", encoding="utf-8")).get("folders")
        except Exception: old_index = None
    if old_index != index:
        with open("pics.json", "w", encoding="utf-8") as f: json.dump({"folders": index}, f, ensure_ascii=False, indent=1)
    print(" ".join(changed))

if __name__ == "__main__":
    main()
