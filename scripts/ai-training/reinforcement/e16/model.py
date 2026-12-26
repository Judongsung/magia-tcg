"""Frozen E12-C feature extraction and the E16 residual scoring head."""
import hashlib
import json
from pathlib import Path
import sys

import torch
from torch import nn

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from parity import FrozenPolicy, gpu

FORMAT = "e16-regions-v1"
WIDTH = 64
BLOCKS = (128, 64, 64, 256, 64, 128)
BRANCH = 256
LINKS = ("activeModifier", "potentialModifier", "activeEffect", "effectSource")
SEED = 62031


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


class Encoder:
    def __init__(self, path):
        model = json.loads(path.read_bytes())
        spec = model["context"]["entities"]
        self.policy = FrozenPolicy(model, torch.device("cpu"))
        if (spec["width"] != WIDTH or spec["heads"] != 4 or len(self.policy.types) != 116
                or not spec.get("secondBlock") or not spec.get("zonePooling")
                or model["layers"][0]["outputs"] != WIDTH or self.policy.shared != 7):
            raise ValueError("Expected the two-block E12-C policy")
        self.deck = spec["observation"]["columns"].index("species/deckCount")
        self.effects = {self.policy.types.index(name) for name in LINKS}

    def regions(self, entity, tokens, zones):
        # State rows reserve zero for missing. A remaining count of zero is encoded as one.
        deck = [i for i, fields in entity["state"] if any(
            k == self.deck and n > 1 for k, n in zip(fields[::2], fields[1::2], strict=True))]
        effects = sorted({i for a, b, kind in entity["edges"] if kind in self.effects for i in (a, b)})

        def mean(ids):
            return tokens[ids].mean(0) if ids else tokens.new_zeros(WIDTH)

        ally, enemy = (z[0] for z in entity["zones"][:2])
        return torch.cat((zones[:3*WIDTH], mean(deck), zones[3*WIDTH:], mean(effects), tokens[ally], tokens[enemy]))

    @torch.no_grad()
    def encode(self, rows):
        """One pass for both the original logits and new inputs. No labels enter prepare."""
        frozen = self.policy
        tensors, offsets = frozen.prepare([dict(rows=r["rows"], entities=r["entities"]) for r in rows])
        projected, tokens, zones = gpu.encode_objects(tensors, frozen.encoder, frozen.heads, frozen.shared, offsets)
        w1, b1, w2, b2, w3, b3, projection = frozen.policy
        actions = torch.relu(tensors[4] @ w1 + b1 + projected)
        context = (actions * tensors[5]).sum(dim=1)
        hidden = torch.relu(actions @ w2 + b2 + (context @ projection)[:, None])
        scores = (hidden @ w3 + b3).squeeze(-1)
        for i, row in enumerate(rows):
            entity = row["entities"]
            n = len(entity["refs"])
            yield self.regions(entity, tokens[i], zones[i]), actions[i, :n], context[i], scores[i, :n]


class Residual(nn.Module):
    def __init__(self):
        super().__init__()
        self.regions = nn.ModuleList(nn.Sequential(nn.Linear(n, BRANCH), nn.ReLU(),
                                                   nn.Linear(BRANCH, BRANCH), nn.ReLU()) for n in BLOCKS)
        self.summary = nn.Linear(len(BLOCKS) * BRANCH, BRANCH)
        self.state = nn.Linear(BRANCH, BRANCH)
        self.action = nn.Linear(2 * WIDTH, 128)
        self.core = nn.Linear(128, BRANCH, bias=False)
        self.mid = nn.Linear(BRANCH, 128)
        self.low = nn.Linear(128, WIDTH)
        self.end = nn.Linear(WIDTH, 1)
        nn.init.zeros_(self.end.weight)
        nn.init.zeros_(self.end.bias)

    def forward(self, regions, actions, context, scores, owners):
        parts = (layer(x) for layer, x in zip(self.regions, regions.split(BLOCKS, dim=1), strict=True))
        shared = self.state(torch.relu(self.summary(torch.cat(list(parts), dim=1))))
        moves = torch.relu(self.action(torch.cat((actions, context[owners]), dim=1)))
        combined = torch.relu(self.core(moves) + shared[owners])
        hidden = torch.relu(self.low(torch.relu(self.mid(combined))))
        return scores + self.end(hidden).squeeze(-1)

    def export(self, path, policy):
        layers = {k: x.detach().flatten().tolist() for k, x in self.state_dict().items()}
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(dict(format=FORMAT, policy=policy, layers=layers),
                                  allow_nan=False, separators=(",", ":")))
        tmp.replace(path)

    @classmethod
    def load(cls, path, policy):
        saved = json.loads(path.read_bytes())
        if saved["format"] != FORMAT or saved["policy"] != policy:
            raise ValueError("Mismatched E16 base or format")
        model = cls()
        state = model.state_dict()
        for key, values in saved["layers"].items():
            tensor = torch.tensor(values, dtype=torch.float32)
            if not torch.isfinite(tensor).all():
                raise ValueError("Invalid E16 weights")
            saved["layers"][key] = tensor.reshape(state[key].shape)
        model.load_state_dict(saved["layers"])
        return model.eval()
