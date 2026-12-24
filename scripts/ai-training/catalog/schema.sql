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
CREATE TABLE seats (
  fixture_id INTEGER REFERENCES fixtures, seat INTEGER CHECK(seat IN (0,1)), deck_id INTEGER NOT NULL REFERENCES decks,
  PRIMARY KEY(fixture_id, seat)
) STRICT, WITHOUT ROWID;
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
CREATE TABLE decisions (
  id INTEGER PRIMARY KEY, match_id INTEGER NOT NULL REFERENCES matches, step INTEGER NOT NULL, decision_no INTEGER NOT NULL,
  turn INTEGER NOT NULL, owner INTEGER NOT NULL CHECK(owner IN (0,1)), off_turn INTEGER NOT NULL CHECK(off_turn IN (0,1)),
  sampled INTEGER NOT NULL CHECK(sampled IN (0,1)), selected INTEGER NOT NULL, greedy INTEGER NOT NULL,
  entropy REAL NOT NULL, UNIQUE(match_id, step), UNIQUE(match_id, decision_no),
  FOREIGN KEY(id, selected) REFERENCES candidates(decision_id, ordinal) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY(id, greedy) REFERENCES candidates(decision_id, ordinal) DEFERRABLE INITIALLY DEFERRED
) STRICT;
CREATE TABLE candidates (
  decision_id INTEGER REFERENCES decisions, ordinal INTEGER CHECK(ordinal>=0), move_id INTEGER NOT NULL REFERENCES moves,
  source_group INTEGER NOT NULL, score REAL NOT NULL, probability REAL NOT NULL CHECK(probability BETWEEN 0 AND 1),
  PRIMARY KEY(decision_id, ordinal)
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

CREATE VIEW decision_search AS
SELECT d.id, ds.folder, m.id AS match_id, f.seed, f.tier, f.pair_no*2+1+m.starter AS source_match,
       d.step, d.turn, (d.turn+1-d.off_turn)/2 AS own_turn, d.owner, d.off_turn, d.sampled,
       d.owner=m.starter AS goes_first, m.reason, m.turns,
       CASE WHEN m.winner IS NULL THEN 'draw' WHEN d.owner=m.winner THEN 'win' ELSE 'loss' END AS result,
       p.archetype AS deck, p.hero, p.faction, q.archetype AS opponent, q.hero AS opponent_hero,
       a.health, a.mana, a.max_mana, a.deck_left, a.fatigue, a.project, b.health AS enemy_health,
       a.board, b.board AS enemy_board, a.hand, a.graveyard, a.exile,
       mv.action, mv.card_id, mv.slot, mv.target, mv.target_card,
       d.selected=d.greedy AS picked_top, c.probability, d.entropy, m.fixture_id
FROM decisions d
JOIN matches m ON m.id=d.match_id
JOIN fixtures f ON f.id=m.fixture_id
JOIN datasets ds ON ds.id=f.dataset_id
JOIN seats s ON s.fixture_id=f.id AND s.seat=d.owner
JOIN decks p ON p.id=s.deck_id
JOIN seats t ON t.fixture_id=f.id AND t.seat=1-d.owner
JOIN decks q ON q.id=t.deck_id
JOIN positions a ON a.decision_id=d.id AND a.seat=d.owner
JOIN positions b ON b.decision_id=d.id AND b.seat=1-d.owner
JOIN candidates c ON c.decision_id=d.id AND c.ordinal=d.selected
JOIN moves mv ON mv.id=c.move_id;

CREATE VIEW zone_totals AS
SELECT z.id, count(c.slot) AS cards, coalesce(sum(s.attack),0) AS attack, coalesce(sum(s.health),0) AS health
FROM zones z LEFT JOIN zone_cards c ON c.zone_id=z.id
LEFT JOIN card_states s ON s.id=c.card_state_id GROUP BY z.id;
