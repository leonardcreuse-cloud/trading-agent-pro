"""
scripts/diagnostic_pc.py: read-only diagnostic of the PC. Commands are faked (nothing is executed); journals and
records are SYNTHETIC files in a temporary folder.
"""

import importlib.util
import json
import subprocess
from datetime import datetime, timezone
from pathlib import Path

import pytest

SPEC = importlib.util.spec_from_file_location('diagnostic_pc', Path(__file__).resolve().parent.parent / 'scripts' /
                                              'diagnostic_pc.py')
diagnostic = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(diagnostic)

NOW = datetime(2026, 10, 21, 9, 0, tzinfo=timezone.utc)
SECRET = 'fredkey0123456789'
LOCAL, REMOTE = 'a' * 40, 'b' * 40


class Runner:
    """Answers git commands from a table; any other command fails. Records every call."""

    def __init__(self, answers=None):
        self.calls, self.answers = [], answers or {}

    def __call__(self, cmd, **kw):
        assert kw['env']['GIT_TERMINAL_PROMPT'] == '0'
        self.calls.append(cmd)
        key = ' '.join(cmd[2:]) if cmd[:2] == ['git', '--no-optional-locks'] else ' '.join(cmd)
        code, out = self.answers.get(key, (1, f'unknown command {key}'))
        return subprocess.CompletedProcess(cmd, code, out, '')


GIT = {
    'rev-parse --abbrev-ref HEAD': (0, 'claude/work'),
    'rev-parse HEAD': (0, LOCAL),
    'log -1 --format=%H %cI %s': (0, f'{LOCAL} 2026-10-15T07:05:31+00:00 Phase 0.5'),
    'status --porcelain': (0, ' M reports/paper/transactions.jsonl\n?? notes.txt'),
    'log -8 --format=%h %cI %s': (0, 'aaaaaaa 2026-10-15T07:05:31+00:00 Phase 0.5'),
    'remote get-url origin': (0, f'https://user:{SECRET}@github.com/owner/repo.git'),
    'config --get credential.helper': (0, 'manager'),
    'config --get user.email': (0, 'someone@example.com'),
    'ls-remote --heads origin': (0, f'{REMOTE}\trefs/heads/claude/work\n{"c" * 40}\trefs/heads/main'),
    f'cat-file -e {REMOTE}^{{commit}}': (128, 'fatal: not a valid object'),
}


def test_git_runs_read_only_commands_only():
    runner = Runner()
    for args in (['push', 'origin'], ['fetch'], ['pull'], ['commit', '-m', 'x'], ['config', 'user.email', 'x'],
                 ['remote', 'add', 'x', 'y'], []):
        with pytest.raises(ValueError):
            diagnostic._git(args, runner, '.')
    assert runner.calls == []
    diagnostic._git(['config', '--get', 'user.email'], runner, '.')
    assert runner.calls == [['git', '--no-optional-locks', 'config', '--get', 'user.email']]


def test_git_state_finds_missing_backup_branch_and_code_not_pulled():
    lines = diagnostic.git_state('.', Runner(GIT))
    assert 'changed or untracked files: 2' in lines and '   M reports/paper/transactions.jsonl' in lines
    assert 'credential helper: manager' in lines
    assert 'commit e-mail: a personal address (visible in every commit)' in lines
    assert 'backup branch sauvegarde/journaux-pc: ABSENT on GitHub: no nightly backup has reached GitHub' in lines
    assert lines[-1] == 'working branch claude/work: GitHub has commits not pulled here (git pull needed)'
    git = dict(GIT, **{'ls-remote --heads origin': (0, f'{LOCAL}\trefs/heads/claude/work\n'
                                                       f'{LOCAL}\trefs/heads/sauvegarde/journaux-pc')})
    lines = diagnostic.git_state('.', Runner(git))
    assert 'backup branch sauvegarde/journaux-pc: present on GitHub' in lines
    assert lines[-1] == 'working branch claude/work: same commit on GitHub and here'


def test_settings_show_names_never_values(tmp_path):
    (tmp_path / '.env').write_text(f'FRED_API_KEY={SECRET}\nSEC_USER_AGENT="Jane Doe jane@example.com"\n'
                                   '# NEWSAPI_KEY=commented\nBLS_API_KEY=\n', encoding='utf-8')
    lines = diagnostic.settings(tmp_path, {'EIA_API_KEY': 'eiakey123456'})
    text = '\n'.join(lines)
    assert 'FRED_API_KEY: set in .env' in lines and 'EIA_API_KEY: set in the environment' in lines
    assert 'NEWSAPI_KEY: MISSING' in lines and 'BLS_API_KEY: MISSING' in lines
    assert 'SEC_USER_AGENT has the "Name email" format: yes' in lines
    assert SECRET not in text and 'jane@example.com' not in text and 'eiakey' not in text


def test_masker_hides_values_words_and_url_credentials():
    mask = diagnostic.Masker([SECRET, 'Jane Doe jane@example.com', 'abc'])
    out = mask(f'key {SECRET}; agent jane@example.com; https://x:tok@github.com/r; abc stays')
    assert out == 'key ***; agent ***; https://***@github.com/r; abc stays'


def journal_files(root):
    from src.journal import Journal
    from src.prospective import _append_ledger
    paper = root / 'reports' / 'paper'
    paper.mkdir(parents=True)
    Journal('transactions', base=paper).append([
        {'type': 'order', 'created_at': '2026-10-12T07:59:54+00:00', 'ticker': 'AAA', 'quantity': 37},
        {'type': 'mark', 'session': '2026-10-13', 'equity': 101234.56, 'total_return_pct': 1.2345}])
    base = root / 'reports' / 'prospective'
    (base / 'records').mkdir(parents=True)
    record = {'s0': '2026-10-09', 'generated_at': '2026-10-12T06:45:13+00:00', 'protocol': 'stage3-v1',
              'code_version': '318ef560920699bd-dirty', 'n_scored': 1,
              'tickers': {'AAA': {'combined': 77.77, 'signal': 'POSITIVE'}}}
    (base / 'records' / 'record_2026-10-09.json').write_text(json.dumps(record), encoding='utf-8')
    _append_ledger(base, record, 'records/record_2026-10-09.json')


def test_journals_show_mechanics_without_any_figure(tmp_path):
    journal_files(tmp_path)
    lines = diagnostic.journals(tmp_path, NOW)
    text = '\n'.join(lines)
    assert 'PT1 transactions: 2 entries, chain OK; mark 1, order 1' in lines
    assert 'PT1 last orders created: 2026-10-12T07:59:54+00:00' in lines
    assert ('PT1 last mark: session 2026-10-13; last completed weekday 2026-10-20: 5 weekday(s) behind '
            '(a market holiday counts as one)') in lines
    assert 'PT1 predictions: no journal' in lines
    assert 'stage 3 ledger: 1 entries, chain OK; verified weeks: 2026-10-09' in lines
    assert ('  record_2026-10-09.json: generated 2026-10-12T06:45:13+00:00, code 318ef5609206-dirty, '
            '1/1 tickers scored, verified in the ledger') in lines
    assert lines[-1] == ('weeks whose recording window has closed since the first record: 2; '
                         'without a record here: 2026-10-16')
    for figure in ('101234', '1.2345', '77.77', 'POSITIVE', '37'):
        assert figure not in text


def test_stage3_window_of_a_week_closes_on_monday_1330_utc():
    assert diagnostic.stage3_weeks_closed('2026-10-09', datetime(2026, 10, 19, 13, 29, tzinfo=timezone.utc)) == [
        '2026-10-09']
    assert diagnostic.stage3_weeks_closed('2026-10-09', datetime(2026, 10, 19, 13, 30, tzinfo=timezone.utc)) == [
        '2026-10-09', '2026-10-16']


def test_task_lines_explain_the_last_result():
    lines = diagnostic.task_lines({'State': 'Ready', 'LastTaskResult': 267011, 'TimeLimit': 'PT4H'})
    assert lines == ['State: Ready', 'TimeLimit: PT4H', 'LastTaskResult: 267011 (0x41303, never run)']


def test_main_writes_one_masked_file_and_changes_nothing_else(tmp_path, capsys):
    journal_files(tmp_path)
    (tmp_path / '.env').write_text(f'FRED_API_KEY={SECRET}\n', encoding='utf-8')
    before = {p: p.read_bytes() for p in tmp_path.rglob('*') if p.is_file()}
    runner = Runner(GIT)
    assert diagnostic.main(['--no-tests'], root=tmp_path, now=NOW, runner=runner, environ={}) == 0
    written = [p for p in tmp_path.rglob('*') if p.is_file() and p not in before]
    assert len(written) == 1 and written[0].parent == tmp_path / 'data' / 'logs'
    assert written[0].name.startswith('diagnostic_pc_2026-10-2')
    assert {p: p.read_bytes() for p in before} == before
    text = written[0].read_text(encoding='utf-8')
    for title in ('[1. machine]', '[2. python]', '[3. tools]', '[4. git]', '[5. runs]', '[6. scheduled task and sleep]',
                  '[7. journals: mechanics only]', '[8. settings: names only]'):
        assert title in text
    assert '[9. tests]' not in text and 'ERROR' not in text
    assert SECRET not in text and SECRET not in capsys.readouterr().out
    assert 'origin: https://***@github.com/owner/repo.git' in text
    git_calls = [c[2] for c in runner.calls if c[:2] == ['git', '--no-optional-locks']]
    assert set(git_calls) <= set(diagnostic.READ_ONLY_GIT)
