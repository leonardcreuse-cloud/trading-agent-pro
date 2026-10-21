#!/usr/bin/env python3
"""
Read-only diagnostic of the PC that runs the project (mission of 2026-10-20, phase 0, steps 0.0 and 0.2):
    venv\\Scripts\\python scripts\\diagnostic_pc.py              (about one minute, the test suite included)
    venv\\Scripts\\python scripts\\diagnostic_pc.py --no-tests

Prints, and writes to data/logs/diagnostic_pc_<YYYY-MM-DD_HHMM>.txt (data/ is not in git):
  1. machine   Windows version and edition, processor, memory, free disk space, size of data/
  2. python    interpreter and installed versions (as pip freeze), for the dependency lock file
  3. tools     git, and openssl (Git for Windows ships one; RFC 3161 timestamps need it)
  4. git       branch, HEAD, changed files, last commits; the branches on GitHub: is the backup branch there, has
               the latest code been pulled? Credential helper
  5. runs      data/logs/last_run.json, the days with a run, the end of the latest backup log
  6. task      the Windows scheduled task (last result, time limit, wake, logon type) and the sleep settings
  7. journals  MECHANICS ONLY of PT1 and stage 3: hash chains, entry counts and dates, record metadata, weeks
               without a record. No equity, return, score or ranking is read out (rule R10.3)
  8. settings  which keys are set (names only, never a value)
  9. tests     summary of the full test suite (offline, temporary folders; skipped with --no-tests)

Read-only: git runs only the read-only commands of READ_ONLY_GIT (no fetch, pull, commit or push), nothing is
downloaded, the database, journals and scheduled task are not touched; the only file written is the output. Values
read from .env are masked wherever they would appear. Read the output before sharing it: it holds machine details
and file paths.
"""

import argparse
import json
import os
import platform
import re
import shutil
import subprocess
import sys
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from importlib import metadata
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

TASK_NAME = 'TradingAgentPro daily'                 # scripts/install_windows_task.ps1
BACKUP_BRANCH = 'sauvegarde/journaux-pc'            # src/backup.py
SETTINGS = ('SEC_USER_AGENT', 'FRED_API_KEY', 'NEWSAPI_KEY', 'BLS_API_KEY', 'BEA_API_KEY', 'EIA_API_KEY')
READ_ONLY_GIT = ('--version', 'rev-parse', 'log', 'status', 'remote', 'config', 'ls-remote', 'cat-file', 'merge-base')
GIT_FOR_WINDOWS_OPENSSL = (r'C:\Program Files\Git\usr\bin\openssl.exe', r'C:\Program Files\Git\mingw64\bin\openssl.exe')
TASK_RESULTS = {0: 'success', 1: 'a step failed (exit 1)', 267009: 'running now', 267011: 'never run'}
TIMEOUT = 120
TESTS_TIMEOUT = 1800
_USERINFO = re.compile(r'(https?://)[^/\s@]+@')
_TASK_QUERY = (
    "[Console]::OutputEncoding = [Text.Encoding]::UTF8; $ErrorActionPreference = 'Stop'; "
    "$t = Get-ScheduledTask -TaskName '" + TASK_NAME + "'; $i = $t | Get-ScheduledTaskInfo; "
    "[pscustomobject]@{ State = [string]$t.State; LastRunTime = [string]$i.LastRunTime; "
    "LastTaskResult = $i.LastTaskResult; NextRunTime = [string]$i.NextRunTime; MissedRuns = $i.NumberOfMissedRuns; "
    "TimeLimit = [string]$t.Settings.ExecutionTimeLimit; WakeToRun = $t.Settings.WakeToRun; "
    "StartWhenAvailable = $t.Settings.StartWhenAvailable; LogonType = [string]$t.Principal.LogonType; "
    "Triggers = (($t.Triggers | ForEach-Object { [string]$_.StartBoundary }) -join ', '); "
    "Program = [string]$t.Actions[0].Execute } | ConvertTo-Json")


# ---------------------------------------------------------------- helpers

def read_env(path):
    """{name: value} of a .env file (values are used to mask the output and to check formats, never printed)."""
    out = {}
    if Path(path).is_file():
        for line in Path(path).read_text(encoding='utf-8', errors='replace').splitlines():
            m = re.match(r'\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$', line)
            if m and not line.lstrip().startswith('#'):
                out[m.group(1)] = m.group(2).strip().strip('"\'')
    return out


class Masker:
    """Masks credentials in URLs and every value (and every word of 6+ characters of a value) given."""

    def __init__(self, values):
        words = set()
        for value in values:
            value = (value or '').strip()
            words.add(value)
            words.update(value.split())
        self.words = sorted((w for w in words if len(w) >= 6), key=len, reverse=True)

    def __call__(self, text):
        text = _USERINFO.sub(r'\1***@', str(text))
        for word in self.words:
            text = text.replace(word, '***')
        return text


def _run(cmd, runner, root, timeout=TIMEOUT, encoding='utf-8'):
    try:
        done = runner(cmd, cwd=root, capture_output=True, text=True, encoding=encoding, errors='replace',
                      timeout=timeout, env=dict(os.environ, GIT_TERMINAL_PROMPT='0'))
        return done.returncode, ((done.stdout or '') + (done.stderr or '')).rstrip().lstrip('\r\n')
    except (OSError, subprocess.TimeoutExpired) as e:
        return 'error', f'{type(e).__name__}: {e}'


def _git(args, runner, root, timeout=TIMEOUT):
    """git with a read-only command only (no optional locks: `status` does not even refresh the index)."""
    read_only = args and args[0] in READ_ONLY_GIT and (args[0] != 'config' or '--get' in args) and (
        args[0] != 'remote' or args[1:2] == ['get-url'])
    if not read_only:
        raise ValueError(f'git {" ".join(args)}: not a read-only command')
    return _run(['git', '--no-optional-locks', *args], runner, root, timeout)


def _gb(n):
    return f'{n / 1e9:.2f} GB'


def _tree_size(path):
    total = 0
    for folder, _, files in os.walk(path):
        for name in files:
            try:
                total += os.path.getsize(os.path.join(folder, name))
            except OSError:
                pass
    return total


def _norm(name):
    return re.sub(r'[-_.]+', '-', name).lower()


def _requirement_name(line):
    m = re.match(r'\s*([A-Za-z0-9][A-Za-z0-9._-]*)', line.split('#', 1)[0])
    return m.group(1) if m else None


# ---------------------------------------------------------------- 1. machine

def _cpu_name():
    if os.name == 'nt':
        import winreg
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r'HARDWARE\DESCRIPTION\System\CentralProcessor\0') as key:
            return winreg.QueryValueEx(key, 'ProcessorNameString')[0].strip()
    cpuinfo = Path('/proc/cpuinfo')
    if cpuinfo.is_file():
        for line in cpuinfo.read_text(errors='replace').splitlines():
            if line.startswith('model name'):
                return line.split(':', 1)[1].strip()
    return platform.processor() or 'unknown'


def _memory():
    """(total, available) bytes, or (None, None)."""
    if os.name == 'nt':
        import ctypes

        class MemoryStatus(ctypes.Structure):
            _fields_ = [('dwLength', ctypes.c_ulong), ('dwMemoryLoad', ctypes.c_ulong),
                        ('ullTotalPhys', ctypes.c_ulonglong), ('ullAvailPhys', ctypes.c_ulonglong),
                        ('ullTotalPageFile', ctypes.c_ulonglong), ('ullAvailPageFile', ctypes.c_ulonglong),
                        ('ullTotalVirtual', ctypes.c_ulonglong), ('ullAvailVirtual', ctypes.c_ulonglong),
                        ('ullAvailExtendedVirtual', ctypes.c_ulonglong)]

        status = MemoryStatus()
        status.dwLength = ctypes.sizeof(MemoryStatus)
        if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
            return status.ullTotalPhys, status.ullAvailPhys
        return None, None
    meminfo = Path('/proc/meminfo')
    if meminfo.is_file():
        values = dict(line.split(':', 1) for line in meminfo.read_text().splitlines() if ':' in line)
        kb = lambda key: int(values[key].split()[0]) * 1024 if key in values else None  # noqa: E731
        return kb('MemTotal'), kb('MemAvailable')
    return None, None


def _drives(root):
    if os.name == 'nt':
        import ctypes
        import string
        fixed = [f'{c}:\\' for c in string.ascii_uppercase if ctypes.windll.kernel32.GetDriveTypeW(f'{c}:\\') == 3]
        return fixed or [Path(root).anchor]
    return [Path(root).anchor or '/']


def machine(root):
    lines = [f'system: {platform.platform()} ({platform.machine()})']
    if os.name == 'nt':
        lines.append(f'windows: {platform.release()} {platform.win32_edition() or "(edition unknown)"}, '
                     f'version {platform.version()}')
    lines.append(f'processor: {_cpu_name()}, {os.cpu_count()} logical processors')
    total, available = _memory()
    lines.append(f'memory: {_gb(total)} total, {_gb(available)} available now' if total else 'memory: unknown')
    for drive in _drives(root):
        usage = shutil.disk_usage(drive)
        lines.append(f'disk {drive}: {_gb(usage.free)} free of {_gb(usage.total)}')
    data = Path(root) / 'data'
    if data.is_dir():
        dbs = ', '.join(f'{p.name} {_gb(p.stat().st_size)}' for p in sorted(data.glob('*.db')))
        lines.append(f'data/: {_gb(_tree_size(data))}' + (f' (database: {dbs})' if dbs else ' (no database file)'))
    else:
        lines.append('data/: missing')
    return lines


# ---------------------------------------------------------------- 2. python, 3. tools

def python_env(root):
    lines = [f'python: {sys.version.split()[0]} at {sys.executable}',
             'virtual environment: ' + ('yes' if sys.prefix != sys.base_prefix else 'NO (system interpreter)')]
    installed = {_norm(d.metadata['Name']): d.version for d in metadata.distributions() if d.metadata['Name']}
    for name in ('requirements.txt', 'requirements-dev.txt'):
        path = Path(root) / name
        if path.is_file():
            names = [n for n in map(_requirement_name, path.read_text(encoding='utf-8').splitlines()) if n]
            lines.append(f'{name}: ' + ', '.join(f'{n} {installed.get(_norm(n), "NOT INSTALLED")}' for n in names))
    lines.append(f'installed distributions ({len(installed)}):')
    lines += [f'  {n}=={v}' for n, v in sorted(installed.items())]
    return lines


def tools(root, runner):
    code, out = _git(['--version'], runner, root)
    lines = [f'git: {out}' if code == 0 else f'git: NOT FOUND ({out})']
    candidates = [shutil.which('openssl')] + (list(GIT_FOR_WINDOWS_OPENSSL) if os.name == 'nt' else [])
    found = [c for c in dict.fromkeys(candidates) if c and Path(c).is_file()]
    for exe in found:
        lines.append(f'openssl {exe}: {_run([exe, "version"], runner, root)[1]}')
    return lines + ([] if found else ['openssl: not found'])


# ---------------------------------------------------------------- 4. git

def git_state(root, runner):
    code, branch = _git(['rev-parse', '--abbrev-ref', 'HEAD'], runner, root)
    if code != 0:
        return [f'not a git repository, or git missing: {branch}']
    lines = [f'branch: {branch}', f"HEAD: {_git(['log', '-1', '--format=%H %cI %s'], runner, root)[1]}"]
    changed = [x for x in _git(['status', '--porcelain'], runner, root)[1].splitlines() if x.strip()]
    lines.append(f'changed or untracked files: {len(changed)}')
    lines += [f'  {x}' for x in changed[:40]] + (['  ...'] if len(changed) > 40 else [])
    lines.append('last commits:')
    lines += [f'  {x}' for x in _git(['log', '-8', '--format=%h %cI %s'], runner, root)[1].splitlines()]
    lines.append(f"origin: {_git(['remote', 'get-url', 'origin'], runner, root)[1]}")
    code, helper = _git(['config', '--get', 'credential.helper'], runner, root)
    lines.append(f'credential helper: {helper if code == 0 and helper else "none configured"}')
    code, email = _git(['config', '--get', 'user.email'], runner, root)
    lines.append('commit e-mail: ' + ('not set' if code != 0 or not email else 'GitHub noreply address'
                                      if email.endswith('users.noreply.github.com')
                                      else 'a personal address (visible in every commit)'))
    code, remote = _git(['ls-remote', '--heads', 'origin'], runner, root)
    if code != 0:
        return lines + [f'GitHub branches: UNREACHABLE ({remote[:300]})']
    heads = {}
    for line in remote.splitlines():
        parts = line.split()
        if len(parts) == 2 and parts[1].startswith('refs/heads/'):
            heads[parts[1][len('refs/heads/'):]] = parts[0]
    lines.append('GitHub branches: ' + ', '.join(f'{b} {s[:9]}' for b, s in sorted(heads.items())))
    lines.append(f'backup branch {BACKUP_BRANCH}: ' + (
        'present on GitHub' if BACKUP_BRANCH in heads else 'ABSENT on GitHub: no nightly backup has reached GitHub'))
    local, remote_head = _git(['rev-parse', 'HEAD'], runner, root)[1], heads.get(branch)
    if remote_head is None:
        state = 'not on GitHub'
    elif remote_head == local:
        state = 'same commit on GitHub and here'
    elif _git(['cat-file', '-e', f'{remote_head}^{{commit}}'], runner, root)[0] != 0:
        state = 'GitHub has commits not pulled here (git pull needed)'
    elif _git(['merge-base', '--is-ancestor', remote_head, 'HEAD'], runner, root)[0] == 0:
        state = 'this PC has commits not on GitHub yet'
    else:
        state = 'this PC and GitHub have diverged'
    return lines + [f'working branch {branch}: {state}']


# ---------------------------------------------------------------- 5. runs, 6. task

def runs(root):
    logs = Path(root) / 'data' / 'logs'
    if not logs.is_dir():
        return ['data/logs: missing (no run yet)']
    lines = []
    last = logs / 'last_run.json'
    if last.is_file():
        run = json.loads(last.read_text(encoding='utf-8'))
        lines.append(f"last run: started {run.get('started_at')}, " + ('OK' if run.get('ok') else 'a step FAILED'))
        lines += [f"  {s.get('step', '?'):10} exit {s.get('exit_code')}  {s.get('seconds')} s"
                  for s in run.get('steps', [])]
    else:
        lines.append('last_run.json: missing')
    days = sorted({p.name[:10] for p in logs.glob('????-??-??_*.log')})
    lines.append(f'days with a run log ({len(days)}), latest: ' + ', '.join(days[-14:]))
    backups = sorted(logs.glob('????-??-??_backup.log'))
    if not backups:
        return lines + ['no backup log: the backup step has never run here']
    tail = backups[-1].read_text(encoding='utf-8', errors='replace').splitlines()[-40:]
    return lines + [f'end of {backups[-1].name}:'] + [f'  {x}' for x in tail]


def task_lines(info):
    """Lines for the scheduled task, from the JSON of _TASK_QUERY."""
    result = info.get('LastTaskResult')
    lines = [f'{key}: {value}' for key, value in info.items() if key != 'LastTaskResult']
    if isinstance(result, int):
        lines.append(f'LastTaskResult: {result} (0x{result & 0xFFFFFFFF:X}, {TASK_RESULTS.get(result, "see the code")})')
    return lines


def task(root, runner):
    if os.name != 'nt':
        return ['not Windows: skipped']
    code, out = _run(['powershell', '-NoProfile', '-NonInteractive', '-Command', _TASK_QUERY], runner, root)
    try:
        info = json.loads(out) if code == 0 else None
    except ValueError:
        info = None
    if info:
        lines = [f"scheduled task '{TASK_NAME}':"] + [f'  {x}' for x in task_lines(info)]
    else:
        lines = [f"scheduled task '{TASK_NAME}': NOT FOUND or unreadable ({out[:300]})"]
    for title, cmd in (('sleep states (powercfg /a)', ['powercfg', '/a']),
                       ('sleep settings (powercfg /query SCHEME_CURRENT SUB_SLEEP)',
                        ['powercfg', '/query', 'SCHEME_CURRENT', 'SUB_SLEEP'])):
        lines.append(f'{title}:')
        lines += [f'  {x}' for x in _run(cmd, runner, root, encoding='oem')[1].splitlines()[:80] if x.strip()]
    return lines


# ---------------------------------------------------------------- 7. journals (mechanics only)

def stage3_weeks_closed(first_s0, now):
    """Fridays from the week of first_s0 whose recording window (until Monday 13:30 UTC) has closed at `now`."""
    from src.prospective import week_bounds
    day = date.fromisoformat(first_s0)
    friday, out = day + timedelta(days=4 - day.weekday()), []
    while datetime.fromisoformat(week_bounds(friday.isoformat())[1]) <= now:
        out.append(friday.isoformat())
        friday += timedelta(days=7)
    return out


def journals(root, now):
    from src.freshness import last_completed_weekday, weekdays_missing
    from src.journal import Journal
    from src.prospective import iso_week, verify_ledger
    lines, paper = [], Path(root) / 'reports' / 'paper'
    for name in ('transactions', 'predictions'):
        if not (paper / f'{name}.jsonl').is_file():
            lines.append(f'PT1 {name}: no journal')
            continue
        journal = Journal(name, base=paper)
        state, entries = journal.verify(), journal.entries()
        types = Counter(str(e.get('type')) for e in entries)
        lines.append(f"PT1 {name}: {state['n']} entries, chain " + ('OK' if state['ok'] else f"BROKEN ({state['problem']})")
                     + '; ' + ', '.join(f'{t} {n}' for t, n in sorted(types.items())))
        if name == 'transactions':
            orders = sorted(str(e['created_at']) for e in entries if e.get('type') == 'order' and e.get('created_at'))
            marks = sorted(str(e['session']) for e in entries if e.get('type') == 'mark' and e.get('session'))
            if orders:
                lines.append(f'PT1 last orders created: {orders[-1]}')
            if marks:
                expected = last_completed_weekday(now)
                behind = weekdays_missing(date.fromisoformat(marks[-1][:10]), expected)
                lines.append(f'PT1 last mark: session {marks[-1]}; last completed weekday {expected}: '
                             f'{behind} weekday(s) behind' + (' (a market holiday counts as one)' if behind else ''))
    base = Path(root) / 'reports' / 'prospective'
    ledger = verify_ledger(base)
    verified = sorted(ledger['verified'])
    lines.append(f"stage 3 ledger: {ledger['n_entries']} entries, chain {'OK' if ledger['chain_ok'] else 'BROKEN'}; "
                 f"verified weeks: {', '.join(verified) or 'none'}")
    lines += [f'  problem: {p}' for p in ledger['problems']]
    weeks_with_file = set()
    for path in sorted((base / 'records').glob('record_*.json')):
        try:
            record = json.loads(path.read_text(encoding='utf-8'))
        except ValueError:
            lines.append(f'  {path.name}: UNREADABLE')
            continue
        weeks_with_file.add(iso_week(record['s0']))
        version = str(record.get('code_version'))
        lines.append(f"  {path.name}: generated {record.get('generated_at')}, code {version[:12]}"
                     + ('-dirty' if version.endswith('-dirty') else '')
                     + f", {record.get('n_scored')}/{len(record.get('tickers') or {})} tickers scored, "
                     + ('verified in the ledger' if record.get('s0') in ledger['verified'] else 'NOT in the ledger'))
    if verified:
        closed = stage3_weeks_closed(verified[0], now)
        missing = [f for f in closed if iso_week(f) not in weeks_with_file]
        lines.append(f'weeks whose recording window has closed since the first record: {len(closed)}; '
                     f'without a record here: {", ".join(missing) or "none"}')
    return lines


# ---------------------------------------------------------------- 8. settings, 9. tests

def settings(root, environ):
    values = read_env(Path(root) / '.env')
    lines = ['.env: ' + ('present' if (Path(root) / '.env').is_file() else 'MISSING')]
    for name in SETTINGS:
        lines.append(f'{name}: ' + ('set in .env' if values.get(name) else 'set in the environment'
                                    if (environ.get(name) or '').strip() else 'MISSING'))
    agent = values.get('SEC_USER_AGENT') or environ.get('SEC_USER_AGENT') or ''
    if agent:
        lines.append('SEC_USER_AGENT has the "Name email" format: ' + (
            'yes' if re.search(r'\S\s+\S+@\S+\.\S+', agent) else 'NO (www.sec.gov answers 403 without it)'))
    return lines


def tests(root, runner):
    code, out = _run([sys.executable, '-m', 'pytest', '-q', '-rs', '-p', 'no:cacheprovider'], runner, root,
                     timeout=TESTS_TIMEOUT)
    return [f'exit code {code}'] + [f'  {x}' for x in out.splitlines()[-25:]]


def main(argv=None, root=PROJECT_ROOT, now=None, runner=subprocess.run, environ=None):
    parser = argparse.ArgumentParser(description='Read-only diagnostic of the PC that runs the project.')
    parser.add_argument('--no-tests', action='store_true', help='skip the test suite (about one minute)')
    args = parser.parse_args(argv)
    root, now = Path(root), now or datetime.now(timezone.utc)
    environ = os.environ if environ is None else environ
    mask = Masker(list(read_env(root / '.env').values()) + [environ.get(n, '') for n in SETTINGS])
    sections = [('1. machine', lambda: machine(root)),
                ('2. python', lambda: python_env(root)),
                ('3. tools', lambda: tools(root, runner)),
                ('4. git', lambda: git_state(root, runner)),
                ('5. runs', lambda: runs(root)),
                ('6. scheduled task and sleep', lambda: task(root, runner)),
                ('7. journals: mechanics only', lambda: journals(root, now)),
                ('8. settings: names only', lambda: settings(root, environ))]
    if not args.no_tests:
        sections.append(('9. tests', lambda: tests(root, runner)))
    out = [f'DIAGNOSTIC trading-agent-pro {now.isoformat(timespec="seconds")} (read-only)', f'project folder: {root}']
    for title, build in sections:
        out += ['', f'[{title}]']
        try:
            out += build()
        except Exception as e:  # noqa: BLE001 - one failing section must not hide the others
            out.append(f'ERROR: {type(e).__name__}: {e}')
    text = mask('\n'.join(out)) + '\n'
    target = root / 'data' / 'logs' / f'diagnostic_pc_{now.astimezone().strftime("%Y-%m-%d_%H%M")}.txt'
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(text, encoding='utf-8')
    try:
        sys.stdout.reconfigure(errors='replace')
    except AttributeError:
        pass
    print(text)
    print(f'Written to {target}. Read it, then paste it into the conversation.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
