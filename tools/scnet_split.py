"""SCNet XL IHF for tools/separate.py: loads the model and splits audio into
drums, bass, other and vocals.

The model code is in tools/third_party/scnet (MIT). The weights (214 MB) are
downloaded once from the Music-Source-Separation-Training release into
analysis/models/ and checked against their published SHA-256. Their licence
isn't stated, so use them for private analysis only: never ship them or the
stems they make.
"""
import hashlib
import pathlib
import sys
import urllib.request

import numpy as np
import torch

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools" / "third_party"))
from scnet import SCNet  # noqa: E402

URL = "https://github.com/ZFTurbo/Music-Source-Separation-Training/releases/download/v1.0.15/model_scnet_ep_36_sdr_10.0891.ckpt"
SHA256 = "ac25975f0f5704f3d1a3c3c251505b7a0f417a22eafe82773440ee4f7e14b74f"
WEIGHTS = ROOT / "analysis" / "models" / "scnet" / URL.rsplit("/", 1)[1]
RATE = 44100
CHUNK = 485100  # 11 s, as the model was trained
SOURCES = ["drums", "bass", "other", "vocals"]
# The release's config_musdb18_scnet_xl_more_wide_v5.yaml.
CONFIG = dict(sources=SOURCES, audio_channels=2, dims=[4, 64, 128, 256], nfft=4096, hop_size=1024, win_size=4096, normalized=True,
              band_SR=[0.230, 0.370, 0.400], band_stride=[1, 4, 4], band_kernel=[3, 4, 4], conv_depths=[3, 3, 3], compress=4, conv_kernel=3,
              num_dplayer=8, expand=1)


def _sha256(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def weights() -> pathlib.Path:
    if not WEIGHTS.exists():
        WEIGHTS.parent.mkdir(parents=True, exist_ok=True)
        print(f"downloading SCNet XL (214 MB) to {WEIGHTS.relative_to(ROOT)}")
        part = WEIGHTS.with_suffix(".part")
        urllib.request.urlretrieve(URL, part)
        part.replace(WEIGHTS)
    if _sha256(WEIGHTS) != SHA256:
        raise RuntimeError(f"{WEIGHTS} doesn't match its checksum: delete it and run again")
    return WEIGHTS


def load_model(device: str) -> SCNet:
    model = SCNet(**CONFIG)
    state = torch.load(weights(), map_location="cpu", weights_only=True)  # safe mode: data only, no code
    for key in ("state", "state_dict", "model"):
        if isinstance(state.get(key), dict):
            state = state[key]
    model.load_state_dict(state)
    return model.to(device).eval()


@torch.no_grad()
def split(model, x: np.ndarray, device: str, overlap: int = 4, batch: int = 4) -> np.ndarray:
    """[2, samples] at 44.1 kHz -> [source, 2, samples]: overlapping chunks, cross-faded."""
    n, hop = x.shape[1], CHUNK // overlap
    pad = CHUNK - hop
    y = np.pad(x, ((0, 0), (pad, pad)), mode="reflect" if n > pad else "constant")
    y = np.pad(y, ((0, 0), (0, CHUNK)))
    win = torch.hann_window(CHUNK) + 1e-4
    out = torch.zeros(len(SOURCES), 2, y.shape[1])
    total = torch.zeros(y.shape[1])
    starts = list(range(0, y.shape[1] - CHUNK + 1, hop))
    for i in range(0, len(starts), batch):
        group = starts[i: i + batch]
        chunks = torch.from_numpy(np.stack([y[:, s: s + CHUNK] for s in group])).to(device)
        with torch.autocast("cuda", enabled=device == "cuda"):
            parts = model(chunks).float().cpu()
        for s, p in zip(group, parts):
            out[:, :, s: s + CHUNK] += p * win
            total[s: s + CHUNK] += win
    return (out / total.clamp_min(1e-6))[:, :, pad: pad + n].numpy()
