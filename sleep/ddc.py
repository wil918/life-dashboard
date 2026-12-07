"""Volume of an external monitor's own speakers, over DDC/CI.

macOS can't change the volume of HDMI/DisplayPort audio, so the Mac's volume does nothing
for speakers built into a monitor. Many monitors accept a volume command over DDC/CI,
which m1ddc (https://github.com/waydabber/m1ddc, `brew install m1ddc`) sends on Apple
silicon. Everything here fails quietly: no m1ddc, no external display, or a monitor that
ignores DDC just means nothing happens.
"""
import os
import re
import shutil
import subprocess

PATHS = ("/opt/homebrew/bin/m1ddc", "/usr/local/bin/m1ddc")


def find():
    found = shutil.which("m1ddc")
    if found:
        return found
    return next((p for p in PATHS if os.access(p, os.X_OK)), None)


def _run(tool, *args):
    try:
        r = subprocess.run([tool, *map(str, args)], capture_output=True, text=True, timeout=6)
        return r.returncode, (r.stdout or "").strip()
    except (OSError, subprocess.SubprocessError):
        return 1, ""


def displays(tool):
    """Display numbers m1ddc knows, from `m1ddc display list` ("[1] DELL U2720Q (...)")."""
    code, out = _run(tool, "display", "list")
    nums = [int(n) for n in re.findall(r"^\s*\[?(\d+)\]?", out, re.M)] if code == 0 else []
    names = re.findall(r"^\s*\[?\d+\]?\s*[:\-]?\s*(.+?)(?:\s*\(.*\))?$", out, re.M) if code == 0 else []
    return nums, names


def set_volume(volume):
    """Unmute and set every external display's speaker volume. Returns how many accepted it."""
    tool = find()
    if not tool:
        return 0
    nums, _ = displays(tool)
    ok = 0
    for n in nums or [None]:
        pre = ["display", n] if n is not None else []
        _run(tool, *pre, "set", "mute", "off")
        code, _ = _run(tool, *pre, "set", "volume", int(volume))
        ok += code == 0
    return ok


def probe():
    """For the settings page: is m1ddc installed, which monitors, and do they report a volume."""
    tool = find()
    if not tool:
        return {"installed": False}
    nums, names = displays(tool)
    out = {"installed": True, "displays": names[:4], "volume": None}
    code, got = _run(tool, *(["display", nums[0]] if nums else []), "get", "volume")
    if code == 0 and got.strip().isdigit():
        out["volume"] = int(got.strip())
    return out
