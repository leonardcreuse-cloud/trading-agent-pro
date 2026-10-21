"""
Test configuration.

All tests run OFFLINE: every HTTP request and every yfinance download is blocked
by default, so a test can never silently depend on (or fabricate) live data.
Synthetic prices used in some tests exist only to check calculation logic; they
never reach a report outside the test's temporary directory.
"""

import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
import requests

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))


class NetworkBlocked(requests.exceptions.ConnectionError):
    pass


@pytest.fixture(autouse=True)
def offline(monkeypatch, tmp_path):
    """Isolate filesystem and block all network access."""
    monkeypatch.setenv('TRADING_AGENT_DATA_DIR', str(tmp_path / 'data'))
    monkeypatch.setenv('TRADING_AGENT_REPORTS_DIR', str(tmp_path / 'reports'))
    for var in ('SEC_USER_AGENT', 'FRED_API_KEY', 'NEWSAPI_KEY', 'BLS_API_KEY', 'BEA_API_KEY', 'EIA_API_KEY'):
        monkeypatch.delenv(var, raising=False)

    def blocked_request(self, method, url, *args, **kwargs):
        raise NetworkBlocked(f'network disabled in tests: {method} {url}')

    monkeypatch.setattr(requests.sessions.Session, 'request', blocked_request)

    import yfinance
    monkeypatch.setattr(yfinance, 'download', lambda *a, **k: pd.DataFrame())
    return tmp_path


def freeze_clock(monkeypatch, instant):
    """
    The project's modules (src.*) and the loaded test modules read `instant` (timezone-aware) as the current time.
    For tests of point-in-time logic on fixed fixture dates, which otherwise fail once the real date moves past
    their windows (rule R8.6: a test that depends on the real clock is a defect). Patches the `datetime` and `date`
    names those modules import (utc_now_iso() reads src.common's); returns the instant.
    """
    import datetime as dt
    import importlib
    import pkgutil

    import dotenv

    import src

    class FrozenDatetime(dt.datetime):
        @classmethod
        def now(cls, tz=None):
            return instant.astimezone(tz) if tz else instant.astimezone().replace(tzinfo=None)

        @classmethod
        def utcnow(cls):
            return instant.astimezone(dt.timezone.utc).replace(tzinfo=None)

        @classmethod
        def today(cls):
            return cls.now()

    class FrozenDate(dt.date):
        @classmethod
        def today(cls):
            return instant.astimezone().date()

    def is_class(obj, base):
        return isinstance(obj, type) and issubclass(obj, base)

    # importing a module for the first time here must not load the real .env (macro_fred, news_processor do)
    monkeypatch.setattr(dotenv, 'load_dotenv', lambda *a, **k: False)
    for info in pkgutil.walk_packages(src.__path__, 'src.'):
        importlib.import_module(info.name)
    for name, module in list(sys.modules.items()):
        if not (name == 'src' or name.startswith(('src.', 'tests.'))):
            continue
        if is_class(getattr(module, 'datetime', None), dt.datetime):
            monkeypatch.setattr(module, 'datetime', FrozenDatetime)
        value = getattr(module, 'date', None)
        if is_class(value, dt.date) and not is_class(value, dt.datetime):
            monkeypatch.setattr(module, 'date', FrozenDate)
    return instant


def make_price_frame(n=500, seed=0, multiindex=True, ticker='TEST'):
    """Synthetic adjusted-close frame shaped like recent yfinance output (logic tests only)."""
    rng = np.random.default_rng(seed)
    dates = pd.bdate_range(end='2026-09-30', periods=n)
    close = 100 * np.exp(np.cumsum(rng.normal(0, 0.02, n)))
    frame = pd.DataFrame({'Close': close, 'Volume': 1_000_000}, index=dates)
    if multiindex:
        frame.columns = pd.MultiIndex.from_product([frame.columns, [ticker]])
    return frame


class FakeResponse:
    def __init__(self, payload, status_code=200):
        self._payload = payload
        self.status_code = status_code

    def json(self):
        return self._payload

    def raise_for_status(self):
        if self.status_code >= 400:
            raise requests.exceptions.HTTPError(f'HTTP {self.status_code}')
