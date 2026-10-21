"""
Protected files (src/protected.py, docs/FICHIERS_PROTEGES.json): PT1, stage 3 and the signal stay as they were.
The first two tests read the real project files (read-only); the others use synthetic files in a temporary folder.
"""

import json


def test_protected_files_unchanged():
    from src.protected import check
    assert check() == []


def test_manifest_covers_every_module_imported_by_pt1_and_stage3():
    from src.protected import import_closure, load
    manifest = load()
    covered = set(manifest['frozen']) | set(manifest['watched'])
    modules = import_closure()
    assert {'src/paper.py', 'src/prospective.py', 'src/scoring_signal_fixed.py', 'src/journal.py'} <= set(modules)
    assert [m for m in modules if m not in covered] == []


def write(path, text, newline='\n'):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(text.replace('\n', newline).encode('utf-8'))


def manifest_for(root):
    from src.protected import prefix_state, text_sha256
    return {'frozen': {'src/a.py': text_sha256(root / 'src/a.py')}, 'watched': {}, 'immutable': {},
            'append_only': {'reports/j.jsonl': prefix_state(root / 'reports/j.jsonl')}}


def test_check_detects_changes_and_ignores_line_endings(tmp_path):
    from src.protected import check
    write(tmp_path / 'src/a.py', 'x = 1\n')
    write(tmp_path / 'reports/j.jsonl', '{"seq": 1}\n{"seq": 2}\n')
    manifest = manifest_for(tmp_path)
    assert check(tmp_path, manifest) == []

    write(tmp_path / 'src/a.py', 'x = 1\n', newline='\r\n')              # Windows checkout: same content
    write(tmp_path / 'reports/j.jsonl', '{"seq": 1}\n{"seq": 2}\n{"seq": 3}\n', newline='\r\n')    # appended
    assert check(tmp_path, manifest) == []

    write(tmp_path / 'src/a.py', 'x = 2\n')
    write(tmp_path / 'reports/j.jsonl', '{"seq": 1}\n{"seq": 9}\n{"seq": 3}\n')                    # rewritten
    problems = check(tmp_path, manifest)
    assert len(problems) == 2
    assert problems[0].startswith('frozen src/a.py: changed')
    assert problems[1] == 'append_only reports/j.jsonl: its first 2 lines were changed or removed'

    write(tmp_path / 'reports/j.jsonl', '{"seq": 1}\n')                                             # truncated
    (tmp_path / 'src/a.py').unlink()
    assert check(tmp_path, manifest) == ['frozen src/a.py: missing',
                                         'append_only reports/j.jsonl: its first 2 lines were changed or removed']


def test_import_closure_follows_relative_and_src_imports(tmp_path):
    from src.protected import import_closure
    write(tmp_path / 'src/__init__.py', '')
    write(tmp_path / 'src/entry.py', 'from .helper import f\n\ndef g():\n    from .weekly.core import h\n')
    write(tmp_path / 'src/helper.py', 'import json\nfrom src.deep import d\n')
    write(tmp_path / 'src/deep.py', 'from . import leaf\n')
    write(tmp_path / 'src/leaf.py', '')
    write(tmp_path / 'src/weekly/__init__.py', '')
    write(tmp_path / 'src/weekly/core.py', 'from ..leaf import x\n')
    write(tmp_path / 'src/unused.py', '')
    assert import_closure(tmp_path, ['src/entry.py']) == [
        'src/__init__.py', 'src/deep.py', 'src/entry.py', 'src/helper.py', 'src/leaf.py', 'src/weekly/core.py']


def test_main_prints_hashes_and_writes_nothing(tmp_path, monkeypatch, capsys):
    import src.protected as protected
    write(tmp_path / 'src/a.py', 'x = 1\n')
    write(tmp_path / 'reports/j.jsonl', '{"seq": 1}\n')
    monkeypatch.setattr(protected, 'PROJECT_ROOT', tmp_path)
    before = sorted(p.name for p in tmp_path.rglob('*'))
    protected.main(['src/a.py', 'reports/j.jsonl'])
    lines = [json.loads(x) for x in capsys.readouterr().out.splitlines()]
    assert lines[0] == {'src/a.py': protected.text_sha256(tmp_path / 'src/a.py')}
    assert lines[1]['reports/j.jsonl']['lines'] == 1
    assert sorted(p.name for p in tmp_path.rglob('*')) == before
