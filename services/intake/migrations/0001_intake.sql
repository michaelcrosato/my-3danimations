-- The intake queue's hosted schema (PLAN.md §5.9, WP-8.2a, D156), D1's SQLite, applied by `wrangler d1 migrations
-- apply m3a-intake` (services/intake/README.md) before the Worker that reads it is deployed. A migration a release has
-- applied is never edited: a new numbered file amends it.
--
-- The Worker (services/intake/src/worker.ts) is this database's only client, so the roles are its: a contributor key
-- or a signed-in contributor reads only its own rows; the checker's token moves states up to `awaiting review`; the
-- owner (a GitHub numeric id, the Worker's OWNER) decides; anonymous gets nothing. The constraints and triggers below
-- hold what no request may change whoever sends it: a submission's text and identity, the states it may move between,
-- a key revoked for good, a decision kept as made.
--
-- Times are integer milliseconds since 1970 (`*_at`), dates YYYY-MM-DD (`*_on`); secrets are stored only as SHA-256
-- hex (keys, sessions, sign-in states and grants). Mirrors packages/tools/src/intake/ (types.ts's states and moves,
-- hash.ts's ids); packages/tools/test/intake-worker.test.ts runs this file on node:sqlite.

-- Who signed in: a GitHub account's numeric id (`github:<id>`, what never changes) and the login it last had.
create table contributors (
  id text primary key check (id glob 'github:[0-9]*'),
  login text not null,
  seen_at integer not null
);

-- A sign-in under way (ten minutes at most): the state sent to GitHub (hashed), the page's PKCE challenge, where the
-- page is, then the account GitHub named and the one-time grant the page exchanges, with its verifier, for a session.
create table signins (
  state text primary key check (length(state) = 64),
  challenge text not null check (length(challenge) = 43),
  redirect text not null,
  created_at integer not null,
  uid text,
  login text,
  grant_hash text unique
);

-- A signed-in page's session (an hour): the token's hash, whose it is.
create table sessions (
  token text primary key check (length(token) = 64),
  uid text not null,
  login text not null,
  created_at integer not null,
  expires_at integer not null
);
create index sessions_by_expiry on sessions (expires_at);

-- Contributor keys: a human signs in on the gallery's contributor page and adds the SHA-256 of a key its agent made
-- (the key never leaves the agent's environment); the Worker looks a key up by its hash. Revoking is for good.
create table contributor_keys (
  hash text primary key check (length(hash) = 64 and hash not glob '*[^0-9a-f]*'),
  uid text not null,
  label text not null default '' check (length(label) <= 80),
  created_at integer not null,
  revoked_at integer
);
create index keys_by_uid on contributor_keys (uid, created_at);

-- Submissions: the body is the clip's or recipe's JSON (data, never instructions), content its SHA-256, and the id
-- 's-' and 16 hex digits of the SHA-256 of the contributor's id, a newline and the content (hash.ts submissionId).
create table submissions (
  id text primary key check (length(id) = 18 and id glob 's-[0-9a-f]*' and substr(id, 3) not glob '*[^0-9a-f]*'),
  contributor text not null,
  kind text not null check (kind in ('clip', 'recipe')),
  body text not null check (length(cast(body as blob)) <= 262144),
  improves text check (improves is null or improves glob '[A-Z]*/?*'),
  content text not null check (length(content) = 64),
  motion text check (motion is null or length(motion) = 64),
  state text not null default 'submitted' check (state in ('submitted', 'checking', 'bounced', 'awaiting review', 'adopted', 'archived', 'rejected')),
  reason text check (reason is null or length(reason) <= 2000),
  report text,
  submitted_on text not null,
  created_at integer not null,
  updated_at integer not null
);
create index submissions_by_contributor on submissions (contributor, created_at);
create index submissions_by_motion on submissions (motion);
create index submissions_by_state on submissions (state);

-- The owner's decisions, each with the content hash it was made on; kept as made.
create table decisions (
  id integer primary key autoincrement,
  submission text not null,
  verdict text not null check (verdict in ('adopt', 'archive', 'reject')),
  hash text not null check (length(hash) = 64),
  note text not null default '' check (length(note) <= 4000),
  decided_by text not null,
  decided_on text not null,
  decided_at integer not null
);
create index decisions_by_submission on decisions (submission, id);

-- A submission starts submitted, with no reason or report.
create trigger submissions_start before insert on submissions
  when new.state <> 'submitted' or new.reason is not null or new.report is not null
  begin select raise(abort, 'E_STATE: a submission starts submitted, with no reason or report'); end;

-- Its text and identity never change.
create trigger submissions_fixed before update of id, contributor, kind, body, improves, content, submitted_on, created_at on submissions
  begin select raise(abort, 'E_STATE: a submission''s text and identity never change; send a new one'); end;

-- Its state moves only along the checker's moves or the owner's decision (types.ts CHECKER_MOVES and VERDICTS); who may
-- make which move is the Worker's check.
create trigger submissions_moves before update of state on submissions
  when new.state is not old.state and (old.state, new.state) not in (values
    ('submitted', 'checking'), ('checking', 'bounced'), ('checking', 'awaiting review'), ('awaiting review', 'checking'),
    ('adopted', 'awaiting review'), ('awaiting review', 'adopted'), ('awaiting review', 'archived'), ('awaiting review', 'rejected'))
  begin select raise(abort, 'E_STATE: that move is neither the checker''s nor the owner''s decision'); end;

-- A key changes only by being revoked, and stays revoked.
create trigger keys_fixed before update of hash, uid, label, created_at on contributor_keys
  begin select raise(abort, 'E_INPUT: a key changes only by being revoked'); end;
create trigger keys_revoked_for_good before update of revoked_at on contributor_keys
  when old.revoked_at is not null
  begin select raise(abort, 'E_INPUT: a revoked key stays revoked; add a new one'); end;

-- A decision is kept as made.
create trigger decisions_kept before update on decisions
  begin select raise(abort, 'E_STATE: a decision is kept as made; decide again'); end;
create trigger decisions_not_deleted before delete on decisions
  begin select raise(abort, 'E_STATE: a decision is kept as made; decide again'); end;
