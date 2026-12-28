-- A policy identifies a neural checkpoint (and optional correction head) or a complete beam configuration.
-- The collector's alias, allocation weight, temperature and teacher role belong to its dataset.
CREATE TABLE policies (
  id INTEGER PRIMARY KEY, fingerprint TEXT NOT NULL UNIQUE, kind TEXT NOT NULL,
  model_hash TEXT, head_hash TEXT, search TEXT, previews INTEGER,
  CHECK((kind='neural' AND model_hash IS NOT NULL AND search IS NULL AND previews IS NULL) OR
        (kind='beam' AND model_hash IS NULL AND head_hash IS NULL AND search IS NOT NULL AND previews IS NOT NULL AND previews>0))
) STRICT;
CREATE TABLE beam_parameters (
  policy_id INTEGER REFERENCES policies, section TEXT CHECK(section IN ('settings','weights')), name TEXT, value REAL NOT NULL,
  PRIMARY KEY(policy_id, section, name)
) STRICT, WITHOUT ROWID;
CREATE TABLE dataset_players (
  id INTEGER PRIMARY KEY, dataset_id INTEGER NOT NULL REFERENCES datasets, alias TEXT NOT NULL,
  policy_id INTEGER NOT NULL REFERENCES policies, allocation INTEGER CHECK(allocation>0),
  is_teacher INTEGER NOT NULL CHECK(is_teacher IN (0,1)), UNIQUE(dataset_id, alias)
) STRICT;
CREATE UNIQUE INDEX dataset_teacher ON dataset_players(dataset_id) WHERE is_teacher=1;
CREATE INDEX player_policy ON dataset_players(policy_id);
CREATE TABLE league_runs (
  dataset_id INTEGER PRIMARY KEY REFERENCES datasets, manifest_hash TEXT NOT NULL UNIQUE,
  producer_hash TEXT NOT NULL, rotate INTEGER NOT NULL CHECK(rotate IN (0,1)), smoke INTEGER NOT NULL CHECK(smoke IN (0,1))
) STRICT;

-- Forced moves and mulligans have an owner, but are not scored decisions.
CREATE TABLE automatic_steps (
  match_id INTEGER REFERENCES matches, step INTEGER, turn INTEGER NOT NULL, owner INTEGER NOT NULL CHECK(owner IN (0,1)),
  action TEXT NOT NULL, PRIMARY KEY(match_id, step)
) STRICT, WITHOUT ROWID;
-- A fixed and a rotating collection may share the same source case.
CREATE TABLE league_proposals (
  comparison_id TEXT PRIMARY KEY REFERENCES comparisons, source_case TEXT NOT NULL,
  proposer_id INTEGER NOT NULL REFERENCES dataset_players
) STRICT, WITHOUT ROWID;
CREATE INDEX source_case_lookup ON league_proposals(source_case);
CREATE TABLE repeat_seats (
  comparison_id TEXT REFERENCES league_proposals, round INTEGER CHECK(round>0), seat INTEGER CHECK(seat IN (0,1)),
  player_id INTEGER NOT NULL REFERENCES dataset_players, PRIMARY KEY(comparison_id, round, seat),
  FOREIGN KEY(comparison_id, round) REFERENCES trials
) STRICT, WITHOUT ROWID;
