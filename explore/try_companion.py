"""Replay a planning chat against the real local model, on a throwaway database (your Explore data isn't touched).
Run on the Mac with Ollama open: python3 explore/try_companion.py [times]"""
import json
import os
import sys
import tempfile
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import exploresvc as svc  # noqa: E402
import exploreai  # noqa: E402

# A real chat that got stuck: the companion kept offering, and the last "Yes" got a blank reply.
BEFORE = [("user", "Help me break this project into stages and tasks. Ask me anything you need first."),
          ("assistant", "Sure, let's start by understanding the scope of your project. Could you tell me more about the specific "
           "features you want in your 3D gallery? Also, do you have any particular tools or platforms in mind for hosting the website?"),
          ("user", "It would have a walkthrough section going through the gallery. No animation to start. I will scan with the "
           "einscan SP or einscan H. Hold off on hosting. Just a preset walkthrough of the gallery."),
          ("assistant", "Got it. We'll focus on building the 3D gallery with a preset walkthrough section, using the Einscan SP or H "
           "for scanning. Let's start by breaking the project into stages. Would you like me to suggest the first stage and its tasks?")]


def run():
    """Pick the chat up where it got stuck and say Yes. True if that gets a plan card without hosting in it."""
    with tempfile.TemporaryDirectory() as tmp:
        svc.reset_for_tests(tmp)
        p = svc.create("projects", {"title": "3D gallery website", "kind": "ambitious", "description":
                                    "A website with a 3D gallery of scanned objects and a walkthrough section."})
        conv = exploreai._ensure_conversation({"role": "project", "entity_type": "project", "entity_id": p["id"]})
        for role, text in BEFORE:
            exploreai._add_message(conv["id"], role, text)
        svc.db().commit()
        start, seen = time.time(), []
        out = exploreai.chat({"conversation_id": conv["id"], "message": "Yes"},
                             emit=lambda ev: ev["type"] == "status" and seen.append(ev["text"]))
        print(f"\nYOU: Yes\n[{time.time() - start:.0f}s] {' / '.join(seen)}\nCOMPANION: {out['reply']}")
        plan = ""
        for x in out["proposals"]:
            print("CARD:", x["summary"])
            for s in x["payload"].get("stages") or []:
                print("  -", s.get("title"), "|", "; ".join(t.get("title", "") for t in s.get("tasks") or []))
            plan += json.dumps(x["payload"]).lower()
        held = [w for w in ("hosting", "deploy", "domain") if w in plan]
        if held:
            print("PROBLEM: the plan includes something put on hold:", ", ".join(held))
        svc.reset_for_tests(tmp)
        return bool(plan) and not held


if __name__ == "__main__":
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 1
    good = sum(run() for _ in range(n))
    print(f"\n{good} of {n} chats got a suggestion card that left hosting out")
    sys.exit(good < n)
