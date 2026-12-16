# Document
#
# Purpose: Parse headings and one-line tasks into an ordered outline.
#
# This module:
# - Record parent paths and task status without interpreting inline markup

from dataclasses import dataclass
import re


@dataclass(frozen=True)
class Node:
    label: str
    parents: tuple[int, ...]
    status: str = ""


@dataclass(frozen=True)
class Document:
    title: str
    nodes: tuple[Node, ...]


TAGS = ("now", "next", "idea")


def parse(text: str) -> Document:
    title = "Mind map"
    nodes: list[Node] = []
    branch: tuple[int, ...] = ()
    parents: tuple[int, ...] = ()
    for raw in text.removeprefix("\ufeff").split("\n"):
        line = raw.strip()
        if heading := re.fullmatch(r"(#{1,3})\s+(.+)", line):
            level, label = heading.groups()
            if level == "#":
                title = label
                branch = parents = ()
                continue
            if level == "##":
                branch = ()
            parents = (*branch, len(nodes))
            nodes.append(Node(label, branch))
            if level == "##":
                branch = parents
        elif task := re.fullmatch(r"-\s+\[([ xX])\]\s+(.+)", line):
            check, label = task.groups()
            status = "done" if check != " " else "open"
            if status == "open":
                parts = label.rsplit(None, 1)
                if (
                    len(parts) == 2
                    and parts[1].startswith("#")
                    and parts[1][1:] in TAGS
                ):
                    label, status = parts[0], parts[1][1:]
            nodes.append(Node(label, parents, status))
    return Document(title, tuple(nodes))
