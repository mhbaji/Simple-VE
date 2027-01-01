"""Muat services/stt/engine.py dengan nama lain (services/tts juga punya engine.py)."""

import importlib.util
from pathlib import Path


def load():
    spec = importlib.util.spec_from_file_location("stt_engine", Path(__file__).with_name("engine.py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module
