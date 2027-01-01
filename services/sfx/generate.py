"""Efek suara dengan Stable Audio 3 Small SFX lewat audio.cpp. Dijalankan sekali per pekerjaan.

Argumen: file JSON {prompt, seconds, count, outDir, modelDir}; hasil: baris JSON di stdout.
Lisensi model: Stability AI Community License.
"""

import json
import random
import sys
from pathlib import Path

sys.path.append(str(Path(__file__).resolve().parent.parent / "tts"))
import engine  # noqa: E402

MODEL = Path("Stable-Audio-3-Small-SFX-GGUF/stable-audio-3-small-sfx-q8_0.gguf")


def send(**message) -> None:
    print(json.dumps(message), flush=True)


def generate(job: dict) -> list[dict]:
    model_dir, out = Path(job["modelDir"]), Path(job["outDir"])
    if not (model_dir / engine.CLI).is_file() or not (model_dir / MODEL).is_file():
        raise engine.EngineError(f"Model efek suara tidak ada di {model_dir}. Periksa Folder model di menu Atur.")
    out.mkdir(parents=True, exist_ok=True)
    results = []
    for number in range(job["count"]):
        send(progress=(number + 0.1) / job["count"])
        raw = out / f"mentah-{number + 1}.wav"
        command = [
            str(model_dir / engine.CLI), "--task", "gen", "--family", "stable_audio",
            "--model", str(model_dir / MODEL), "--backend", "cuda",
            "--text", job["prompt"], "--seed", str(random.randrange(2**31)),
            "--request-option", f"duration_sec={job['seconds']}",
            "--out", str(raw),
        ]
        done = engine._run(command, engine._environment())
        if done.returncode != 0 or not raw.is_file():
            output = (done.stderr or done.stdout).strip()
            if any(s in output.lower() for s in ("out of memory", "failed to allocate")):
                raise engine.EngineError("Memori GPU tidak cukup. Tutup aplikasi berat lain, lalu coba lagi.")
            raise engine.EngineError(f"Mesin efek suara gagal: {output[-300:]}")
        clip = engine.trim_edges(raw, out / f"variasi-{number + 1}.wav")
        raw.unlink()
        results.append({"path": str(clip), "duration": engine.duration(clip)})
    return results


def main() -> int:
    job = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    try:
        send(result=generate(job))
        return 0
    except engine.EngineError as error:
        send(error=str(error))
    except Exception as error:
        send(error=f"Efek suara gagal: {error}")
    return 1


if __name__ == "__main__":
    sys.exit(main())
