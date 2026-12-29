"""Explore: interests, ideas, projects, learning, practice, library and history.

Data lives in SQLite at explore/data/explore.db (git-ignored, never served as a file),
like the mail cache. The schema is versioned with PRAGMA user_version; MIGRATIONS
are applied in order on first use, so an older database is upgraded in place and
nothing is dropped.

Routes (all under /api/explore/, wired into server.py):
  GET    state                          everything the page needs, plus computed project summaries
  GET    <table>/<id>                   one row
  POST   <table>                        create (fields are validated against TABLES)
  PUT    <table>/<id>                   update
  DELETE <table>/<id>                   delete (interests, ideas, pathways and resources archive instead)
  PUT    <table>/<id>/links/<other>     {"ids": [...]} sets a many-to-many link
  POST   <table>/reorder                {"ids": [...]} sets positions (tasks, milestones, stages, exercises, interests)
  POST   projects/<id>/pause|resume
  POST   ideas/<id>/convert             makes a project from an idea (only when asked)
  POST   tasks/<id>/block               {"summary"} opens a blocker for the unblocking workflow
  POST   blockers/<id>/resolve          closes it and puts the task back to ready
  POST   sessions/start, sessions/<id>/finish
  POST   media                          {"data_url"| "url", "project_id"|"interest_id", "kind", "caption"}
  GET    media/<id>/file
  GET    projects/<id>/canvas           {"nodes", "edges"} (not part of state: only the canvas page needs it)
  POST   projects/<id>/canvas-nodes     {"kind": image|text|shape|card, "x", "y", "w", "h", ...}
  POST   projects/<id>/canvas-edges     {"source_id", "target_id", "style"}
  PUT    canvas-nodes/<id>, canvas-edges/<id>     partial update
  DELETE canvas-nodes/<id>, canvas-edges/<id>
  GET/PUT prefs
  /api/explore/ai/*                     see exploreai.py
  /api/explore/videos/*                 see ideavideos.py
  GET/POST sort                         the model's own categories for the ideas, see ideasort.py
"""
import base64
import json
import math
import os
import re
import sqlite3
import threading
import uuid
from datetime import date, datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.environ.get("EXPLORE_DATA_DIR") or os.path.join(HERE, "data")
PREFIX = "/api/explore/"
_lock = threading.RLock()


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def new_id():
    return uuid.uuid4().hex[:12]


# ---------------------------------------------------------------- schema

INTEREST_STATUS = ("active", "casual", "exploring", "idea_library", "paused", "archived")
IDEA_STATUS = ("captured", "exploring", "developed", "ready", "converted", "archived")
PROJECT_KIND = ("exercise", "small", "ambitious")
PROJECT_STATUS = ("idea", "planning", "ready", "in_progress", "learning_required", "blocked",
                  "paused", "completed", "abandoned")
TASK_STATUS = ("not_started", "ready", "in_progress", "learning_required", "blocked", "completed")
SKILL_LEVEL = ("not_started", "exploring", "learning", "practised", "independent", "proficient")
STAGE_KIND = ("foundations", "first_attempt", "application", "refinement", "practice")
BLOCKER_STAGE = ("identify", "learn", "methods", "practice", "confirm", "resolved")
RESOURCE_KIND = ("book", "chapter", "article", "video", "tutorial", "documentation", "website",
                 "image", "note", "material", "research")
RESOURCE_STATUS = ("saved", "learning", "reference", "completed", "archived")
READING_STATUS = ("to_read", "reading", "finished", "paused")
SESSION_KIND = ("micro", "development", "project")
SESSION_STATUS = ("planned", "active", "done")
MEDIA_KIND = ("idea", "inspiration", "research", "sketch", "development", "material", "failed",
              "revision", "final", "other")
NOTE_KIND = ("note", "reflection", "passage", "ai")
CANVAS_KIND = ("image", "text", "shape", "card")
CANVAS_CARD = ("task", "resource", "idea")
ENTITY = ("interest", "idea", "project", "task", "skill", "pathway", "exercise", "resource", "session", "blocker")

MIGRATIONS = [
    # 1: the whole first schema
    """
    CREATE TABLE interests (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'exploring' CHECK (status IN %(INTEREST_STATUS)s),
      topics TEXT NOT NULL DEFAULT '', image_url TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
      position INTEGER NOT NULL DEFAULT 0, archived_at TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE skills (
      id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE, description TEXT NOT NULL DEFAULT '',
      level TEXT NOT NULL DEFAULT 'not_started' CHECK (level IN %(SKILL_LEVEL)s),
      notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE skill_history (
      id TEXT PRIMARY KEY, skill_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
      from_level TEXT, to_level TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT 'user',
      created_at TEXT NOT NULL);
    CREATE TABLE ideas (
      id TEXT PRIMARY KEY, text TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'captured' CHECK (status IN %(IDEA_STATUS)s),
      project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE projects (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
      outcome TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'small' CHECK (kind IN %(PROJECT_KIND)s),
      status TEXT NOT NULL DEFAULT 'planning' CHECK (status IN %(PROJECT_STATUS)s),
      difficulty INTEGER CHECK (difficulty BETWEEN 1 AND 5), estimate TEXT NOT NULL DEFAULT '',
      materials TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
      idea_id TEXT REFERENCES ideas(id) ON DELETE SET NULL,
      portfolio INTEGER NOT NULL DEFAULT 0, paused_from TEXT,
      last_activity_at TEXT, completed_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE project_milestones (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', position INTEGER NOT NULL DEFAULT 0,
      done_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE project_tasks (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      milestone_id TEXT REFERENCES project_milestones(id) ON DELETE SET NULL,
      title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'not_started' CHECK (status IN %(TASK_STATUS)s),
      estimate_min INTEGER CHECK (estimate_min BETWEEN 1 AND 6000),
      skill_id TEXT REFERENCES skills(id) ON DELETE SET NULL,
      notes TEXT NOT NULL DEFAULT '', position INTEGER NOT NULL DEFAULT 0,
      completed_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE task_dependencies (
      task_id TEXT NOT NULL REFERENCES project_tasks(id) ON DELETE CASCADE,
      depends_on_id TEXT NOT NULL REFERENCES project_tasks(id) ON DELETE CASCADE,
      PRIMARY KEY (task_id, depends_on_id), CHECK (task_id <> depends_on_id));
    CREATE TABLE learning_pathways (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, objective TEXT NOT NULL DEFAULT '',
      interest_id TEXT REFERENCES interests(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'completed', 'archived')),
      notes TEXT NOT NULL DEFAULT '', reflection TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE learning_stages (
      id TEXT PRIMARY KEY, pathway_id TEXT NOT NULL REFERENCES learning_pathways(id) ON DELETE CASCADE,
      kind TEXT NOT NULL DEFAULT 'foundations' CHECK (kind IN %(STAGE_KIND)s),
      title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', position INTEGER NOT NULL DEFAULT 0,
      done_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE exercises (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'exercise' CHECK (kind IN ('concept', 'exercise')),
      stage_id TEXT REFERENCES learning_stages(id) ON DELETE SET NULL,
      skill_id TEXT REFERENCES skills(id) ON DELETE SET NULL,
      project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
      task_id TEXT REFERENCES project_tasks(id) ON DELETE SET NULL,
      estimate_min INTEGER CHECK (estimate_min BETWEEN 1 AND 6000),
      status TEXT NOT NULL DEFAULT 'not_started' CHECK (status IN ('not_started', 'in_progress', 'done')),
      notes TEXT NOT NULL DEFAULT '', position INTEGER NOT NULL DEFAULT 0,
      done_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE blockers (
      id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES project_tasks(id) ON DELETE CASCADE,
      summary TEXT NOT NULL DEFAULT '', known TEXT NOT NULL DEFAULT '', missing TEXT NOT NULL DEFAULT '',
      approach TEXT NOT NULL DEFAULT '',
      stage TEXT NOT NULL DEFAULT 'identify' CHECK (stage IN %(BLOCKER_STAGE)s),
      exercise_id TEXT REFERENCES exercises(id) ON DELETE SET NULL,
      conversation_id TEXT, resolved_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE resources (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
      url TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'website' CHECK (kind IN %(RESOURCE_KIND)s),
      status TEXT NOT NULL DEFAULT 'saved' CHECK (status IN %(RESOURCE_STATUS)s),
      author TEXT NOT NULL DEFAULT '', subject TEXT NOT NULL DEFAULT '',
      reading_status TEXT CHECK (reading_status IN %(READING_STATUS)s),
      current_position TEXT NOT NULL DEFAULT '',
      parent_id TEXT REFERENCES resources(id) ON DELETE SET NULL,
      notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE notes (
      id TEXT PRIMARY KEY, entity_type TEXT NOT NULL CHECK (entity_type IN %(ENTITY)s), entity_id TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'note' CHECK (kind IN %(NOTE_KIND)s),
      body TEXT NOT NULL, location TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE INDEX notes_entity ON notes(entity_type, entity_id);
    CREATE TABLE practice_sessions (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL DEFAULT 'development' CHECK (kind IN %(SESSION_KIND)s),
      status TEXT NOT NULL DEFAULT 'done' CHECK (status IN %(SESSION_STATUS)s),
      interest_id TEXT REFERENCES interests(id) ON DELETE SET NULL,
      project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
      task_id TEXT REFERENCES project_tasks(id) ON DELETE SET NULL,
      skill_id TEXT REFERENCES skills(id) ON DELETE SET NULL,
      exercise_id TEXT REFERENCES exercises(id) ON DELETE SET NULL,
      activity TEXT NOT NULL DEFAULT '', duration_min INTEGER CHECK (duration_min BETWEEN 0 AND 1440),
      date TEXT, scheduled_for TEXT, started_at TEXT,
      outcome TEXT NOT NULL DEFAULT '', difficulty INTEGER CHECK (difficulty BETWEEN 1 AND 5),
      reflection TEXT NOT NULL DEFAULT '', next_step TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE media (
      id TEXT PRIMARY KEY,
      project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
      interest_id TEXT REFERENCES interests(id) ON DELETE CASCADE,
      session_id TEXT REFERENCES practice_sessions(id) ON DELETE SET NULL,
      kind TEXT NOT NULL DEFAULT 'development' CHECK (kind IN %(MEDIA_KIND)s),
      file TEXT, url TEXT NOT NULL DEFAULT '', caption TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE events (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '',
      interest_id TEXT REFERENCES interests(id) ON DELETE SET NULL,
      project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
      skill_id TEXT REFERENCES skills(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL);
    CREATE INDEX events_time ON events(created_at);
    CREATE TABLE preferences (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE tags (
      entity_type TEXT NOT NULL CHECK (entity_type IN %(ENTITY)s), entity_id TEXT NOT NULL,
      tag TEXT NOT NULL COLLATE NOCASE, PRIMARY KEY (entity_type, entity_id, tag));
    CREATE TABLE ai_conversations (
      id TEXT PRIMARY KEY, role TEXT NOT NULL, entity_type TEXT, entity_id TEXT, title TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE ai_messages (
      id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('user', 'assistant')), content TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE ai_proposals (
      id TEXT PRIMARY KEY, conversation_id TEXT REFERENCES ai_conversations(id) ON DELETE SET NULL,
      message_id TEXT, kind TEXT NOT NULL, summary TEXT NOT NULL, payload TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
      result TEXT, created_at TEXT NOT NULL, decided_at TEXT);
    -- many-to-many links
    CREATE TABLE interest_skills (interest_id TEXT NOT NULL REFERENCES interests(id) ON DELETE CASCADE,
      skill_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE, PRIMARY KEY (interest_id, skill_id));
    CREATE TABLE project_interests (project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      interest_id TEXT NOT NULL REFERENCES interests(id) ON DELETE CASCADE, PRIMARY KEY (project_id, interest_id));
    CREATE TABLE project_skills (project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      skill_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE, PRIMARY KEY (project_id, skill_id));
    CREATE TABLE idea_interests (idea_id TEXT NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,
      interest_id TEXT NOT NULL REFERENCES interests(id) ON DELETE CASCADE, PRIMARY KEY (idea_id, interest_id));
    CREATE TABLE idea_skills (idea_id TEXT NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,
      skill_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE, PRIMARY KEY (idea_id, skill_id));
    CREATE TABLE idea_links (a_id TEXT NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,
      b_id TEXT NOT NULL REFERENCES ideas(id) ON DELETE CASCADE, PRIMARY KEY (a_id, b_id), CHECK (a_id < b_id));
    CREATE TABLE pathway_skills (pathway_id TEXT NOT NULL REFERENCES learning_pathways(id) ON DELETE CASCADE,
      skill_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE, PRIMARY KEY (pathway_id, skill_id));
    CREATE TABLE pathway_projects (pathway_id TEXT NOT NULL REFERENCES learning_pathways(id) ON DELETE CASCADE,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, PRIMARY KEY (pathway_id, project_id));
    CREATE TABLE pathway_resources (pathway_id TEXT NOT NULL REFERENCES learning_pathways(id) ON DELETE CASCADE,
      resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE, PRIMARY KEY (pathway_id, resource_id));
    CREATE TABLE resource_interests (resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
      interest_id TEXT NOT NULL REFERENCES interests(id) ON DELETE CASCADE, PRIMARY KEY (resource_id, interest_id));
    CREATE TABLE resource_skills (resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
      skill_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE, PRIMARY KEY (resource_id, skill_id));
    CREATE TABLE resource_projects (resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, PRIMARY KEY (resource_id, project_id));
    CREATE TABLE resource_ideas (resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
      idea_id TEXT NOT NULL REFERENCES ideas(id) ON DELETE CASCADE, PRIMARY KEY (resource_id, idea_id));
    CREATE TABLE task_resources (task_id TEXT NOT NULL REFERENCES project_tasks(id) ON DELETE CASCADE,
      resource_id TEXT NOT NULL REFERENCES resources(id) ON DELETE CASCADE, PRIMARY KEY (task_id, resource_id));
    """,
    # 2: the user's seven starting interests (runs once; deleting them later does not bring them back)
    "seed",
    # 3: a free-form canvas per project. Positions are canvas coordinates, never screen ones.
    """
    CREATE TABLE canvas_nodes (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN %(CANVAS_KIND)s),
      media_id TEXT REFERENCES media(id) ON DELETE CASCADE,
      entity_type TEXT CHECK (entity_type IN %(CANVAS_CARD)s), entity_id TEXT,
      x REAL NOT NULL DEFAULT 0, y REAL NOT NULL DEFAULT 0, w REAL NOT NULL, h REAL NOT NULL,
      z_index INTEGER NOT NULL DEFAULT 0, locked INTEGER NOT NULL DEFAULT 0,
      content TEXT NOT NULL DEFAULT '', config TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE INDEX canvas_nodes_project ON canvas_nodes(project_id);
    CREATE TABLE canvas_edges (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      source_id TEXT NOT NULL REFERENCES canvas_nodes(id) ON DELETE CASCADE,
      target_id TEXT NOT NULL REFERENCES canvas_nodes(id) ON DELETE CASCADE,
      style TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      CHECK (source_id <> target_id));
    CREATE INDEX canvas_edges_project ON canvas_edges(project_id);
    """,
    # 4: an idea can keep a link (the video it came from) and be used in projects without becoming one
    """
    ALTER TABLE ideas ADD COLUMN url TEXT NOT NULL DEFAULT '';
    CREATE TABLE idea_projects (idea_id TEXT NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, PRIMARY KEY (idea_id, project_id));
    """,
    # 5: what's in the video an idea links to (ideavideos.py); words, stills and summary are JSON
    """
    CREATE TABLE idea_videos (
      idea_id TEXT PRIMARY KEY REFERENCES ideas(id) ON DELETE CASCADE, url TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'done', 'failed')),
      asked INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0, retry_at TEXT, problem TEXT,
      title TEXT, author TEXT, about TEXT, seconds INTEGER, spoken TEXT, words TEXT, stills TEXT, looked INTEGER,
      summary TEXT, made_at TEXT);
    """,
    # 6: the local model's own sorting of the ideas (ideasort.py), one row; data is JSON
    """
    CREATE TABLE idea_sort (
      id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT, sig TEXT, made_at TEXT, asked INTEGER NOT NULL DEFAULT 0,
      fresh INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0, tried TEXT, retry_at TEXT, problem TEXT);
    """,
]

# Join tables: (table, other) -> (join table, this column, other column)
LINKS = {
    ("interests", "skills"): ("interest_skills", "interest_id", "skill_id"),
    ("skills", "interests"): ("interest_skills", "skill_id", "interest_id"),
    ("projects", "interests"): ("project_interests", "project_id", "interest_id"),
    ("interests", "projects"): ("project_interests", "interest_id", "project_id"),
    ("projects", "skills"): ("project_skills", "project_id", "skill_id"),
    ("skills", "projects"): ("project_skills", "skill_id", "project_id"),
    ("ideas", "interests"): ("idea_interests", "idea_id", "interest_id"),
    ("ideas", "skills"): ("idea_skills", "idea_id", "skill_id"),
    ("ideas", "projects"): ("idea_projects", "idea_id", "project_id"),   # used in; ideas.project_id is what it became
    ("projects", "ideas"): ("idea_projects", "project_id", "idea_id"),
    ("ideas", "ideas"): ("idea_links", "a_id", "b_id"),   # symmetric, stored a < b
    ("pathways", "skills"): ("pathway_skills", "pathway_id", "skill_id"),
    ("pathways", "projects"): ("pathway_projects", "pathway_id", "project_id"),
    ("pathways", "resources"): ("pathway_resources", "pathway_id", "resource_id"),
    ("resources", "interests"): ("resource_interests", "resource_id", "interest_id"),
    ("resources", "skills"): ("resource_skills", "resource_id", "skill_id"),
    ("resources", "projects"): ("resource_projects", "resource_id", "project_id"),
    ("resources", "ideas"): ("resource_ideas", "resource_id", "idea_id"),
    ("tasks", "resources"): ("task_resources", "task_id", "resource_id"),
    ("tasks", "dependencies"): ("task_dependencies", "task_id", "depends_on_id"),
}

# API name -> SQL table, fields the page may write, and their checks.
T = lambda n=4000: ("text", n)
E = lambda vals: ("enum", vals)
R = lambda table: ("ref", table)
I = lambda lo, hi: ("int", lo, hi)
TABLES = {
    "interests": ("interests", {"name": T(120), "description": T(), "status": E(INTEREST_STATUS), "topics": T(),
                                "image_url": T(2000), "notes": T(20000), "position": I(0, 100000)}, ["name"]),
    "skills": ("skills", {"name": T(120), "description": T(), "level": E(SKILL_LEVEL), "notes": T(20000)}, ["name"]),
    "ideas": ("ideas", {"text": T(4000), "title": T(200), "body": T(20000), "url": ("url", 2000),
                        "status": E(IDEA_STATUS)}, ["text"]),
    "projects": ("projects", {"title": T(200), "description": T(), "outcome": T(), "kind": E(PROJECT_KIND),
                              "status": E(PROJECT_STATUS), "difficulty": I(1, 5), "estimate": T(120),
                              "materials": T(), "notes": T(20000), "portfolio": ("bool",), "idea_id": R("ideas")},
                 ["title"]),
    "milestones": ("project_milestones", {"project_id": R("projects"), "title": T(200), "description": T(),
                                          "position": I(0, 100000), "done": ("bool",)}, ["project_id", "title"]),
    "tasks": ("project_tasks", {"project_id": R("projects"), "milestone_id": R("milestones"), "title": T(200),
                                "description": T(), "status": E(TASK_STATUS), "estimate_min": I(1, 6000),
                                "skill_id": R("skills"), "notes": T(20000), "position": I(0, 100000)},
              ["project_id", "title"]),
    "pathways": ("learning_pathways", {"title": T(200), "objective": T(), "interest_id": R("interests"),
                                       "status": E(("active", "paused", "completed", "archived")),
                                       "notes": T(20000), "reflection": T(20000)}, ["title"]),
    "stages": ("learning_stages", {"pathway_id": R("pathways"), "kind": E(STAGE_KIND), "title": T(200),
                                   "description": T(), "position": I(0, 100000), "done": ("bool",)},
               ["pathway_id", "title"]),
    "exercises": ("exercises", {"title": T(200), "description": T(), "kind": E(("concept", "exercise")),
                                "stage_id": R("stages"), "skill_id": R("skills"), "project_id": R("projects"),
                                "task_id": R("tasks"), "estimate_min": I(1, 6000),
                                "status": E(("not_started", "in_progress", "done")), "notes": T(20000),
                                "position": I(0, 100000)}, ["title"]),
    "blockers": ("blockers", {"task_id": R("tasks"), "summary": T(), "known": T(), "missing": T(), "approach": T(),
                              "stage": E(BLOCKER_STAGE), "exercise_id": R("exercises")}, ["task_id"]),
    "resources": ("resources", {"title": T(300), "description": T(), "url": T(2000), "kind": E(RESOURCE_KIND),
                                "status": E(RESOURCE_STATUS), "author": T(200), "subject": T(200),
                                "reading_status": E(READING_STATUS), "current_position": T(200),
                                "parent_id": R("resources"), "notes": T(20000)}, ["title"]),
    "notes": ("notes", {"entity_type": E(ENTITY), "entity_id": T(40), "kind": E(NOTE_KIND), "body": T(20000),
                        "location": T(200)}, ["entity_type", "entity_id", "body"]),
    "sessions": ("practice_sessions", {"kind": E(SESSION_KIND), "status": E(SESSION_STATUS),
                                       "interest_id": R("interests"), "project_id": R("projects"),
                                       "task_id": R("tasks"), "skill_id": R("skills"), "exercise_id": R("exercises"),
                                       "activity": T(300), "duration_min": I(0, 1440), "date": ("date",),
                                       "scheduled_for": ("datetime",), "outcome": T(), "difficulty": I(1, 5),
                                       "reflection": T(), "next_step": T(1000)}, []),
    "media": ("media", {"project_id": R("projects"), "interest_id": R("interests"), "session_id": R("sessions"),
                        "kind": E(MEDIA_KIND), "url": T(2000), "caption": T(1000)}, []),
}
ARCHIVE_ON_DELETE = {"interests": "archived", "ideas": "archived", "pathways": "archived", "resources": "archived"}
REORDERABLE = {"tasks", "milestones", "stages", "exercises", "interests"}
NOTE_ENTITY_TABLE = {"interest": "interests", "idea": "ideas", "project": "projects", "task": "tasks",
                     "skill": "skills", "pathway": "pathways", "exercise": "exercises", "resource": "resources",
                     "session": "sessions", "blocker": "blockers"}


class Bad(ValueError):
    """A request the page should fix (400)."""


# ---------------------------------------------------------------- database

_conn = None


def db():
    global _conn
    if _conn is None:
        os.makedirs(DATA_DIR, exist_ok=True)
        c = sqlite3.connect(os.path.join(DATA_DIR, "explore.db"), check_same_thread=False)
        c.row_factory = sqlite3.Row
        c.execute("PRAGMA foreign_keys = ON")
        c.execute("PRAGMA journal_mode = WAL")
        migrate(c)
        _conn = c
    return _conn


def reset_for_tests(path_dir):
    """Point at a fresh database folder (tests only)."""
    global _conn, DATA_DIR
    if _conn is not None:
        _conn.close()
    _conn, DATA_DIR = None, path_dir


def _sql_tuple(vals):
    return "(" + ", ".join("'%s'" % v for v in vals) + ")"


def migrate(c):
    version = c.execute("PRAGMA user_version").fetchone()[0]
    subs = {k: _sql_tuple(v) for k, v in globals().items() if isinstance(v, tuple) and k.isupper()
            and all(isinstance(x, str) for x in v)}
    for i, step in enumerate(MIGRATIONS[version:], start=version + 1):
        with c:
            if step == "seed":
                seed(c)
            else:
                c.executescript("BEGIN;" + (step % subs) + "COMMIT;")
            c.execute(f"PRAGMA user_version = {i}")


SEED_INTERESTS = [
    ("Electronics", "active",
     "Learn electronics inexpensively, building knowledge that can grow into fashion accessories, wearable "
     "technology and interactive objects. Acquiring a power supply and multimeter. Start from accessible "
     "fundamentals and move towards practical applications.",
     "Voltage, current and resistance; Ohm's law; Electrical components; Resistors, capacitors, LEDs and switches; "
     "Breadboards; Circuit construction; Power supplies; Basic circuit troubleshooting; Sensors; Microcontrollers; "
     "Wearable electronics"),
    ("Drawing", "casual",
     "Improve drawing and keep it an enjoyable creative practice. Existing experience: pencil drawing, "
     "black-and-white realistic rendering, and tracing as part of learning. Not a beginner.",
     "Colour; Colour theory; Coloured pencil techniques; Expressive drawing; Combining expressive qualities with "
     "realistic rendering; Composition; Visual storytelling; An individual visual style"),
    ("Leatherwork", "active",
     "Learn leather construction and making, from small exercises to finished objects such as cardholders, "
     "pouches and bags.",
     "Leather selection; Cutting; Pattern making; Punching holes; Hand stitching; Saddle stitching; Gluing; "
     "Hammering and setting hardware; Edge finishing; Wet moulding; Construction methods; Bag making"),
    ("Content creation", "casual",
     "Experiment with content around fashion, creativity, making things and personal interests. Flexible and "
     "enjoyable: publishing frequency, audience growth and money are not the point.",
     "Fashion content; Creative process documentation; Project documentation; Photography; Videography; Editing; "
     "Storytelling; A personal creative presence"),
    ("Reading", "casual",
     "Become more widely read across fiction, psychology and philosophy, with a particular interest in Carl Jung "
     "and analytical psychology (found through researching Gordon Matta-Clark's work). Dense theoretical texts are "
     "overwhelming to start with, so begin with accessible introductions and move gradually into harder works.",
     "Fiction; Psychology; Philosophy; Carl Jung and analytical psychology; Accessible introductions; "
     "Connections between authors and ideas"),
    ("Product and object design", "exploring",
     "Design objects that improve everyday life, and conceptual objects that may not be made straight away "
     "(chairs, tables, lamps). 3D printing is the main way to make things; little space for woodworking.",
     "Product design principles; Industrial design; CAD; Parametric modelling; 3D printing; Materials; "
     "Manufacturing processes; Design for assembly; Prototyping; Furniture design; Lighting design; "
     "Object sketching; Design research"),
    ("Electroplating", "exploring",
     "Explore electroplating as an experimental material technique, particularly for fashion and accessories. "
     "Acquiring resources now. Chemical and electrical safety are a required part of learning it: only follow "
     "verified guidance for any chemical process.",
     "Electroplated fashion samples; Surface experimentation; Metal finishes; Experimental accessories; "
     "Small-scale product and furniture models; Combining materials; The underlying science; Safety"),
]


def seed(c):
    if c.execute("SELECT COUNT(*) FROM interests").fetchone()[0]:
        return
    t = now()
    for i, (name, status, desc, topics) in enumerate(SEED_INTERESTS):
        c.execute("INSERT INTO interests (id, name, description, status, topics, position, created_at, updated_at)"
                  " VALUES (?,?,?,?,?,?,?,?)", (new_id(), name, desc, status, topics, i, t, t))
    c.execute("INSERT OR REPLACE INTO preferences VALUES ('mode', ?)", (json.dumps("break"),))


def rows(sql, args=()):
    return [dict(r) for r in db().execute(sql, args).fetchall()]


def row(sql, args=()):
    r = db().execute(sql, args).fetchone()
    return dict(r) if r else None


def get(api, id_):
    table = TABLES[api][0]
    return row(f"SELECT * FROM {table} WHERE id = ?", (id_,))


def event(kind, title, detail="", interest_id=None, project_id=None, skill_id=None):
    db().execute("INSERT INTO events (id, kind, title, detail, interest_id, project_id, skill_id, created_at)"
                 " VALUES (?,?,?,?,?,?,?,?)", (new_id(), kind, title[:300], detail[:2000], interest_id,
                                               project_id, skill_id, now()))


def touch_project(pid):
    if pid:
        db().execute("UPDATE projects SET last_activity_at = ? WHERE id = ?", (now(), pid))


# ---------------------------------------------------------------- validation

def clean(api, data, partial):
    if not isinstance(data, dict):
        raise Bad("expected a JSON object")
    table, fields, required = TABLES[api]
    out = {}
    for k, v in data.items():
        if k not in fields:
            continue
        spec = fields[k]
        kind = spec[0]
        if v is None or (v == "" and kind in ("ref", "int", "date", "datetime", "enum")):
            if k in required:
                raise Bad(f"{k} is required")
            if kind == "enum" and api == "resources" and k == "reading_status":
                out[k] = None
                continue
            if kind == "enum":
                raise Bad(f"{k} must be one of: {', '.join(spec[1])}")
            out[k] = "" if kind in ("text", "url") else None
            continue
        if kind == "text":
            if not isinstance(v, str):
                raise Bad(f"{k} must be text")
            v = v.strip()
            if len(v) > spec[1]:
                raise Bad(f"{k} is too long (max {spec[1]} characters)")
        elif kind == "url":  # shown as a link, so nothing but a web address
            v = v.strip() if isinstance(v, str) else None
            if v is None or len(v) > spec[1] or (v and not re.fullmatch(r"https?://\S+", v, re.I)):
                raise Bad(f"{k} must be a web address (https://…)")
        elif kind == "enum":
            if v not in spec[1]:
                raise Bad(f"{k} must be one of: {', '.join(spec[1])}")
        elif kind == "int":
            try:
                v = int(v)
            except (TypeError, ValueError):
                raise Bad(f"{k} must be a whole number")
            if not spec[1] <= v <= spec[2]:
                raise Bad(f"{k} must be between {spec[1]} and {spec[2]}")
        elif kind == "bool":
            v = bool(v)
        elif kind == "ref":
            if not isinstance(v, str) or not get(spec[1], v):
                raise Bad(f"{k}: no such {spec[1][:-1]}")
        elif kind == "date":
            if not isinstance(v, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", v):
                raise Bad(f"{k} must be a date (YYYY-MM-DD)")
        elif kind == "datetime":
            if not isinstance(v, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?", v[:19]):
                raise Bad(f"{k} must be a date and time")
        out[k] = v
    if not partial:
        for k in required:
            if out.get(k) in (None, ""):
                raise Bad(f"{k} is required")
    return out


# ---------------------------------------------------------------- writes

def create(api, data, log=True, rid=None):
    vals = clean(api, data, partial=False)
    table = TABLES[api][0]
    t = now()
    vals = _before_write(api, None, vals)
    rid = rid or new_id()
    vals.update(id=rid, created_at=t, updated_at=t)
    if api in REORDERABLE and "position" not in vals:
        parent = {"tasks": "project_id", "milestones": "project_id", "stages": "pathway_id"}.get(api)
        where, args = (f"WHERE {parent} = ?", (vals[parent],)) if parent and vals.get(parent) else ("", ())
        vals["position"] = db().execute(f"SELECT COALESCE(MAX(position) + 1, 0) FROM {table} {where}", args).fetchone()[0]
    if api == "projects":
        vals["last_activity_at"] = t
    if api == "sessions":
        vals.setdefault("status", "done")
        if vals["status"] == "done" and not vals.get("date"):
            vals["date"] = date.today().isoformat()
    cols = ", ".join(vals)
    db().execute(f"INSERT INTO {table} ({cols}) VALUES ({', '.join('?' for _ in vals)})", list(vals.values()))
    new = get(api, rid)
    if log:
        _after_write(api, None, new)
    return new


def update(api, rid, data):
    old = get(api, rid)
    if not old:
        raise LookupError(f"no such {api[:-1]}")
    vals = clean(api, data, partial=True)
    for k in ("project_id", "pathway_id", "entity_type", "entity_id", "task_id"):
        if k in vals and api in ("milestones", "tasks", "stages", "notes", "blockers") and vals[k] != old.get(k):
            raise Bad(f"{k} can't be changed")
    vals = _before_write(api, old, vals)
    if not vals:
        return old
    vals["updated_at"] = now()
    table = TABLES[api][0]
    db().execute(f"UPDATE {table} SET {', '.join(k + ' = ?' for k in vals)} WHERE id = ?", [*vals.values(), rid])
    new = get(api, rid)
    _after_write(api, old, new)
    return new


def _before_write(api, old, vals):
    """Derived columns: done flags to timestamps, completion dates, pause memory."""
    t = now()
    if api in ("milestones", "stages") and "done" in vals:
        done = vals.pop("done")
        if old is None or bool(old.get("done_at")) != done:
            vals["done_at"] = t if done else None
    if api == "tasks" and "status" in vals:
        if vals["status"] == "completed" and (old is None or old["status"] != "completed"):
            vals["completed_at"] = t
        elif vals["status"] != "completed":
            vals["completed_at"] = None
    if api == "exercises" and "status" in vals:
        vals["done_at"] = t if vals["status"] == "done" else None
    if api == "projects" and "status" in vals and old:
        if vals["status"] == "paused" and old["status"] != "paused":
            vals["paused_from"] = old["status"]
        if vals["status"] == "completed" and old["status"] != "completed":
            vals["completed_at"] = t
        elif vals["status"] != "completed":
            vals["completed_at"] = None
    if api == "projects" and old is None and vals.get("status") == "completed":
        vals["completed_at"] = t
    if api == "tasks" and old and "milestone_id" in vals and vals["milestone_id"]:
        m = get("milestones", vals["milestone_id"])
        if m["project_id"] != old["project_id"]:
            raise Bad("that stage belongs to another project")
    if api == "tasks" and old is None and vals.get("milestone_id"):
        m = get("milestones", vals["milestone_id"])
        if m["project_id"] != vals["project_id"]:
            raise Bad("that stage belongs to another project")
    if api == "notes" and old is None:
        if not get(NOTE_ENTITY_TABLE[vals["entity_type"]], vals["entity_id"]):
            raise Bad("the note's subject no longer exists")
    if api == "skills" and vals.get("name"):
        dup = row("SELECT id FROM skills WHERE name = ? COLLATE NOCASE", (vals["name"],))
        if dup and (old is None or dup["id"] != old["id"]):
            raise Bad(f"There's already a skill called {vals['name']}.")
    if api == "media" and old is None and not (vals.get("project_id") or vals.get("interest_id")):
        raise Bad("an image belongs to a project or an interest")
    return vals


def _project_of(api, r):
    if not r:
        return None
    if api in ("milestones", "tasks", "sessions", "media", "exercises"):
        return r.get("project_id")
    if api == "blockers":
        t = get("tasks", r["task_id"])
        return t and t["project_id"]
    if api == "notes":
        if r["entity_type"] == "project":
            return r["entity_id"]
        if r["entity_type"] == "task":
            t = get("tasks", r["entity_id"])
            return t and t["project_id"]
    return None


def _after_write(api, old, new):
    pid = _project_of(api, new)
    if api != "projects":
        touch_project(pid)
    if api == "tasks":
        st = new["status"]
        if st == "completed" and (not old or old["status"] != "completed"):
            event("task_done", new["title"], project_id=pid, skill_id=new.get("skill_id"))
        if st == "blocked" and not open_blocker(new["id"]):
            create("blockers", {"task_id": new["id"]})
        if old and old["status"] == "blocked" and st in ("ready", "in_progress", "completed"):
            for b in rows("SELECT id FROM blockers WHERE task_id = ? AND resolved_at IS NULL", (new["id"],)):
                db().execute("UPDATE blockers SET stage = 'resolved', resolved_at = ?, updated_at = ? WHERE id = ?",
                             (now(), now(), b["id"]))
    elif api == "milestones" and new.get("done_at") and not (old and old.get("done_at")):
        event("milestone", new["title"], project_id=pid)
    elif api == "projects":
        if old is None:
            event("project_started", new["title"], project_id=new["id"])
        elif new["status"] != old["status"]:
            kind = {"completed": "project_done", "paused": "project_paused"}.get(new["status"], "project_status")
            event(kind, new["title"], detail=new["status"], project_id=new["id"])
        if old is None or new["status"] != old["status"]:
            db().execute("UPDATE projects SET last_activity_at = ? WHERE id = ?", (now(), new["id"]))
    elif api == "exercises" and new["status"] == "done" and not (old and old["status"] == "done"):
        event("exercise_done", new["title"], project_id=new.get("project_id"), skill_id=new.get("skill_id"))
    elif api == "sessions" and new["status"] == "done" and not (old and old["status"] == "done"):
        mins = f"{new['duration_min']} min" if new.get("duration_min") else ""
        event("session", new.get("activity") or "Practice session", detail=mins,
              interest_id=new.get("interest_id"), project_id=pid, skill_id=new.get("skill_id"))
    elif api == "skills" and old and new["level"] != old["level"]:
        record_level(new["id"], old["level"], new["level"], "", "user")
    elif api == "ideas" and old is None:
        event("idea", new["title"] or new["text"][:120])
    elif api == "interests" and old and new["status"] != old["status"]:
        if new["status"] == "archived":
            db().execute("UPDATE interests SET archived_at = ? WHERE id = ?", (now(), new["id"]))
        event("interest_status", new["name"], detail=new["status"], interest_id=new["id"])
    elif api == "media" and old is None:
        event("media", new.get("caption") or "Image added", detail=new["kind"], project_id=pid,
              interest_id=new.get("interest_id"))


def record_level(skill_id, frm, to, note, source):
    db().execute("INSERT INTO skill_history (id, skill_id, from_level, to_level, note, source, created_at)"
                 " VALUES (?,?,?,?,?,?,?)", (new_id(), skill_id, frm, to, note, source, now()))
    s = get("skills", skill_id)
    event("skill_level", s["name"], detail=f"{frm} → {to}", skill_id=skill_id)


def delete(api, rid, forever=False):
    """Archives where the record type keeps history (ARCHIVE_ON_DELETE) unless forever=True."""
    old = get(api, rid)
    if not old:
        raise LookupError(f"no such {api[:-1]}")
    if forever and api == "resources":  # a book's chapters go with it
        for c in rows("SELECT id FROM resources WHERE parent_id = ?", (rid,)):
            delete("resources", c["id"], forever=True)
    if forever and api == "pathways":  # its stages' concepts and exercises go with it (stages cascade)
        for e in rows("SELECT e.id FROM exercises e JOIN learning_stages s ON s.id = e.stage_id WHERE s.pathway_id = ?", (rid,)):
            delete("exercises", e["id"])
    if api in ARCHIVE_ON_DELETE and not forever:
        return update(api, rid, {"status": ARCHIVE_ON_DELETE[api]})
    table = TABLES[api][0]
    pid = _project_of(api, old)
    files = [old] if api == "media" else rows("SELECT file FROM media WHERE project_id = ? OR interest_id = ?", (rid, rid)) \
        if api in ("projects", "interests") else []
    for m in files:
        if m.get("file"):
            try:
                os.remove(os.path.join(DATA_DIR, "media", m["file"]))
            except OSError:
                pass
    db().execute(f"DELETE FROM {table} WHERE id = ?", (rid,))
    ent = {v: k for k, v in NOTE_ENTITY_TABLE.items()}.get(api)
    if ent:  # notes have no foreign key (they can hang off any record), so tidy them here
        db().execute("DELETE FROM notes WHERE entity_type = ? AND entity_id = ?", (ent, rid))
        db().execute("DELETE FROM tags WHERE entity_type = ? AND entity_id = ?", (ent, rid))
        db().execute("DELETE FROM canvas_nodes WHERE entity_type = ? AND entity_id = ?", (ent, rid))
    if api != "projects":
        touch_project(pid)
    return {"deleted": rid}


def set_links(api, rid, other, ids):
    key = (api, other)
    if key not in LINKS:
        raise Bad("those can't be linked")
    if not get(api, rid):
        raise LookupError(f"no such {api[:-1]}")
    if not isinstance(ids, list) or not all(isinstance(i, str) for i in ids):
        raise Bad("ids must be a list")
    other_api = "tasks" if other == "dependencies" else other
    ids = list(dict.fromkeys(i for i in ids if i != rid))
    for i in ids:
        if not get(other_api, i):
            raise Bad(f"no such {other_api[:-1]}: {i}")
    jt, a, b = LINKS[key]
    if key == ("ideas", "ideas"):
        db().execute("DELETE FROM idea_links WHERE a_id = ? OR b_id = ?", (rid, rid))
        for i in ids:
            db().execute("INSERT OR IGNORE INTO idea_links VALUES (?, ?)", tuple(sorted((rid, i))))
        return {"ids": ids}
    if key == ("tasks", "dependencies"):
        me = get("tasks", rid)
        for i in ids:
            if get("tasks", i)["project_id"] != me["project_id"]:
                raise Bad("a task can only wait on tasks in the same project")
            if _depends_on(i, rid):
                raise Bad("that would make a loop of tasks waiting on each other")
    db().execute(f"DELETE FROM {jt} WHERE {a} = ?", (rid,))
    for i in ids:
        db().execute(f"INSERT OR IGNORE INTO {jt} ({a}, {b}) VALUES (?, ?)", (rid, i))
    if api == "tasks":
        touch_project(get("tasks", rid)["project_id"])
    return {"ids": ids}


def set_tags(api, rid, tags):
    ent = {v: k for k, v in NOTE_ENTITY_TABLE.items()}.get(api)
    if not ent:
        raise Bad("those can't have tags")
    if not get(api, rid):
        raise LookupError(f"no such {api[:-1]}")
    if not isinstance(tags, list):
        raise Bad("tags must be a list")
    clean_tags = []
    for t in tags:
        t = re.sub(r"\s+", " ", str(t)).strip().lstrip("#")[:40]
        if t and t.lower() not in [x.lower() for x in clean_tags]:
            clean_tags.append(t)
    db().execute("DELETE FROM tags WHERE entity_type = ? AND entity_id = ?", (ent, rid))
    for t in clean_tags[:30]:
        db().execute("INSERT INTO tags VALUES (?, ?, ?)", (ent, rid, t))
    return {"tags": clean_tags}


def _depends_on(task, target, seen=None):
    """True if `task` (directly or not) waits on `target`."""
    seen = seen or set()
    for r in rows("SELECT depends_on_id FROM task_dependencies WHERE task_id = ?", (task,)):
        d = r["depends_on_id"]
        if d == target:
            return True
        if d not in seen:
            seen.add(d)
            if _depends_on(d, target, seen):
                return True
    return False


def reorder(api, ids):
    if api not in REORDERABLE:
        raise Bad("can't reorder those")
    table = TABLES[api][0]
    for pos, i in enumerate(ids or []):
        db().execute(f"UPDATE {table} SET position = ? WHERE id = ?", (pos, i))
    return {"ok": True}


# ---------------------------------------------------------------- workflows

def pause_project(pid):
    p = get("projects", pid)
    if not p:
        raise LookupError("no such project")
    if p["status"] == "paused":
        return p
    return update("projects", pid, {"status": "paused"})


def resume_project(pid):
    p = get("projects", pid)
    if not p:
        raise LookupError("no such project")
    back = p.get("paused_from") if p["status"] == "paused" else p["status"]
    if back in (None, "paused", "completed", "abandoned", "idea"):
        back = "in_progress"
    db().execute("UPDATE projects SET paused_from = NULL WHERE id = ?", (pid,))
    new = update("projects", pid, {"status": back})
    event("project_resumed", new["title"], project_id=pid)
    return new


def convert_idea(iid, data):
    idea = get("ideas", iid)
    if not idea:
        raise LookupError("no such idea")
    if idea["project_id"] and get("projects", idea["project_id"]):
        raise Bad("this idea is already a project")
    data = data or {}
    proj = create("projects", {
        "title": data.get("title") or idea["title"] or idea["text"][:80],
        "description": data.get("description") or idea["body"] or idea["text"],
        "kind": data.get("kind") or "small", "status": "planning", "idea_id": iid})
    for other, jt in (("interests", "idea_interests"), ("skills", "idea_skills")):
        col = other[:-1] + "_id"
        ids = [r[col] for r in rows(f"SELECT {col} FROM {jt} WHERE idea_id = ?", (iid,))]
        if ids:
            set_links("projects", proj["id"], other, ids)
    db().execute("UPDATE ideas SET status = 'converted', project_id = ?, updated_at = ? WHERE id = ?",
                 (proj["id"], now(), iid))
    # the original thought stays with the project as its first journal note
    create("notes", {"entity_type": "project", "entity_id": proj["id"], "kind": "note",
                     "body": "Started from the idea: " + idea["text"] + (("\n" + idea["url"]) if idea["url"] else "")})
    return proj


def open_blocker(task_id):
    return row("SELECT * FROM blockers WHERE task_id = ? AND resolved_at IS NULL ORDER BY created_at DESC",
               (task_id,))


def block_task(tid, data):
    task = get("tasks", tid)
    if not task:
        raise LookupError("no such task")
    b = open_blocker(tid)
    summary = ((data or {}).get("summary") or "").strip()[:4000]
    if not b:
        b = create("blockers", {"task_id": tid, "summary": summary})
    elif summary:
        b = update("blockers", b["id"], {"summary": summary})
    want = (data or {}).get("status") or "blocked"
    if want not in ("blocked", "learning_required"):
        want = "blocked"
    if task["status"] != want:
        db().execute("UPDATE project_tasks SET status = ?, updated_at = ? WHERE id = ?", (want, now(), tid))
    touch_project(task["project_id"])
    event("blocked", task["title"], detail=summary, project_id=task["project_id"])
    return get("blockers", b["id"])


def resolve_blocker(bid, data):
    b = get("blockers", bid)
    if not b:
        raise LookupError("no such blocker")
    t = now()
    db().execute("UPDATE blockers SET stage = 'resolved', resolved_at = ?, updated_at = ? WHERE id = ?", (t, t, bid))
    task = get("tasks", b["task_id"])
    note = ((data or {}).get("note") or "").strip()
    if note:
        create("notes", {"entity_type": "task", "entity_id": task["id"], "kind": "reflection",
                         "body": "Unblocked: " + note})
    if task["status"] in ("blocked", "learning_required"):
        db().execute("UPDATE project_tasks SET status = 'ready', updated_at = ? WHERE id = ?", (t, task["id"]))
    touch_project(task["project_id"])
    event("unblocked", task["title"], detail=note, project_id=task["project_id"])
    return {"blocker": get("blockers", bid), "task": get("tasks", task["id"])}


def start_session(data):
    data = dict(data or {})
    data["status"] = "active"
    s = create("sessions", data)
    db().execute("UPDATE practice_sessions SET started_at = ?, date = ? WHERE id = ?",
                 (now(), date.today().isoformat(), s["id"]))
    if s.get("task_id"):
        task = get("tasks", s["task_id"])
        if task["status"] in ("not_started", "ready"):
            update("tasks", task["id"], {"status": "in_progress"})
    return get("sessions", s["id"])


def finish_session(sid, data):
    s = get("sessions", sid)
    if not s:
        raise LookupError("no such session")
    data = dict(data or {})
    if data.get("duration_min") in (None, "") and s.get("started_at"):
        started = datetime.fromisoformat(s["started_at"].replace("Z", "+00:00"))
        data["duration_min"] = max(1, min(1440, round((datetime.now(timezone.utc) - started).total_seconds() / 60)))
    data["status"] = "done"
    data.setdefault("date", s.get("date") or date.today().isoformat())
    new = update("sessions", sid, data)
    if data.get("skill_level") and new.get("skill_id"):
        update("skills", new["skill_id"], {"level": data["skill_level"]})
    if data.get("task_done") and new.get("task_id"):
        update("tasks", new["task_id"], {"status": "completed"})
    return new


MAX_IMAGE = 12_000_000
IMAGE_TYPES = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif"}


def add_media(data):
    data = dict(data or {})
    durl = data.pop("data_url", None)
    fname = None
    if durl:
        m = re.fullmatch(r"data:(image/[a-z]+);base64,(.+)", durl or "", re.S)
        if not m or m.group(1) not in IMAGE_TYPES:
            raise Bad("only JPEG, PNG, WebP or GIF images")
        raw = base64.b64decode(m.group(2), validate=False)
        if len(raw) > MAX_IMAGE:
            raise Bad("image is too large (12 MB max)")
        fname = new_id() + "." + IMAGE_TYPES[m.group(1)]
    elif not (data.get("url") or "").startswith(("http://", "https://")):
        raise Bad("add an image file or an http(s) link")
    m = create("media", data)
    if fname:
        os.makedirs(os.path.join(DATA_DIR, "media"), exist_ok=True)
        with open(os.path.join(DATA_DIR, "media", fname), "wb") as f:
            f.write(raw)
        db().execute("UPDATE media SET file = ? WHERE id = ?", (fname, m["id"]))
    return get("media", m["id"])


def media_file(mid):
    m = get("media", mid)
    if not m or not m.get("file") or not re.fullmatch(r"[0-9a-f]{12}\.(jpg|png|webp|gif)", m["file"]):
        return None
    path = os.path.join(DATA_DIR, "media", m["file"])
    if not os.path.exists(path):
        return None
    ext = m["file"].rsplit(".", 1)[1]
    ctype = {v: k for k, v in IMAGE_TYPES.items()}[ext]
    with open(path, "rb") as f:
        return ctype, f.read()


# ---------------------------------------------------------------- canvas

# What the page may change on a node after it exists; what a node shows is fixed when it's made.
CANVAS_NUMBERS = {"x": (-1e6, 1e6), "y": (-1e6, 1e6), "w": (20, 20000), "h": (20, 20000)}
CANVAS_JSON_MAX = 2000


def _canvas_row(r):
    for k in ("config", "style"):
        if k in r:
            r[k] = json.loads(r[k])
    if "locked" in r:
        r["locked"] = bool(r["locked"])
    return r


def _canvas_get(table, rid):
    r = row(f"SELECT * FROM {table} WHERE id = ?", (rid,))
    if not r:
        raise LookupError("that's no longer on the canvas")
    return _canvas_row(r)


def _canvas_json(v, name):
    if not isinstance(v, dict):
        raise Bad(f"{name} must be an object")
    out = json.dumps(v)
    if len(out) > CANVAS_JSON_MAX:
        raise Bad(f"{name} is too long")
    return out


def _canvas_fields(data):
    out = {}
    for k, (lo, hi) in CANVAS_NUMBERS.items():
        if k in data:
            v = data[k]
            if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
                raise Bad(f"{k} must be a number")
            out[k] = max(lo, min(hi, v))
    if "z_index" in data:
        if isinstance(data["z_index"], bool) or not isinstance(data["z_index"], int) or abs(data["z_index"]) > 10 ** 9:
            raise Bad("z_index must be a whole number")
        out["z_index"] = data["z_index"]
    if "locked" in data:
        out["locked"] = 1 if data["locked"] else 0
    if "content" in data:
        if not isinstance(data["content"], str) or len(data["content"]) > 20000:
            raise Bad("text must be at most 20000 characters")
        out["content"] = data["content"]
    if "config" in data:
        out["config"] = _canvas_json(data["config"], "config")
    return out


def _canvas_insert(table, pid, vals):
    t = now()
    vals = {"id": new_id(), "project_id": pid, **vals, "created_at": t, "updated_at": t}
    db().execute(f"INSERT INTO {table} ({', '.join(vals)}) VALUES ({', '.join('?' for _ in vals)})", list(vals.values()))
    touch_project(pid)
    return _canvas_get(table, vals["id"])


def canvas(pid):
    if not get("projects", pid):
        raise LookupError("no such project")
    return {"nodes": [_canvas_row(r) for r in rows("SELECT * FROM canvas_nodes WHERE project_id = ? ORDER BY z_index, created_at", (pid,))],
            "edges": [_canvas_row(r) for r in rows("SELECT * FROM canvas_edges WHERE project_id = ? ORDER BY created_at", (pid,))]}


def _canvas_body(data):
    if not isinstance(data, dict):
        raise Bad("expected a JSON object")
    return data


def add_canvas_node(pid, data):
    data = _canvas_body(data)
    if not get("projects", pid):
        raise LookupError("no such project")
    kind = data.get("kind")
    if kind not in CANVAS_KIND:
        raise Bad("kind must be one of: " + ", ".join(CANVAS_KIND))
    vals = _canvas_fields({"x": 0, "y": 0, "w": 240, "h": 160, **data})
    vals["kind"] = kind
    if kind == "image":
        m = get("media", str(data.get("media_id")))
        if not m or m["project_id"] != pid:
            raise Bad("that image is no longer in this project")
        vals["media_id"] = m["id"]
    if kind == "card":
        et, eid = data.get("entity_type"), str(data.get("entity_id"))
        thing = get(NOTE_ENTITY_TABLE[et], eid) if et in CANVAS_CARD else None
        if not thing or (et == "task" and thing["project_id"] != pid):
            raise Bad("that's no longer in this project")
        vals.update(entity_type=et, entity_id=eid)
    return _canvas_insert("canvas_nodes", pid, vals)


def add_canvas_edge(pid, data):
    data = _canvas_body(data)
    ends = [str(data.get(k)) for k in ("source_id", "target_id")]
    if ends[0] == ends[1] or len(rows("SELECT id FROM canvas_nodes WHERE project_id = ? AND id IN (?, ?)", (pid, *ends))) != 2:
        raise Bad("a connection joins two things on this canvas")
    return _canvas_insert("canvas_edges", pid, {"source_id": ends[0], "target_id": ends[1],
                                                "style": _canvas_json(data.get("style") or {}, "style")})


def update_canvas(table, rid, data):
    old, data = _canvas_get(table, rid), _canvas_body(data)
    if table == "canvas_nodes":
        vals = _canvas_fields(data)
    else:
        vals = {"style": _canvas_json(data["style"], "style")} if "style" in data else {}
    if vals:
        vals["updated_at"] = now()
        db().execute(f"UPDATE {table} SET {', '.join(k + ' = ?' for k in vals)} WHERE id = ?", [*vals.values(), rid])
        touch_project(old["project_id"])
    return _canvas_get(table, rid)


def delete_canvas(table, rid):
    old = _canvas_get(table, rid)
    db().execute(f"DELETE FROM {table} WHERE id = ?", (rid,))  # a node's connections go with it
    touch_project(old["project_id"])
    return {"deleted": rid}


# ---------------------------------------------------------------- preferences

PREF_DEFAULTS = {
    "mode": "break",
    # custom mode: how much Explore suggests
    "custom": {"max_minutes": 90, "ambitious": True, "suggestions": 6},
    # when Explore may suggest something, around the timetable
    "availability": {"day_start": "08:00", "day_end": "22:00", "min_gap": 15, "weekend": True},
    "reactivate_days": 21,
}


def prefs():
    out = json.loads(json.dumps(PREF_DEFAULTS))
    for r in rows("SELECT key, value FROM preferences"):
        try:
            out[r["key"]] = json.loads(r["value"])
        except ValueError:
            pass
    return out


def set_prefs(data):
    if not isinstance(data, dict):
        raise Bad("expected a JSON object")
    for k, v in data.items():
        if k not in PREF_DEFAULTS and k != "dismissed_term_hint":
            continue
        if k == "mode" and v not in ("break", "term", "custom"):
            raise Bad("mode must be break, term or custom")
        if k == "custom":
            if not isinstance(v, dict):
                raise Bad("custom must be an object")
            num = lambda k, d: int(v[k]) if v.get(k) not in (None, "") else d
            v = {"max_minutes": max(5, min(480, num("max_minutes", 90))),
                 "ambitious": bool(v.get("ambitious")),
                 "suggestions": max(1, min(20, num("suggestions", 6)))}
        if k == "availability":
            if not isinstance(v, dict):
                raise Bad("availability must be an object")
            for t in ("day_start", "day_end"):
                if not re.fullmatch(r"\d{2}:\d{2}", str(v.get(t, ""))):
                    raise Bad(f"{t} must be HH:MM")
            v = {"day_start": v["day_start"], "day_end": v["day_end"],
                 "min_gap": max(5, min(120, int(v.get("min_gap") or 15))), "weekend": bool(v.get("weekend", True))}
        if k == "reactivate_days":
            v = max(3, min(365, int(v)))
        if k == "mode" and v != prefs()["mode"]:
            event("mode", f"Switched to {v} mode")
        db().execute("INSERT OR REPLACE INTO preferences VALUES (?, ?)", (k, json.dumps(v)))
    return prefs()


# ---------------------------------------------------------------- reads

def task_order(tasks, milestones):
    mpos = {m["id"]: m["position"] for m in milestones}
    return sorted(tasks, key=lambda t: (mpos.get(t["milestone_id"], 10 ** 6), t["position"], t["created_at"]))


def project_summary(p, milestones, tasks, deps, blockers, sessions, notes):
    """Where a project stands: progress, the next thing to do, what was done last, open blockers."""
    ms = sorted([m for m in milestones if m["project_id"] == p["id"]], key=lambda m: m["position"])
    ts = task_order([t for t in tasks if t["project_id"] == p["id"]], ms)
    done = {t["id"] for t in ts if t["status"] == "completed"}
    waits = {}
    for d in deps:
        waits.setdefault(d["task_id"], []).append(d["depends_on_id"])

    def free(t):
        return all(x in done for x in waits.get(t["id"], []))
    open_ = [t for t in ts if t["status"] != "completed"]
    nxt = (next((t for t in open_ if t["status"] == "in_progress"), None)
           or next((t for t in open_ if t["status"] in ("ready", "not_started") and free(t)), None)
           or next((t for t in open_ if t["status"] in ("learning_required", "blocked")), None))
    last_done = max((t for t in ts if t["completed_at"]), key=lambda t: t["completed_at"], default=None)
    tids = {t["id"] for t in ts}
    open_blockers = [b for b in blockers if b["task_id"] in tids and not b["resolved_at"]]
    psess = sorted([s for s in sessions if s["project_id"] == p["id"] and s["status"] == "done"],
                   key=lambda s: (s.get("date") or "", s["created_at"]))
    last_sess = psess[-1] if psess else None
    pnotes = sorted([n for n in notes if n["entity_type"] == "project" and n["entity_id"] == p["id"]],
                    key=lambda n: n["created_at"])
    stage = next((m for m in ms if not m["done_at"]), None)
    return {
        "tasks_total": len(ts), "tasks_done": len(done),
        "milestones_total": len(ms), "milestones_done": sum(1 for m in ms if m["done_at"]),
        "stage": stage["title"] if stage else None,
        "next_task": nxt and {"id": nxt["id"], "title": nxt["title"], "status": nxt["status"],
                              "estimate_min": nxt["estimate_min"]},
        "last_done": last_done and {"id": last_done["id"], "title": last_done["title"],
                                    "at": last_done["completed_at"]},
        "open_blockers": [{"id": b["id"], "task_id": b["task_id"], "summary": b["summary"], "stage": b["stage"]}
                          for b in open_blockers],
        "last_session": last_sess and {"id": last_sess["id"], "date": last_sess["date"],
                                       "activity": last_sess["activity"], "outcome": last_sess["outcome"],
                                       "next_step": last_sess["next_step"], "reflection": last_sess["reflection"]},
        "last_note": pnotes[-1]["body"][:500] if pnotes else None,
    }


def link_pairs(jt, a, b):
    return [[r[a], r[b]] for r in rows(f"SELECT {a}, {b} FROM {jt}")]


def state():
    import ideasort
    import ideavideos
    with _lock:
        s = {
            "videos": ideavideos.views(),
            "idea_sort": ideasort.view(),
            "interests": rows("SELECT * FROM interests ORDER BY position, created_at"),
            "skills": rows("SELECT * FROM skills ORDER BY name"),
            "skill_history": rows("SELECT * FROM skill_history ORDER BY created_at"),
            "ideas": rows("SELECT * FROM ideas ORDER BY created_at DESC"),
            "projects": rows("SELECT * FROM projects ORDER BY COALESCE(last_activity_at, created_at) DESC"),
            "milestones": rows("SELECT * FROM project_milestones ORDER BY position"),
            "tasks": rows("SELECT * FROM project_tasks ORDER BY position, created_at"),
            "dependencies": rows("SELECT * FROM task_dependencies"),
            "blockers": rows("SELECT * FROM blockers ORDER BY created_at"),
            "pathways": rows("SELECT * FROM learning_pathways ORDER BY created_at"),
            "stages": rows("SELECT * FROM learning_stages ORDER BY position"),
            "exercises": rows("SELECT * FROM exercises ORDER BY position, created_at"),
            "resources": rows("SELECT * FROM resources ORDER BY created_at DESC"),
            "notes": rows("SELECT * FROM notes ORDER BY created_at"),
            "sessions": rows("SELECT * FROM practice_sessions ORDER BY COALESCE(date, scheduled_for) DESC, created_at DESC"),
            "media": rows("SELECT * FROM media ORDER BY created_at"),
            "events": rows("SELECT * FROM events ORDER BY created_at DESC LIMIT 1000"),
            "proposals": rows("SELECT * FROM ai_proposals WHERE status = 'pending' ORDER BY created_at"),
            "conversations": rows("SELECT * FROM ai_conversations ORDER BY updated_at DESC LIMIT 200"),
            "tags": rows("SELECT * FROM tags ORDER BY tag"),
            "prefs": prefs(),
            "today": date.today().isoformat(),
        }
        for p in s["proposals"]:
            p["payload"] = json.loads(p["payload"])
        s["links"] = {}
        for jt, a, b in LINKS.values():
            if jt not in s["links"]:
                s["links"][jt] = link_pairs(jt, a, b)
        for p in s["projects"]:
            p["summary"] = project_summary(p, s["milestones"], s["tasks"], s["dependencies"], s["blockers"],
                                           s["sessions"], s["notes"])
        return s


# ---------------------------------------------------------------- routing

def _json(body):
    try:
        return json.loads(body or b"{}")
    except ValueError:
        raise Bad("bad JSON")


def handle_api(method, path, body=b""):
    """Returns (status, dict) / (status, ('raw', content_type, bytes)) or None if the path isn't ours."""
    if not path.startswith(PREFIX):
        return None
    route = path[len(PREFIX):].strip("/")
    parts = route.split("/")
    if parts[0] == "ai":
        import exploreai
        return exploreai.handle_api(method, parts[1:], body)
    if parts == ["sort"]:
        import ideasort
        return ideasort.handle_api(method, body)
    if parts[0] == "videos":
        import ideavideos
        return ideavideos.handle_api(method, parts[1:], body)
    try:
        with _lock:
            conn = db()
            res = _route(method, parts, body)
            conn.commit()
            return res
    except Bad as e:
        db().rollback()
        return 400, {"error": str(e)}
    except LookupError as e:
        db().rollback()
        return 404, {"error": str(e).strip("'")}
    except sqlite3.IntegrityError as e:
        db().rollback()
        return 400, {"error": "that conflicts with existing data (" + str(e) + ")"}


def _route(method, parts, body):
    n = len(parts)
    if method == "GET" and parts == ["state"]:
        return 200, state()
    if parts == ["prefs"]:
        return (200, prefs()) if method == "GET" else (200, set_prefs(_json(body)))
    if parts[0] == "media" and n == 3 and parts[2] == "file" and method == "GET":
        f = media_file(parts[1])
        return (200, ("raw",) + f) if f else (404, {"error": "no such image"})
    if parts[0] == "media" and n == 1 and method == "POST":
        return 200, add_media(_json(body))
    if method == "POST" and n == 2 and parts[1] == "start" and parts[0] == "sessions":
        return 200, start_session(_json(body))
    if method == "POST" and n == 2 and parts[1] == "reorder":
        if parts[0] not in TABLES:
            raise LookupError("unknown route")
        return 200, reorder(parts[0], _json(body).get("ids"))
    if method == "POST" and n == 3:
        api, rid, action = parts
        fn = {("projects", "pause"): lambda: pause_project(rid),
              ("projects", "resume"): lambda: resume_project(rid),
              ("projects", "canvas-nodes"): lambda: add_canvas_node(rid, _json(body)),
              ("projects", "canvas-edges"): lambda: add_canvas_edge(rid, _json(body)),
              ("ideas", "convert"): lambda: convert_idea(rid, _json(body)),
              ("tasks", "block"): lambda: block_task(rid, _json(body)),
              ("blockers", "resolve"): lambda: resolve_blocker(rid, _json(body)),
              ("sessions", "finish"): lambda: finish_session(rid, _json(body))}.get((api, action))
        if fn:
            return 200, fn()
    if method == "GET" and n == 3 and parts[0] == "projects" and parts[2] == "canvas":
        return 200, canvas(parts[1])
    if n == 2 and parts[0] in ("canvas-nodes", "canvas-edges") and method in ("PUT", "DELETE"):
        table = parts[0].replace("-", "_")
        return 200, update_canvas(table, parts[1], _json(body)) if method == "PUT" else delete_canvas(table, parts[1])
    if parts[0] not in TABLES:
        raise LookupError("unknown route")
    api = parts[0]
    if method == "POST" and n == 1:
        return 200, create(api, _json(body))
    if n == 2:
        if method == "GET":
            r = get(api, parts[1])
            if not r:
                raise LookupError(f"no such {api[:-1]}")
            return 200, r
        if method == "PUT":
            return 200, update(api, parts[1], _json(body))
        if method == "DELETE":
            return 200, delete(api, parts[1])
    if n == 3 and parts[2] == "forever" and method == "DELETE" and api in ("resources", "pathways"):
        return 200, delete(api, parts[1], forever=True)
    if n == 3 and parts[2] == "tags" and method == "PUT":
        return 200, set_tags(api, parts[1], _json(body).get("tags"))
    if n == 4 and parts[2] == "links" and method == "PUT":
        return 200, set_links(api, parts[1], parts[3], _json(body).get("ids"))
    raise LookupError("unknown route")
