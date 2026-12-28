CREATE VIEW match_players AS
SELECT m.id AS match_id, f.dataset_id, f.id AS fixture_id, f.seed, f.pair_no*2+1+m.starter AS source_match,
       s.seat, m.starter=s.seat AS goes_first,
       p.id AS player_id, p.alias AS actor, p.policy_id, p.is_teacher
FROM matches m JOIN fixtures f ON f.id=m.fixture_id JOIN seats s ON s.fixture_id=f.id
JOIN dataset_players p ON p.id=s.player_id AND p.dataset_id=f.dataset_id;

-- Action ownership follows the recorded seat, including choices on the opponent's turn.
CREATE VIEW action_policies AS
SELECT a.*, p.actor, p.policy_id, p.goes_first, p.dataset_id, p.seed, p.source_match
FROM (
  SELECT d.match_id, d.step, d.turn, d.owner, mv.action, d.id AS decision_id
  FROM decisions d JOIN candidates c ON c.decision_id=d.id AND c.ordinal=d.selected
  JOIN moves mv ON mv.id=c.move_id
  UNION ALL
  SELECT match_id,step,turn,owner,action,NULL FROM automatic_steps
) a JOIN match_players p ON p.match_id=a.match_id AND p.seat=a.owner;

-- The original pair and all legacy rollouts use the original seats. Mixed repeats have their own lineup.
CREATE VIEW trial_search AS
SELECT t.comparison_id, coalesce(lp.source_case,c.id) AS source_case, c.decision_id, d.match_id,
       a.dataset_id, a.source_match, a.seed, d.step, d.owner, t.round, a.actor, a.policy_id,
       b.actor AS opponent_ai, b.policy_id AS opponent_policy_id, pr.alias AS proposer, pr.policy_id AS proposer_policy_id,
       CASE WHEN lp.comparison_id IS NULL OR t.round=0 THEN a.actor ELSE pa.alias END AS follow_actor,
       CASE WHEN lp.comparison_id IS NULL OR t.round=0 THEN b.actor ELSE pb.alias END AS follow_opponent,
       CASE WHEN lp.comparison_id IS NULL OR t.round=0 THEN a.policy_id ELSE pa.policy_id END AS follow_actor_policy_id,
       CASE WHEN lp.comparison_id IS NULL OR t.round=0 THEN b.policy_id ELSE pb.policy_id END AS follow_opponent_policy_id,
       t.original_points, t.alternative_points
FROM trials t JOIN comparisons c ON c.id=t.comparison_id JOIN decisions d ON d.id=c.decision_id
JOIN match_players a ON a.match_id=d.match_id AND a.seat=d.owner
JOIN match_players b ON b.match_id=d.match_id AND b.seat=1-d.owner
LEFT JOIN league_proposals lp ON lp.comparison_id=c.id
LEFT JOIN dataset_players pr ON pr.id=lp.proposer_id AND pr.dataset_id=a.dataset_id
LEFT JOIN repeat_seats ra ON ra.comparison_id=c.id AND ra.round=t.round AND ra.seat=d.owner
LEFT JOIN repeat_seats rb ON rb.comparison_id=c.id AND rb.round=t.round AND rb.seat=1-d.owner
LEFT JOIN dataset_players pa ON pa.id=ra.player_id AND pa.dataset_id=a.dataset_id
LEFT JOIN dataset_players pb ON pb.id=rb.player_id AND pb.dataset_id=a.dataset_id;

CREATE VIEW decision_search AS
SELECT d.id, ds.folder, ds.id AS dataset_id, m.id AS match_id, f.seed, f.tier, f.pair_no*2+1+m.starter AS source_match,
       ai.alias AS actor, ai.policy_id, other.alias AS opponent_ai, other.policy_id AS opponent_policy_id,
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
JOIN dataset_players ai ON ai.id=s.player_id AND ai.dataset_id=ds.id
JOIN dataset_players other ON other.id=t.player_id AND other.dataset_id=ds.id
JOIN positions a ON a.decision_id=d.id AND a.seat=d.owner
JOIN positions b ON b.decision_id=d.id AND b.seat=1-d.owner
JOIN candidates c ON c.decision_id=d.id AND c.ordinal=d.selected
JOIN moves mv ON mv.id=c.move_id;
