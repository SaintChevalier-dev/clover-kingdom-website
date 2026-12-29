"""Rebuild source cards, then write the public catalog files."""
import runpy
from pathlib import Path

root = Path(__file__).resolve().parent
runpy.run_path(str(root / "build_cards.py"), run_name="__main__")
runpy.run_path(str(root / "build_public.py"), run_name="__main__")
