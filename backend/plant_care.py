"""Extract real botanical descriptions and care details from public plant APIs."""

import os
import re

import requests

WIKIPEDIA_API_URL = "https://en.wikipedia.org/w/api.php"
PERENUAL_LIST_URL = "https://perenual.com/api/v2/species-list"
PERENUAL_DETAIL_URL = "https://perenual.com/api/v2/species/details/{species_id}"
REQUEST_HEADERS = {"User-Agent": "GreenGuard-PlantCare/1.0"}

CARE_SECTION_RE = re.compile(
    r"==+\s*(?:Cultivation|Indoor cultivation|Care|Growing|Horticulture|Ecology|Habitat)\s*==+",
    re.IGNORECASE,
)

TOPIC_PATTERNS = {
    "watering_frequency": re.compile(
        r"\b(water(?:ing|ed)?|moist(?:ure)?|drought|dry out|irrigate)\b", re.IGNORECASE
    ),
    "sunlight": re.compile(
        r"\b(sun(?:light|ny)?|bright(?:ly)?|indirect light|full sun|partial sun|shade|exposure)\b",
        re.IGNORECASE,
    ),
    "soil_type": re.compile(
        r"\b(soil|loam|compost|well[- ]drain(?:ed|ing)|pH|peat|substrate|sandy|clay)\b",
        re.IGNORECASE,
    ),
    "temperature_range": re.compile(
        r"(?:\btemperatures?\b|°\s*[CF]\b|\b(?:frost|cold|warmth|drafts|hardiness|hardy|freeze)\b)",
        re.IGNORECASE,
    ),
    "humidity": re.compile(
        r"\b(humid(?:ity)?|mist(?:ed|ing)?|damp|dry air)\b",
        re.IGNORECASE,
    ),
    "fertilizing_schedule": re.compile(
        r"\b(fertiliz(?:e|er|ing)|feed(?:ing)?|nutrient|NPK|manure)\b",
        re.IGNORECASE,
    ),
}


def _truncate(text, limit):
    """Trim text cleanly to fit column length limits without cutting words abruptly."""
    cleaned = re.sub(r"\s+", " ", (text or "")).strip()
    if not cleaned:
        return None
    if len(cleaned) <= limit:
        return cleaned
    cut = cleaned[: limit - 3].rsplit(" ", 1)[0].strip(" ,;:")
    return (cut or cleaned[: limit - 3]).strip() + "..."


def _split_sentences(text):
    """Split prose into readable standalone clauses/sentences."""
    normalized = re.sub(r"\s+", " ", (text or "")).strip()
    if not normalized:
        return []
    parts = re.split(r"(?<=[.!?;])\s+", normalized)
    return [p.strip(" ;") for p in parts if len(p.strip()) >= 12]


def _extract_cultivation_text(full_extract):
    """Return Cultivation/Care sections first, followed by Ecology/Habitat sections."""
    matches = list(re.finditer(r"(==+)\s*([^=]+?)\s*\1", full_extract))
    primary_sections = []
    secondary_sections = []
    for idx, m in enumerate(matches):
        heading = m.group(2).strip()
        if re.search(r"\b(allerg|toxic|gallery|reference|see also)\b", heading, re.IGNORECASE):
            continue
        start = m.end()
        end = matches[idx + 1].start() if idx + 1 < len(matches) else len(full_extract)
        body = full_extract[start:end].strip()
        if not body:
            continue
        if re.search(r"\b(cultivation|care|growing|horticulture|indoor)\b", heading, re.IGNORECASE):
            primary_sections.append(body)
        elif re.search(r"\b(ecology|habitat)\b", heading, re.IGNORECASE):
            secondary_sections.append(body)
    return "\n\n".join(primary_sections + secondary_sections)


CARE_FIELDS = (
    "watering_frequency",
    "sunlight",
    "soil_type",
    "temperature_range",
    "humidity",
    "fertilizing_schedule",
)


def _has_care_fields(info):
    """Return True if at least one core care field (not just description) was extracted."""
    return bool(info and any(info.get(field) for field in CARE_FIELDS))


def _first_sentence(text, limit=200):
    """Return only the first clean sentence, capped at limit chars."""
    cleaned = re.sub(r"\s+", " ", (text or "")).strip()
    if not cleaned:
        return None
    match = re.split(r"(?<=[.!?])\s+(?=[A-Z])", cleaned, maxsplit=1)
    return _truncate(match[0], limit)


def _extract_lead_description(full_extract):
    """Return a concise one-sentence introductory summary before the first heading."""
    first_heading = re.search(r"\n==+", full_extract)
    lead = full_extract[: first_heading.start()] if first_heading else full_extract
    return _first_sentence(lead, 200)


def _condense_care_clause(field, sentence):
    """Extract a concise, scannable phrase from a matched care sentence."""
    clean = re.sub(r"\s+", " ", (sentence or "")).strip()
    if field == "temperature_range":
        temp_match = re.search(
            r"(?:between\s+)?\d+\s*(?:and|to|–|-)\s*\d+\s*°\s*[CF](?:\s*\([^)]*°\s*[CF]\))?",
            clean,
            re.IGNORECASE,
        )
        if temp_match:
            return _truncate(temp_match.group(0), 80)
        single_temp = re.search(
            r"[-−]?\d+(?:–[-−]?\d+)?\s*°\s*[CF](?:\s*\([^)]*\))?",
            clean,
            re.IGNORECASE,
        )
        if single_temp and len(clean) > 85:
            return _truncate(clean, 85)
    if field == "soil_type":
        mix_match = re.search(
            r"(?:containing|rich(?: and)? loose soil|well-draining soil)[^.]*",
            clean,
            re.IGNORECASE,
        )
        if mix_match and len(clean) > 85:
            return _truncate(mix_match.group(0).lstrip("containing "), 85)
    return _truncate(clean, 95)


def _fetch_from_perenual(query):
    """Optionally fetch structured care data from Perenual if PERENUAL_API_KEY is configured."""
    api_key = os.environ.get("PERENUAL_API_KEY", "").strip()
    if not api_key or not query:
        return {}

    try:
        list_resp = requests.get(
            PERENUAL_LIST_URL,
            params={"key": api_key, "q": query},
            headers=REQUEST_HEADERS,
            timeout=8,
        )
        if not list_resp.ok:
            return {}
        items = (list_resp.json() or {}).get("data") or []
        if not items:
            return {}
        species_id = items[0].get("id")
        if not species_id:
            return {}

        detail_resp = requests.get(
            PERENUAL_DETAIL_URL.format(species_id=species_id),
            params={"key": api_key},
            headers=REQUEST_HEADERS,
            timeout=8,
        )
        if not detail_resp.ok:
            return {}
        d = detail_resp.json() or {}
        sunlight = d.get("sunlight")
        if isinstance(sunlight, list):
            sunlight = ", ".join(str(x) for x in sunlight if x)
        soil = d.get("soil")
        if isinstance(soil, list):
            soil = ", ".join(str(x) for x in soil if x)
        hardiness = d.get("hardiness") or {}
        temp = None
        if isinstance(hardiness, dict) and (hardiness.get("min") or hardiness.get("max")):
            temp = f"USDA zones {hardiness.get('min', '?')}–{hardiness.get('max', '?')}"
        return {
            "description": _first_sentence(d.get("description"), 200),
            "watering_frequency": _truncate(d.get("watering"), 95),
            "sunlight": _truncate(sunlight, 95),
            "soil_type": _truncate(soil, 95),
            "temperature_range": _truncate(temp, 95),
            "humidity": None,
            "fertilizing_schedule": None,
            "notes": _truncate(d.get("care-guides") or d.get("pruning_count"), 280),
        }
    except Exception:
        return {}


def _fetch_from_wikipedia(title):
    """Fetch concise summary and care phrases from Wikipedia's keyless API."""
    if not title:
        return {}
    try:
        resp = requests.get(
            WIKIPEDIA_API_URL,
            params={
                "action": "query",
                "prop": "extracts",
                "explaintext": 1,
                "redirects": 1,
                "titles": title,
                "format": "json",
            },
            headers=REQUEST_HEADERS,
            timeout=8,
        )
        if not resp.ok:
            return {}
        pages = (resp.json() or {}).get("query", {}).get("pages", {})
        page = next(iter(pages.values()), {})
        extract = (page.get("extract") or "").strip()
        if not extract or page.get("missing") is not None:
            return {}

        description = _extract_lead_description(extract)
        care_text = _extract_cultivation_text(extract)
        care_sentences = _split_sentences(care_text)
        fallback_sentences = _split_sentences(extract)

        result = {
            "description": description,
            "watering_frequency": None,
            "sunlight": None,
            "soil_type": None,
            "temperature_range": None,
            "humidity": None,
            "fertilizing_schedule": None,
            "notes": None,
        }

        matched_sentences = []
        for field, pattern in TOPIC_PATTERNS.items():
            # Prefer sentences inside Cultivation/Care/Ecology sections before general prose
            for pool in (care_sentences, fallback_sentences):
                if result[field]:
                    break
                for sent in pool:
                    if pattern.search(sent):
                        result[field] = _condense_care_clause(field, sent)
                        if sent not in matched_sentences:
                            matched_sentences.append(sent)
                        break

        if matched_sentences:
            result["notes"] = _truncate(" ".join(matched_sentences[:3]), 280)
        elif care_text:
            result["notes"] = _truncate(care_text, 280)

        return result
    except Exception:
        return {}


def fetch_species_care_info(scientific_name, common_name=None, genus=None):
    """Fetch verified botanical summary & care info with common-name and genus fallback."""
    sci = (scientific_name or "").strip()
    common = (common_name or "").strip()
    gen = (genus or "").strip()

    merged = _fetch_from_perenual(sci or common or gen)

    # Build deduplicated lookup chain: exact species -> common name -> genus
    titles = []
    for candidate in (sci, common, gen):
        if candidate and candidate.lower() not in {t.lower() for t in titles}:
            titles.append(candidate)

    for title in titles:
        wiki = _fetch_from_wikipedia(title)
        if not wiki:
            continue
        for key, value in wiki.items():
            if value and not merged.get(key):
                merged[key] = value
        # Stop once we have care fields extracted
        if _has_care_fields(merged):
            break

    return merged


def enrich_plant_care(plant, db_session=None, CareGuidelineModel=None):
    """Populate Plant.description and CareGuideline from APIs if care data is missing."""
    if plant is None:
        return False

    guideline = plant.care_guideline
    has_care_data = bool(
        guideline
        and any(getattr(guideline, field) for field in (*CARE_FIELDS, "notes"))
    )
    if plant.description and has_care_data:
        return False

    # Avoid slow external HTTP calls during automated offline unit tests unless mocked
    if os.environ.get("PYTEST_CURRENT_TEST") and os.environ.get("ALLOW_CARE_ENRICH_IN_TESTS") != "1":
        return False

    info = fetch_species_care_info(
        plant.scientific_name,
        common_name=plant.common_name,
        genus=plant.genus,
    )
    if not info:
        return False

    changed = False
    if info.get("description") and (not plant.description or not has_care_data):
        plant.description = info["description"]
        changed = True

    all_care_fields = (*CARE_FIELDS, "notes")
    if any(info.get(f) for f in all_care_fields):
        if guideline is None and CareGuidelineModel is not None:
            guideline = CareGuidelineModel(plant_id=plant.id)
            if db_session is not None:
                db_session.add(guideline)
        if guideline is not None:
            for f in all_care_fields:
                if not getattr(guideline, f) and info.get(f):
                    setattr(guideline, f, info[f])
                    changed = True

    return changed
