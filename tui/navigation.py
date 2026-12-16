# Navigation
#
# Purpose: Track selection, folds, status filters and search across reloads.
#
# This module:
# - Keep visible rows and their selectable ancestors in document order

from document import Document, TAGS

FILTERS = ("all", "open", *TAGS, "done", "untagged")


class Navigation:
    def __init__(self, document: Document, status: str = "all"):
        self.doc = document
        self.status = status
        self.query = ""
        self.folded: set[int] = set()
        self.rows: list[int] = []
        self.index = 0
        self.refresh()

    @property
    def selected(self) -> int | None:
        return self.rows[self.index] if self.rows else None

    def refresh(self, target: int | None = None) -> None:
        nodes = self.doc.nodes
        included: set[int] = set()
        for i, node in enumerate(nodes):
            if self.status == "all" or (
                node.status
                and (
                    (self.status == "open" and node.status != "done")
                    or (self.status == "untagged" and node.status == "open")
                    or self.status == node.status
                )
            ):
                included.add(i)
                included.update(node.parents)
        self.included = sorted(included)
        self.rows = [
            i for i in self.included if self.folded.isdisjoint(nodes[i].parents)
        ]
        self.index = self.rows.index(target) if target in self.rows else 0

    def reload(self, document: Document) -> None:
        # Qualify repeated labels by their path and occurrence, not line number.
        def keys(doc: Document) -> list[tuple[tuple[str, ...], bool, int]]:
            counts: dict[tuple[tuple[str, ...], bool], int] = {}
            result: list[tuple[tuple[str, ...], bool, int]] = []
            for node in doc.nodes:
                path = tuple(doc.nodes[p].label for p in node.parents) + (node.label,)
                key = path, bool(node.status)
                counts[key] = counts.get(key, 0) + 1
                result.append((*key, counts[key]))
            return result

        old = keys(self.doc)
        new = {key: i for i, key in enumerate(keys(document))}
        current = self.selected
        self.folded = {new[old[i]] for i in self.folded if old[i] in new}
        self.doc = document
        self.refresh(new.get(old[current]) if current is not None else None)

    def search(self, step: int) -> bool:
        if not self.query:
            return False
        start = self.included.index(self.selected) if self.selected is not None else 0
        size = len(self.included)
        for offset in range(1, size + 1):
            i = self.included[(start + offset * step) % size]
            node = self.doc.nodes[i]
            tag = " #" + node.status if node.status in TAGS else ""
            if self.query.casefold() in (node.label + tag).casefold():
                self.folded.difference_update(node.parents)
                self.refresh(i)
                return True
        return False

    def move(self, key: str, page: int) -> None:
        i = self.selected
        if key == "f":
            self.status = FILTERS[(FILTERS.index(self.status) + 1) % len(FILTERS)]
            self.refresh(i)
            return
        if i is None:
            return
        node = self.doc.nodes[i]
        moves = {
            "k": -1,
            "j": 1,
            "pgup": -page,
            "pgdn": page,
            "g": -len(self.rows),
            "G": len(self.rows),
        }
        if key in moves:
            self.index = max(0, min(self.index + moves[key], len(self.rows) - 1))
        elif key == "h" and (node.status or i in self.folded):
            if node.parents:
                self.index = self.rows.index(node.parents[-1])
        elif not node.status and key in ("h", "l", " ", "enter"):
            if key == "l" and i not in self.folded:
                if (
                    self.index + 1 < len(self.rows)
                    and i in self.doc.nodes[self.rows[self.index + 1]].parents
                ):
                    self.index += 1
                return
            self.folded.symmetric_difference_update([i])
            self.refresh(i)
