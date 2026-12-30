"""SynthKit from Python: a Node process per worker, rendering through the same
WebAssembly engine the website uses (tools/soundmatch/render_server.mjs)."""
import functools
import json
import pathlib
import subprocess

import numpy as np

ROOT = pathlib.Path(__file__).resolve().parents[2]
SR = 48000
SERVER = pathlib.Path(__file__).with_name("render_server.mjs")


class Engine:
    def __init__(self):
        self.p = subprocess.Popen(["node", str(SERVER)], stdin=subprocess.PIPE, stdout=subprocess.PIPE)

    def _ask(self, q):
        self.p.stdin.write((json.dumps(q) + "\n").encode())
        self.p.stdin.flush()
        head = self.p.stdout.read(4)
        if len(head) < 4:
            raise RuntimeError("the SynthKit renderer stopped (see its message above)")
        return int(np.frombuffer(head, "<u4")[0])

    def info(self, instrument):
        n = self._ask({"info": instrument})
        return json.loads(self.p.stdout.read(n))

    def render(self, instrument, params, notes, seconds, cents=0.0, tempo=None):
        """notes: [(on s, midi, velocity, off s)]. Returns float32 [2, frames] at 48 kHz."""
        frames = int(seconds * SR)
        rate, bend = SR, 0.0
        if cents and instrument == "Driftwood":
            # Driftwood has no pitch bend: run the engine at another rate and read it as 48 kHz.
            rate = SR / 2 ** (cents / 1200)
        elif cents:
            bend = cents / 200.0  # the bend range is left at 2 semitones
        ev = [[max(0, int(on * SR)), int(note), float(vel), max(int(on * SR) + 64, int(off * SR))] for on, note, vel, off in notes]
        n = self._ask({"instrument": instrument, "params": params, "notes": ev, "frames": frames,
                       "rate": rate, "bend": bend, "tempo": tempo})
        return np.frombuffer(self.p.stdout.read(n * 8), "<f4").reshape(2, n)

    def close(self):
        if self.p.poll() is None:
            self.p.stdin.close()
            self.p.wait(5)


@functools.lru_cache(None)
def shared():
    return Engine()
