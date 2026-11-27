#!/usr/bin/env python3
"""Scan art folders and regenerate src/artManifest.js without discarding framing data."""
from __future__ import annotations

from pathlib import Path
import json
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
CARD_DIR = ROOT / "assets" / "cards"
HERO_DIR = ROOT / "assets" / "heroes"
ASSIGNMENTS = ROOT / "assets" / "artwork-assignments.json"
OUTPUT = ROOT / "src" / "artManifest.js"
SUPPORTED = {".webp", ".png", ".jpg", ".jpeg", ".avif"}
PRIORITY = {".webp": 0, ".png": 1, ".jpg": 2, ".jpeg": 3, ".avif": 4}
VALID_ID = re.compile(r"^[0-9A-Za-z][0-9A-Za-z_.-]*$")


def scan(folder: Path, web_prefix: str) -> tuple[dict[str, str], list[str]]:
    folder.mkdir(parents=True, exist_ok=True)
    grouped: dict[str, list[Path]] = {}
    warnings: list[str] = []

    for path in folder.iterdir():
        if not path.is_file() or path.suffix.lower() not in SUPPORTED:
            continue
        if not VALID_ID.fullmatch(path.stem):
            warnings.append(f"무시됨: {path.name} — 파일명은 카드/영웅 ID여야 합니다.")
            continue
        grouped.setdefault(path.stem, []).append(path)

    result: dict[str, str] = {}
    for asset_id, paths in sorted(grouped.items()):
        paths.sort(key=lambda p: (PRIORITY.get(p.suffix.lower(), 99), p.name.lower()))
        chosen = paths[0]
        result[asset_id] = f"{web_prefix}/{chosen.name}"
        if len(paths) > 1:
            extras = ", ".join(p.name for p in paths[1:])
            warnings.append(f"중복 ID {asset_id}: {chosen.name} 사용, {extras} 무시")
    return result, warnings


def normalize_crop(value: object) -> dict[str, float] | None:
    if not isinstance(value, dict):
        return None
    try:
        x = min(1.0, max(0.0, float(value.get("x", 0.5))))
        y = min(1.0, max(0.0, float(value.get("y", 0.5))))
        zoom = min(3.0, max(1.0, float(value.get("zoom", 1.0))))
    except (TypeError, ValueError):
        return None
    return {"x": round(x, 3), "y": round(y, 3), "zoom": round(zoom, 3)}


def load_crops() -> tuple[dict[str, dict[str, float]], dict[str, dict[str, float]]]:
    if not ASSIGNMENTS.exists():
        return {}, {}
    try:
        data = json.loads(ASSIGNMENTS.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}, {}
    card_crops: dict[str, dict[str, float]] = {}
    hero_crops: dict[str, dict[str, float]] = {}
    for asset_id, entry in (data.get("cards") or {}).items():
        crop = normalize_crop(entry.get("crop") if isinstance(entry, dict) else None)
        if VALID_ID.fullmatch(str(asset_id)) and crop:
            card_crops[str(asset_id)] = crop
    for asset_id, entry in (data.get("heroes") or {}).items():
        crop = normalize_crop(entry.get("crop") if isinstance(entry, dict) else None)
        if VALID_ID.fullmatch(str(asset_id)) and crop:
            hero_crops[str(asset_id)] = crop
    return card_crops, hero_crops


def js_entries(data: dict[str, object]) -> str:
    return "\n".join(
        f"  {json.dumps(key, ensure_ascii=False)}: {json.dumps(value, ensure_ascii=False, separators=(',', ':'))},"
        for key, value in sorted(data.items())
    )


def build_source(
    cards: dict[str, str],
    heroes: dict[str, str],
    card_crops: dict[str, dict[str, float]],
    hero_crops: dict[str, dict[str, float]],
) -> str:
    return f'''// 이 파일은 카드 일러스트 작업실 또는 tools/update_art_manifest.py가 자동 생성합니다.
// 일러스트 작업을 마친 뒤에도 이 파일과 assets/cards, assets/heroes 이미지는 그대로 유지합니다.

export const CARD_ART = Object.freeze({{
{js_entries(cards)}
}});

export const HERO_ART = Object.freeze({{
{js_entries(heroes)}
}});

export const CARD_ART_CROP = Object.freeze({{
{js_entries(card_crops)}
}});

export const HERO_ART_CROP = Object.freeze({{
{js_entries(hero_crops)}
}});

export function applyArtManifest(target) {{
  const cards = Array.isArray(target) ? target : target?.cards;
  const heroes = Array.isArray(target?.heroes) ? target.heroes : [];

  if (Array.isArray(cards)) {{
    for (const card of cards) {{
      const cardId = String(card?.id || '');
      const artUrl = CARD_ART[cardId];
      const artCrop = CARD_ART_CROP[cardId];
      if (artUrl) card.artUrl = artUrl;
      else if (card && 'artUrl' in card) delete card.artUrl;
      if (artCrop) card.artCrop = typeof structuredClone === 'function' ? structuredClone(artCrop) : JSON.parse(JSON.stringify(artCrop));
      else if (card && 'artCrop' in card) delete card.artCrop;
    }}
  }}

  for (const hero of heroes) {{
    const heroId = String(hero?.id || '');
    const portraitUrl = HERO_ART[heroId];
    const portraitCrop = HERO_ART_CROP[heroId];
    if (portraitUrl) hero.portraitUrl = portraitUrl;
    else if (hero && 'portraitUrl' in hero) delete hero.portraitUrl;
    if (portraitCrop) hero.portraitCrop = typeof structuredClone === 'function' ? structuredClone(portraitCrop) : JSON.parse(JSON.stringify(portraitCrop));
    else if (hero && 'portraitCrop' in hero) delete hero.portraitCrop;
  }}

  return target;
}}
'''


def main() -> int:
    cards, card_warnings = scan(CARD_DIR, "assets/cards")
    heroes, hero_warnings = scan(HERO_DIR, "assets/heroes")
    card_crops, hero_crops = load_crops()
    card_crops = {asset_id: crop for asset_id, crop in card_crops.items() if asset_id in cards}
    hero_crops = {asset_id: crop for asset_id, crop in hero_crops.items() if asset_id in heroes}
    OUTPUT.write_text(build_source(cards, heroes, card_crops, hero_crops), encoding="utf-8", newline="\n")
    print(f"카드 일러스트 {len(cards)}장, 영웅 초상화 {len(heroes)}장을 연결했습니다.")
    print(f"카드 표시 영역 {len(card_crops)}건, 영웅 표시 영역 {len(hero_crops)}건을 보존했습니다.")
    print(f"갱신 파일: {OUTPUT.relative_to(ROOT)}")
    for warning in card_warnings + hero_warnings:
        print(f"주의: {warning}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"오류: {exc}", file=sys.stderr)
        raise SystemExit(1)
