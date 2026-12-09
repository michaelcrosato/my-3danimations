-- The intake queue's hosted schema (PLAN.md §5.9, WP-8.2a, D156), D1's SQLite, applied by `wrangler d1 migrations
-- apply m3a-intake` (services/intake/README.md) before the Worker that reads it is deployed. A migration a deploy has
-- applied is never edited: a new numbered file amends it (this one has been applied nowhere yet).
--
-- The Worker (services/intake/src/worker.ts) is this database's only client, so the roles are its: a contributor key
-- or a signed-in contributor reads only its own rows; the checker's token moves states up to `awaiting review`; the
-- owner (a GitHub numeric id, the Worker's OWNER) decides; anonymous gets nothing. The constraints and triggers below
-- hold what no request may change whoever sends it: a submission's text and identity, the states it may move between,
-- a key revoked for good, a decision kept as made.
--
-- Times are integer milliseconds since 1970 (`*_at`), dates YYYY-MM-DD (`*_on`); secrets are stored only as SHA-256
-- hex (keys, pairing codes, sessions, sign-in states and grants). Mirrors packages/tools/src/intake/ (types.ts's
-- states and moves, hash.ts's ids); packages/tools/test/intake-worker.test.ts runs this file on node:sqlite.

-- Who signed in: a GitHub account's numeric id (`github:<id>`, what never changes) and the login it last had.
create table contributors (
  id text primary key check (id glob 'github:[0-9]*'),
  login text not null,
  seen_at integer not null
);

-- A sign-in GitHub confirmed (ten minutes at most): the state it came back with (hashed; starting a sign-in writes
-- nothing, its state is signed instead), the page's PKCE challenge, where the page is, the account GitHub named and
-- the one-time grant the page exchanges, with its verifier, for a session.
create table signins (
  state text primary key check (length(state) = 64),
  challenge text not null check (length(challenge) = 43),
  redirect text not null,
  created_at integer not null,
  uid text not null,
  login text not null,
  grant_hash text not null unique check (length(grant_hash) = 64),
  -- its grant was tried (once, right or wrong); the row stays until it is ten minutes old, so its state stays used
  spent integer not null default 0 check (spent in (0, 1))
);
create index signins_by_age on signins (created_at);

-- A signed-in page's session (an hour): the token's hash, whose it is.
create table sessions (
  token text primary key check (length(token) = 64),
  uid text not null,
  login text not null,
  created_at integer not null,
  expires_at integer not null
);
create index sessions_by_expiry on sessions (expires_at);

-- Contributor keys: a human signs in on the gallery's contributor page and gets a pairing code (below); its agent
-- sends the code with its key, and the Worker keeps the key's SHA-256 under the human's account (so only who holds the
-- key adds it, and the page never sees it). The Worker looks a key up by its hash. Revoking is for good.
create table contributor_keys (
  hash text primary key check (length(hash) = 64 and hash not glob '*[^0-9a-f]*'),
  uid text not null,
  label text not null default '' check (length(label) <= 80),
  created_at integer not null,
  revoked_at integer,
  code text check (code is null or length(code) = 64)
);
-- (uid, created_at) counts the keys an account added in a day, revoked ones included; the two partial indexes read
-- its live keys and its latest revoked ones without reading the rest of its history; a code adds one key, found by it.
create index keys_by_uid on contributor_keys (uid, created_at);
create index keys_live on contributor_keys (uid) where revoked_at is null;
create index keys_revoked on contributor_keys (uid, revoked_at) where revoked_at is not null;
create unique index keys_by_code on contributor_keys (code);

-- A key being added (ten minutes at most): the one-time pairing code the contributor page shows its human (hashed),
-- whose account the key joins and its label. A key keeps the hash of the code that added it (`code`).
create table pairings (
  code text primary key check (length(code) = 64),
  uid text not null,
  label text not null default '' check (length(label) <= 80),
  created_at integer not null
);
create index pairings_by_uid on pairings (uid, created_at);
create index pairings_by_age on pairings (created_at);

-- Submissions: the body is the clip's or recipe's JSON (data, never instructions), content its SHA-256, and the id
-- 's-' and 16 hex digits of the SHA-256 of the contributor's id, a newline and the content (hash.ts submissionId).
-- `bytes` is the UTF-8 size of the row's JSON as the Worker answers it (its text, report and latest decision
-- included), set by each write, which a list's page is sized by; it comes before the body, so reading it reads none.
-- It is never below the JSON's: a lone surrogate, which D1 stores as U+FFFD, counts its escape's six bytes for three.
create table submissions (
  id text primary key check (length(id) = 18 and id glob 's-[0-9a-f]*' and substr(id, 3) not glob '*[^0-9a-f]*'),
  contributor text not null,
  kind text not null check (kind in ('clip', 'recipe')),
  bytes integer not null default 0 check (bytes >= 0),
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
-- A list is read a page at a time in id order, from after an id: an index for each filter the Worker takes (state,
-- contributor, motion) and each pair of them, ending in the id, so each of a page's statements is one range of one
-- index, read in order and stopped by the page. The statements name the index they read (store.ts LIST_INDEX, the
-- primary key's own, sqlite_autoindex_submissions_1, for no filter), so no plan rests on ANALYZE's statistics: a
-- renamed index is renamed there too. (contributor, created_at) counts a contributor's day.
create index submissions_by_state on submissions (state, id);
create index submissions_by_contributor on submissions (contributor, id);
create index submissions_by_motion on submissions (motion, id);
create index submissions_by_contributor_state on submissions (contributor, state, id);
create index submissions_by_motion_state on submissions (motion, state, id);
create index submissions_by_contributor_motion on submissions (contributor, motion, id);
create index submissions_by_day on submissions (contributor, created_at);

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
create trigger keys_fixed before update of hash, uid, label, created_at, code on contributor_keys
  begin select raise(abort, 'E_INPUT: a key changes only by being revoked'); end;
create trigger keys_revoked_for_good before update of revoked_at on contributor_keys
  when old.revoked_at is not null
  begin select raise(abort, 'E_INPUT: a revoked key stays revoked; add a new one'); end;

-- A decision is kept as made.
create trigger decisions_kept before update on decisions
  begin select raise(abort, 'E_STATE: a decision is kept as made; decide again'); end;
create trigger decisions_not_deleted before delete on decisions
  begin select raise(abort, 'E_STATE: a decision is kept as made; decide again'); end;
