"""Read sense-count evidence from Princeton WordNet 3.0."""
from collections import defaultdict
import re
from zipfile import ZipFile

DATA_FILES = {"noun": "noun", "verb": "verb", "adjective": "adj", "adverb": "adv"}
SENSE_TYPES = {"1": "noun", "2": "verb", "3": "adjective", "4": "adverb", "5": "adjective"}
STOP = set("a an and as at be by for from has in is it of on or that the to used which with".split())


def gloss_tokens(text):
    return {token for token in re.findall("[a-z]+", text.lower()) if token not in STOP}


class WordNetEvidence:
    def __init__(self, path, vocabulary):
        offsets = {pos: set() for pos in DATA_FILES}
        records = []
        with ZipFile(path) as archive:
            for line in archive.read("wordnet/index.sense").decode().splitlines():
                sense, offset, _, count = line.split()
                lemma, key = sense.split("%", 1)
                word = lemma.replace("_", " ")
                pos = SENSE_TYPES.get(key[0])
                if count != "0" and pos and word in vocabulary:
                    offsets[pos].add(offset)
                    records.append((word, pos, offset, int(count)))
            glosses = {}
            for pos, file in DATA_FILES.items():
                for line in archive.read(f"wordnet/data.{file}").decode().splitlines():
                    offset = line.partition(" ")[0]
                    if offset in offsets[pos]:
                        definition = line.partition("|")[2].partition(";")[0]
                        glosses[pos, offset] = gloss_tokens(definition)
        self.by_word = defaultdict(list)
        for word, pos, offset, count in records:
            self.by_word[word, pos].append((glosses.get((pos, offset), set()), count))

    def sense_support(self, word, pos, definitions):
        """Tie a bilingual gloss to a tagged sense only when the overlap is clear."""
        supported = 0
        for definition in definitions:
            query = gloss_tokens(definition)
            if len(query) < 2:
                continue
            matches = []
            for candidate, count in self.by_word.get((word, pos), ()):
                overlap = len(query & candidate)
                score = 2 * overlap / (len(query) + len(candidate))
                if overlap >= 2 and score >= 0.7:
                    matches.append((score, count))
            matches.sort(reverse=True)
            if matches and (len(matches) == 1 or matches[0][0] - matches[1][0] >= 0.12):
                supported = max(supported, matches[0][1])
        return supported
