#!/usr/bin/env python3
"""生成趣玩数独的内置短音效，并编码为单声道 AAC/M4A。"""

from __future__ import annotations

import math
import random
import shutil
import subprocess
import tempfile
import wave
from pathlib import Path

SAMPLE_RATE = 44100
ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "assets" / "audio"


def envelope(t: float, duration: float, attack: float, release: float) -> float:
    if t < attack:
        return t / max(attack, 1e-6)
    if t > duration - release:
        return max(0.0, (duration - t) / max(release, 1e-6))
    return 1.0


def add_tone(
    buf: list[float],
    start: float,
    duration: float,
    frequency: float,
    amplitude: float,
    end_frequency: float | None = None,
    attack: float = 0.004,
    release: float = 0.04,
) -> None:
    begin = int(start * SAMPLE_RATE)
    count = int(duration * SAMPLE_RATE)
    end_frequency = end_frequency or frequency
    phase = 0.0
    for i in range(count):
        t = i / SAMPLE_RATE
        idx = begin + i
        if idx >= len(buf):
            break
        ratio = t / max(duration, 1e-6)
        freq = frequency + (end_frequency - frequency) * ratio
        phase += 2.0 * math.pi * freq / SAMPLE_RATE
        env = envelope(t, duration, attack, release)
        buf[idx] += math.sin(phase) * amplitude * env


def add_noise(
    buf: list[float],
    start: float,
    duration: float,
    amplitude: float,
    rng: random.Random,
) -> None:
    begin = int(start * SAMPLE_RATE)
    count = int(duration * SAMPLE_RATE)
    for i in range(count):
        idx = begin + i
        if idx >= len(buf):
            break
        env = envelope(i / SAMPLE_RATE, duration, 0.002, duration * 0.8)
        buf[idx] += (rng.random() * 2.0 - 1.0) * amplitude * env


def write_audio(name: str, duration: float, samples: list[float], temp_dir: Path) -> None:
    peak = max(1.0, max(abs(v) for v in samples))
    scale = 0.88 / peak
    wav_path = temp_dir / f"{name}.wav"
    audio_path = OUT_DIR / f"{name}.m4a"

    with wave.open(str(wav_path), "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(SAMPLE_RATE)
        frames = bytearray()
        for value in samples:
            pcm = max(-32767, min(32767, int(value * scale * 32767)))
            frames.extend(int(pcm).to_bytes(2, "little", signed=True))
        wav.writeframes(frames)

    encoder = shutil.which("afconvert") or shutil.which("ffmpeg")
    if not encoder:
        raise RuntimeError("未找到 afconvert 或 ffmpeg，无法编码音频")

    if Path(encoder).name == "afconvert":
        cmd = [
            encoder,
            str(wav_path),
            "-o",
            str(audio_path),
            "-f",
            "m4af",
            "-d",
            "aac",
            "-c",
            "1",
            "-b",
            "96000",
        ]
    else:
        cmd = [
            encoder,
            "-y",
            "-i",
            str(wav_path),
            "-ac",
            "1",
            "-ar",
            str(SAMPLE_RATE),
            "-c:a",
            "aac",
            "-b:a",
            "96k",
            str(audio_path),
        ]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    print(f"  {name:12s} {duration:.3f}s  {audio_path.stat().st_size / 1024:.1f} KB")


def make_sounds() -> dict[str, tuple[float, list[float]]]:
    rng = random.Random(20261206)
    sounds: dict[str, tuple[float, list[float]]] = {}

    duration = 0.035
    buf = [0.0] * int(duration * SAMPLE_RATE)
    add_tone(buf, 0.0, 0.03, 1250, 0.55, attack=0.001, release=0.025)
    sounds["tap"] = (duration, buf)

    duration = 0.09
    buf = [0.0] * int(duration * SAMPLE_RATE)
    add_tone(buf, 0.0, 0.055, 540, 0.38, 720, release=0.025)
    add_tone(buf, 0.035, 0.05, 810, 0.3, release=0.03)
    sounds["place"] = (duration, buf)

    duration = 0.22
    buf = [0.0] * int(duration * SAMPLE_RATE)
    for i, freq in enumerate((523.25, 659.25, 783.99, 1046.5)):
        add_tone(buf, i * 0.038, 0.09, freq, 0.3, release=0.045)
    sounds["line"] = (duration, buf)

    duration = 0.16
    buf = [0.0] * int(duration * SAMPLE_RATE)
    add_tone(buf, 0.0, 0.13, 430, 0.5, 190, attack=0.002, release=0.07)
    add_noise(buf, 0.0, 0.08, 0.08, rng)
    sounds["error"] = (duration, buf)

    duration = 0.32
    buf = [0.0] * int(duration * SAMPLE_RATE)
    add_tone(buf, 0.0, 0.26, 150, 0.56, 68, attack=0.002, release=0.16)
    add_noise(buf, 0.01, 0.16, 0.12, rng)
    sounds["heartbreak"] = (duration, buf)

    duration = 0.06
    buf = [0.0] * int(duration * SAMPLE_RATE)
    add_tone(buf, 0.0, 0.052, 760, 0.4, 460, attack=0.001, release=0.025)
    sounds["undo"] = (duration, buf)

    duration = 0.8
    buf = [0.0] * int(duration * SAMPLE_RATE)
    for i, freq in enumerate((523.25, 659.25, 783.99, 1046.5)):
        add_tone(buf, i * 0.1, 0.24, freq, 0.27, release=0.16)
    add_tone(buf, 0.36, 0.38, 523.25, 0.13, release=0.24)
    add_tone(buf, 0.36, 0.38, 659.25, 0.1, release=0.24)
    add_tone(buf, 0.36, 0.38, 1046.5, 0.08, release=0.24)
    sounds["win"] = (duration, buf)

    return sounds


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    total = 0
    with tempfile.TemporaryDirectory(prefix="sudoku-audio-") as tmp:
        temp_dir = Path(tmp)
        for name, (duration, samples) in make_sounds().items():
            write_audio(name, duration, samples, temp_dir)
            total += (OUT_DIR / f"{name}.m4a").stat().st_size
    print(f"合计 {total / 1024:.1f} KB")


if __name__ == "__main__":
    main()
