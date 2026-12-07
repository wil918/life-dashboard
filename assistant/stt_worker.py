"""Helper process for voice.py. Runs in assistant/.voice-venv, keeps Whisper (MLX) loaded,
and answers one JSON line per request on stdin: {"path": "<16 kHz int16 PCM file>"} ->
{"text": "..."} or {"error": "..."}.
Usage: stt_worker.py MODEL LANGUAGE [--selftest]"""
import json
import sys

import numpy as np
import mlx_whisper


def run(model, language, pcm):
    audio = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768.0
    kw = {"path_or_hf_repo": model, "condition_on_previous_text": False,
          # Words this dashboard hears a lot, so Whisper spells them right.
          "initial_prompt": "Morning brief. Tasks, to-dos, emails, timetable, subscriptions, Instagram, manga, Trackers."}
    if language:
        kw["language"] = language
    return mlx_whisper.transcribe(audio, **kw).get("text", "")


def main():
    model, language = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else ""
    run(model, language, b"\0\0" * 16000)          # load the model (and download it the first time)
    if "--selftest" in sys.argv:
        print("Speech model loaded.")
        return
    print(json.dumps({"ready": True}), flush=True)
    for line in sys.stdin:
        try:
            with open(json.loads(line)["path"], "rb") as f:
                text = run(model, language, f.read())
            print(json.dumps({"text": text}), flush=True)
        except Exception as e:
            print(json.dumps({"error": f"{type(e).__name__}: {e}"}), flush=True)


if __name__ == "__main__":
    main()
