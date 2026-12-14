"""Starts the fashion reference tool alongside the dashboard, in its light mode.

The dashboard's Archive, Projects, moodboard and shared tasks all read from the fashion
tool, so starting the dashboard starts it too -- with `app.py --light`, which serves all of
that straight away but opens no browser and leaves CLIP, Chroma and the capture queue
unloaded until one of the tool's own pages is opened ("Open tool" in the dashboard).

The tool's own `python app.py` pops a browser tab with Python's webbrowser module, and a
build of the tool without the light mode ignores `--light`. So the tool is also started
with BROWSER set to a command that does nothing: webbrowser tries $BROWSER first, so no
tab opens and focus stays on the dashboard, whichever build of the tool is checked out.

- If something already answers on the tool's address, it is left alone (you started it).
- The tool's folder: FASHION_TOOL_DIR, else ~/Desktop/Code Projects/fashion-reference-tool,
  else ~/Desktop/fashion-reference-tool. Its Python:
  the folder's venv/ or .venv/ if there is one, else python3.
- Its output goes to fashion-tool.log beside this file. It is stopped with the dashboard.
- FASHION_TOOL_AUTOSTART=0 turns this off.
"""
import atexit
import os
import subprocess
import sys
import urllib.request
from pathlib import Path

import fashion_proxy

HERE = Path(__file__).resolve().parent
LOG = HERE / "fashion-tool.log"
_proc = None


def tool_dir():
    if os.environ.get("FASHION_TOOL_DIR"):
        return Path(os.environ["FASHION_TOOL_DIR"]).expanduser()
    desktop = Path.home() / "Desktop"
    for folder in (desktop / "Code Projects" / "fashion-reference-tool", desktop / "fashion-reference-tool"):
        if (folder / "app.py").exists():
            return folder
    return desktop / "Code Projects" / "fashion-reference-tool"


def python_for(folder):
    for venv in ("venv", ".venv"):
        for exe in ("bin/python3", "bin/python", "Scripts/python.exe"):
            p = folder / venv / exe
            if p.exists():
                return str(p)
    return sys.executable if Path(sys.executable).name.startswith("python") else "python3"


def running():
    try:
        with urllib.request.urlopen(fashion_proxy.BASE + "/api/projects", timeout=1.5):
            return True
    except Exception:
        return False


def start():
    """Returns a short line for the console saying what happened."""
    global _proc
    if os.environ.get("FASHION_TOOL_AUTOSTART") == "0":
        return "Fashion tool: autostart off"
    if running():
        return f"Fashion tool: already running at {fashion_proxy.BASE}"
    folder = tool_dir()
    if not (folder / "app.py").exists():
        return f"Fashion tool: not found in {folder} (set FASHION_TOOL_DIR)"
    log = open(LOG, "ab")
    port = fashion_proxy.BASE.rsplit(":", 1)[-1].strip("/")
    env = {**os.environ, "FASHION_LIGHT": "1", "PORT": port if port.isdigit() else "5050",
           "BROWSER": "true"}   # webbrowser.open() runs `true <url>`: no tab, no focus steal
    _proc = subprocess.Popen([python_for(folder), "app.py", "--light"], cwd=folder, env=env,
                             stdout=log, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL)
    atexit.register(stop)
    return f"Fashion tool: starting in the background (light) from {folder}, log in {LOG.name}"


def stop():
    global _proc
    if _proc and _proc.poll() is None:
        _proc.terminate()
        try:
            _proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            _proc.kill()
    _proc = None
