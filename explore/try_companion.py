"""Replay a planning chat against the real local model, on a throwaway database (your Explore data isn't touched).
Run on the Mac with Ollama open: python3 explore/try_companion.py [times]"""
import os
import sys
import tempfile
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import exploresvc as svc  # noqa: E402
import exploreai  # noqa: E402

CHAT = ["Help me break this project into stages and tasks. If you need to know something first, ask me once, then suggest the plan.",
        "Hold off on hosting. Just a preset walkthrough of the gallery. No animation to start. I will scan with the "
        "EinScan SP or EinScan H.",
        "Yes"]


def run():
    with tempfile.TemporaryDirectory() as tmp:
        svc.reset_for_tests(tmp)
        status, p = svc.handle_api("POST", "/api/explore/projects",
                                   b'{"title": "3D gallery website", "kind": "ambitious", "description": "A website with '
                                   b'a 3D gallery of scanned objects and a walkthrough section."}')
        assert status == 200, p
        data = {"role": "project", "entity_type": "project", "entity_id": p["id"]}
        planned = False
        for text in CHAT:
            start, seen = time.time(), []
            out = exploreai.chat(dict(data, message=text), emit=lambda ev: ev["type"] == "status" and seen.append(ev["text"]))
            data["conversation_id"] = out["conversation_id"]
            print(f"\nYOU: {text}\n[{time.time() - start:.0f}s] {' / '.join(seen)}\nCOMPANION: {out['reply']}")
            for x in out["proposals"]:
                print("CARD:", x["summary"])
                for s in x["payload"].get("stages") or []:
                    print("  -", s.get("title"), "|", "; ".join(t.get("title", "") for t in s.get("tasks") or []))
            assert out["reply"].strip(), "blank reply"
            planned = planned or any(x["kind"] == "breakdown" for x in out["proposals"])
            if planned:
                break
        svc.reset_for_tests(tmp)
        return planned


if __name__ == "__main__":
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 1
    good = sum(run() for _ in range(n))
    print(f"\n{good} of {n} chats ended with a plan card")
    sys.exit(good < n)
