"""Write the public catalog files from the source records.

Cloudflare Pages serves this site as static files. Private cards must not be
present in catalog/catalog.json or catalog/kingdom-cards.json. This script is
the data-level filter. Run it after changing visibility:

    python3 catalog/build_cards.py
    python3 catalog/build_public.py
"""
import json
from pathlib import Path

root = Path(__file__).resolve().parent
source_dir = root / "source"

def is_public(card):
    return bool(card) and card.get("visibility") == "public" and card.get("kingdom_intelligence_enabled") is True

def project(cards, catalog):
    out = {}
    ids = {"people": set(), "places": set(), "items": set()}
    for group in ("people", "places", "items"):
        kept = [json.loads(json.dumps(card)) for card in (cards.get(group) or []) if is_public(card)]
        out[group] = kept
        ids[group] = {card["id"] for card in kept}
    for group in ("people", "places", "items"):
        for card in out[group]:
            if "linked_items" in card:
                card["linked_items"] = [i for i in card.get("linked_items") or [] if i in ids["items"]]
            if "linked_places" in card:
                card["linked_places"] = [i for i in card.get("linked_places") or [] if i in ids["places"]]
            if "maker_ref" in card and card.get("maker_ref") not in ids["people"]:
                card["maker_ref"] = None
            if "place_ref" in card and card.get("place_ref") not in ids["places"]:
                card["place_ref"] = None
    public_cards = {
        "name": cards.get("name"),
        "version": cards.get("version"),
        "pattern_sources": cards.get("pattern_sources"),
        "link_rule": cards.get("link_rule"),
        "note": cards.get("note"),
        "people": out["people"],
        "places": out["places"],
        "items": out["items"],
    }
    public_items = [item for item in (catalog.get("items") or []) if item.get("id") in ids["items"]]
    public_catalog = {
        "name": catalog.get("name"),
        "version": catalog.get("version"),
        "note": catalog.get("note"),
        "items": public_items,
    }
    return public_cards, public_catalog

def main():
    cards = json.loads((source_dir / "kingdom-cards.json").read_text())
    catalog = json.loads((source_dir / "catalog.json").read_text())
    public_cards, public_catalog = project(cards, catalog)
    (root / "kingdom-cards.json").write_text(json.dumps(public_cards, indent=2, ensure_ascii=False) + "\n")
    (root / "catalog.json").write_text(json.dumps(public_catalog, indent=2, ensure_ascii=False) + "\n")
    print("public people", len(public_cards["people"]), "places", len(public_cards["places"]), "items", len(public_cards["items"]))

if __name__ == "__main__":
    main()
