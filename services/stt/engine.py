"""faster-whisper (large-v3-turbo, int8) di GPU NVIDIA, cadangan CPU.

Disalin dari Simple TS (backend/engines/faster_whisper_engine.py). Bedanya:
model tidak pernah diunduh otomatis, dan bagian hening dilewati (vad_filter)
supaya tidak muncul caption karangan di jeda timeline.
"""

import importlib.util
import os
import wave
from pathlib import Path

MODEL = "large-v3-turbo"

# Contoh ucapan lisan. Whisper meniru gayanya, sehingga kata tidak dibakukan.
SPOKEN_PROMPT = (
    "Eee, jadi jadi gini ya, anu... gue tuh nggak tau gimana, udah dicoba sih, "
    "tapi, hmm, kayak belum pas gitu lho. Nah, makanya kita-kita ini mesti, eee, pelan-pelan aja."
)


def add_cuda_dlls() -> None:
    """CTranslate2 butuh DLL CUDA 12; pakai yang sudah dibawa paket torch bila ada."""
    if os.name != "nt":
        return
    spec = importlib.util.find_spec("torch")
    if spec is None or spec.origin is None:
        return
    lib = Path(spec.origin).parent / "lib"
    if lib.is_dir() and str(lib) not in os.environ["PATH"]:
        os.environ["PATH"] = f"{lib}{os.pathsep}{os.environ['PATH']}"
        os.add_dll_directory(str(lib))


def load_wav(path: Path):
    """Baca WAV mono 16 kHz hasil FFmpeg."""
    import numpy as np

    with wave.open(str(path), "rb") as wav:
        if (wav.getframerate(), wav.getnchannels(), wav.getsampwidth()) != (16000, 1, 2):
            raise ValueError("Audio harus WAV mono 16 kHz 16-bit.")
        frames = wav.readframes(wav.getnframes())
    return np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0


def append_word(words: list[dict], raw: str, start: float, end: float) -> None:
    """Whisper menandai kata baru dengan spasi di depan.

    Potongan tanpa spasi (".md", "-kita") adalah lanjutan kata sebelumnya.
    """
    text = raw.strip()
    if not text:
        return
    if words and not raw[0].isspace():
        words[-1]["text"] += text
        words[-1]["end"] = end
    else:
        words.append({"text": text, "start": start, "end": end})


def load_model(model_dir: str):
    add_cuda_dlls()
    import ctranslate2
    from faster_whisper import WhisperModel

    gpu = ctranslate2.get_cuda_device_count() > 0
    return WhisperModel(
        MODEL,
        device="cuda" if gpu else "cpu",
        compute_type="int8_float16" if gpu else "int8",
        download_root=model_dir,
        local_files_only=True,
    )


def transcribe(model, audio: Path, language: str, on_progress) -> list[dict]:
    segments, info = model.transcribe(
        load_wav(audio),
        language=language,
        word_timestamps=True,
        beam_size=5,
        vad_filter=True,
        # hotwords berlaku di setiap jendela 30 detik, initial_prompt hanya di awal.
        hotwords=SPOKEN_PROMPT if language == "id" else None,
        condition_on_previous_text=False,
    )
    words: list[dict] = []
    for segment in segments:  # generator: proses berjalan di sini
        for w in segment.words or []:
            append_word(words, w.word, float(w.start), float(w.end))
        if info.duration:
            on_progress(min(segment.end / info.duration, 1.0))
    return words
