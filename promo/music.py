"""The film's soundtrack, made from nothing but arithmetic, so there's no licence to keep.

    python3 promo/music.py <cues.json> <out.wav>

120 beats a minute in D major, a chord a bar, and the clicks and keys where film.js says they are.
"""
import json
import sys
import wave

import numpy as np

RATE = 48000
BEAT = 0.5
cues = json.load(open(sys.argv[1]))
TOTAL = int(cues['length'] * RATE)
rng = np.random.default_rng(7)


def note(name):
    step = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}[name[0]] + (1 if '#' in name else 0)
    return 440 * 2 ** ((step + 12 * (int(name[-1]) + 1) - 69) / 12)


def band(sound, low=None, high=None):
    """Keeps what's between two frequencies, with gentle edges."""
    n = len(sound)
    f = np.fft.rfftfreq(n, 1 / RATE)
    keep = np.ones_like(f)
    if low:
        keep *= 1 / (1 + (low / np.maximum(f, 1e-3)) ** 4)
    if high:
        keep *= 1 / (1 + (f / high) ** 4)
    return np.fft.irfft(np.fft.rfft(sound) * keep, n)


class Track:
    def __init__(self):
        self.left = np.zeros(TOTAL + RATE * 4)
        self.right = np.zeros(TOTAL + RATE * 4)

    def add(self, at, sound, level=1.0, pan=0.0):
        i = int(round(at * RATE))
        if i < 0:
            sound, i = sound[-i:], 0
        n = min(len(sound), len(self.left) - i)
        angle = (pan + 1) * np.pi / 4
        self.left[i:i + n] += sound[:n] * level * np.cos(angle) * 1.414
        self.right[i:i + n] += sound[:n] * level * np.sin(angle) * 1.414


def seconds(length):
    return np.arange(int(length * RATE)) / RATE


def pad(freq, length, bright=1400):
    """A warm held note: harmonics that thin out, in three voices a hair apart."""
    t = seconds(length + 0.9)
    sound = np.zeros_like(t)
    for detune, phase in ((-0.0028, 0.3), (0, 1.1), (0.0031, 2.3)):
        for k in range(1, 9):
            f = freq * k * (1 + detune)
            if f > 9000:
                break
            sound += np.sin(2 * np.pi * f * t + phase * k) / k * np.exp(-f / bright)
    shape = np.clip(t / 0.35, 0, 1) ** 1.5 * np.clip((length + 0.9 - t) / 0.9, 0, 1) ** 1.5
    return sound * shape / 3


def pluck(freq, length=0.9, bright=1.0):
    """A soft mallet: the high part goes first."""
    t = seconds(length)
    sound = np.zeros_like(t)
    for k, level in ((1, 1), (2, 0.42), (3, 0.2), (4, 0.12), (6, 0.05)):
        if freq * k < 12000:
            sound += level * np.sin(2 * np.pi * freq * k * t) * np.exp(-t * (4.2 + 3.6 * k / bright))
    return sound * np.clip(t / 0.003, 0, 1) * np.clip((length - t) / 0.05, 0, 1)


def bass(freq, length):
    t = seconds(length)
    sound = np.sin(2 * np.pi * freq * t) + 0.32 * np.sin(4 * np.pi * freq * t) + 0.1 * np.sin(6 * np.pi * freq * t)
    return np.tanh(sound * 1.1) * np.clip(t / 0.008, 0, 1) * np.clip((length - t) / 0.06, 0, 1) * np.exp(-t * 0.9)


def kick():
    t = seconds(0.42)
    turn = 2 * np.pi * (47 * t + (150 - 47) / 32 * (1 - np.exp(-32 * t)))
    return np.sin(turn) * np.exp(-t * 8.5) + 0.25 * band(rng.standard_normal(len(t)), 1500, 6000) * np.exp(-t * 260)


def clap():
    t = seconds(0.3)
    bursts = sum(np.where(t >= at, np.exp(-(t - at) * (150 if at < 0.02 else 19)), 0) for at in (0, 0.011, 0.022))
    return band(rng.standard_normal(len(t)), 900, 6500) * bursts * 0.5


def hat(length=0.05):
    t = seconds(0.16)
    return band(rng.standard_normal(len(t)), 7500, 15000) * np.exp(-t / length)


def sweep(length, up=True):
    """Air rushing in, or out."""
    t = seconds(length)
    air = rng.standard_normal(len(t))
    low, high = band(air, 300, 1200), band(air, 2500, 9000)
    k = t / length if up else 1 - t / length
    return (low * (1 - k) + high * k) * k ** 2.2 * np.clip((length - t) / 0.012, 0, 1) * np.clip(t / 0.02, 0, 1)


def thump():
    t = seconds(0.9)
    return np.sin(2 * np.pi * (38 * t + 40 / 14 * (1 - np.exp(-14 * t)))) * np.exp(-t * 4.6)


# The tune: [bar start, length, chord, bass note]. A chord a bar; one a second for the four quick shots.
G, D, B, A, E = ('G3 B3 D4 F#4 A4', 'G1'), ('D3 A3 C#4 E4 F#4', 'D2'), ('B3 D4 F#4 A4', 'B1'), ('A3 C#4 E4 F#4', 'A1'), ('E3 G3 B3 D4 F#4', 'E2')
HANG = ('A3 D4 E4 G4', 'A1')
SONG = [(0, 2, 'G3 B3 D4 F#4', 'G1')]
# The page, the search, the question, its source, the report and the code, a bar at a time.
SONG += [(2 + 2 * i, 2, *chord) for i, chord in enumerate([D, B, G, A, D, B, G, E, A, D, B, G, A, B, E, HANG])]
SONG += [
    (34, 1, 'D3 A3 C#4 F#4', 'D2'), (35, 1, 'C#3 A3 C#4 E4', 'C#2'), (36, 1, 'B3 D4 F#4 A4', 'B1'), (37, 1, 'G3 B3 D4 F#4', 'G1'),
    (38, 2, *E), (40, 2, *HANG),
]
SONG += [(42 + 2 * i, 2, *chord) for i, chord in enumerate([D, B, G, A, B, G, HANG])]
SONG += [(56, 4.2, 'D3 A3 D4 F#4 A4 E5', 'D2')]
END, DROP = 56, 42


def beating(at):
    """The drums rest while Ctrl K opens, and run up to the looks."""
    return 2 <= at < 38 or DROP <= at < END - 1


# Which chord note each quaver plays, and an octave up for the ones marked.
FIGURE = [0, 2, 1, 3, 2, 4, 3, 1]

held, melody, low, drums, air, desk = (Track() for _ in range(6))

for start, length, chord, root in SONG:
    notes = [note(n) for n in chord.split()]
    for i, f in enumerate(notes):
        held.add(start, pad(f, length, 1000 if start < 2 else 1500), 0.13, (i / max(1, len(notes) - 1) - 0.5) * 1.1)
    if start < END:
        if start >= 2:
            # Held under the quick shots, walking elsewhere.
            hits = [(0, 1.9)] if 38 <= start < DROP else [(0, 0.95)] if length == 1 else [(0, 0.7), (0.75, 0.22), (1.0, 0.45), (1.5, 0.45)]
            for at, last in hits:
                low.add(start + at, bass(note(root), last), 0.24)
        for q in range(int(length / 0.25)):
            f = notes[FIGURE[q % 8] % len(notes)] * 2
            level = (0.26 if start < 2 else 0.36) * (1 if q % 2 == 0 else 0.68)
            melody.add(start + q * 0.25, pluck(f, bright=0.8 if start < 2 else 1.15), level, 0.4 if q % 2 else -0.4)
        if 12 <= start < 38 or start >= DROP:
            # A second line, higher, once the film is going.
            for at, n in ((0.5, -1), (1.25, -2)) if length == 2 else ((0.5, -1),):
                melody.add(start + at, pluck(notes[n] * 4, 1.2, 1.4), 0.13, 0.15)
        if start >= DROP:
            # And a third under the looks, which answers it.
            for at, n in ((0, 2), (0.75, 3), (1.5, 1)):
                melody.add(start + at, pluck(notes[n % len(notes)] * 2, 1.1, 2.2), 0.24, -0.1)
for i, n in enumerate(('D5', 'A5', 'F#5', 'D6')):
    melody.add(END + i * 0.125, pluck(note(n), 2.4, 1.5), 0.3 - i * 0.03, (-0.5, 0.4, -0.2, 0.5)[i])

beats = [b * BEAT for b in range(int(2 / BEAT), int(END / BEAT))]
kicks = [at for at in beats if beating(at)] + [END]
for at in kicks:
    drums.add(at, kick(), 0.5)
for at in beats:
    if not beating(at):
        continue
    if round(at / BEAT) % 2 == 1:
        drums.add(at, clap(), 0.5, 0.05)
    if at >= 4:
        drums.add(at + 0.25, hat(0.045), 0.24, 0.25)
    if at >= 12:
        for k in (0.125, 0.375):
            drums.add(at + k, hat(0.02), 0.11, -0.3)
# The runs up: to the looks, over two seconds, and to the end, over one.
for start, count in ((DROP - 2, 16), (END - 1, 8)):
    for i in range(count):
        drums.add(start + i * 0.125, clap(), 0.07 + 0.27 * i / count, -0.2 + 0.4 * (i % 2))

air.add(0.75, sweep(1.25), 0.2)
air.add(DROP - 2.4, sweep(2.4), 0.26)
air.add(END - 1.8, sweep(1.8), 0.24)
for at in cues['wipes']:
    big = at in (2, 6, 12, 22, 28, DROP, 48, 52, END)
    air.add(at, sweep(0.55 if big else 0.3, up=False), 0.11 if big else 0.07, -0.3)
    if big:
        low.add(at, thump(), 0.4 if at in (2, DROP, END) else 0.24)


def key():
    t = seconds(0.045)
    tone = rng.uniform(1700, 2500)
    return band(rng.standard_normal(len(t)), 1200, 7000) * np.exp(-t * 210) * 0.7 + np.sin(2 * np.pi * tone * t) * np.exp(-t * 190) * 0.25


def press():
    t = seconds(0.09)
    down = np.sin(2 * np.pi * 1250 * t) * np.exp(-t * 130) + band(rng.standard_normal(len(t)), 900, 6000) * np.exp(-t * 200) * 0.6
    return down + 0.5 * np.roll(down, int(0.045 * RATE)) * (t > 0.045)


for start, end, count in cues['typing']:
    # A person isn't a clock.
    for i in range(count):
        desk.add(start + (end - start) * i / count + rng.uniform(0, 0.008), key(), rng.uniform(0.09, 0.16), rng.uniform(-0.25, 0.25))
for at in cues['clicks']:
    desk.add(at, press(), 0.3)
for at in cues['sends']:
    desk.add(at, press(), 0.16)
    melody.add(at + 0.02, pluck(note('A5'), 0.35, 1.3), 0.12, 0.1)
start, end = cues['ticks']
for i in range(16):
    desk.add(start + (end - start) * (1 - (1 - i / 16) ** 1.4), key(), 0.08, -0.2 + 0.4 * (i % 2))


def stereo(track):
    return np.stack([track.left, track.right])


def duck(sound, depth):
    """Everything held makes room for the kick."""
    t = np.arange(sound.shape[1]) / RATE
    gain = np.ones_like(t)
    for at in kicks:
        after = t - at
        gain = np.where((after >= 0) & (after < 0.36), np.minimum(gain, 1 - depth * (1 - np.clip(after / 0.36, 0, 1)) ** 1.6), gain)
    return sound * gain


def echo(sound, step=0.375, keep=0.36):
    out = np.zeros_like(sound)
    source = sound
    for i in range(1, 5):
        n = int(step * i * RATE)
        out[:, n:] += source[::-1 if i % 2 else 1, :-n] * keep ** i
    return out


def room(sound, length=2.1):
    n = int(length * RATE)
    t = np.arange(n) / RATE
    size = sound.shape[1] + n
    wet = []
    for side in range(2):
        tail = band(rng.standard_normal(n) * np.exp(-t * 3.1), 250, 5200)
        tail /= np.sqrt(np.sum(tail ** 2))
        wet.append(np.fft.irfft(np.fft.rfft(sound[side], size) * np.fft.rfft(tail, size), size)[:sound.shape[1]])
    return np.stack(wet)


tune = stereo(melody)
tune = tune + echo(tune)
soft = duck(stereo(held), 0.55)
mix = soft * 0.95 + tune + duck(stereo(low), 0.75) * 0.95 + stereo(drums) + stereo(air) + stereo(desk)
mix += room(soft * 0.5 + tune * 0.55 + stereo(air) * 0.6 + stereo(drums) * 0.07) * 0.42
mix = np.stack([band(side, 28, 17500) for side in mix])[:, :TOTAL]

t = np.arange(TOTAL) / RATE
mix *= np.clip(t / 0.02, 0, 1) * np.clip((cues['length'] - t) / 1.1, 0, 1) ** 1.3
# Only the tallest peaks are rounded off, so it still breathes.
mix = np.tanh(mix / np.max(np.abs(mix)) * 1.15)
mix *= 0.715 / np.max(np.abs(mix))

with wave.open(sys.argv[2], 'wb') as out:
    out.setnchannels(2)
    out.setsampwidth(2)
    out.setframerate(RATE)
    out.writeframes((mix.T * 32767 + rng.uniform(-0.5, 0.5, mix.T.shape)).astype('<i2').tobytes())
print(f'{cues["length"]} s written')
