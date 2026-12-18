"""Build a local, versioned English–Ukrainian vocabulary from public sources."""
import argparse
from collections import Counter, defaultdict
import csv
import gzip
from hashlib import sha256
from html import unescape
import io
import json
from math import log10
from pathlib import Path
import re
from statistics import median
import struct
import unicodedata
from urllib.request import urlretrieve
from zipfile import ZipFile

import msgpack
from wordnet_evidence import WordNetEvidence

ROOT = Path(__file__).resolve().parents[1]
INPUT = ROOT / "work" / "sources"
OUTPUT = ROOT / "public" / "data"
SOURCES = {
    **{f"{pair}.zip": f"https://github.com/DanielGregorini/koreader-dicts/releases/latest/download/{pair}.zip"
       for pair in ("en-uk", "uk-en")},
    "cefr.csv": "https://raw.githubusercontent.com/openlanguageprofiles/olp-en-cefrj/master/cefrj-vocabulary-profile-1.5.csv",
    "octanove.csv": "https://raw.githubusercontent.com/openlanguageprofiles/olp-en-cefrj/master/octanove-vocabulary-profile-c1c2-1.0.csv",
    "freq.gz": "https://raw.githubusercontent.com/rspeer/wordfreq/master/wordfreq/data/large_en.msgpack.gz",
    "ipa.txt": "https://raw.githubusercontent.com/open-dict-data/ipa-dict/master/data/en_US.txt",
    "tatoeba.tsv": "https://www.manythings.org/anki/ukr-eng.zip",
    "wordnet.zip": "https://raw.githubusercontent.com/nltk/nltk_data/gh-pages/packages/corpora/wordnet.zip",
}
LEVELS = ("A1", "A2", "B1", "B2", "C1", "C2")
POS = {
    "n.": "noun", "v.": "verb", "adj.": "adjective", "adv.": "adverb", "pron.": "pronoun",
    "prep.": "preposition", "det.": "determiner", "conj.": "conjunction", "interj.": "interjection",
    "num.": "numeral", "phr.": "phrase", "part.": "particle", "cont.": "contraction",
    "art.": "article", "intj.": "interjection", "idiom": "phrase",
}
EN = re.compile(r"[a-z]+(?:[- '][a-z]+){0,3}\Z")
UK = re.compile(r"[а-щьюяєіїґА-ЩЬЮЯЄІЇҐ]")
UK_TERM = re.compile(r"[а-щьюяєіїґ]+(?:[ '’-][а-щьюяєіїґ]+){0,3}\Z", re.I)
OBSOLETE = re.compile(r"\b(?:archaic|obsolete|dated|historical|misspelling|eye dialect|nonstandard)\b", re.I)
INFLECTION = re.compile(r"\b(?:plural of|participle of|tense of|inflection of|third-person singular of|comparative of|superlative of)\b", re.I)
SPECIALIZED = re.compile(r"\b(?:dialectal|rare|technical|shoemaking|heraldry|zoology|botany|taxonomy|law|medicine|chemistry|military|nautical|geometry|phonetics)\b", re.I)
RESTRICTED = re.compile(r"\b(?:offensive|vulgar|taboo|derogatory|slang|idiomatic)\b", re.I)
UK_TOKENS = re.compile(r"[а-щьюяєіїґ]+(?:'[а-щьюяєіїґ]+)?")
EDITORIAL_IPA = {"use": "/juːz/", "lead": "/liːd/"}
PROFILE_POS = {
    "be-verb": "verb", "do-verb": "verb", "have-verb": "verb", "modal auxiliary": "verb",
    "number": "numeral", "infinitive-to": "particle", "vern": "verb",
}
# Cambridge Dictionary, keyed to the specific meaning shown first on the card.
SENSE_LEVELS = {
    ("last", "adjective", "останній"): "A2",
    ("minutes", "noun", "хвилини"): "A1",
}

def clean(text):
    return " ".join(unescape(re.sub(r"<[^>]+>", "", text)).split())

def unaccent(text):
    return unicodedata.normalize("NFC", text.replace("\u0301", ""))

def key(text):
    return unaccent(text).strip().lower().replace("’", "'")

def articles(pair):
    with ZipFile(INPUT / f"{pair}.zip") as archive:
        def read(suffix):
            return archive.read(next(name for name in archive.namelist() if name.endswith(suffix)))
        idx = read(".idx")
        data = gzip.decompress(read(".dict.dz"))
    cursor = 0
    while cursor < len(idx):
        end = idx.index(0, cursor)
        word = idx[cursor:end].decode()
        start, size = struct.unpack_from(">II", idx, end + 1)
        yield word, data[start:start + size].decode()
        cursor = end + 9

def blocks(article):
    for label, contents in re.findall(r"<div><i>([^<]+)</i>(.*?)</div>", article, re.S):
        if label not in POS:
            continue
        for sense in re.split(r"<br\s*/?>", contents):
            qualifiers = " ".join(clean(value) for value in re.findall(r"<i[^>]*>(.*?)</i>", sense))
            if OBSOLETE.search(qualifiers) or INFLECTION.search(clean(sense)):
                continue
            yield POS[label], sense, bool(SPECIALIZED.search(qualifiers))

def terms(sense, reverse=False):
    for value in re.findall(r"<b>(.*?)</b>", sense):
        yield from re.split(r"[,;]", clean(value))
    if reverse:
        for value in re.findall(r"<span>(.*?)</span>", sense):
            match = re.fullmatch(r"([a-z]+(?:[- '][a-z]+){0,3}) \([^()]+\)", clean(value))
            if match:
                yield match[1]

def add_sense(entry, pos, values, specialized=False):
    values = [value for value in dict.fromkeys(values) if value]
    if not values:
        return
    if not specialized:
        entry.setdefault("_general", set()).update((pos, value) for value in values)
    existing = next((item for item in entry["senses"] if item["pos"] == pos), None)
    if existing is None:
        entry["senses"].append({"pos": pos, "translations": values})
    else:
        existing["translations"] = list(dict.fromkeys(existing["translations"] + values))

def profiles():
    levels = {}
    cefr_j_groups = set()
    for name in ("cefr.csv", "octanove.csv"):
        with (INPUT / name).open(encoding="utf-8-sig", newline="") as f:
            for row in csv.DictReader(f):
                variants = row["headword"].split("/")
                if name == "cefr.csv":
                    cefr_j_groups.add(tuple(dict.fromkeys(key(variant) for variant in variants)))
                for variant in variants:
                    word = key(variant)
                    level = row["CEFR"].strip()
                    if word and level in LEVELS:
                        pos = row["pos"].strip()
                        levels.setdefault((word, PROFILE_POS.get(pos, pos)), level)
    return levels, cefr_j_groups


def cefr_additions(profile):
    translations = {}
    spelling = {}
    lower_levels = {}
    for (word, _), level in profile.items():
        if level not in LEVELS[:4]:
            continue
        lower_levels[word] = min(level, lower_levels.get(word, level))
    path = ROOT / "scripts" / "cefr_additions.tsv"
    for line in path.read_text(encoding="utf-8").splitlines():
        display, raw_senses = line.split("\t", 1)
        word = key(display)
        if word in translations or word not in lower_levels:
            raise ValueError(f"Duplicate or unattested CEFR-J addition: {display}")
        senses = {}
        for item in raw_senses.split("|"):
            pos, raw_terms = item.split(":", 1)
            terms = re.split(r", (?![^()]*\)|хто\b|що\b|який\b)", raw_terms)
            if not all(UK.search(term) for term in terms):
                raise ValueError(f"Expected Ukrainian translations: {display}")
            senses[POS[pos + "."]] = terms
        translations[word] = senses
        spelling[word] = display
    return translations, spelling

def corpus():
    with gzip.open(INPUT / "freq.gz") as src:
        bins = msgpack.unpack(src, raw=False)
    return {word: i / 100 for i, group in zip(range(900, -1, -1), bins[1:]) for word in group}


def match_level(entry, profile):
    word = entry["id"][3:]
    primary = entry["senses"][0]
    pos, term = primary["pos"], primary["translations"][0]
    direct = SENSE_LEVELS.get((word, pos, term))
    # CEFR-J classifies the article as a determiner. The displayed meaning is still the article.
    profile_pos = "determiner" if pos == "article" else pos
    return direct or profile.get((word, profile_pos))


def fit_level_estimator(entries, profile, evidence_by_id):
    """Calibrate frequency against directly matched headwords with the same primary part of speech."""
    groups = defaultdict(list)
    for entry in entries:
        level = match_level(entry, profile)
        if level and entry["frequency"] > 0 and evidence_by_id.get(entry["id"], (0, 0))[1] == 0:
            groups[None, level].append(entry["frequency"])
            groups[entry["senses"][0]["pos"], level].append(entry["frequency"])

    centers = {}
    for pos in {None, *(entry["senses"][0]["pos"] for entry in entries)}:
        previous = float("inf")
        levels = []
        for level in LEVELS:
            samples = groups[pos, level]
            if len(samples) < 20:
                samples = groups[None, level]
            center = min(median(samples), previous - 0.1)
            levels.append(center)
            previous = center
        centers[pos] = levels

    def estimate(entry, evidence):
        adjustment, minimum = evidence
        primary = entry["senses"][0]
        distribution = centers.get(primary["pos"], centers[None])
        score = entry["frequency"] + adjustment
        index = min(range(len(LEVELS)), key=lambda i: abs(score - distribution[i]))
        return LEVELS[max(minimum, index)]

    return estimate


def grade(entry, profile, estimate, evidence=(0, 0)):
    level = match_level(entry, profile) if evidence[1] == 0 else None
    entry.update(level=level or estimate(entry, evidence), estimated=level is None)

def rank_meanings(entries, profile, editorial, wordnet):
    """Use learner levels and aligned usage as ranking signals, keeping editorial order where supplied."""
    by_token = {}
    for entry in entries:
        word = key(entry["word"])
        if " " in word:
            continue
        index = defaultdict(list)
        pairs = {(sense["pos"], term) for sense in entry["senses"] for term in sense["translations"]}
        pairs.update(entry.get("_reverse", ()))
        for pos, term in pairs:
            tokens = tuple(UK_TOKENS.findall(key(term)))
            # Longer parenthetical glosses rarely occur verbatim in corpus examples.
            if tokens and len(tokens) <= 4 and key(term) == " ".join(tokens):
                index[tokens].append((pos, term))
        if index:
            by_token[word] = index
    indexed_phrases = {phrase for index in by_token.values() for phrase in index}
    counts = Counter()
    term_totals = Counter()
    examples = {}
    seen_sentences = set()
    with ZipFile(INPUT / "tatoeba.tsv") as archive:
        src = io.TextIOWrapper(archive.open("ukr.txt"), encoding="utf-8-sig", newline="")
        for en, uk, credit, *_ in csv.reader(src, delimiter="\t", quoting=csv.QUOTE_NONE):
            en_tokens = re.findall(r"[a-z]+(?:'[a-z]+)?", key(en))
            if not 4 <= len(en_tokens) <= 15 or len(uk) > 160:
                continue
            uk_tokens = UK_TOKENS.findall(key(uk))
            phrases = {tuple(uk_tokens[i:i + size]) for i in range(len(uk_tokens))
                       for size in range(1, min(4, len(uk_tokens) - i) + 1)}
            term_totals.update(phrases & indexed_phrases)
            for word in set(en_tokens):
                index = by_token.get(word)
                if not index:
                    continue
                matches = {pair for phrase in index.keys() & phrases for pair in index[phrase]}
                if not matches:
                    continue
                for pos, term in matches:
                    examples.setdefault((word, pos, term), {"en": en, "uk": uk, "credit": credit})
                # Count distinct source sentences that point to a single part of speech.
                if len({pos for pos, _ in matches}) == 1:
                    for pos, term in matches:
                        occurrence = (word, pos, term, en)
                        if occurrence not in seen_sentences:
                            seen_sentences.add(occurrence)
                            counts[word, pos, term] += 1

    reordered = 0
    added = 0
    evidence = Counter()
    primary_usage = {}
    for entry in entries:
        word = key(entry["word"])
        senses = entry["senses"]
        general = entry.pop("_general", set())
        reverse = entry.pop("_reverse", set())
        definitions = entry.pop("_glosses", {})
        restricted = entry.pop("_restricted", set())
        original = [(sense["pos"], tuple(sense["translations"])) for sense in senses]
        known = {(pos, key(term)) for pos, terms in original for term in terms}
        if word not in editorial:
            supplemental = []
            for pos, term in reverse:
                count = counts[word, pos, term]
                total = term_totals[tuple(UK_TOKENS.findall(key(term)))]
                if (pos, key(term)) not in known and count >= 4 and total and count / total >= 0.22:
                    supplemental.append((count / total, count, pos, term))
            for _, _, pos, term in sorted(supplemental, reverse=True)[:3]:
                add_sense(entry, pos, [term], specialized=True)
                general.add((pos, term))
                added += 1
        if word not in editorial:
            wn_counts = {(pos, term): wordnet.sense_support(word, pos, glosses)
                         for (pos, term), glosses in definitions.items()}

            def term_evidence(pos, term):
                return (max(0, counts[word, pos, term] - 1), wn_counts.get((pos, term), 0))

            for sense in senses:
                pos = sense["pos"]
                sense["translations"].sort(key=lambda term: (
                    (pos, term) not in general, -term_evidence(pos, term)[0], -term_evidence(pos, term)[1],
                ))

            def priority(sense):
                pos = sense["pos"]
                level = profile.get((word, pos))
                usage, sense_count = term_evidence(pos, sense["translations"][0])
                return ((pos, sense["translations"][0]) not in general, usage < 5,
                        LEVELS.index(level) if level else len(LEVELS), -usage, -sense_count)

            senses.sort(key=priority)
        reordered += original != [(sense["pos"], tuple(sense["translations"])) for sense in senses]
        primary = senses[0]
        pos, term = primary["pos"], primary["translations"][0]
        if word not in editorial:
            aligned = [max(counts[word, s["pos"], t] for t in s["translations"]) for s in senses]
            counts_by_pos = sum(aligned)
            # When usage evidence indicates several parts of speech, use the share for the displayed one.
            adjustment = log10((aligned[0] + 1) / (counts_by_pos + 1)) if counts_by_pos >= 6 else 0
            lexicon_says_specialized = bool(definitions.get((pos, term))) and (pos, term) not in general
            minimum = 4 if lexicon_says_specialized else 3 if (pos, term) in restricted else 0
            primary_usage[entry["id"]] = (adjustment, minimum)
        if word in editorial:
            basis = "editorial"
        elif counts[word, pos, term] >= 2:
            basis = "alignedCorpus"
        elif wn_counts.get((pos, term)):
            basis = "taggedWordNetSense"
        else:
            basis = "dictionaryOrder"
        evidence[basis] += 1
        if basis == "dictionaryOrder" and (len(senses) > 1 or len(primary["translations"]) > 1):
            entry["primaryUncertain"] = True
        candidates = (examples.get((word, primary["pos"], term)) for term in primary["translations"][:3])
        example = next((candidate for candidate in candidates if candidate), None)
        if example:
            entry["example"] = example
        for sense in senses:
            del sense["translations"][15:]
    return {"reorderedEntries": reordered, "additionalTranslations": added, "primaryEvidence": dict(evidence),
            "needsMeaningReview": sum(e.get("primaryUncertain", False) for e in entries)}, primary_usage

def build():
    profile, cefr_j_groups = profiles()
    freq = corpus()
    with (INPUT / "ipa.txt").open(encoding="utf-8") as f:
        ipa = dict(line.rstrip("\n").split("\t", 1) for line in f if "\t" in line)
    entries = {}
    for original, article in articles("en-uk"):
        word = key(original)
        if not EN.fullmatch(word) or (len(word) == 1 and word not in {"a", "i"}):
            continue
        senses = {"senses": []}
        for pos, sense, specialized in blocks(article):
            values = [unaccent(t.strip()) for t in terms(sense) if UK.search(t)]
            add_sense(senses, pos, values, specialized)
            qualifiers = " ".join(clean(value) for value in re.findall(r"<i[^>]*>(.*?)</i>", sense))
            if RESTRICTED.search(qualifiers):
                senses.setdefault("_restricted", set()).update((pos, value) for value in values)
            for value in values:
                gloss = clean(sense).partition("—")[2]
                if gloss:
                    senses.setdefault("_glosses", defaultdict(list))[pos, value].append(gloss)
        if not senses["senses"]:
            continue
        match = re.search(r'<div style="color:#666666">(/[^<]+/)</div>', article)
        entries[word] = dict(senses, word=word, source="KOReader en–uk",
                             ipa=clean(match[1]) if match else ipa.get(word, "").split(", ")[0])
    forward_count = len(entries)
    for uk, article in articles("uk-en"):
        uk = unaccent(uk)
        if not UK_TERM.fullmatch(uk) or not uk.islower():
            continue
        for pos, sense, specialized in blocks(article):
            if pos not in {"noun", "verb", "adjective", "adverb", "interjection", "phrase"}:
                continue
            for candidate in terms(sense, reverse=True):
                word = key(candidate)
                if word in entries and entries[word]["source"] == "KOReader en–uk":
                    if not specialized:
                        entries[word].setdefault("_reverse", set()).add((pos, uk))
                    continue
                if (not EN.fullmatch(word) or len(word) < 2 or not candidate.strip().islower()
                    or (word not in freq and word not in ipa and (word, pos) not in profile)):
                    continue
                entry = entries.setdefault(word, {"word": word, "senses": [], "source": "KOReader uk–en (інверт.)",
                                                  "ipa": ipa.get(word, "").split(", ")[0]})
                add_sense(entry, pos, [uk], specialized)
    editorial = json.loads((ROOT / "scripts" / "common_words.json").read_text(encoding="utf-8-sig"))
    additions, spelling = cefr_additions(profile)
    editorial.update(additions)
    for word, senses in editorial.items():
        entry = entries.setdefault(word, {"word": word, "ipa": ipa.get(word, "").split(", ")[0]})
        entry["source"] = "English 25K (редакторський переклад)"
        entry["senses"] = [{"pos": pos, "translations": terms} for pos, terms in senses.items()]
        if word in EDITORIAL_IPA:
            entry["ipa"] = EDITORIAL_IPA[word]

    def frequency(word):
        direct = freq.get(word)
        if direct is not None:
            return direct
        parts = word.replace("-", " ").split()
        if len(parts) > 1 and all(part in freq for part in parts):
            return round(max(0, min(freq[part] for part in parts) - 1.25), 2)
        return 0
    attested_words = {word for word, _ in profile}
    for entry in entries.values():
        word = entry["word"]
        score = frequency(word)
        entry.update(id=f"en:{word}", word=spelling.get(word, "I" if word == "i" else word), frequency=score)
    ordered = sorted(entries.values(), key=lambda e: (-e["frequency"], e["word"]))
    # Preserve attested curriculum headwords alongside the most frequent modern vocabulary.
    core = {e["word"] for e in ordered if e["id"][3:] in attested_words}
    chosen = core | {e["word"] for e in [e for e in ordered if e["word"] not in core][:max(0, 25000 - len(core))]}
    selected = [e for e in ordered if e["word"] in chosen]
    missing = [e for e in selected if not e["ipa"]]
    if missing:
        from espeakng_runtime import EspeakRuntime
        with EspeakRuntime() as engine:
            for entry, ipa_value in zip(missing, engine.phonemize_many(
                    [e["word"] for e in missing], voice="en-us"), strict=True):
                value = " ".join(ipa_value.split())
                if value:
                    entry.update(ipa=f"/{value}/", ipaEstimated=True)
    wordnet = WordNetEvidence(INPUT / "wordnet.zip", {key(e["word"]) for e in selected})
    audit, usage = rank_meanings(selected, profile, editorial, wordnet)
    estimate = fit_level_estimator(selected, profile, usage)
    for rank, entry in enumerate(selected, 1):
        entry["rank"] = rank
        grade(entry, profile, estimate, usage.get(entry["id"], (0, 0)))
    assert len({e["id"] for e in selected}) == len(selected)
    assert all(e["senses"] and all(s["translations"] for s in e["senses"]) for e in selected)
    present = {entry["id"][3:] for entry in selected}
    coverage = {"headwordGroups": len(cefr_j_groups), "missingHeadwordGroups": sum(
        not present.intersection(variants) for variants in cefr_j_groups), "editorialAdditions": len(additions)}
    return selected, forward_count, len(entries), audit, coverage, profile, estimate

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--download", action="store_true", help="Download missing upstream inputs")
    parser.add_argument("--refresh", action="store_true", help="Replace all upstream inputs")
    parser.add_argument("--archive-replaced", action="store_true", help="Keep replaced cards for existing study records")
    args = parser.parse_args()
    INPUT.mkdir(parents=True, exist_ok=True)
    for name, url in SOURCES.items():
        path = INPUT / name
        if args.refresh or ((not path.exists() or not path.stat().st_size) and args.download):
            pending = path.with_suffix(".part")
            urlretrieve(url, pending)
            pending.replace(path)
        if not path.exists() or not path.stat().st_size:
            parser.error(f"missing {path}; use --download")
    entries, forward_count, candidates, audit, coverage, profile, estimate = build()
    OUTPUT.mkdir(parents=True, exist_ok=True)
    report = {
        "words": len(entries),
        "forwardHeadwordsAfterFilter": forward_count,
        "uniqueCandidates": candidates,
        "levels": dict(Counter(e["level"] for e in entries)),
        "estimatedLevels": dict(Counter(e["level"] for e in entries if e["estimated"])),
        "matchedPrimaryLevels": dict(Counter(e["level"] for e in entries if not e["estimated"])),
        "cefrJ": coverage,
        "generatedIPA": sum(e.get("ipaEstimated", False) for e in entries),
        "missingIPA": sum(not e["ipa"] for e in entries),
        "examples": sum("example" in e for e in entries),
        "editorialEntries": sum(e["source"].startswith("English 25K") for e in entries),
        **audit,
        "sources": {name: {"url": url, "sha256": sha256((INPUT / name).read_bytes()).hexdigest()}
                    for name, url in SOURCES.items()},
    }
    with ZipFile(INPUT / "wordnet.zip") as archive:
        (OUTPUT / "WORDNET-LICENSE.txt").write_bytes(archive.read("wordnet/LICENSE"))
    words_path = OUTPUT / "words.json"
    archive_path = OUTPUT / "retired-words.json"
    archived = json.loads(archive_path.read_text(encoding="utf-8")) if archive_path.exists() else []
    if args.archive_replaced:
        present = {entry["id"] for entry in entries}
        previous = json.loads(words_path.read_text(encoding="utf-8"))
        archived = list({entry["id"]: entry for entry in [*archived, *previous] if entry["id"] not in present}.values())
    for entry in archived:
        grade(entry, profile, estimate)
        entry["retired"] = True
    archive_path.write_text(json.dumps(archived, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    words_path.write_text(json.dumps(entries, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (OUTPUT / "quality.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({k: v for k, v in report.items() if k != "sources"}, ensure_ascii=False))

if __name__ == "__main__":
    main()


