"""Dijalankan aplikasi sekali per pekerjaan. Argumen: file JSON; hasil: baris JSON di stdout.

mode "profile": {source, outDir, modelDir}
mode "speak":   {texts, outDir, modelDir, reference, referenceText, speed}
"""

import json
import shutil
import sys
from pathlib import Path

import engine

sys.path.append(str(Path(__file__).resolve().parent.parent / "stt"))
import engine_loader  # noqa: E402


def send(**message) -> None:
    print(json.dumps(message), flush=True)


def listen(model_dir: Path, clips: list[Path], work: Path) -> list[list[dict]]:
    """Waktu per kata tiap klip. Daftar kosong jika model speech to text tidak tersedia."""
    stt = engine_loader.load()
    try:
        model = stt.load_model(str(model_dir))
    except Exception:
        return [[] for _ in clips]
    words = []
    for number, clip in enumerate(clips):
        audio = engine.convert(clip, work / f"stt-{number}.wav", rate=16000)
        words.append(stt.transcribe(model, audio, "id", lambda _: None))
        audio.unlink()
    return words


def profile(job: dict) -> None:
    source, out = Path(job["source"]), Path(job["outDir"])
    out.mkdir(parents=True, exist_ok=True)
    sample = engine.convert(source, out / "sampel.wav", rate=44100)
    seconds = engine.duration(sample)
    if not 4.5 <= seconds <= 30.5:
        raise engine.EngineError(f"Sampel harus 5-30 detik. Sampel ini {seconds:.1f} detik.")
    # Transkrip di sebelah file (acuan.wav + acuan.txt) dipakai apa adanya.
    text_file = source.with_suffix(".txt")
    text = " ".join(text_file.read_text(encoding="utf-8-sig").split()) if text_file.is_file() else ""
    cut = None
    send(progress=0.3)
    if seconds > engine.REFERENCE_MAX or not text:
        words = listen(Path(job["modelDir"]), [sample], out)[0]
        if not words:
            raise engine.EngineError("Ucapan di sampel tidak bisa dikenali. Periksa Folder model di menu Atur.")
        if seconds > engine.REFERENCE_MAX:
            cut, count = engine.reference_cut(words, engine.REFERENCE_MAX)
            words = words[:count]
        # Transkrip harus sama persis dengan audio acuan.
        text = " ".join(w["text"] for w in words)
    engine.convert(sample, out / "acuan.wav", rate=engine.REFERENCE_RATE, seconds=cut)
    sample.unlink()
    send(result={"referenceText": text})


def speak(job: dict) -> None:
    out = Path(job["outDir"])
    work = out / "kerja"
    send(progress=0.05)
    made = engine.synthesize(Path(job["modelDir"]), job["texts"], work, Path(job["reference"]),
                             job["referenceText"], job["speed"])
    send(progress=0.7)
    results, clips = [], []
    for number, item in enumerate(made):
        if isinstance(item, Path):
            clips.append(engine.trim_edges(item, out / f"{number + 1:02}.wav"))
            results.append({"path": str(clips[-1]), "duration": engine.duration(clips[-1])})
        else:
            results.append({"error": item})
    words = iter(listen(Path(job["modelDir"]), clips, work))
    for result in results:
        if "path" in result:
            result["words"] = next(words)
    shutil.rmtree(work, ignore_errors=True)
    send(result=results)


def main() -> int:
    job = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    try:
        (profile if job["mode"] == "profile" else speak)(job)
        return 0
    except engine.EngineError as error:
        send(error=str(error))
    except Exception as error:
        send(error=f"Voice over gagal: {error}")
    return 1


if __name__ == "__main__":
    sys.exit(main())
