"""Voice for the assistant: speech to text on this Mac, with Whisper on Apple's MLX.

The page records your voice, turns it into 16 kHz mono samples itself, and posts them here.
They are written to a temporary file, transcribed by a small helper process that keeps
the Whisper model loaded, and the file is deleted straight away. Nothing leaves the Mac
(after the one-time model download from Hugging Face during setup).

Setup, once, from the dashboard folder:
  python3 assistant/voice.py setup
That makes its own Python environment in assistant/.voice-venv (so the dashboard's Python
is left alone), installs mlx-whisper, and downloads the model (about 1.6 GB).

Routes (wired through assistsvc.handle_api):
  GET  /api/assistant/voice/status      -> {"ready": bool, "problem": str|None, "model": ...}
  GET  /api/assistant/voice/warm        -> starts the helper so the first question is quick
  POST /api/assistant/voice/transcribe  body: 16-bit little-endian PCM, 16 kHz mono -> {"text": "..."}

Settings in assistant/assistant.json: "whisper_model" (default mlx-community/whisper-large-v3-turbo),
"voice_language" (default "en"; "auto" to detect, which often guesses wrong on short clips).
"""
import json
import os
import platform
import subprocess
import sys
import tempfile
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
VENV = os.path.join(HERE, ".voice-venv")
VENV_PY = os.path.join(VENV, "bin", "python")
WORKER = os.path.join(HERE, "stt_worker.py")
DEFAULT_MODEL = "mlx-community/whisper-large-v3-turbo"
IDLE_UNLOAD = 15 * 60      # free the model's memory after 15 minutes without speech
MAX_SECONDS = 120

_lock = threading.Lock()
_proc = None
_last_used = 0.0


def _settings():
    path = os.path.join(HERE, "assistant.json")
    try:
        with open(path) as f:
            return json.load(f)
    except Exception:
        return {}


def model_name():
    return _settings().get("whisper_model") or DEFAULT_MODEL


def status():
    if platform.system() != "Darwin" or platform.machine() != "arm64":
        return {"ready": False, "model": model_name(), "problem": "Voice needs a Mac with Apple silicon."}
    if not os.path.exists(VENV_PY):
        return {"ready": False, "model": model_name(),
                "problem": "Voice isn't set up yet. In Terminal, in the dashboard folder, run: python3 assistant/voice.py setup"}
    return {"ready": True, "model": model_name(), "problem": None, "loaded": _proc is not None and _proc.poll() is None}


def _start():
    global _proc
    if _proc is not None and _proc.poll() is None:
        return _proc
    s = _settings()
    lang = s.get("voice_language", "en")      # English by default: detecting the language on short clips guesses wrong
    _proc = subprocess.Popen([VENV_PY, WORKER, model_name(), "" if lang == "auto" else lang],
                             stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                             text=True, bufsize=1)
    ready = _proc.stdout.readline()          # the worker says {"ready": true} once the model is loaded
    if not ready:
        _proc = None
        raise RuntimeError("The speech model didn't start. Run: python3 assistant/voice.py setup")
    return _proc


def warm():
    st = status()
    if not st["ready"]:
        return st
    def go():
        with _lock:
            try:
                _start()
            except Exception:
                pass
    threading.Thread(target=go, daemon=True).start()
    return st


def _ask(req):
    """One request to the helper process, starting it if need be."""
    global _last_used, _proc
    st = status()
    if not st["ready"]:
        raise RuntimeError(st["problem"])
    with _lock:
        proc = _start()
        proc.stdin.write(json.dumps(req) + "\n")
        proc.stdin.flush()
        line = proc.stdout.readline()
        _last_used = time.time()
        if not line:
            _proc = None
    if not line:
        raise RuntimeError("The speech model stopped. Try again.")
    out = json.loads(line)
    if out.get("error"):
        raise RuntimeError(out["error"])
    return out


def transcribe_part(path, start, seconds, language=""):
    """Part of a longer recording (a video's sound). -> {"lines": [[second, text], ...], "language"}"""
    return _ask({"path": path, "start": start, "seconds": seconds, "language": language})


def transcribe(pcm: bytes, runner=None):
    """pcm: 16-bit little-endian mono at 16 kHz. runner is injectable for tests."""
    if not pcm or len(pcm) < 3200:          # under 0.1 s
        return {"text": ""}
    if len(pcm) > MAX_SECONDS * 32000:
        raise ValueError(f"Recordings are limited to {MAX_SECONDS} seconds.")
    fd, path = tempfile.mkstemp(suffix=".pcm", prefix="dash-voice-")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(pcm)
        if runner:
            return runner(path)
        out = _ask({"path": path})
        return {"text": out.get("text", "").strip()}
    finally:
        try:
            os.remove(path)
        except OSError:
            pass


def _reaper():
    global _proc
    while True:
        time.sleep(60)
        with _lock:
            if _proc is not None and _proc.poll() is None and time.time() - _last_used > IDLE_UNLOAD and _last_used:
                _proc.terminate()
                _proc = None


threading.Thread(target=_reaper, daemon=True, name="voice-reaper").start()


def handle(method, route, body):
    if method == "GET" and route == "voice/status":
        return 200, status()
    if method == "GET" and route == "voice/warm":
        return 200, warm()
    if method == "POST" and route == "voice/transcribe":
        try:
            return 200, transcribe(body)
        except ValueError as e:
            return 400, {"error": str(e)}
        except Exception as e:
            return 503, {"error": str(e)}
    return None


def setup():
    if platform.system() != "Darwin" or platform.machine() != "arm64":
        sys.exit("Voice needs a Mac with Apple silicon.")
    if not os.path.exists(VENV_PY):
        print("Making a Python environment for voice in assistant/.voice-venv …")
        subprocess.run([sys.executable, "-m", "venv", VENV], check=True)
    print("Installing mlx-whisper …")
    subprocess.run([VENV_PY, "-m", "pip", "install", "--upgrade", "pip", "mlx-whisper", "numpy"], check=True)
    print(f"Downloading and testing {model_name()} (about 1.6 GB the first time) …")
    p = subprocess.run([VENV_PY, WORKER, model_name(), "", "--selftest"], text=True)
    if p.returncode:
        sys.exit("The self-test failed; see the messages above.")
    print("Voice is ready. Restart the dashboard, then hold the right Option key (or click the mic) and speak.")


if __name__ == "__main__":
    if sys.argv[1:] == ["setup"]:
        setup()
    else:
        print(__doc__)
