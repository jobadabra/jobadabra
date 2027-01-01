PRAGMA user_version=2;
BEGIN TRANSACTION;
CREATE TABLE agent_runs (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, ats TEXT NOT NULL DEFAULT '',
                             data TEXT NOT NULL);
CREATE TABLE applications (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, url_key TEXT NOT NULL UNIQUE,
                               stage TEXT NOT NULL DEFAULT '', data TEXT NOT NULL);
INSERT INTO "applications" VALUES(1,'626b757d51fd4233922cdd106e7f6800','https://jobs.example.test/1','Applied','{"id": "626b757d51fd4233922cdd106e7f6800", "url": "https://jobs.example.test/1", "title": "Nurse | Night shifts?", "company": "Acme", "location": "", "work_mode": "", "stage": "Applied", "fit": "", "next_step": "", "next_interview": "", "applied_on": "", "via": "", "contact": "", "origin": "", "source": "", "notes": "", "kit_inputs": "", "apply_readiness": "", "rejection": "", "rejection_lesson": "", "feedback_status": "", "employer_feedback": "", "salary": "", "contract": "", "call_facts": "", "created_at": "2026-12-31T10:54:58+00:00", "updated_at": "2026-12-31T10:54:58+00:00", "ats": "", "posted": "", "recorded": "", "tier": "", "seniority": "", "days_to_apply": "", "cover_letter": "", "questions": "", "answers_captured": "", "cv_version": "", "kit_variant": "", "agent": "", "channel": "", "date_approximate": "", "reached_via": "", "recruiter": "", "kit_cost": "", "fill_minutes": "", "interview_prep": "", "confirmation_email": ""}');
INSERT INTO "applications" VALUES(2,'e81c81f4b8214bcca49d55277788dc78','https://jobs.example.test/2','Saved','{"id": "e81c81f4b8214bcca49d55277788dc78", "url": "https://jobs.example.test/2", "title": "Charge nurse", "company": "Kestrel", "location": "", "work_mode": "", "stage": "Saved", "fit": "", "next_step": "", "next_interview": "", "applied_on": "", "via": "", "contact": "", "origin": "", "source": "", "notes": "", "kit_inputs": "", "apply_readiness": "", "rejection": "", "rejection_lesson": "", "feedback_status": "", "employer_feedback": "", "salary": "", "contract": "", "call_facts": "", "created_at": "2026-12-31T10:54:58+00:00", "updated_at": "2026-12-31T10:54:58+00:00", "ats": "", "posted": "", "recorded": "", "tier": "", "seniority": "", "days_to_apply": "", "cover_letter": "", "questions": "", "answers_captured": "", "cv_version": "", "kit_variant": "", "agent": "", "channel": "", "date_approximate": "", "reached_via": "", "recruiter": "", "kit_cost": "", "fill_minutes": "", "interview_prep": "", "confirmation_email": ""}');
CREATE TABLE cron_runs (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, kind TEXT NOT NULL DEFAULT '',
                            started_at TEXT NOT NULL DEFAULT '', data TEXT NOT NULL);
INSERT INTO "cron_runs" VALUES(1,'5f6a714f158941198f921dc40dda11d9','Jobs check','2026-12-24T09:00:00+00:00','{"id": "5f6a714f158941198f921dc40dda11d9", "kind": "Jobs check", "where": "mac", "status": "Running", "started_at": "2026-12-24T09:00:00+00:00", "finished_at": "", "summary": "", "report": "", "result": "", "log": "", "progress": [], "trigger": "", "mode": "", "run_url": "", "application": "", "stats": {}, "title": "Jobs check", "log_id": "", "details": ""}');
CREATE TABLE employers (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, name_key TEXT NOT NULL UNIQUE,
                            active INTEGER NOT NULL DEFAULT 1, data TEXT NOT NULL);
CREATE TABLE events (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, app_id TEXT NOT NULL DEFAULT '',
                         kind TEXT NOT NULL DEFAULT '', source_id TEXT NOT NULL DEFAULT '', archived INTEGER NOT NULL DEFAULT 0,
                         data TEXT NOT NULL);
CREATE TABLE files (seq INTEGER PRIMARY KEY AUTOINCREMENT, app_id TEXT NOT NULL, name TEXT NOT NULL,
                        content_type TEXT NOT NULL DEFAULT '', UNIQUE (app_id, name));
CREATE TABLE "insights" (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, day TEXT NOT NULL,
                             category TEXT NOT NULL, data TEXT NOT NULL);
CREATE TABLE interviews (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, app_id TEXT NOT NULL DEFAULT '',
                             archived INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL);
CREATE TABLE matches (seq INTEGER PRIMARY KEY AUTOINCREMENT, url_key TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT '',
                          data TEXT NOT NULL);
INSERT INTO "matches" VALUES(1,'https://jobs.example.test/3','','{"id": "df6c1a1576b2505b879db6d5cb6383d7", "url": "https://jobs.example.test/3", "title": "Ward nurse", "company": "Borealis", "location": "", "work_mode": "", "fit": "", "reason": "", "fit_detail": "", "status": "", "first_seen": "2026-12-31T10:54:58+00:00", "tier": "", "confidence": "", "code": "", "scored": "", "scoring_method": "", "seniority": "", "languages": "", "salary": "", "recruiter": "", "technologies": "", "role_family": "", "workload": "", "on_call": "", "visa": "", "remote_scope": "", "contract": "", "deadline": "", "posted": "", "responsibilities": "", "apply_route": "", "found_via": "", "places": "", "last_update": "2026-12-31T10:54:58+00:00"}');
CREATE TABLE sections (app_id TEXT NOT NULL, name TEXT NOT NULL, markdown TEXT NOT NULL, PRIMARY KEY (app_id, name));
CREATE INDEX events_app_idx ON events(app_id);
CREATE INDEX events_source_idx ON events(source_id);
CREATE INDEX insights_day_idx ON insights(day, category);
DELETE FROM "sqlite_sequence";
INSERT INTO "sqlite_sequence" VALUES('insights',0);
INSERT INTO "sqlite_sequence" VALUES('applications',2);
INSERT INTO "sqlite_sequence" VALUES('matches',1);
INSERT INTO "sqlite_sequence" VALUES('cron_runs',1);
COMMIT;
