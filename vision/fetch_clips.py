#!/usr/bin/env python3
"""Download the reel's chosen clips (vision/clips.json) into vision/media/<chapter>/.

Run on the Mac:  python3 vision/fetch_clips.py
Files that are already there are skipped, so it can be run again after adding clips.
The clips are from Pexels and free to use under its licence.
"""
import json
import os
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))


def main(manifest=os.path.join(HERE, "clips.json"), media=os.path.join(HERE, "media")):
    with open(manifest, encoding="utf-8") as f:
        clips = json.load(f)["clips"]
    ok = failed = 0
    for i, c in enumerate(clips, 1):
        folder = os.path.join(media, c["chapter"])
        os.makedirs(folder, exist_ok=True)
        dest = os.path.join(folder, f"pexels-{c['id']}.mp4")
        if os.path.exists(dest):
            ok += 1
            continue
        print(f"[{i}/{len(clips)}] {c['chapter']}: {c['id']}", flush=True)
        req = urllib.request.Request(c["url"], headers={"User-Agent": "Mozilla/5.0"})
        try:
            with urllib.request.urlopen(req, timeout=60) as r, open(dest + ".part", "wb") as out:
                while chunk := r.read(1 << 20):
                    out.write(chunk)
            os.replace(dest + ".part", dest)
            ok += 1
        except OSError as err:
            failed += 1
            print(f"   failed: {err}", file=sys.stderr)
            try:
                os.remove(dest + ".part")
            except OSError:
                pass
    print(f"{ok} clips in place, {failed} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(*sys.argv[1:3]))
