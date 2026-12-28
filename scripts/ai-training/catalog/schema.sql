-- One dataset is one collection, including only the new fixtures in an extension.
CREATE TABLE datasets (
  id INTEGER PRIMARY KEY, folder TEXT NOT NULL UNIQUE, schedule_hash TEXT NOT NULL UNIQUE,
  policy_hash TEXT NOT NULL, catalog_hash TEXT NOT NULL, temperature REAL NOT NULL CHECK(temperature>0),
  indexed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;
CREATE TABLE batches (
  dataset_id INTEGER REFERENCES datasets, first_match INTEGER NOT NULL, games INTEGER NOT NULL,
  file TEXT NOT NULL, digest TEXT NOT NULL, PRIMARY KEY(dataset_id, first_match)
) STRICT, WITHOUT ROWID;

-- A hero change can reuse the entire card list. A deck key alone is not a version.
CREATE TABLE decklists (id INTEGER PRIMARY KEY, digest TEXT NOT NULL UNIQUE) STRICT;
CREATE TABLE deck_cards (
  list_id INTEGER REFERENCES decklists, card_id TEXT NOT NULL, copies INTEGER NOT NULL CHECK(copies>0),
  PRIMARY KEY(list_id, card_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX deck_card_search ON deck_cards(card_id, list_id);
CREATE TABLE decks (
  id INTEGER PRIMARY KEY, deck_key TEXT NOT NULL, archetype TEXT NOT NULL, hero TEXT NOT NULL,
  faction TEXT NOT NULL, list_id INTEGER NOT NULL REFERENCES decklists,
  UNIQUE(deck_key, archetype, hero, faction, list_id)
) STRICT;
CREATE TABLE fixtures (
  id INTEGER PRIMARY KEY, dataset_id INTEGER NOT NULL REFERENCES datasets,
  pair_no INTEGER NOT NULL, seed INTEGER NOT NULL, tier TEXT NOT NULL,
  UNIQUE(dataset_id, pair_no), UNIQUE(dataset_id, seed)
) STRICT;
CREATE INDEX fixture_seed ON fixtures(seed);
CREATE TABLE matches (
  id INTEGER PRIMARY KEY, fixture_id INTEGER NOT NULL REFERENCES fixtures,
  starter INTEGER NOT NULL CHECK(starter IN (0,1)), winner INTEGER CHECK(winner IN (0,1)),
  reason TEXT, turns INTEGER, state_hash TEXT, UNIQUE(fixture_id, starter)
) STRICT;

-- Both starts and both players of a fixture always share its partition.
CREATE TABLE partitions (
  experiment TEXT NOT NULL, fixture_id INTEGER REFERENCES fixtures, split TEXT NOT NULL CHECK(split IN ('train','validation','test')),
  PRIMARY KEY(experiment, fixture_id)
) STRICT, WITHOUT ROWID;

-- Candidates reference reusable move descriptions. Keep the exact option keys and types.
CREATE TABLE moves (
  id INTEGER PRIMARY KEY, action TEXT NOT NULL, source_id INTEGER, card_id TEXT, slot INTEGER,
  target ANY, target_card TEXT
) STRICT;
CREATE TABLE move_choices (
  move_id INTEGER REFERENCES moves, path TEXT, kind TEXT, value ANY NOT NULL,
  PRIMARY KEY(move_id, path)
) STRICT, WITHOUT ROWID;
-- A zone reuses unchanged cards and keeps duplicate copies and empty board slots distinct.
CREATE TABLE card_states (
  id INTEGER PRIMARY KEY, instance_id INTEGER NOT NULL, card_id TEXT NOT NULL, cost INTEGER,
  attack INTEGER, health INTEGER, max_health INTEGER, attacked INTEGER, return_turn INTEGER
) STRICT;
CREATE TABLE keywords (
  card_state_id INTEGER REFERENCES card_states, keyword TEXT, PRIMARY KEY(card_state_id, keyword)
) STRICT, WITHOUT ROWID;
CREATE TABLE statuses (
  card_state_id INTEGER REFERENCES card_states, status TEXT, stacks INTEGER NOT NULL, duration INTEGER,
  applier INTEGER NOT NULL, source_id INTEGER NOT NULL, PRIMARY KEY(card_state_id, status)
) STRICT, WITHOUT ROWID;
CREATE TABLE modifiers (
  card_state_id INTEGER REFERENCES card_states, ordinal INTEGER, attack INTEGER, health INTEGER,
  remaining_turns INTEGER, source_card TEXT, source_id INTEGER, source_owner INTEGER, effect_path TEXT,
  PRIMARY KEY(card_state_id, ordinal)
) STRICT, WITHOUT ROWID;
CREATE TABLE zones (id INTEGER PRIMARY KEY) STRICT;
CREATE TABLE zone_cards (
  zone_id INTEGER REFERENCES zones, slot INTEGER, card_state_id INTEGER NOT NULL REFERENCES card_states,
  PRIMARY KEY(zone_id, slot)
) STRICT, WITHOUT ROWID;
CREATE TABLE positions (
  decision_id INTEGER REFERENCES decisions, seat INTEGER CHECK(seat IN (0,1)),
  health INTEGER NOT NULL, max_health INTEGER NOT NULL, mana INTEGER NOT NULL, max_mana INTEGER NOT NULL,
  deck_left INTEGER NOT NULL, fatigue INTEGER NOT NULL, power_used INTEGER NOT NULL,
  project TEXT, progress INTEGER, board INTEGER NOT NULL REFERENCES zones, hand INTEGER NOT NULL REFERENCES zones,
  graveyard INTEGER NOT NULL REFERENCES zones, exile INTEGER NOT NULL REFERENCES zones,
  PRIMARY KEY(decision_id, seat)
) STRICT, WITHOUT ROWID;

-- Files remain on disk. Row numbers are scoped to a particular frozen tensor layout.
CREATE TABLE archives (
  id INTEGER PRIMARY KEY, folder TEXT NOT NULL UNIQUE, digest TEXT NOT NULL UNIQUE, width INTEGER NOT NULL
) STRICT;
CREATE TABLE artifacts (
  archive_id INTEGER REFERENCES archives, file TEXT, digest TEXT NOT NULL, PRIMARY KEY(archive_id, file)
) STRICT, WITHOUT ROWID;
CREATE TABLE game_rows (
  archive_id INTEGER REFERENCES archives, match_id INTEGER REFERENCES matches,
  game_index INTEGER NOT NULL, row_start INTEGER NOT NULL, row_count INTEGER NOT NULL,
  PRIMARY KEY(archive_id, match_id), UNIQUE(archive_id, game_index), UNIQUE(archive_id, row_start)
) STRICT, WITHOUT ROWID;

CREATE TABLE comparisons (
  id TEXT PRIMARY KEY, decision_id INTEGER NOT NULL, original INTEGER NOT NULL, alternative INTEGER NOT NULL,
  kind TEXT NOT NULL, CHECK(original!=alternative),
  FOREIGN KEY(decision_id, original) REFERENCES candidates(decision_id, ordinal),
  FOREIGN KEY(decision_id, alternative) REFERENCES candidates(decision_id, ordinal)
) STRICT;
CREATE INDEX comparison_decision ON comparisons(decision_id);
CREATE TABLE comparison_tags (
  comparison_id TEXT REFERENCES comparisons, tag TEXT, PRIMARY KEY(comparison_id, tag)
) STRICT, WITHOUT ROWID;
CREATE INDEX comparison_tag ON comparison_tags(tag, comparison_id);
CREATE TABLE trials (
  comparison_id TEXT REFERENCES comparisons, round INTEGER, original_points REAL NOT NULL,
  alternative_points REAL NOT NULL, PRIMARY KEY(comparison_id, round)
) STRICT, WITHOUT ROWID;

CREATE VIEW zone_totals AS
SELECT z.id, count(c.slot) AS cards, coalesce(sum(s.attack),0) AS attack, coalesce(sum(s.health),0) AS health
FROM zones z LEFT JOIN zone_cards c ON c.zone_id=z.id
LEFT JOIN card_states s ON s.id=c.card_state_id GROUP BY z.id;
