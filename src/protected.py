"""
Protected files (mission of 2026-10-20, forbidden action 2; rules R10.1 and R15.1): PT1, stage 3 and the heuristic
signal, with their parameters, universes, journals and pre-registrations, do not change until their term.
docs/FICHIERS_PROTEGES.json lists those files with their SHA-256, and tests/test_p90_protected_files.py fails on any
difference: no change to them can go unnoticed.

Manifest categories:
  frozen       code of PT1, stage 3 and the signal (with every module they import, except the shared ones below),
               their configuration, the validated rules, pre-registrations and closed results. A change is a
               deviation of a running test: owner's written decision (R15.1), dated in docs/CHANGELOG.md
  watched      shared modules that PT1 and stage 3 import too (common, database, weekly core). A change needs a
               dated CHANGELOG entry and the stage 3 non-regression check passing
  immutable    stage 3 records already written; new records are added beside them
  append_only  journals and ledger: the lines present when the entry was written stay, unchanged, at the start of
               the file
Hashes are computed with CRLF line endings read as LF, so that they are the same on the owner's Windows PC (git
checks text files out with CRLF) and on Linux. The manifest is changed by hand only, with the reason in its
'changes' list; `python -m src.protected PATH...` prints current hashes and never writes.
"""

import ast
import hashlib
import json
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
MANIFEST = 'docs/FICHIERS_PROTEGES.json'
HASHED = ('frozen', 'watched', 'immutable')
ENTRY_POINTS = ('src/paper.py', 'src/prospective.py')      # PT1 and stage 3


def text_sha256(path):
    return hashlib.sha256(Path(path).read_bytes().replace(b'\r\n', b'\n')).hexdigest()


def _lines(path):
    return [x for x in Path(path).read_text(encoding='utf-8').splitlines() if x.strip()]


def lines_sha256(lines):
    return hashlib.sha256('\n'.join(lines).encode('utf-8')).hexdigest()


def prefix_state(path):
    """{'lines', 'sha256'} of an append-only file as it is now."""
    lines = _lines(path)
    return {'lines': len(lines), 'sha256': lines_sha256(lines)}


def load(root=PROJECT_ROOT):
    return json.loads((Path(root) / MANIFEST).read_text(encoding='utf-8'))


def check(root=PROJECT_ROOT, manifest=None):
    """Problems found (list of str); empty when every protected file is as recorded."""
    root = Path(root)
    manifest = manifest or load(root)
    problems = []
    for category in HASHED:
        for rel, expected in manifest[category].items():
            path = root / rel
            if not path.is_file():
                problems.append(f'{category} {rel}: missing')
            elif text_sha256(path) != expected:
                problems.append(f'{category} {rel}: changed (SHA-256 {text_sha256(path)[:12]}..., '
                                f'recorded {expected[:12]}...)')
    for rel, state in manifest['append_only'].items():
        path = root / rel
        if not path.is_file():
            problems.append(f'append_only {rel}: missing')
            continue
        lines = _lines(path)
        if len(lines) < state['lines'] or lines_sha256(lines[:state['lines']]) != state['sha256']:
            problems.append(f"append_only {rel}: its first {state['lines']} lines were changed or removed")
    return problems


def _module_file(root, parts):
    for path in (root.joinpath(*parts).with_suffix('.py'), root.joinpath(*parts, '__init__.py')):
        if path.is_file():
            return path
    return None


def _imported_files(root, path):
    """Project files imported by `path` (relative imports and src.* imports, at any depth of the code)."""
    package = path.relative_to(root).parent.parts
    found = set()
    for node in ast.walk(ast.parse(path.read_text(encoding='utf-8'))):
        if not isinstance(node, ast.ImportFrom):
            continue
        if node.level:
            base = list(package[:len(package) - node.level + 1])
        elif node.module and node.module.split('.')[0] == 'src':
            base = []
        else:
            continue
        module = base + (node.module.split('.') if node.module else [])
        for parts in [module] + [module + [alias.name] for alias in node.names]:
            hit = _module_file(root, parts)
            if hit:
                found.add(hit)
    return found


def import_closure(root=PROJECT_ROOT, entry_points=ENTRY_POINTS):
    """Relative paths of every project module that the entry points import, directly or not (themselves included)."""
    root = Path(root)
    seen, todo = set(), [root / p for p in entry_points]
    while todo:
        path = todo.pop()
        if path not in seen:
            seen.add(path)
            todo.extend(_imported_files(root, path))
    return sorted(p.relative_to(root).as_posix() for p in seen)


def main(argv=None):
    """Print the current hash of each path given (relative to the project root); never writes."""
    for rel in (sys.argv[1:] if argv is None else argv):
        path = PROJECT_ROOT / rel
        print(json.dumps({rel: prefix_state(path) if rel.endswith('.jsonl') else text_sha256(path)}))


if __name__ == '__main__':
    main()
