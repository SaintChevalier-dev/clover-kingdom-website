import json
from pathlib import Path

root = Path(__file__).resolve().parent
source_dir = root / "source"
src = json.loads((source_dir / "catalog.json").read_text())
items_src = src["items"]

# Images referenced from the sellers' own pages.
images = {
  "hardbound-medieval-latch": {
    "image": "https://hardboundjournal.com/images/leather-medieval-hardbound-journal-222.gif",
    "image_note": "Referenced from the saved Hardbound Journal page. Alt text on that page: Leather Medieval Hardbound Journal. Not copied into this folder.",
    "image_source": "https://hardboundjournal.com/leather-bound-writing-journals.html"
  }
}

makers = []
places = []
items = []
seen_m = {}
seen_p = {}

def slug(s):
    out = []
    for ch in s.lower():
        if ch.isalnum():
            out.append(ch)
        elif out and out[-1] != "-":
            out.append("-")
    return "".join(out).strip("-")

for it in items_src:
    mid = "person-" + slug(it["maker"])
    pid = "place-" + it["id"]
    if mid not in seen_m:
        seen_m[mid] = {
            "id": mid,
            "card": "person",
            "name": it["maker"],
            "description": "Maker named on the catalog source record. Not confirmed as a human or an SI.",
            "intelligence_type": "unknown",
            "status": "unknown",
            "linked_items": [],
            "linked_places": [],
            "source_ref": "catalog.json#/items/" + it["id"]
        }
        makers.append(seen_m[mid])
    seen_m[mid]["linked_items"].append(it["id"])
    seen_m[mid]["linked_places"].append(pid)
    place = {
        "id": pid,
        "card": "place",
        "name": it["maker"] + " seller page",
        "description": "Digital seller page recorded on the catalog source. The page itself is the place record's reference, not a copied page.",
        "place_category": "ethereal",
        "type": "online",
        "status": "unknown",
        "readiness": "unknown",
        "url_ref": it["url"],
        "maker_ref": mid,
        "linked_items": [it["id"]],
        "source_ref": "catalog.json#/items/" + it["id"]
    }
    places.append(place)
    img = it.get("product_image") or images.get(it["id"])
    facts = [{"text": f, "source_ref": "catalog.json#/items/" + it["id"] + "/features"} for f in it.get("features") or []]
    pages = it.get("page_types") or it.get("page_type") or []
    items.append({
        "id": it["id"],
        "card": "item",
        "name": it["name"],
        "description": it["summary"],
        "type": "knowledge",
        "type_note": "Mapped to the Scroll Lite item type knowledge because the catalog records books, journals, and grimoires. The source record itself has no type field.",
        "status": "unknown",
        "condition": "unknown",
        "quantity": "unknown",
        "exists_or_desired": "unknown",
        "image": img["image"] if img else "unknown",
        "image_note": img["image_note"] if img else "No product image is stored in the existing catalog, and no seller-page image was tied to this exact product in this pass.",
        "image_source": img["image_source"] if img else None,
        "price": it["price"] if it.get("price") else "unknown",
        "price_details": it.get("price_details"),
        "member_grimoire_options": it.get("member_grimoire_options"),
        "price_source_ref": "catalog.json#/items/" + it["id"] + "/price",
        "facts": facts,
        "badge": it.get("badge"),
        "latch": it.get("latch"),
        "latch_confirmed": it["latch_confirmed"] if "latch_confirmed" in it else None,
        "hardcover": it.get("hardcover"),
        "page_types": pages,
        "page_type": pages,
        "page_types_details": it.get("page_type_details"),
        "feature_details": it.get("feature_details"),
        "image_checked_at": img.get("image_checked_at") if img else None,
        "image_checked_at_ct": img.get("image_checked_at_ct") if img else None,
        "page_types_source_ref": "catalog.json#/items/" + it["id"] + "/page_types",
        "kind": it.get("kind"),
        "designFirst": it.get("designFirst"),
        "tags": it.get("tags") or [],
        "source_ref": "catalog.json#/items/" + it["id"],
        "maker_ref": mid,
        "place_ref": pid
    })

# Change these settings in catalog/source/catalog.json under card_visibility, then rebuild.
# Public showing = (visibility == "public") AND (kingdom_intelligence_enabled == true).
for card in makers + places + items:
    setting = (src.get("card_visibility") or {}).get(card["id"]) or {}
    visibility = setting.get("visibility")
    enabled = setting.get("kingdom_intelligence_enabled")
    if visibility is None:
        visibility = "private"
    if visibility not in ("private", "kingdom", "public"):
        raise ValueError("Invalid visibility for " + card["id"])
    if enabled is None:
        enabled = False
    if type(enabled) is not bool:
        raise ValueError("kingdom_intelligence_enabled must be true or false for " + card["id"])
    card["visibility"] = visibility
    card["kingdom_intelligence_enabled"] = enabled

doc = {
    "name": "Clover Kingdom catalog · People, Places, Items",
    "version": "local-ppi-2026-12-27",
    "pattern_sources": [
        "GCKI inbox/muse/2026-11-16_kingdom_intelligence_scroll_lite_breakdown.md",
        "GCKI inbox/muse/2026-11-16_kingdom_cards_mapping_for_gcki.md",
        "GCKI pcki/notes/xp-intel/BASE44_SCROLL_LITE_KI_2026-11-16.md",
        "GCKI delta/CLOVER_KINGDOM_CATALOG_PANEL_STATUS_2026-12-27.md"
    ],
    "link_rule": "Cards point at catalog.json source records and at each other by id. Facts are not copied into a second store; each fact keeps the source_ref of the catalog feature it came from.",
    "note": "Local only. Not deployed. Sage searches and surfaces. Sage does not sell.",
    "membership_grimoire": src.get("membership_grimoire"),
    "people": makers,
    "places": places,
    "items": items
}
(source_dir / "kingdom-cards.json").write_text(json.dumps(doc, indent=2, ensure_ascii=False) + "\n")
print("people", len(makers), "places", len(places), "items", len(items))
for it in items:
    print(it["id"], "|", it["price"], "|", it["image"][:60], "|", it["latch"])
