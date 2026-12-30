"""Sound matching: SynthKit patches from sounds in recordings (see docs/sound-matching.md)."""
import os

# One maths thread per process: many workers each running threaded maths fight over the cores (3x slower).
# Set here because it only counts before numpy is first loaded.
for _k in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ.setdefault(_k, "1")
