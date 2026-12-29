"""Tests for Explore's service and companion. Run: python3 -m unittest explore/test_explore.py"""
import json
import os
import sqlite3
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import exploresvc as svc  # noqa: E402
import exploreai  # noqa: E402
import phoneideas  # noqa: E402


def call(method, path, body=None):
    raw = json.dumps(body).encode() if body is not None else b""
    return svc.handle_api(method, "/api/explore/" + path, raw)


def ok(method, path, body=None):
    status, data = call(method, path, body)
    assert status == 200, (status, data)
    return data


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        svc.reset_for_tests(self.tmp.name)

    def tearDown(self):
        svc.reset_for_tests(self.tmp.name)
        self.tmp.cleanup()

    def project(self, **kw):
        return ok("POST", "projects", {"title": "Cardholder", "kind": "small", **kw})


class SchemaTest(Base):
    def test_seeded_interests_once(self):
        s = ok("GET", "state")
        names = [i["name"] for i in s["interests"]]
        self.assertEqual(len(names), 7)
        self.assertIn("Electroplating", names)
        status = {i["name"]: i["status"] for i in s["interests"]}
        self.assertEqual(status["Electronics"], "active")
        self.assertEqual(status["Drawing"], "casual")
        self.assertEqual(s["projects"], [], "no projects are made automatically")
        # archiving keeps history; a restart doesn't re-seed
        ok("DELETE", "interests/" + s["interests"][0]["id"])
        svc.reset_for_tests(self.tmp.name)
        s2 = ok("GET", "state")
        self.assertEqual(len(s2["interests"]), 7)
        self.assertEqual(s2["interests"][0]["status"], "archived")
        self.assertIsNotNone(s2["interests"][0]["archived_at"])

    def test_migration_version_and_foreign_keys(self):
        svc.db()
        self.assertEqual(svc.db().execute("PRAGMA user_version").fetchone()[0], len(svc.MIGRATIONS))
        with self.assertRaises(sqlite3.IntegrityError):
            svc.db().execute("INSERT INTO project_tasks (id, project_id, title, created_at, updated_at) VALUES ('x', 'nope', 't', '', '')")

    def test_validation(self):
        self.assertEqual(call("POST", "projects", {"title": ""})[0], 400)
        self.assertEqual(call("POST", "projects", {"title": "x", "kind": "huge"})[0], 400)
        self.assertEqual(call("POST", "tasks", {"project_id": "missing", "title": "t"})[0], 400)
        self.assertEqual(call("POST", "projects", {"title": "x" * 500})[0], 400)
        self.assertEqual(call("GET", "projects/none")[0], 404)
        self.assertEqual(call("POST", "nonsense", {})[0], 404)
        ok("POST", "skills", {"name": "CAD"})
        status, data = call("POST", "skills", {"name": "cad"})
        self.assertEqual(status, 400)
        self.assertIn("already", data["error"])


class RelationsTest(Base):
    def test_many_to_many_and_safe_deletes(self):
        s = ok("GET", "state")
        leather, plating = s["interests"][2]["id"], s["interests"][6]["id"]
        p = self.project()
        ok("PUT", f"projects/{p['id']}/links/interests", {"ids": [leather, plating]})
        sk = ok("POST", "skills", {"name": "Saddle stitching"})
        ok("PUT", f"skills/{sk['id']}/links/interests", {"ids": [leather, plating]})
        ok("PUT", f"projects/{p['id']}/links/skills", {"ids": [sk["id"]]})
        t = ok("POST", "tasks", {"project_id": p["id"], "title": "Stitch", "skill_id": sk["id"]})
        s = ok("GET", "state")
        self.assertEqual(sorted(b for a, b in s["links"]["project_interests"] if a == p["id"]), sorted([leather, plating]))
        self.assertEqual(len([1 for a, b in s["links"]["interest_skills"] if b == sk["id"]]), 2)
        # deleting the skill leaves the task, with the link cleared
        ok("DELETE", "skills/" + sk["id"])
        self.assertIsNone(ok("GET", "tasks/" + t["id"])["skill_id"])
        self.assertEqual(call("PUT", f"projects/{p['id']}/links/skills", {"ids": ["gone"]})[0], 400)

    def test_dependencies_and_next_action(self):
        p = self.project()
        m1 = ok("POST", "milestones", {"project_id": p["id"], "title": "Cut"})
        m2 = ok("POST", "milestones", {"project_id": p["id"], "title": "Stitch"})
        a = ok("POST", "tasks", {"project_id": p["id"], "title": "Cut", "milestone_id": m1["id"]})
        b = ok("POST", "tasks", {"project_id": p["id"], "title": "Stitch", "milestone_id": m2["id"]})
        ok("PUT", f"tasks/{b['id']}/links/dependencies", {"ids": [a["id"]]})
        self.assertEqual(call("PUT", f"tasks/{a['id']}/links/dependencies", {"ids": [b["id"]]})[0], 400, "no loops")
        other = self.project(title="Other")
        c = ok("POST", "tasks", {"project_id": other["id"], "title": "x"})
        self.assertEqual(call("PUT", f"tasks/{b['id']}/links/dependencies", {"ids": [c["id"]]})[0], 400)
        self.assertEqual(call("POST", "tasks", {"project_id": other["id"], "title": "y", "milestone_id": m1["id"]})[0], 400)
        summ = lambda: next(x for x in ok("GET", "state")["projects"] if x["id"] == p["id"])["summary"]
        self.assertEqual(summ()["next_task"]["id"], a["id"])
        ok("PUT", "tasks/" + a["id"], {"status": "completed"})
        sm = summ()
        self.assertEqual(sm["next_task"]["id"], b["id"])
        self.assertEqual(sm["last_done"]["id"], a["id"])
        self.assertEqual((sm["tasks_done"], sm["tasks_total"]), (1, 2))
        # reorder
        ok("POST", "milestones/reorder", {"ids": [m2["id"], m1["id"]]})
        self.assertEqual(ok("GET", "milestones/" + m2["id"])["position"], 0)

    def test_tags_and_notes_follow_their_record(self):
        p = self.project()
        self.assertEqual(ok("PUT", f"projects/{p['id']}/tags", {"tags": ["wearable", "Wearable", "#gift"]})["tags"], ["wearable", "gift"])
        ok("POST", "notes", {"entity_type": "project", "entity_id": p["id"], "body": "first thoughts"})
        self.assertEqual(call("POST", "notes", {"entity_type": "project", "entity_id": "missing", "body": "x"})[0], 400)
        ok("DELETE", "projects/" + p["id"])
        s = ok("GET", "state")
        self.assertEqual([n for n in s["notes"] if n["entity_id"] == p["id"]], [])
        self.assertEqual([t for t in s["tags"] if t["entity_id"] == p["id"]], [])
        self.assertTrue(any(e["kind"] == "project_started" for e in s["events"]), "history keeps the entry")


class WorkflowTest(Base):
    def test_ideas_stay_ideas_until_converted(self):
        idea = ok("POST", "ideas", {"text": "A leather bag with an unusual electroplated clasp."})
        self.assertEqual(idea["status"], "captured")
        self.assertEqual(ok("GET", "state")["projects"], [])
        leather = ok("GET", "state")["interests"][2]["id"]
        ok("PUT", f"ideas/{idea['id']}/links/interests", {"ids": [leather]})
        b = ok("POST", "ideas", {"text": "Plated buttons"})
        ok("PUT", f"ideas/{idea['id']}/links/ideas", {"ids": [b["id"]]})
        self.assertEqual(len(ok("GET", "state")["links"]["idea_links"]), 1)
        p = ok("POST", f"ideas/{idea['id']}/convert", {"title": "Clasp bag", "kind": "ambitious"})
        self.assertEqual(p["idea_id"], idea["id"])
        s = ok("GET", "state")
        self.assertEqual(next(i for i in s["ideas"] if i["id"] == idea["id"])["status"], "converted")
        self.assertIn([p["id"], leather], s["links"]["project_interests"])
        self.assertTrue(any(n["body"].startswith("Started from the idea") for n in s["notes"]))
        self.assertEqual(call("POST", f"ideas/{idea['id']}/convert", {})[0], 400)

    def test_pause_and_resume_keep_place(self):
        p = self.project(status="in_progress")
        t = ok("POST", "tasks", {"project_id": p["id"], "title": "Cut", "status": "in_progress"})
        self.assertEqual(ok("POST", f"projects/{p['id']}/pause")["status"], "paused")
        self.assertEqual(ok("GET", "tasks/" + t["id"])["status"], "in_progress", "tasks keep their state")
        self.assertEqual(ok("POST", f"projects/{p['id']}/resume")["status"], "in_progress")

    def test_unblocking_flow(self):
        p = self.project()
        t = ok("POST", "tasks", {"project_id": p["id"], "title": "Attach handles"})
        b = ok("POST", f"tasks/{t['id']}/block", {"summary": "Never attached handles"})
        self.assertEqual(ok("GET", "tasks/" + t["id"])["status"], "blocked")
        # blocking again reuses the open blocker (no duplicates)
        self.assertEqual(ok("POST", f"tasks/{t['id']}/block", {})["id"], b["id"])
        ex = ok("POST", "exercises", {"title": "Test strap on scrap", "task_id": t["id"], "project_id": p["id"]})
        ok("PUT", "blockers/" + b["id"], {"exercise_id": ex["id"], "stage": "practice"})
        self.assertEqual(call("PUT", "blockers/" + b["id"], {"stage": "nonsense"})[0], 400)
        res = ok("POST", f"blockers/{b['id']}/resolve", {"note": "Rivets on a tab hold best"})
        self.assertEqual(res["task"]["status"], "ready")
        self.assertIsNotNone(res["blocker"]["resolved_at"])
        kinds = [e["kind"] for e in ok("GET", "state")["events"]]
        self.assertIn("unblocked", kinds)
        # setting blocked by status also opens a blocker
        t2 = ok("POST", "tasks", {"project_id": p["id"], "title": "Edges"})
        ok("PUT", "tasks/" + t2["id"], {"status": "blocked"})
        self.assertIsNotNone(svc.open_blocker(t2["id"]))
        ok("PUT", "tasks/" + t2["id"], {"status": "completed"})
        self.assertIsNone(svc.open_blocker(t2["id"]))

    def test_sessions_and_skill_history(self):
        p = self.project()
        sk = ok("POST", "skills", {"name": "Cutting"})
        t = ok("POST", "tasks", {"project_id": p["id"], "title": "Cut", "skill_id": sk["id"]})
        s = ok("POST", "sessions/start", {"activity": "Cut", "task_id": t["id"], "skill_id": sk["id"], "project_id": p["id"]})
        self.assertEqual(s["status"], "active")
        self.assertEqual(ok("GET", "tasks/" + t["id"])["status"], "in_progress")
        done = ok("POST", f"sessions/{s['id']}/finish", {"outcome": "Clean edges", "skill_level": "practised", "task_done": True})
        self.assertEqual(done["status"], "done")
        self.assertGreaterEqual(done["duration_min"], 1)
        self.assertEqual(ok("GET", "skills/" + sk["id"])["level"], "practised")
        self.assertEqual(ok("GET", "tasks/" + t["id"])["status"], "completed")
        st = ok("GET", "state")
        self.assertEqual(st["skill_history"][0]["to_level"], "practised")
        self.assertIn("session", [e["kind"] for e in st["events"]])
        # a manual log without any optional fields
        self.assertEqual(ok("POST", "sessions", {"activity": "Drew for 10 minutes"})["status"], "done")

    def test_prefs(self):
        self.assertEqual(ok("GET", "prefs")["mode"], "break")
        self.assertEqual(ok("PUT", "prefs", {"mode": "term"})["mode"], "term")
        self.assertEqual(call("PUT", "prefs", {"mode": "holiday"})[0], 400)
        c = ok("PUT", "prefs", {"custom": {"max_minutes": 9999, "ambitious": 1, "suggestions": 0}})["custom"]
        self.assertEqual(c, {"max_minutes": 480, "ambitious": True, "suggestions": 1})

    def test_resource_archive_or_delete_forever(self):
        book = ok("POST", "resources", {"title": "Leather book", "kind": "book"})
        ch = ok("POST", "resources", {"title": "Ch 1", "kind": "chapter", "parent_id": book["id"]})
        ok("POST", "notes", {"entity_type": "resource", "entity_id": book["id"], "body": "p. 3"})
        ok("DELETE", "resources/" + book["id"])
        self.assertEqual(ok("GET", "resources/" + book["id"])["status"], "archived")
        ok("DELETE", "resources/" + book["id"] + "/forever")
        self.assertEqual(call("GET", "resources/" + book["id"])[0], 404)
        self.assertEqual(call("GET", "resources/" + ch["id"])[0], 404, "chapters go with the book")
        self.assertEqual(svc.rows("SELECT * FROM notes WHERE entity_id = ?", (book["id"],)), [])
        self.assertEqual(call("DELETE", "projects/x/forever")[0], 404)

    def test_media(self):
        p = self.project()
        png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
        m = ok("POST", "media", {"data_url": png, "project_id": p["id"], "kind": "final", "caption": "done"})
        status, payload = call("GET", f"media/{m['id']}/file")
        self.assertEqual((status, payload[1]), (200, "image/png"))
        self.assertEqual(call("POST", "media", {"data_url": "data:text/html;base64,PGI+", "project_id": p["id"]})[0], 400)
        self.assertEqual(call("POST", "media", {"url": "javascript:alert(1)", "project_id": p["id"]})[0], 400)
        ok("DELETE", "projects/" + p["id"])
        self.assertEqual(os.listdir(os.path.join(self.tmp.name, "media")), [])


def fake_model(script):
    """A model that plays back a list of replies: dicts with content and/or tool_calls."""
    seen = []

    def model(messages, tools):
        seen.append(list(messages))
        return script.pop(0) if script else {"content": "Done."}
    model.seen = seen
    return model


class CanvasTest(Base):
    PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="

    def add(self, pid, **kw):
        return ok("POST", f"projects/{pid}/canvas-nodes", kw)

    def test_nodes_edges_and_cascades(self):
        p = self.project()
        m = ok("POST", "media", {"data_url": self.PNG, "project_id": p["id"]})
        t = ok("POST", "tasks", {"project_id": p["id"], "title": "Cut"})
        a = self.add(p["id"], kind="image", media_id=m["id"], x=-20.5, y=3)
        b = self.add(p["id"], kind="card", entity_type="task", entity_id=t["id"])
        c = self.add(p["id"], kind="text", content="100% wool")
        e = ok("POST", f"projects/{p['id']}/canvas-edges", {"source_id": a["id"], "target_id": c["id"], "style": {"shape": "curved"}})
        self.assertEqual(ok("PUT", "canvas-edges/" + e["id"], {"style": {"colour": "#ff0000"}})["style"], {"colour": "#ff0000"})
        moved = ok("PUT", "canvas-nodes/" + c["id"], {"x": 9, "locked": True, "kind": "shape", "project_id": "x"})
        self.assertEqual((moved["x"], moved["locked"], moved["kind"], moved["content"]), (9, True, "text", "100% wool"))
        got = ok("GET", f"projects/{p['id']}/canvas")
        self.assertEqual((len(got["nodes"]), len(got["edges"])), (3, 1))
        ok("DELETE", "tasks/" + t["id"])   # what a card or image shows takes it off the canvas
        ok("DELETE", "media/" + m["id"])
        got = ok("GET", f"projects/{p['id']}/canvas")
        self.assertEqual([n["id"] for n in got["nodes"]], [c["id"]])
        self.assertEqual(got["edges"], [])
        self.assertEqual(call("PUT", "canvas-nodes/" + b["id"], {"x": 1})[0], 404)
        ok("DELETE", "projects/" + p["id"])
        self.assertEqual(svc.rows("SELECT * FROM canvas_nodes"), [])
        self.assertEqual(call("GET", f"projects/{p['id']}/canvas")[0], 404)

    def test_image_keeps_where_it_was_copied_from(self):
        p = self.project()
        m = ok("POST", "media", {"data_url": self.PNG, "project_id": p["id"], "caption": "Coat", "url": "fashion:abc"})
        self.assertEqual((m["url"], m["caption"], bool(m["file"])), ("fashion:abc", "Coat", True))
        self.assertEqual(call("POST", "media", {"project_id": p["id"], "url": "fashion:abc"})[0], 400)   # not an image by itself

    def test_refuses_what_does_not_belong(self):
        p, q = self.project(), self.project(title="Other")
        theirs = ok("POST", "tasks", {"project_id": q["id"], "title": "Theirs"})
        mine, other = self.add(p["id"], kind="text"), self.add(q["id"], kind="text")
        nodes, edges = f"projects/{p['id']}/canvas-nodes", f"projects/{p['id']}/canvas-edges"
        for body in ({"kind": "widget"}, {"kind": "image", "media_id": "no"}, {"kind": "text", "x": "left"}, {"kind": "text", "w": float("nan")},
                     {"kind": "card", "entity_type": "task", "entity_id": theirs["id"]}, {"kind": "shape", "config": {"fill": "x" * 3000}}, []):
            self.assertEqual(call("POST", nodes, body)[0], 400, body)
        for a, b in ((mine, other), (mine, mine)):
            self.assertEqual(call("POST", edges, {"source_id": a["id"], "target_id": b["id"]})[0], 400)

    def test_older_database_gains_the_canvas(self):
        p = self.project()
        c = svc.db()
        c.executescript("DROP TABLE canvas_edges; DROP TABLE canvas_nodes; DROP TABLE idea_projects; DROP TABLE idea_videos; DROP TABLE idea_sort; ALTER TABLE ideas DROP COLUMN url; PRAGMA user_version = 2;")
        svc.reset_for_tests(self.tmp.name)
        self.assertEqual(ok("GET", f"projects/{p['id']}/canvas"), {"nodes": [], "edges": []})
        self.assertEqual(ok("GET", "projects/" + p["id"])["title"], "Cardholder")


class CompanionTest(Base):
    def test_unblock_conversation_proposes_and_links_exercise(self):
        p = self.project()
        t = ok("POST", "tasks", {"project_id": p["id"], "title": "Attach handles"})
        b = ok("POST", f"tasks/{t['id']}/block", {"summary": "never done it"})
        model = fake_model([
            {"content": "", "tool_calls": [
                {"function": {"name": "propose_blocker_update", "arguments": {"blocker_id": b["id"], "missing": "How handles carry weight", "stage": "methods"}}},
                {"function": {"name": "propose_exercise", "arguments": {"title": "Test strap on scrap", "task_id": t["id"], "estimate_min": 45, "skill": "Hardware setting"}}},
                {"function": {"name": "propose_task", "arguments": {"project_id": "missing", "title": "x"}}},
            ]},
            {"content": "Try the test piece first."},
        ])
        out = exploreai.chat({"role": "unblock", "entity_type": "blocker", "entity_id": b["id"], "message": "I'm stuck"}, model=model)
        self.assertEqual(out["reply"], "Try the test piece first.")
        self.assertEqual([p_["kind"] for p_ in out["proposals"]], ["blocker_update", "exercise"])
        # the model saw the real task and project, and the bad proposal came back as an error
        ctx = json.loads(model.seen[0][1]["content"].split("\n", 1)[1].rsplit("\n<<end>>", 1)[0])
        self.assertEqual(ctx["blocked_task"]["title"], "Attach handles")
        self.assertIn("error", model.seen[1][-1]["content"])
        # nothing changed yet
        self.assertEqual(ok("GET", "blockers/" + b["id"])["stage"], "identify")
        self.assertEqual(ok("GET", "state")["exercises"], [])
        self.assertEqual(ok("GET", "blockers/" + b["id"])["conversation_id"], out["conversation_id"])
        # accept both
        for prop in out["proposals"]:
            self.assertEqual(exploreai.handle_api("POST", ["proposals", prop["id"], "accept"], b"{}")[0], 200)
        bl = ok("GET", "blockers/" + b["id"])
        ex = ok("GET", "state")["exercises"][0]
        self.assertEqual(ex["task_id"], t["id"])
        self.assertEqual(bl["exercise_id"], ex["id"])
        self.assertEqual(bl["missing"], "How handles carry weight")
        self.assertEqual(exploreai.handle_api("POST", ["proposals", out["proposals"][0]["id"], "accept"], b"{}")[0], 400, "only once")
        conv = exploreai.handle_api("GET", ["conversations", out["conversation_id"]])[1]
        self.assertEqual([m["role"] for m in conv["messages"]], ["user", "assistant"])

    def test_idea_development_does_not_create_projects(self):
        idea = ok("POST", "ideas", {"text": "plated clasp bag"})
        model = fake_model([{"content": "", "tool_calls": [{"function": {"name": "propose_idea_update", "arguments": json.dumps(
            {"idea_id": idea["id"], "title": "Clasp bag", "body": "Developed", "interests": ["Leatherwork", "Nope"], "skills": ["CAD"], "status": "exploring"})}}]},
            {"content": "Here's a fuller version."}])
        out = exploreai.chat({"role": "idea", "entity_type": "idea", "entity_id": idea["id"], "message": "Expand"}, model=model)
        exploreai.decide(out["proposals"][0]["id"], True)
        s = ok("GET", "state")
        self.assertEqual(s["projects"], [])
        i = next(x for x in s["ideas"] if x["id"] == idea["id"])
        self.assertEqual((i["title"], i["text"], i["status"]), ("Clasp bag", "plated clasp bag", "exploring"))
        self.assertEqual(len([1 for a, b in s["links"]["idea_interests"] if a == idea["id"]]), 1, "unknown interest names are skipped")
        self.assertEqual([k["name"] for k in s["skills"]], ["CAD"])

    def test_breakdown_pathway_and_reject(self):
        p = self.project()
        model = fake_model([{"content": "", "tool_calls": [
            {"function": {"name": "propose_breakdown", "arguments": {"project_id": p["id"], "stages": [
                {"title": "Research", "tasks": [{"title": "References", "estimate_min": 30}]},
                {"title": "Make", "tasks": [{"title": "Cut", "skill": "Cutting"}, {"title": "Stitch"}]}]}}},
            {"function": {"name": "propose_pathway", "arguments": {"title": "Leather basics", "interest": "Leatherwork", "skills": ["Cutting"], "stages": [
                {"kind": "foundations", "title": "Foundations", "items": [{"kind": "concept", "title": "Leather types"}]},
                {"kind": "first_attempt", "title": "First attempt", "items": [{"title": "Stitch two scraps"}]}]}}},
            {"function": {"name": "propose_skill_level", "arguments": {"skill": "Nonexistent", "level": "proficient"}}},
        ]}, {"content": "Two suggestions."}])
        out = exploreai.chat({"role": "project", "entity_type": "project", "entity_id": p["id"], "message": "plan"}, model=model)
        self.assertEqual(len(out["proposals"]), 2)
        exploreai.decide(out["proposals"][0]["id"], True)
        exploreai.decide(out["proposals"][1]["id"], False)
        s = ok("GET", "state")
        self.assertEqual(len(s["milestones"]), 2)
        self.assertEqual(len(s["tasks"]), 3)
        self.assertEqual(s["pathways"], [])
        self.assertEqual(svc.row("SELECT status FROM ai_proposals WHERE id = ?", (out["proposals"][1]["id"],))["status"], "rejected")
        # now the pathway, accepted
        model = fake_model([{"content": "", "tool_calls": [{"function": {"name": "propose_pathway", "arguments": {"title": "Leather basics", "interest": "Leatherwork", "skills": ["Cutting"], "stages": [
            {"kind": "foundations", "title": "Foundations", "items": [{"kind": "concept", "title": "Leather types"}]}]}}}]}, {"content": "ok"}])
        out = exploreai.chat({"conversation_id": out["conversation_id"], "message": "pathway please"}, model=model)
        exploreai.decide(out["proposals"][0]["id"], True)
        s = ok("GET", "state")
        self.assertEqual(s["pathways"][0]["interest_id"], s["interests"][2]["id"])
        self.assertEqual(s["exercises"][0]["kind"], "concept")
        # skill levels only through approval, and recorded as such
        cutting = next(k for k in s["skills"] if k["name"] == "Cutting")
        model = fake_model([{"content": "", "tool_calls": [{"function": {"name": "propose_skill_level", "arguments": {"skill": "Cutting", "level": "learning", "note": "3 sessions"}}}]}, {"content": "ok"}])
        out = exploreai.chat({"role": "review", "message": "review"}, model=model)
        self.assertEqual(ok("GET", "skills/" + cutting["id"])["level"], "not_started")
        exploreai.decide(out["proposals"][0]["id"], True)
        self.assertEqual(ok("GET", "skills/" + cutting["id"])["level"], "learning")
        self.assertEqual(ok("GET", "state")["skill_history"][-1]["source"], "assistant (approved)")

    def test_adding_to_an_existing_project(self):
        """A plan made in a general chat; the follow-ups change that project rather than making another."""
        model = fake_model([{"content": "", "tool_calls": [{"function": {"name": "propose_project", "arguments": {
            "title": "Leather wallet", "materials": "Leather"}}}]}, {"content": "Here's a plan."}])
        out = exploreai.chat({"role": "general", "message": "a leatherworking project"}, model=model)
        res = exploreai.decide(out["proposals"][0]["id"], True)
        pid = ok("GET", "state")["projects"][0]["id"]
        conv = exploreai.handle_api("GET", ["conversations", out["conversation_id"]])[1]
        self.assertEqual((conv["entity_type"], conv["entity_id"]), ("project", pid), "the chat now follows the new project")
        model = fake_model([{"content": "", "tool_calls": [
            {"function": {"name": "propose_project", "arguments": {"title": "leather wallet"}}},
            {"function": {"name": "propose_tasks", "arguments": {"tasks": [{"title": "Buy stitching chisels"}, {"title": "Buy needles"}]}}},
            {"function": {"name": "propose_project_update", "arguments": {"add_materials": "Stitching chisels\nWaxed thread"}}},
            {"function": {"name": "propose_alternative", "arguments": {"title": "Cheaper cutting", "description": "Fabric scissors and a craft knife"}}},
        ]}, {"content": "Suggested."}])
        out = exploreai.chat({"conversation_id": out["conversation_id"], "message": "add them to tasks and materials"}, model=model)
        self.assertEqual([p_["kind"] for p_ in out["proposals"]], ["tasks", "project_update", "alternative"])
        self.assertIn("already exists", model.seen[1][-4]["content"])
        for prop in out["proposals"]:
            self.assertEqual(exploreai.handle_api("POST", ["proposals", prop["id"], "accept"], b"{}")[0], 200)
        s = ok("GET", "state")
        self.assertEqual(len(s["projects"]), 1)
        self.assertEqual(s["projects"][0]["materials"], "Leather\nStitching chisels\nWaxed thread")
        self.assertEqual(sorted(t["title"] for t in s["tasks"]), ["Buy needles", "Buy stitching chisels"])
        self.assertTrue(all(t["project_id"] == pid for t in s["tasks"]))
        # an alternative with nothing to attach to is refused at suggestion time, not on Accept
        model = fake_model([{"content": "", "tool_calls": [{"function": {"name": "propose_alternative", "arguments": {
            "title": "x", "description": "y"}}}]}, {"content": "ok"}])
        out = exploreai.chat({"role": "general", "message": "simpler?"}, model=model)
        self.assertEqual(out["proposals"], [])
        self.assertIn("needs the project_id", model.seen[1][-1]["content"])

    def test_task_update_stages_and_false_claims(self):
        p = self.project()
        prep = ok("POST", "milestones", {"project_id": p["id"], "title": "Gather tools"})
        ok("POST", "milestones", {"project_id": p["id"], "title": "Make"})
        t = ok("POST", "tasks", {"project_id": p["id"], "milestone_id": prep["id"], "title": "Acquire stitching tools"})
        model = fake_model([{"content": "", "tool_calls": [
            {"function": {"name": "propose_task_update", "arguments": {"task_id": t["id"], "title": "Get stitching chisels and needles",
                                                                     "description": "4 mm chisels, 2 needles", "stage": "Make"}}},
            {"function": {"name": "propose_tasks", "arguments": {"tasks": [{"title": "Get a cutting mat", "stage": "gather tools"},
                                                                         {"title": "x", "stage": "Nope"}]}}},
            {"function": {"name": "propose_tasks", "arguments": {"tasks": [{"title": "Get a cutting mat", "stage": "gather tools"}]}}},
        ]}, {"content": "Two cards."}])
        out = exploreai.chat({"role": "project", "entity_type": "project", "entity_id": p["id"], "message": "tidy"}, model=model)
        self.assertEqual([x["kind"] for x in out["proposals"]], ["task_update", "tasks"])
        self.assertIn("its stages are: Gather tools, Make", model.seen[1][-2]["content"])
        for prop in out["proposals"]:
            exploreai.decide(prop["id"], True)
        s = ok("GET", "state")
        mid = {m["title"]: m["id"] for m in s["milestones"]}
        tasks = {x["title"]: x for x in s["tasks"]}
        self.assertEqual(tasks["Get stitching chisels and needles"]["milestone_id"], mid["Make"])
        self.assertEqual(tasks["Get stitching chisels and needles"]["description"], "4 mm chisels, 2 needles")
        self.assertEqual(tasks["Get a cutting mat"]["milestone_id"], mid["Gather tools"])
        # a breakdown repeating the plan is refused; one with something new reuses the stages
        model = fake_model([{"content": "", "tool_calls": [
            {"function": {"name": "propose_breakdown", "arguments": {"stages": [{"title": "Make", "tasks": [{"title": "get stitching chisels and needles"}]}]}}},
            {"function": {"name": "propose_breakdown", "arguments": {"stages": [{"title": "make", "tasks": [{"title": "Stitch the edge"}]},
                                                                                   {"title": "Finish", "tasks": [{"title": "Burnish"}]}]}}},
        ]}, {"content": "ok"}])
        out = exploreai.chat({"conversation_id": out["conversation_id"], "message": "break it down"}, model=model)
        self.assertEqual([x["summary"] for x in out["proposals"]], ["Add 1 stage and 2 tasks to the project (stages it already has are reused)"])
        self.assertIn("propose_task_update", model.seen[1][-2]["content"])
        exploreai.decide(out["proposals"][0]["id"], True)
        s = ok("GET", "state")
        self.assertEqual(sorted(m["title"] for m in s["milestones"]), ["Finish", "Gather tools", "Make"])
        self.assertEqual(next(x for x in s["tasks"] if x["title"] == "Stitch the edge")["milestone_id"], mid["Make"])
        # a reply that claims changes with no card is checked by the model, nudged once, then told plainly
        says_yes = lambda msgs: {"content": "YES"}
        model = fake_model([{"content": "I've reviewed the project and removed the duplicate stages."},
                            {"content": "Done, it's all tidy now."}])
        out = exploreai.chat({"conversation_id": out["conversation_id"], "message": "remove duplicate stages"}, model=model, check=says_yes)
        self.assertEqual(out["proposals"], [])
        self.assertIn("Explore check", model.seen[1][-1]["content"])
        self.assertIn("nothing has changed", out["reply"])
        # the retry runs with thinking on; the first try doesn't
        model = fake_model([{"content": "I've updated it."}])
        thinker = fake_model([{"content": "", "tool_calls": [{"function": {"name": "propose_project_update",
            "arguments": {"add_materials": "Mat"}}}]}, {"content": "Here's the card."}])
        out = exploreai.chat({"conversation_id": out["conversation_id"], "message": "again"}, model=model, check=says_yes, thinker=thinker)
        self.assertEqual(len(model.seen), 1)
        self.assertEqual(len(thinker.seen), 2)
        self.assertIn("Explore check", thinker.seen[0][-1]["content"])
        self.assertEqual([x["kind"] for x in out["proposals"]], ["project_update"])
        self.assertEqual(out["reply"], "Here's the card.")
        # a plain answer the checker passes is left alone, and the checker sees the actual reply
        seen = []
        model = fake_model([{"content": "Waxed thread is stronger."}])
        out = exploreai.chat({"conversation_id": out["conversation_id"], "message": "which thread?"}, model=model,
                             check=lambda msgs: seen.append(msgs) or {"content": "NO"})
        self.assertEqual(out["reply"], "Waxed thread is stronger.")
        self.assertIn("Waxed thread is stronger.", seen[0][0]["content"])

    def test_plans_are_made_with_thinking_on(self):
        p = self.project()
        quick = fake_model([{"content": "", "tool_calls": [{"function": {"name": "list_skills", "arguments": {}}}]},
                            {"content": "", "tool_calls": [{"function": {"name": "propose_breakdown", "arguments": {"stages": [{"title": "Draft"}]}}}]}])
        thinker = fake_model([{"content": "", "tool_calls": [{"function": {"name": "propose_breakdown", "arguments": {"stages": [
            {"title": "Prep", "tasks": [{"title": "Cut"}]}]}}}]}, {"content": "Here's a plan."}])
        events = []
        out = exploreai.chat({"role": "project", "entity_type": "project", "entity_id": p["id"], "message": "plan it"},
                             model=quick, thinker=thinker, emit=events.append)
        self.assertEqual(len(quick.seen), 2)
        self.assertEqual(len(thinker.seen), 2)
        self.assertNotIn("Draft", json.dumps(thinker.seen[0]), "the quick draft is dropped")
        self.assertEqual([x["summary"] for x in out["proposals"]], ["Add 1 stage and 1 task to the project"])
        self.assertIn("reset", [e["type"] for e in events])
        # other suggestions stay on the quick model
        quick = fake_model([{"content": "", "tool_calls": [{"function": {"name": "propose_task", "arguments": {"title": "Burnish"}}}]}, {"content": "ok"}])
        thinker = fake_model([])
        exploreai.chat({"conversation_id": out["conversation_id"], "message": "add burnishing"}, model=quick, thinker=thinker)
        self.assertEqual(thinker.seen, [])

    def test_never_a_blank_reply(self):
        p = self.project()
        start = {"role": "project", "entity_type": "project", "entity_id": p["id"], "message": "yes"}
        plan = {"content": "", "tool_calls": [{"function": {"name": "propose_breakdown", "arguments": {
            "stages": [{"title": "Scan", "tasks": [{"title": "Test scan"}]}]}}}]}
        blank = {"content": "", "tool_calls": []}
        # the slow plan comes back empty, or fails: the quick one is used
        def broken(msgs, tools):
            raise TimeoutError()
        for thinker in (fake_model([blank]), broken):
            out = exploreai.chat(start, model=fake_model([plan, {"content": "Here's a plan."}]), thinker=thinker)
            self.assertEqual([x["kind"] for x in out["proposals"]], ["breakdown"])
            self.assertEqual(out["reply"], "Here's a plan.")
        # an empty reply is tried again, then owned up to
        model = fake_model([blank, {"content": "Start with a test scan."}])
        out = exploreai.chat(start, model=model)
        self.assertEqual(out["reply"], "Start with a test scan.")
        self.assertIn("Your last reply was empty", model.seen[1][-1]["content"])
        out = exploreai.chat(start, model=fake_model([blank, blank]))
        self.assertIn("empty answer twice", out["reply"])
        # blanks saved by the older version are neither shown nor sent back
        exploreai._add_message(out["conversation_id"], "assistant", "")
        svc.db().commit()
        self.assertTrue(all(m["content"] for m in exploreai.conversation(out["conversation_id"])["messages"]))
        model = fake_model([{"content": "Hello."}])
        exploreai.chat({"conversation_id": out["conversation_id"], "message": "hello"}, model=model)
        self.assertTrue(all(m["content"] for m in model.seen[0]))

    def test_yes_to_an_offer_gets_the_suggestion(self):
        p = self.project()
        offer = "Would you like me to suggest the first stage and its tasks?"
        out = exploreai.chat({"role": "project", "entity_type": "project", "entity_id": p["id"], "message": "A 3D gallery"},
                             model=fake_model([{"content": offer}]))
        checks = []

        def check(msgs):
            checks.append(msgs[0]["content"])
            return {"content": "YES" if "New reply:" in checks[-1] else "NO"}
        thinker = fake_model([{"content": "", "tool_calls": [{"function": {"name": "propose_breakdown", "arguments": {
            "stages": [{"title": "Scan", "tasks": [{"title": "Test scan"}]}]}}}]}, {"content": "Here's a plan."}])
        out = exploreai.chat({"conversation_id": out["conversation_id"], "message": "Yes"},
                             model=fake_model([{"content": offer}]), thinker=thinker, check=check)
        self.assertIn("Assistant before: " + offer, checks[0])
        self.assertIn("don't offer it again", thinker.seen[0][-1]["content"])
        self.assertEqual([x["kind"] for x in out["proposals"]], ["breakdown"])
        self.assertEqual(out["reply"], "Here's a plan.")

    def test_resources_never_keep_made_up_links(self):
        model = fake_model([{"content": "", "tool_calls": [{"function": {"name": "propose_resource", "arguments": {
            "title": "Ladder Stitch Masterclass", "kind": "video", "author": "Leather Joe", "url": "https://youtu.be/fake123",
            "search": "ladder stitch leather tutorial", "user_url": "https://evil.example"}}}]}, {"content": "Card below."}])
        out = exploreai.chat({"role": "learning", "message": "find me a tutorial video on a ladder stitch"}, model=model)
        prop = out["proposals"][0]
        self.assertEqual(prop["summary"], "Save a search to the library: “ladder stitch leather tutorial” on YouTube")
        exploreai.decide(prop["id"], True)
        r = ok("GET", "state")["resources"][-1]
        self.assertEqual(r["url"], "https://www.youtube.com/results?search_query=ladder+stitch+leather+tutorial")
        self.assertEqual((r["title"], r["author"]), ("Search: Ladder Stitch Masterclass", ""))
        # a link and author the user typed are kept
        model = fake_model([{"content": "", "tool_calls": [{"function": {"name": "propose_resource", "arguments": {
            "title": "Hand sewing guide", "kind": "article", "author": "Ana Ruiz", "url": "https://example.org/sewing"}}}]}, {"content": "ok"}])
        out = exploreai.chat({"conversation_id": out["conversation_id"], "message": "save https://example.org/sewing by Ana Ruiz"}, model=model)
        exploreai.decide(out["proposals"][0]["id"], True)
        r = ok("GET", "state")["resources"][-1]
        self.assertEqual((r["title"], r["author"], r["url"]), ("Hand sewing guide", "Ana Ruiz", "https://example.org/sewing"))

    def test_suggested_resource_shows_in_its_project(self):
        p = self.project()
        t = ok("POST", "tasks", {"project_id": p["id"], "title": "Stitch the edge"})
        b = ok("POST", "tasks/" + t["id"] + "/block", {"summary": "ladder stitch"})
        bid = b.get("id") or b.get("blocker", {}).get("id")
        model = fake_model([{"content": "", "tool_calls": [{"function": {"name": "propose_resource", "arguments": {
            "title": "Ladder stitch", "kind": "video", "search": "ladder stitch leather", "project_id": "made-up"}}}]}, {"content": "ok"}])
        out = exploreai.chat({"role": "unblock", "entity_type": "blocker", "entity_id": bid, "message": "a video?"}, model=model)
        self.assertIn("shown in “Cardholder”", out["proposals"][0]["summary"])
        exploreai.decide(out["proposals"][0]["id"], True)
        s = ok("GET", "state")
        rid = s["resources"][-1]["id"]
        self.assertIn([rid, p["id"]], s["links"]["resource_projects"])
        self.assertIn([t["id"], rid], s["links"]["task_resources"])

    def test_existing_pathway_is_filled_not_duplicated(self):
        model = fake_model([{"content": "", "tool_calls": [{"function": {"name": "propose_pathway", "arguments": {
            "title": "Electronics basics", "interest": "Electronics", "stages": [
                {"kind": "foundations", "title": "Foundations"}, {"kind": "refinement", "title": "Refinement"}]}}}]}, {"content": "ok"}])
        out = exploreai.chat({"role": "learning", "message": "plan electronics"}, model=model)
        exploreai.decide(out["proposals"][0]["id"], True)
        pw = ok("GET", "state")["pathways"][0]
        # a second pathway for the same interest is refused, with a pointer to the existing one
        model = fake_model([{"content": "", "tool_calls": [
            {"function": {"name": "propose_pathway", "arguments": {"title": "Refinement", "interest": "Electronics",
                                                                   "stages": [{"kind": "refinement", "title": "Refinement"}]}}},
            {"function": {"name": "propose_pathway_items", "arguments": {"stage": "foundations", "stage_description": "Small",
                "items": [{"kind": "concept", "title": "Resistors and LEDs"}, {"title": "Use a multimeter"}]}}},
        ]}, {"content": "Card below."}])
        out = exploreai.chat({"role": "learning", "entity_type": "pathway", "entity_id": pw["id"], "message": "fill foundations"}, model=model)
        self.assertIn("already a pathway", model.seen[1][-2]["content"])
        self.assertEqual([x["summary"] for x in out["proposals"]], ["Add 2 items to the “Foundations” stage and describe it"])
        exploreai.decide(out["proposals"][0]["id"], True)
        s = ok("GET", "state")
        self.assertEqual(len(s["pathways"]), 1)
        found = next(x for x in s["stages"] if x["kind"] == "foundations")
        self.assertEqual(sorted(e["title"] for e in s["exercises"] if e["stage_id"] == found["id"]), ["Resistors and LEDs", "Use a multimeter"])
        self.assertEqual(found["description"], "Small")
        # the same items again add nothing and are refused
        model = fake_model([{"content": "", "tool_calls": [{"function": {"name": "propose_pathway_items", "arguments": {
            "pathway_id": pw["id"], "stage": "Foundations", "items": [{"title": "use a multimeter"}]}}}]}, {"content": "ok"}])
        out = exploreai.chat({"conversation_id": out["conversation_id"], "message": "again"}, model=model)
        self.assertEqual(out["proposals"], [])
        # delete forever takes stages and their items with it; plain delete archives
        ok("DELETE", "pathways/" + pw["id"])
        self.assertEqual(ok("GET", "pathways/" + pw["id"])["status"], "archived")
        ok("DELETE", "pathways/" + pw["id"] + "/forever")
        s = ok("GET", "state")
        self.assertEqual((s["pathways"], s["stages"], s["exercises"]), ([], [], []))

    def test_tidy_duplicates_and_stage_changes(self):
        p = self.project()
        a = ok("POST", "milestones", {"project_id": p["id"], "title": "Prep"})
        b = ok("POST", "milestones", {"project_id": p["id"], "title": "Make"})
        a2 = ok("POST", "milestones", {"project_id": p["id"], "title": "prep"})
        t1 = ok("POST", "tasks", {"project_id": p["id"], "milestone_id": a["id"], "title": "Cut leather", "description": "3 mm veg tan"})
        ok("PUT", "tasks/" + t1["id"], {"status": "in_progress"})
        ok("POST", "tasks", {"project_id": p["id"], "milestone_id": a2["id"], "title": "Cut leather"})
        ok("POST", "tasks", {"project_id": p["id"], "milestone_id": a2["id"], "title": "Mark lines"})
        model = fake_model([{"content": "", "tool_calls": [
            {"function": {"name": "propose_tidy_plan", "arguments": {}}},
            {"function": {"name": "propose_stage_update", "arguments": {"stage": "Make", "title": "Stitch and finish"}}},
        ]}, {"content": "Two cards."}])
        out = exploreai.chat({"role": "project", "entity_type": "project", "entity_id": p["id"], "message": "tidy"}, model=model)
        self.assertEqual([x["summary"] for x in out["proposals"]],
                         ["Tidy the plan: merge 1 duplicate stage and remove 1 duplicate task", "Change the stage “Make” to “Stitch and finish”"])
        for prop in out["proposals"]:
            exploreai.decide(prop["id"], True)
        s = ok("GET", "state")
        self.assertEqual(sorted(m["title"] for m in s["milestones"]), ["Prep", "Stitch and finish"])
        self.assertEqual(sorted((t["title"], t["milestone_id"]) for t in s["tasks"]), [("Cut leather", a["id"]), ("Mark lines", a["id"])])
        self.assertEqual(next(t for t in s["tasks"] if t["title"] == "Cut leather")["id"], t1["id"], "the one in progress stays")
        # nothing left to tidy is refused; removing a stage moves its tasks
        model = fake_model([{"content": "", "tool_calls": [
            {"function": {"name": "propose_tidy_plan", "arguments": {}}},
            {"function": {"name": "propose_stage_update", "arguments": {"stage": "Prep", "remove": True, "move_tasks_to": "Stitch and finish"}}},
        ]}, {"content": "ok"}])
        out = exploreai.chat({"conversation_id": out["conversation_id"], "message": "more"}, model=model)
        self.assertEqual([x["kind"] for x in out["proposals"]], ["stage_update"])
        self.assertIn("no duplicate stages", model.seen[1][-2]["content"])
        exploreai.decide(out["proposals"][0]["id"], True)
        s = ok("GET", "state")
        self.assertEqual([m["id"] for m in s["milestones"]], [b["id"]])
        self.assertTrue(all(t["milestone_id"] == b["id"] for t in s["tasks"]))

    def test_model_down_is_reported_not_raised(self):
        events = []

        def boom(*a, **k):
            raise ConnectionRefusedError()
        orig = exploreai.chat
        exploreai.chat = lambda data, emit=None: boom()
        try:
            exploreai.chat_stream(json.dumps({"message": "hi"}).encode(), lambda b: events.append(json.loads(b)))
        finally:
            exploreai.chat = orig
        self.assertEqual(events[-1]["type"], "error")
        # core data still works
        self.assertEqual(len(ok("GET", "state")["interests"]), 7)


class PhoneIdeasTest(Base):
    ID = "0123456789ab"

    def send(self, op, status=200):
        st, data = phoneideas.handle("POST", phoneideas.PATH, "", json.dumps({"op": op}).encode())
        self.assertEqual(st, status, data)
        return data

    def list(self):
        return phoneideas.handle("GET", phoneideas.PATH)[1]

    def test_note_change_convert_archive(self):
        p, leather = self.project(), next(i["id"] for i in ok("GET", "state")["interests"] if i["name"] == "Leatherwork")
        op = {"id": self.ID, "new": True, "at": "2026-01-02T03:04:05Z", "set": {
            "text": "Glass edge, for the cardholder", "url": "https://youtu.be/dQw4w9WgXcQ", "tags": ["edges"], "interests": [leather, "gone"], "projects": [p["id"]]}}
        self.send(op)
        self.send(op)  # the answer got lost on the way: no second idea
        s = self.list()
        self.assertEqual(len(s["ideas"]), 1)
        i = s["ideas"][0]
        self.assertEqual((i["url"], i["interests"], i["projects"], i["tags"], i["created_at"]),
                         ("https://youtu.be/dQw4w9WgXcQ", [leather], [p["id"]], ["edges"], "2026-01-02T03:04:05Z"))
        self.assertEqual(exploreai.project_detail(p["id"])["ideas_to_use"][0]["text"], op["set"]["text"])
        self.send({"id": self.ID, "set": {"body": "Try it on scrap"}})
        self.assertEqual(self.list()["ideas"][0]["text"], op["set"]["text"])
        for _ in range(2):
            self.send({"id": self.ID, "convert": {"title": "Edge samples"}})
        st = ok("GET", "state")
        made = [x for x in st["projects"] if x["idea_id"] == self.ID]
        self.assertEqual([x["title"] for x in made], ["Edge samples"])
        self.assertTrue(any("youtu.be" in n["body"] for n in st["notes"] if n["entity_id"] == made[0]["id"]))
        self.send({"id": self.ID, "archive": True})
        self.assertEqual(self.list()["ideas"], [])

    def test_refused(self):
        for url in ("javascript:alert(1)", "youtube", "https://a b"):
            self.send({"id": self.ID, "new": True, "set": {"text": "x", "url": url}}, 400)
        self.send({"id": "../x", "new": True, "set": {"text": "x"}}, 400)
        self.send({"id": self.ID, "new": True, "set": {"text": ""}}, 400)
        self.assertTrue(self.send({"id": self.ID, "set": {"text": "x"}})["gone"])
        self.assertEqual(self.list()["ideas"], [])

    def test_older_database_keeps_its_ideas(self):
        steps = svc.MIGRATIONS
        try:
            svc.MIGRATIONS = steps[:3]
            svc.db().execute("INSERT INTO ideas (id, text, created_at, updated_at) VALUES ('old', 'Before', '2026', '2026')")
            svc.db().commit()
        finally:
            svc.MIGRATIONS = steps
        svc.reset_for_tests(self.tmp.name)
        self.assertEqual([(i["text"], i["url"]) for i in self.list()["ideas"]], [("Before", "")])


if __name__ == "__main__":
    unittest.main()
