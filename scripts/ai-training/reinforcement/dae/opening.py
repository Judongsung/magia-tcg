"""Offline starting-condition controls. Never supply either deck's identity to the actor."""
from dataclasses import dataclass
import sqlite3
from contextlib import closing

import numpy as np

from value import SEED
from value_data import TRAIN, VALIDATION

FOLDS = 5
FIRST_SEAT = 0
SECOND_SEAT = 1
DRAW = -1


@dataclass
class Study:
    reference: str
    original: np.ndarray
    validation: np.ndarray
    confirmation: np.ndarray
    unseen_lists: np.ndarray
    expected: np.ndarray
    common: np.ndarray


def design(first, decks):
    # Antisymmetric difference. Exchanging the seats negates every column.
    _, ids = np.unique(decks, return_inverse=True)
    ids = ids.reshape(-1, 2)
    one_hot = np.eye(ids.max() + 1)
    strengths = one_hot[ids[:, FIRST_SEAT]] - one_hot[ids[:, SECOND_SEAT]]

    return np.column_stack([1 - 2 * first.astype(np.float64), strengths])


def predict(x, y, fit_mask):
    coef = np.linalg.lstsq(x[fit_mask], y[fit_mask], rcond=None)[0]

    return np.clip(x @ coef, -1., 1.)


def cross_fit(x, y, seeds, train):
    unique = np.unique(seeds[train])
    if len(unique) < FOLDS:
        raise ValueError("Too few distinct fixtures for the opening control")
    # Keep both starts together, and keep the fold assignment fixed across network initializations.
    order = np.random.default_rng(SEED).permutation(unique)
    prediction = predict(x, y, train)
    for held in np.array_split(order, FOLDS):
        evaluate = np.isin(seeds, held)
        if not np.all(train[evaluate]):
            raise ValueError("Seed overlaps training and evaluation")
        prediction[evaluate] = predict(x, y, train & ~evaluate)[evaluate]

    return prediction


def controls(index, decks, cards, original, reference):
    train, seeds, first = index["train"], index["seeds"], index["first"]
    if (len(train) == 0 or len(train) % 2 or len(np.unique(seeds)) * 2 != len(train)
            or not np.array_equal(seeds[::2], seeds[1::2])
            or not np.array_equal(train[::2], train[1::2])
            or not np.array_equal(original[::2], original[1::2])
            or not np.all(first[::2] == FIRST_SEAT) or not np.all(first[1::2] == SECOND_SEAT)):
        raise ValueError("Expected distinct paired fixtures with consistent splits")
    if not (original & train).any() or not (original & ~train).any():
        raise ValueError("Reference needs both training and validation games")
    design_matrix = design(first, decks)
    # Only training labels enter the estimators, including the reference benchmark.
    y = np.zeros(len(train))
    winners = index["winners"][train]
    y[train] = np.where(winners == DRAW, 0., np.where(winners == FIRST_SEAT, 1., -1.))
    expected = cross_fit(design_matrix, y, seeds, train)
    common = predict(design_matrix, y, original & train)
    unseen = ~np.isin(cards, cards[train]).any(axis=1)

    return Study(reference, original, original & ~train, ~original & ~train, unseen,
                 np.column_stack([expected, -expected]), np.column_stack([common, -common]))


def build_study(db, digest, reference, index):
    sql = """
        SELECT r.game_index, f.seed, m.starter, part.split, a.archetype, b.archetype,
               a.list_id, b.list_id, prev.match_id IS NOT NULL
        FROM game_rows r JOIN matches m ON m.id=r.match_id JOIN fixtures f ON f.id=m.fixture_id
        JOIN partitions part ON part.fixture_id=f.id AND part.experiment='dae'
        JOIN seats sa ON sa.fixture_id=f.id AND sa.seat=0 JOIN decks a ON a.id=sa.deck_id
        JOIN seats sb ON sb.fixture_id=f.id AND sb.seat=1 JOIN decks b ON b.id=sb.deck_id
        LEFT JOIN game_rows prev ON prev.archive_id=? AND prev.match_id=r.match_id
        WHERE r.archive_id=? ORDER BY r.game_index
    """
    with closing(sqlite3.connect(db.resolve().as_uri() + "?mode=ro", uri=True)) as connection:
        keys = dict(connection.execute("SELECT digest,id FROM archives"))
        if digest not in keys or reference not in keys:
            raise ValueError("Link both DAE archives to the catalog first")
        rows = connection.execute(sql, (keys[reference], keys[digest])).fetchall()
        count, = connection.execute("SELECT count(*) FROM game_rows WHERE archive_id=?", (keys[reference],)).fetchone()
    if len(rows) != len(index["train"]) or sum(r[-1] for r in rows) != count or not count:
        raise ValueError("The archive must contain the entire reference dataset")
    for i, row in enumerate(rows):
        split = TRAIN if index["train"][i] else VALIDATION
        if row[:4] != (i, index["seeds"][i], index["first"][i], split):
            raise ValueError(f"Database partition mismatch at game {i}")
    decks = np.array([r[4:6] for r in rows])
    cards = np.array([r[6:8] for r in rows])
    original = np.array([r[8] for r in rows], dtype=bool)

    return controls(index, decks, cards, original, reference)


def score(estimate, rewards, baseline, first):
    """Paired per-seat error change against using only the pre-game estimate."""
    residual = rewards - baseline
    aligned = estimate * residual
    delta = estimate**2 - 2 * aligned
    seat = np.arange(len(estimate))
    second = 1 - first

    return dict(delta=float(delta.mean()), base=float(np.square(residual).mean()),
                first=float(delta[seat, first].mean()), second=float(delta[seat, second].mean()),
                alignment=float(aligned.mean()), secondAlignment=float(aligned[seat, second].mean()))
