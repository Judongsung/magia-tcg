"""Run E36 on CPU. This module is never imported by the browser."""
import os
from pathlib import Path
import sys

if __name__ == "__main__":
    for variable in ("OMP_NUM_THREADS", "MKL_NUM_THREADS", "OPENBLAS_NUM_THREADS", "BLIS_NUM_THREADS"):
        os.environ[variable] = "1"
    sys.path.insert(1, str(Path(__file__).resolve().parent / "reinforcement"))
    from pretraining.run import main

    raise SystemExit(main())
