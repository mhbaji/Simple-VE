"""OmniVoice lewat audio.cpp. Tiap panggilan proses sendiri, jadi VRAM langsung bebas.

Disalin dari Simple TS (audiocpp_engine.py, media.py, voices.py).
Lisensi model OmniVoice: CC-BY-NC (tidak untuk komersial).
"""

import importlib.util
import os
import re
import subprocess
from pathlib import Path

CLI = Path("tools/audiocpp/audiocpp_cli.exe")
MODEL = Path("OmniVoice-GGUF/omnivoice-q8_0.gguf")
REFERENCE_RATE = 24000
REFERENCE_MAX = 12.0
STEPS = 32
SILENCE_DB = -30
EDGE_PAD = 0.2


class EngineError(RuntimeError):
    """Kesalahan dengan pesan yang aman ditampilkan."""


def _run(command: list[str], env: dict | None = None) -> subprocess.CompletedProcess:
    return subprocess.run(command, capture_output=True, text=True, encoding="utf-8",
                          errors="replace", env=env, stdin=subprocess.DEVNULL)


def _ffmpeg(arguments: list[str]) -> None:
    result = _run(["ffmpeg", "-nostdin", "-v", "error", "-y", *arguments])
    if result.returncode != 0:
        raise EngineError(f"Audio tidak bisa diolah: {result.stderr.strip()[-300:]}")


def duration(path: Path) -> float:
    result = _run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)])
    if result.returncode != 0:
        raise EngineError("Durasi audio tidak bisa dibaca.")
    return float(result.stdout)


def convert(source: Path, target: Path, rate: int, seconds: float | None = None) -> Path:
    _ffmpeg(["-i", str(source), "-map", "0:a:0", "-ac", "1", "-ar", str(rate), "-c:a", "pcm_s16le",
             *([] if seconds is None else ["-t", f"{seconds:.3f}"]), str(target)])
    return target


def trim_edges(source: Path, target: Path) -> Path:
    """Pangkas hening di awal dan akhir, sisakan sedikit jeda."""
    total = duration(source)
    log = _run(["ffmpeg", "-nostdin", "-hide_banner", "-i", str(source),
                "-af", f"silencedetect=noise={SILENCE_DB}dB:d=0.1", "-f", "null", "-"]).stderr
    starts = [float(v) for v in re.findall(r"silence_start: (-?[\d.]+)", log)]
    ends = [float(v) for v in re.findall(r"silence_end: ([\d.]+)", log)]
    begin, finish = 0.0, total
    if starts and ends and starts[0] <= 0.05:
        begin = max(ends[0] - EDGE_PAD, 0.0)
    if starts and (len(ends) < len(starts) or ends[-1] >= total - 0.05):
        finish = min(starts[-1] + EDGE_PAD, total)
    if finish - begin < EDGE_PAD * 2:
        begin, finish = 0.0, total
    _ffmpeg(["-i", str(source), "-af", f"atrim=start={begin:.3f}:end={finish:.3f},asetpts=PTS-STARTPTS",
             "-c:a", "pcm_s16le", str(target)])
    return target


def reference_cut(words: list[dict], limit: float) -> tuple[float, int]:
    """Titik potong acuan (detik, jumlah kata): jeda terpanjang di antara 5 detik dan batas."""
    fitting = [i for i, w in enumerate(words) if w["end"] <= limit]
    if not fitting:
        raise EngineError("Tidak ada ucapan di awal sampel.")

    def score(i: int):
        gap = words[i + 1]["start"] - words[i]["end"] if i + 1 < len(words) else 1.0
        return (words[i]["text"].endswith((".", "?", "!")), round(gap, 1), words[i]["end"])

    candidates = [i for i in fitting if words[i]["end"] >= 5.0] or fitting
    last = max(candidates, key=score)
    following = words[last + 1]["start"] if last + 1 < len(words) else words[last]["end"] + 0.2
    return min(words[last]["end"] + 0.15, following), last + 1


def _environment() -> dict:
    """audio.cpp butuh DLL CUDA 12; pakai yang dibawa paket torch bila ada."""
    env = dict(os.environ)
    spec = importlib.util.find_spec("torch")
    if spec and spec.origin:
        env["PATH"] = f"{Path(spec.origin).parent / 'lib'}{os.pathsep}{env['PATH']}"
    return env


def check(model_dir: Path) -> None:
    if not (model_dir / CLI).is_file() or not (model_dir / MODEL).is_file():
        raise EngineError(f"OmniVoice tidak ada di {model_dir}. Ubah Folder model di menu Atur "
                          "(modul Simple TS menyimpannya di folder models).")


def _batch(model_dir: Path, texts: list[str], out_dir: Path, reference: Path, reference_text: str,
           speed: float) -> list[Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    batch = out_dir / "teks.txt"
    batch.write_text("".join(f"{t}\n" for t in texts), encoding="utf-8")
    command = [
        str(model_dir / CLI), "--task", "tts", "--family", "omnivoice",
        "--model", str(model_dir / MODEL), "--backend", "cuda",
        "--voice-ref", str(reference), "--reference-text", reference_text,
        "--num-inference-steps", str(STEPS), "--language", "id",
        "--request-option", f"speed={speed}",
        "--batch-text-file", str(batch), "--out-dir", str(out_dir),
    ]
    for attempt in (1, 2):
        result = _run(command, _environment())
        if result.returncode == 0:
            break
        output = (result.stderr or result.stdout).strip()
        out_of_memory = any(s in output.lower() for s in ("out of memory", "failed to allocate"))
        if out_of_memory and attempt == 1:
            continue
        if out_of_memory:
            raise EngineError("Memori GPU tidak cukup. Tutup aplikasi berat lain, lalu coba lagi.")
        raise EngineError(f"Mesin suara gagal: {output[-300:]}")
    clips = [out_dir / f"line_{number}.wav" for number in range(1, len(texts) + 1)]
    if not all(clip.is_file() for clip in clips):
        raise EngineError("Mesin suara tidak menghasilkan semua klip.")
    return clips


def synthesize(model_dir: Path, texts: list[str], out_dir: Path, reference: Path,
               reference_text: str, speed: float) -> list[Path | str]:
    """Satu hasil per teks: path WAV, atau pesan kesalahan."""
    check(model_dir)
    try:
        return _batch(model_dir, texts, out_dir / "semua", reference, reference_text, speed)
    except EngineError as error:
        if len(texts) == 1:
            return [str(error)]
    results: list[Path | str] = []
    for number, text in enumerate(texts):
        try:
            results += _batch(model_dir, [text], out_dir / f"ulang-{number}", reference, reference_text, speed)
        except EngineError as error:
            results.append(str(error))
    return results
