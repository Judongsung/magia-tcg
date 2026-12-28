CREATE TABLE seats (
  fixture_id INTEGER REFERENCES fixtures, seat INTEGER CHECK(seat IN (0,1)), deck_id INTEGER NOT NULL REFERENCES decks,
  player_id INTEGER NOT NULL REFERENCES dataset_players,
  PRIMARY KEY(fixture_id, seat)
) STRICT, WITHOUT ROWID;

-- League archives contain recorded choices, but only some behavior distributions and no raw logits.
CREATE TABLE decisions (
  id INTEGER PRIMARY KEY, match_id INTEGER NOT NULL REFERENCES matches, step INTEGER NOT NULL, decision_no INTEGER NOT NULL,
  turn INTEGER NOT NULL, owner INTEGER NOT NULL CHECK(owner IN (0,1)), off_turn INTEGER NOT NULL CHECK(off_turn IN (0,1)),
  sampled INTEGER NOT NULL CHECK(sampled IN (0,1)), selected INTEGER NOT NULL, greedy INTEGER,
  entropy REAL, UNIQUE(match_id, step), UNIQUE(match_id, decision_no),
  FOREIGN KEY(id, selected) REFERENCES candidates(decision_id, ordinal) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY(id, greedy) REFERENCES candidates(decision_id, ordinal) DEFERRABLE INITIALLY DEFERRED
) STRICT;
CREATE TABLE candidates (
  decision_id INTEGER REFERENCES decisions, ordinal INTEGER CHECK(ordinal>=0), move_id INTEGER NOT NULL REFERENCES moves,
  source_group INTEGER NOT NULL, score REAL, probability REAL CHECK(probability BETWEEN 0 AND 1),
  PRIMARY KEY(decision_id, ordinal)
) STRICT, WITHOUT ROWID;
