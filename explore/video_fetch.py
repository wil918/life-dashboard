"""Helper process for ideavideos.py. Runs in explore/.video-venv, which has yt-dlp and an ffmpeg.
Usage: video_fetch.py LINK FOLDER

Fetches one video, takes what the rest needs from it, and deletes the video:
  captions if the video has them, otherwise its sound (FOLDER/sound.pcm, 16 kHz mono int16);
  a handful of stills spread over it (FOLDER/still-*.jpg).
The last line printed is JSON: {"title", "author", "about", "seconds", "language", "words": [[second, text], ...] | null,
"sound": bool, "stills": [[second, file], ...]} or {"error": "...", "final": bool}; final means trying again won't help.
"""
import html
import json
import os
import re
import subprocess
import sys

MAX_SECONDS = 90 * 60
MAX_BYTES = 1_500_000_000
STILLS = (6, 16)        # fewest and most
EVERY = 15              # about one still for this many seconds, within those
SAME = 3.0              # mean grey-level difference under which two stills count as the same picture
BLANK = 4.0             # grey-level spread under which a picture is black, white or a fade


class Stop(Exception):
    def __init__(self, text, final=True):
        super().__init__(text)
        self.final = final


# ---------------------------------------------------------------- captions

def _tidy(text):
    text = html.unescape(re.sub(r"<[^>]+>", "", text))
    text = re.sub(r"\[[^\]]{1,40}\]|♪+", " ", text)          # [Music], [Applause]
    return re.sub(r"\s+", " ", text).strip()


def read_json3(raw):
    out = []
    for e in json.loads(raw).get("events", []):
        t = _tidy("".join(s.get("utf8", "") for s in e.get("segs") or []))
        if t:
            out.append([e.get("tStartMs", 0) / 1000, t])
    return out


def read_vtt(raw):
    """WebVTT or SRT. Rolling captions repeat the line before; only what is new is kept."""
    out, last = [], []
    for block in re.split(r"\n\s*\n", raw.replace("\r", "")):
        m = re.search(r"(?:(\d+):)?(\d+):(\d+)[.,]\d+\s*-->.*\n", block + "\n")
        if not m:
            continue
        at = int(m.group(1) or 0) * 3600 + int(m.group(2)) * 60 + int(m.group(3))
        lines = [t for t in (_tidy(x) for x in (block + "\n")[m.end():].split("\n")) if t]
        new = [t for t in lines if t not in last]
        last = lines or last
        if new:
            out.append([at, " ".join(new)])
    return out


def pick_captions(info):
    """The captions to read: written ones before automatic ones, never a machine translation. -> (language, formats)"""
    spoken = (info.get("language") or "").lower()
    subs = {k: v for k, v in (info.get("subtitles") or {}).items() if k != "live_chat" and v}
    auto = info.get("automatic_captions") or {}
    same = lambda k, want: k.lower().split("-")[0] == want.split("-")[0]
    for want in filter(None, (spoken, "en")):
        for k in subs:
            if same(k, want):
                return k, subs[k]
    if subs:
        return next(iter(subs.items()))
    for k in auto:
        if k.endswith("-orig"):
            return k[:-5], auto[k]
    if spoken:
        for k in auto:
            if same(k, spoken):
                return k, auto[k]
    return (next(iter(auto.items())) if len(auto) == 1 else (None, []))


def captions(ydl, info):
    lang, formats = pick_captions(info)
    for ext, read in (("json3", read_json3), ("vtt", read_vtt), ("srt", read_vtt)):
        for f in formats:
            if f.get("ext") != ext:
                continue
            try:
                raw = f.get("data") or ydl.urlopen(f["url"]).read().decode("utf-8", "replace")
                words = read(raw)
            except Exception:       # captions listed but not served: listen to the sound instead
                continue
            if words:
                return lang, words
    return None, None


# ---------------------------------------------------------------- stills

def _ffmpeg(ff, *args):
    return subprocess.run([ff, "-hide_banner", "-loglevel", "error", "-nostdin", *args], capture_output=True, timeout=600)


def _length(ff, path):
    m = re.search(r"Duration: (\d+):(\d+):(\d+)", subprocess.run([ff, "-hide_banner", "-nostdin", "-i", path], capture_output=True, timeout=60)
                  .stderr.decode("utf-8", "replace"))
    return int(m[1]) * 3600 + int(m[2]) * 60 + int(m[3]) if m else 0


def _tiny(ff, path, at):
    p = _ffmpeg(ff, "-ss", f"{at:.2f}", "-i", path, "-frames:v", "1", "-vf", "scale=32:32,format=gray", "-f", "rawvideo", "-")
    return p.stdout if len(p.stdout) == 1024 else None


def choose_times(seconds, tiny):
    """Where to take the stills: the video in equal parts, and from each the moment least like the still before.
    Blank pictures and repeats are left out. tiny(at) gives a 32 x 32 grey picture, or None."""
    n = max(STILLS[0], min(STILLS[1], round(seconds / EVERY)))
    diff = lambda a, b: sum(abs(x - y) for x, y in zip(a, b)) / len(a)
    out, before = [], None
    for i in range(n):
        best = None
        for part in (0.2, 0.5, 0.8):
            at = seconds * (i + part) / n
            pic = tiny(at)
            if not pic:
                continue
            mean = sum(pic) / len(pic)
            if sum(abs(x - mean) for x in pic) / len(pic) < BLANK:
                continue
            d = diff(pic, before) if before else -abs(part - 0.5)
            if best is None or d > best[0]:
                best = (d, at, pic)
        if best and (before is None or best[0] >= SAME):
            out.append(best[1])
            before = best[2]
    return out


def stills(ff, path, seconds, folder):
    out = []
    for n, at in enumerate(choose_times(seconds, lambda t: _tiny(ff, path, t))):
        name = f"still-{n:02d}.jpg"
        _ffmpeg(ff, "-y", "-ss", f"{at:.2f}", "-i", path, "-frames:v", "1", "-q:v", "3",
                "-vf", "scale=1024:1024:force_original_aspect_ratio=decrease:force_divisible_by=2", os.path.join(folder, name))
        if os.path.exists(os.path.join(folder, name)):
            out.append([round(at), name])
    return out


# ---------------------------------------------------------------- the whole of it

FINAL = ("unsupported url", "private", "unavailable", "removed", "no video", "not a video", "login", "log in", "members-only",
         "confirm your age", "drm", "copyright", "does not exist", "404", "410")


def explain(e):
    """yt-dlp's message, as (words for the page, whether trying again is pointless)."""
    t = re.sub(r"\x1b\[[0-9;]*m", "", str(e))
    low = t.lower()
    if "not a bot" in low or "429" in low:
        return "The site is refusing downloads just now.", False
    if "unsupported url" in low or "no video" in low or "not a video" in low:
        return "There's no video at that link.", True
    if "private" in low or "log in" in low or "login" in low or "members-only" in low or "confirm your age" in low:
        return "That video can only be seen signed in.", True
    t = re.sub(r"^ERROR:\s*", "", t).split("; please report")[0].split(" (caused by")[0].split("\n")[0]
    return "The video couldn't be fetched: " + t[:200], any(x in low for x in FINAL)


def fetch(url, folder):
    import imageio_ffmpeg
    import yt_dlp
    ff = imageio_ffmpeg.get_ffmpeg_exe()
    # deno, which yt-dlp needs for YouTube, sits beside this Python
    os.environ["PATH"] = os.path.dirname(sys.executable) + os.pathsep + os.environ.get("PATH", "")
    silent = type("Log", (), {k: lambda self, *_: None for k in ("debug", "info", "warning", "error")})()
    base = {"quiet": True, "no_warnings": True, "noprogress": True, "logger": silent, "noplaylist": True, "playlist_items": "1",
            "socket_timeout": 20, "retries": 3, "max_filesize": MAX_BYTES, "ffmpeg_location": ff, "restrictfilenames": True}

    def get(kind, fmt):
        """Download one format. -> the file, or None if there isn't one like that."""
        with yt_dlp.YoutubeDL({**base, "format": fmt, "format_sort": ["res:720"], "outtmpl": os.path.join(folder, kind + ".%(ext)s")}) as y:
            try:
                y.extract_info(url)
            except yt_dlp.utils.DownloadError as e:
                if "requested format" in str(e).lower():
                    return None
                raise
        return next((os.path.join(folder, f) for f in sorted(os.listdir(folder)) if f.startswith(kind + ".") and not f.endswith((".part", ".ytdl"))), None)

    try:
        with yt_dlp.YoutubeDL({**base, "ignore_no_formats_error": True}) as y:
            info = y.extract_info(url, download=False)
            if info and "entries" in info:
                info = next(iter(info["entries"] or []), None)
            if not info or not info.get("formats"):
                raise Stop("There's no video at that link.")
            if info.get("is_live") or info.get("live_status") == "is_upcoming":
                raise Stop("That's a live stream.")
            if (info.get("duration") or 0) > MAX_SECONDS:
                raise Stop(f"That video is {round(info['duration'] / 60)} minutes long; {MAX_SECONDS // 60} is the most it looks at.")
            lang, words = captions(y, info)
        video = get("video", "bv*/b")
        sound = None
        if not words:
            src = get("audio", "ba") or video
            if src:
                pcm = os.path.join(folder, "sound.pcm")
                _ffmpeg(ff, "-y", "-i", src, "-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", pcm)
                sound = os.path.exists(pcm) and os.path.getsize(pcm) > 32000
    except yt_dlp.utils.DownloadError as e:
        raise Stop(*explain(e))
    if not video and not sound and not words:
        raise Stop("The video is too big to fetch.")
    seconds = info.get("duration") or (video and _length(ff, video)) or 0
    pics = stills(ff, video, seconds, folder) if video and seconds else []
    for f in os.listdir(folder):
        if f.startswith(("video.", "audio.")):
            os.remove(os.path.join(folder, f))
    return {"title": (info.get("title") or "")[:300], "author": (info.get("uploader") or info.get("channel") or "")[:200],
            "about": (info.get("description") or "")[:1500], "seconds": round(seconds),
            "language": lang or info.get("language") or "", "words": words, "sound": bool(sound), "stills": pics}


if __name__ == "__main__":
    try:
        res = fetch(sys.argv[1], sys.argv[2])
    except Stop as e:
        res = {"error": str(e), "final": e.final}
    except Exception as e:
        res = {"error": f"The video couldn't be fetched: {type(e).__name__}: {str(e)[:200]}", "final": False}
    print(json.dumps(res))
