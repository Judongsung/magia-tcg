"""Private, run-scoped storage for shuffled entity decisions."""

import zlib

import numpy as np

COMPRESSION_LEVEL = 1
CANDIDATE_COUNT_INDEX = 2


class EntityBatches:
    """Decode once, keep only the row index in memory, then read in optimizer order."""

    def __init__(self, stream, items, counts):
        self.stream = stream
        self.counts = counts
        self.offsets = np.empty(len(counts) + 1, np.int64)
        self.offsets[0] = stream.tell()
        self.token_counts = np.empty(len(counts), np.int32)
        for i, (item, count) in enumerate(zip(items, counts, strict=True)):
            if item[CANDIDATE_COUNT_INDEX] != count:
                raise ValueError("Decision sizes do not match entity table")
            # Each array has a fixed dtype and trailing dimensions within a catalog.
            arrays = [a for a in item if isinstance(a, np.ndarray)]
            layout = [(a.dtype, a.shape[1:]) for a in arrays]
            if i == 0:
                self.layout = layout
                self.lengths = np.empty((len(counts), len(arrays)), np.int32)
                self.has_edges = item[3] is not None
            elif layout != self.layout or self.has_edges != (item[3] is not None):
                raise ValueError(f"Entity array layout changed at decision {i}")
            self.lengths[i] = [a.nbytes for a in arrays]
            self.token_counts[i] = len(item[0])
            raw = b"".join(a.tobytes() for a in arrays)
            stream.write(zlib.compress(raw, level=COMPRESSION_LEVEL))
            self.offsets[i + 1] = stream.tell()
        stream.flush()

    def __len__(self):
        return len(self.counts)

    def __getitem__(self, index):
        if index < 0:
            index += len(self)
        if not 0 <= index < len(self):
            raise IndexError(index)
        start, end = self.offsets[index:index + 2]
        self.stream.seek(start)
        raw = zlib.decompress(self.stream.read(end - start))
        arrays = []
        offset = 0
        for size, (dtype, shape) in zip(self.lengths[index], self.layout, strict=True):
            array = np.frombuffer(raw, dtype, count=size // dtype.itemsize, offset=offset)
            arrays.append(array.reshape(-1, *shape))
            offset += size
        arrays.insert(CANDIDATE_COUNT_INDEX, int(self.counts[index]))
        if not self.has_edges:
            arrays.insert(3, None)

        return tuple(arrays)
