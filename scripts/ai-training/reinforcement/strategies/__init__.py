"""Select the reward estimator separately from the policy update."""

from .gae import CriticAdvantages
from .group_relative import GroupAdvantages

PPO = "ppo"
GROUP_RELATIVE = "group-relative"
STRATEGIES = {PPO: CriticAdvantages, GROUP_RELATIVE: GroupAdvantages}


def estimator(manifest, critic, gae_lambda):
    name = manifest.get("strategy", PPO)
    if name not in STRATEGIES:
        raise ValueError(f"Unknown learning strategy: {name}")

    return STRATEGIES[name](manifest, critic, gae_lambda)
