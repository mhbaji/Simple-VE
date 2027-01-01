"""Dijalankan aplikasi sekali per transkripsi; hasilnya baris JSON di stdout."""

import argparse
import json
import sys
from pathlib import Path

import engine


def send(**message) -> None:
    print(json.dumps(message), flush=True)  # ensure_ascii: aman di konsol apa pun


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("audio", type=Path)
    parser.add_argument("--model-dir", required=True)
    parser.add_argument("--language", default="id")
    args = parser.parse_args()
    try:
        try:
            model = engine.load_model(args.model_dir)
        except ImportError as error:
            send(error=f"Paket Python belum terpasang ({error.name}). Lihat services/stt/requirements.txt.")
            return 1
        except Exception as error:
            if "local" not in f"{type(error).__name__} {error}".lower():
                raise
            send(error=f"Model {engine.MODEL} tidak ada di {args.model_dir}. "
                       "Ubah Folder model di menu Atur (modul Simple TS menyimpannya di folder models).")
            return 1
        send(progress=0.02)
        send(result=engine.transcribe(model, args.audio, args.language, lambda p: send(progress=p)))
        return 0
    except Exception as error:
        memory = "out of memory" in str(error).lower()
        send(error="Memori GPU tidak cukup. Tutup aplikasi berat lain, lalu coba lagi." if memory
             else f"Speech to text gagal: {error}")
        return 1


if __name__ == "__main__":
    sys.exit(main())
