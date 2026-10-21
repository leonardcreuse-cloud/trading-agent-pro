# Changelog

## Phase 0 of the mission of 2026-10-20, first steps (2026-10-21)

Governing documents: the mission prompt of 2026-10-20 and its phase 0 plan, accepted by the owner on 2026-10-21.
The founding rules v3 are not validated yet: `docs/REGLES_FONDATRICES.md` is still version 1. These steps depend on
none of the owner's pending answers. Nothing below changes the signal, PT1, stage 3, their parameters, universes,
journals or pre-registrations, and nothing changes in the nightly run on the PC: only tests, a dev requirement, a
read-only script and a check.

- **0.0 PC diagnostic** (`scripts/diagnostic_pc.py`; `docs/LOCAL_RUN.md`, "Checks you can run at any time").
  - Read-only. git runs only commands from a read-only list (no fetch, pull, commit or push). Nothing is
    downloaded, and the database, journals and scheduled task are not touched. The only file written is
    `data/logs/diagnostic_pc_<date>_<time>.txt`.
  - It reports the machine, the package versions (for the dependency lock), git and openssl, and the git state
    with the GitHub branches (backup branch present? latest code pulled?). It also reports the last runs, the
    backup log, the scheduled task, the sleep settings, the keys (names only, `.env` values masked) and the test
    suite.
  - PT1 and stage 3: mechanics only (chains, counts, dates, weeks without a record), never a figure (rule R10.3).
  - On the cloud copy of the repository (2026-10-21), it reports what GitHub holds:
    - no backup branch;
    - last PT1 mark on 2026-10-13;
    - no stage 3 record for the week of 2026-10-16.
- **Clock-dependent tests** (audit of 2026-10-17, C18; rule R8.6).
  - `test_p80_freshness::test_statuses` failed after 2026-10-15 22:00 UTC. Its observations kept the real insertion
    time; the test now freezes the database clock.
  - Two more were found by running the suite with the project's clock shifted (dev-only experiment, not
    committed: +90 to +3,650 days):
    - `test_technical_handles_multiindex_yfinance_frames` would have failed from about 2026-12-21: 180-day window
      on synthetic closes ending 2026-09-30;
    - `test_fundamentals_and_insider_are_point_in_time` would have failed from about the end of 2027: SEC fixture
      dated 2026, 400-day history.
  - Both are fixed in the tests only, with `freeze_clock` (`tests/conftest.py`). The modules they test
    (`price_technical`, `walk_forward`) are protected and unchanged.
  - With these fixes, the full suite passes with the clock shifted by up to 10 years.
- **`exchange_calendars==4.13.2`** (released 2026-03-10) in `requirements-dev.txt` (audit C29).
  - It brings `pyluach`, `toolz` and `korean_lunar_calendar`.
  - The XNYS calendar test of the stage 4 timing rule is no longer skipped.
- **Protected files** (`src/protected.py`, `docs/FICHIERS_PROTEGES.json`, `tests/test_p90_protected_files.py`).
  - The suite fails if any of these change:
    - 43 frozen files: the 16 modules of PT1, stage 3 and the signal, `scheduler_config.json`, rules v1,
      pre-registrations, the stage 4 proposals, closed results;
    - 3 watched shared modules: `common`, `database`, `weekly/core`;
    - the stage 3 record of 2026-10-09;
    - the first lines of the two PT1 journals and of the stage 3 ledger.
  - A second test fails if PT1 or stage 3 ever import a module that the manifest does not cover.
  - Hashes read CRLF as LF, so that they are the same on the Windows PC.
  - Cross-checked against the published hashes: rules v1 `53997a1c…`, and the three result files listed in
    `docs/research/ETIQUETTES_R10.md`.
- Test suite (cloud, Python 3.13.16, pandas 3.0.6, exchange_calendars installed): **646 passed, 0 failed,
  0 skipped**. At the start of the day: 627 passed, 1 failed, 1 skipped. The new tests: 13, plus the 4 compile
  checks of the new files.
- On the PC, after `git pull`: `venv\Scripts\python scripts\diagnostic_pc.py`.
  - Do not install `requirements-dev.txt` there yet. exchange_calendars needs numpy ≥ 1.26.4 and
    tzdata ≥ 2025.2, so pip could upgrade packages that PT1 also uses.
  - It will be installed with the dependency lock file, built from the PC's own versions. Until then, the
    calendar test stays skipped on the PC.

## Phase 0 of the consigne of 2026-10-14 (version 3), from 2026-10-15

Governing documents:
- `docs/REGLES_FONDATRICES.md`: version 1, validated by the owner as is, including every value marked "(proposée)".
  SHA-256 `53997a1c15ab268be3ac5c75bbe82452757bdc84eb28a93cf78131e350d21d42`, commit eadef14.
- `docs/CONSIGNE_AGENT_2026-10-14.md`: version 3.

Every change below is dated here before it becomes active. On the PC, a change becomes active at the first nightly
run after the owner pulls the code. Nothing below changes the signal, PT1, stage 3, their parameters, universes or
journals.

- **0.2 Reproduction of the audit figures.**
  - `scripts/reproduce_audit_figures.py` recomputes from stored raw files only; output in
    `docs/research/reproduction_audit_2026-10-15.json`.
  - Closes agree in 100.0% of sessions excluding HON (98.2% including HON). Yahoo's "raw" HON prices are
    split-adjusted and Cboe's are as traded; the audit's 100% excluded HON without saying so.
  - Opens agree in 39.0% of sessions excluding HON (38.4% including HON).
  - The stage 1 accruals IC at 252 sessions (+0.054) is **not reproducible from stored files**. Its panel and raw
    inputs were produced in an earlier environment on 2026-10-07, and the current database starts on 2026-10-11.
- **0.3a Nightly journal backup** (`src/backup.py`, `python main.py backup`, last step of `scripts/daily_run.py`).
  - Commits only the changed journal files under `reports/paper` and `reports/prospective`.
  - Pushes them to the branch `sauvegarde/journaux-pc` (fast-forward only), then to the working branch when GitHub
    has nothing newer.
  - Never `--force`, never a pull or a rebase: the backup never changes the code that runs on the PC.
  - Checked with real git on a local test repository: a staged file outside the journals stays out; GitHub having
    newer commits gives PARTIAL; after the owner's `git pull`, the backup fast-forwards again.
- **0.3b Cboe open / high / low and gaps with yfinance in the reports.**
  - `collect_cboe_history` also stores Cboe open, high and low. A ticker stored without them is fetched again
    from the collection start once, so that its history is filled.
  - Weekly report, market section: the second-source table shows closes as before (same conclusion), plus opens,
    lows and highs.
  - `paper_report.price_crosscheck` compares every price PT1 used with the first stored Cboe version of the same
    session: fill opens, stop-exit opens and lows, mark closes, and the lows checked against the stops. Gaps
    above 0.5% are flagged.
  - The cross-check is shown in the weekly report (track record) and in `python main.py paper report`. It is
    read-only: the prices PT1 uses are unchanged.
  - Live check on 2026-10-15 (cloud): 12 of 12 prices compared. Closes and lows are equal; the three fill opens
    differ by −0.05%, −0.03% and +0.17%; none is above 0.5%.
- **0.3c Freshness alerts** (`src/freshness.py`, `python main.py freshness`).
  - Watched sources: SEC EDGAR, yfinance, Cboe and FRED.
  - A source is STALE when it has had no successful download for 48 h, or (yfinance, Cboe) when more than one
    completed weekday is missing from the stored SPY closes. NEVER means no successful download stored.
  - The nightly run checks after every download step. A stale source makes the run end with result 1 (Task
    Scheduler "Last Run Result", `last_run.json`).
  - Shown in the dashboard and in the weekly report (data quality, part 20). The weekly report uses the state as
    known at its cutoff.
- **0.3d Stage 3 power and PT1 noise band next to their figures** (`src/uncertainty.py`).
  - Stage 3 design power, from the pre-registered design only and as an optimistic upper bound:
    - P1, 20 sessions: 6% at an IC of 0.03; 80% only from an IC of 0.137;
    - P2, 5 sessions: 19% at an IC of 0.03; 80% only from an IC of 0.068.
  - PT1 noise band: the 95% band of the excess over the equal-weight universe from chance alone,
    ±1.96 × 1.605% × √weeks, which is ±22.7% after 52 weeks. The weekly SD is estimated by
    `scripts/estimate_pt1_noise.py` (random 8-stock portfolios, stored closes 2021–2026, no signal and no PT1
    result).
  - Shown in the weekly report (stage 3 table and PT1 table), the dashboard and `python main.py paper report`.
- **0.4 Bias labels (rule R10).** No figure was changed. The registry, with the SHA-256 of every unchanged file, is
  `docs/research/ETIQUETTES_R10.md`.
  - The result JSON files (`research_stage1/2.json`, `walk_forward.json`, `heuristic_evaluation.json`) are kept
    byte-identical.
  - Label at the top of `STAGE1_RESULTS.md`, `STAGE2_RESULTS.md` and `HEURISTIC_EVALUATION.md`; dated entry at the
    end of `PAPER_STRATEGY_PT1.md`.
  - Labels shown next to the PT1 and stage 3 figures in the reports; the stage 3 pre-registration is not modified.
  - Future outputs of `experiment.py` and `heuristic_evaluation.py` carry a `label_r10` field (`src/labels.py`).
    `walk_forward.py` is unchanged because stage 3 imports it.
- **0.5 Cancelled: the "Stage 3b"** (the same signal on about 400 to 500 stocks), proposed in
  `docs/AUDIT_FIABILITE_2026-10-14.md` and in version 2 of the consigne. It is not launched; the framework of
  `docs/REGLES_FONDATRICES.md` replaces it (registry R3, universe R1, gates R5).
- **0.1 Test suite.** Cloud run: 629 passed, 0 failed, 0 skipped. On the PC, 1 or 3 tests are expected to be
  skipped:
  - `test_xnys_holidays_special_closures_and_early_closes` (exchange_calendars not installed);
  - the 2 tests of `test_p73_reference_indicators.py` when stockstats is not installed (`requirements-dev.txt`).
- **Untouched by phase 0** (checked with `git diff` since eadef14): `src/paper.py`, `src/prospective.py`,
  `src/scoring_signal_fixed.py`, `src/walk_forward.py`, `src/risk.py`, `src/journal.py`, `src/market_data.py`, the
  journals (`reports/paper`, `reports/prospective`), `docs/research/STAGE3_PREREGISTRATION.md` and the
  configuration.

## Reliability audit and weekend catch-up of the stage 3 record (2026-10-14)

- `docs/AUDIT_FIABILITE_2026-10-14.md` (in French, for the owner) covers:
  - the sources that feed the signal, PT1 and the report, with their measured reliability: yfinance vs Cboe
    agreement of 100% on closes, 99.4% on lows and 39% on opens (opens differ by 9.5 bps on average, no bias);
    0 revisions of raw values;
  - the power of stage 3 (about 6% / 19% at an IC of 0.03);
  - the noise of PT1 (about 23% of excess return needed after 52 weeks);
  - operational risks and an action plan.
- `scripts/daily_run.py` now runs `prospective` on Mondays too. When the PC is off all weekend, Windows starts the
  missed run at the next power-on (StartWhenAvailable), and that run is dated Monday; it can now still record the
  week before Monday's open. The recorder refuses, writing nothing, once the open may have passed (unchanged).
  Test updated.
- Signal, stage 3 rules and PT1 rules are unchanged.

## Stage 4 proposal v4: sample-size and precision rule, power, corrected standard error (2026-10-14)

- New: `docs/research/stage4_proposal/STAGE4_PREREGISTRATION_PROPOSAL_v4.md`, with `CHANGES_v3_to_v4.md`. This is
  the owner's option B; v1–v3 are unchanged.
- The 10,000-event minimum is replaced by V1 (at least 32 quarters with 100 or more events) and V2 (planned 95% CI
  half-width ≤ 0.03), both computed from event counts only.
- Power of the actual test, analytic and simulated: about 0.50 at a correlation of 0.03; the 80%-power detectable
  effect is 0.043. INSUFFICIENT DATA has roughly even odds.
- The simulation showed that the v1–v3 Newey–West (Bartlett, lag 1) test gives about 8% false positives under the
  planning dependence. v4 uses a truncated lag-1 HAC, floored, × M/(M − 2), with t(⌊M/2⌋ − 1): about 5%. This
  needs the owner's approval.
- `power_v4.py` / `power_v4.json`: event counts and synthetic data only.
- NOT RUN: no price was downloaded. Signal, stage 3 and PT1 are unchanged.

## Stage 4 proposal v3: timestamp assumptions and their statistical consequences (2026-10-14)

- New: `docs/research/stage4_proposal/STAGE4_PREREGISTRATION_PROPOSAL_v3.md`, with `CHANGES_v2_to_v3.md`. v1 and v2
  are unchanged.
- The announcement day comes from the 8-K cover-page `reportDate`.
- Only events whose session alignment is determined by SEC records are in the primary test. After-close and
  intraday filings are excluded.
- v2's claim that misalignment only attenuates is withdrawn: the bias can have either sign. It is bounded by a
  stricter audit gate (G1b: π ≤ 5% at 95%) under a stated assumption.
- `timing_rule.py` is the reference implementation of the rule; `tests/test_p78_stage4_timing_rule.py` tests it
  on hypothetical timestamps.
- `feasibility_v3.py` / `.json`: 300 events timed (filings only). The primary set is about 57% of events, about
  9,100, below the unchanged 10,000 minimum. Owner decision pending.
- NOT RUN: no price was downloaded. Signal, stage 3 and PT1 are unchanged.

## Stage 4 proposal v2: timestamps and trading sessions (2026-10-14)

- New: `docs/research/stage4_proposal/STAGE4_PREREGISTRATION_PROPOSAL_v2.md`. It answers the owner's
  clarification request:
  - release time vs SEC acceptance;
  - five timing classes on the exact NYSE (XNYS) schedule;
  - the reaction start and end prices of each class;
  - entry at the open of s*+2;
  - intraday releases excluded from the primary analysis;
  - a release-time audit that also checks session alignment (G1a kept; G1b, G1b-POST and G1c added);
  - the full statistical test.
- v1 is unchanged, renamed `..._v1.md` (same SHA-256 as commit 72bd52b). The differences are in
  `CHANGES_v1_to_v2.md`.
- NOT RUN: no price was downloaded, nothing was computed. Signal, stage 3 and PT1 are unchanged.

## HTTP 429 handling for external sources (2026-10-13)

- Problem, first scheduled run on the PC: the Cboe CDN answered HTTP 429 (rate limit) for part of the 40
  tickers of the second price source.
- `src/external_sources.py`: an HTTP 429 is now retried after a pause. The pause is the server's `Retry-After`
  (capped at 120 s) when given, otherwise 15, 30 and 60 s.
- Calls to `cdn.cboe.com` are spaced 1.5 s apart.
- A 429 that persists is still reported as DATA UNAVAILABLE.
- Test: `test_rate_limit_is_waited_out_then_reported`.

## PT1 sector lookup fix (2026-10-12)

- `src/paper.py` `_sector`: now reads the SIC code from `get_filings(...)['raw']['sic']`. Before this fix, every
  ticker came back `unknown` and was pooled into one 40% group: week 1 had 5 of 8 orders rejected.
- An unreadable SIC code is now its own group, `unknown <ticker>`.
- The journals are unchanged. Deviation note: `docs/research/PAPER_STRATEGY_PT1.md`.
- Test: `tests/test_p77_paper_sector.py`.

## Gap round G0–G6 — second pass over every requirement (2026-10-12)

Details: `docs/MISSION_STATUS.md` (gap round) and `docs/REQUIREMENTS_TRACEABILITY.md`.
- New commands:
  - `sources`: source registry and live probe;
  - `dashboard`: section 12, real outputs only;
  - `verify-report`: facts fetched again at their sources (v16: 84 / 84 MATCH);
  - `weekly --verify`: replay of an archived report (v16: IDENTICAL);
  - `paper report`: trades, outcomes by horizon.
- New data: Cboe delayed daily history as a second price source (audit cross-check; HON's unlisted 1-for-2
  split detected); company guidance quoted from 8-K earnings releases; regional Fed manufacturing surveys,
  Fed balance sheet, federal deficit.
- New checks: identifiers (ticker to CIK), second source, implied splits; technicals compared with an
  independent library; retracements.
- Fixes:
  - level differences labelled '%' for percent-change macro series;
  - a non-reproducible live yfinance call in the catalysts section;
  - `DATA_POLICY.md` statements contradicting the code.
- Tests: 598 passed.

## M-P6 — Master mission, phase P6: final validation (2026-10-12)

Details: `docs/MISSION_STATUS.md` (P6).
- Live checks of every production command, the audit, the stage 3 ledger and the PT1 journals; scan of the
  production code for fabricated values.
- Fixed:
  - audit split check (order, restated counts, one-filing outliers, spin-off factors);
  - peers whose share count disagrees with the price data are left out of peer medians (HON);
  - insider USD sums state unpriced lines;
  - demo blocks on invented inputs removed.
- Stage 1 / 2 errata appended (missing values taken as 0 in two research features); results unchanged.
- Tests: 562 passed.

## M-P5 — Master mission, phase P5: 22-part weekly report and automation (2026-10-12)

Details and live results: `docs/MISSION_STATUS.md`.
- New weekly sections: `regime` (pre-declared rules regime-v1), `data_quality` (fetch log, audit known at T_c,
  DATA UNAVAILABLE per section), `track_record` (prediction journal, PT1 performance and portfolio risk, heuristic
  evaluation, all as known at T_c) and `synthesis` (pillars per asset, the 13 questions, bull / base / bear
  conditions on the report's own DCF figures, executive summary, key uncertainties).
- The report is organised in the mission's 22 parts with a structure table; status COMPLETE / INCOMPLETE
  (a critical section failed: manifest, exit code 3).
- The scheduled weekly report runs on Sunday (same cutoff; the news window is complete).
- Tests: 557 passed.

## M-P4 — Master mission, phase P4: risk engine, journals, paper trading (2026-10-12)

- `src/risk.py` (sizing to 1% risk / 2% hard, exposure, sector, concentration, liquidity limits, risk metrics;
  no global risk score), `src/journal.py` (hash-chained predictions and transactions journals),
  `src/paper.py` (strategy PT1, pre-registered in `docs/research/PAPER_STRATEGY_PT1.md`; paper only).
- PT1 started 2026-10-12 08:00 UTC with 8 market-on-open orders from the stage 3 record of 2026-10-09.
- Tests 537 → 546.

## M-P3 — Master mission, phase P3: quantitative metrics (2026-10-12)

- `src/research/metrics.py` (AUC, precision / recall / F1, Brier, calibration) wired into future research model
  tests; `python main.py evaluate-heuristic` adds classification and net-of-cost portfolio metrics of the heuristic
  on the walk-forward sample (descriptive): top quintile Sharpe 0.97 vs equal-weight 1.32 (5 sessions), AUC 0.51.
- `predicted_probability: NOT CALIBRATED` reported next to prediction confidence. Tests 530 → 537.

## M-P2 — Master mission, phase P2: technical analysis and sentiment (2026-10-12)

Details and live results: `docs/MISSION_STATUS.md`.
- `src/technicals.py` (reference indicators and objective price action) and a weekly `technicals` section;
  OHLC stored; audit checks for bars, calendar, volumes, adjustments and splits (yfinance vs SEC).
- The unvalidated news lexicon is removed from the combined signal (descriptive only); news clusters get event
  classes, materiality and novelty; options get skew, term slope and an IV percentile (unavailable until a year
  of snapshots).
- Tests 514 → 530.

## M-P1 — Master mission, phase P1: fundamentals, valuation, macro, commodities (2026-10-12)

Details and live results: `docs/MISSION_STATUS.md`.
- Extended fundamentals (`src/fundamentals_ext.py`), valuation ratios with history and peers
  (`src/valuation.py`), two-stage FCF scenarios with a reverse DCF (`src/intrinsic.py`); new weekly sections
  `valuation` and `commodities`.
- Macro: real yields, breakevens, ECB rate, IG spread, EUR/USD, core PCE, industrial production, capacity
  utilisation; PMI unavailable with reason. Calendar: 5 more FRED release calendars; earnings-date cross-check.
- Geopolitics: seven-point event analysis of Federal Register documents (pre-declared keyword themes).
- The frozen stage 3 signal definitions are unchanged and pinned by a test. Tests 495 → 514.

## M-P0 — Master mission, phase P0: integrity and calculation safety (2026-10-12)

Details, live results and remaining points: `docs/MISSION_STATUS.md`.
- Pre-registered results are written once: a rerun needs `--recalc LABEL` (separate file, marked exploratory).
- 19 never-called modules (several with fabricated defaults) and 10 ad-hoc scripts quarantined in `legacy/`.
- Production data folders refused under pytest; option put/call ratios no longer read missing sides as 0.
- Insertion skips redundant versions (same rule as `dedupe`): live, 0 redundant versions after re-ingestion
  (39,381 were re-created at each SEC ingestion before).
- Every stored download records its parsed count; the audit flags sudden drops (possible format changes).
- Dashboard: NOT IMPLEMENTED / NOT CALIBRATED labels; daily report: Form 4 window counts labelled correctly.
- Frozen heuristic indicators documented (not changed during stage 3).
- Tests 490 → 495.

## P5.0 — Stage 3: prospective weekly record (step 5 of the handoff, paper only)

- Pre-registration first (`docs/research/STAGE3_PREREGISTRATION.md`, its own commit before any code that
  records): ex-news combined heuristic score over the frozen 40-ticker validation universe; P1 (20 sessions)
  and P2 (5 sessions), mean weekly cross-sectional IC > 0, Bonferroni over 2; tested once, on the first 52
  valid weekly records; interim figures without t or p.
- `src/prospective.py`: `record` (scores at the close of s0 via `WalkForward.score_at`, now shared with the
  walk-forward; only between Saturday 05:00 UTC and the next Monday 13:30 UTC; one immutable file per week
  and a hash-chained ledger) and `evaluate` (integrity, timing, weekly spacing, >= 10 tickers; returns from
  the close of the next session; the pre-registered test frozen in `confirmatory_<H>d.json`).
- `python main.py prospective [record|evaluate]`; `scripts/daily_run.py` runs it on Saturdays and Sundays.
- Weekly report Q11: the static "prospective record" item is replaced by the progress at the cutoff (records
  generated and the latest evaluation computed before it; ledger problems reported, never used).
- Tests 473 → 490.

## P4.2 — Audit corrections (step 4 of the handoff)

- SEC acceptance times: against the EDGAR filing index pages, the feed's `acceptanceDateTime` labels follow
  one convention per company (true UTC for MP and RKLB; true UTC + the New York offset for AAPL, CRWD and
  NET, the same from 2015 to 2026). Each feed is calibrated on three index pages (immutable, downloaded
  once) and converted to the true acceptance instant; otherwise the conservative New York reading is kept.
  The audit re-checks two sampled filings per ticker (live: PASS for 40 tickers). Weekly sessions and
  windows now use the true times (they were 4-10 h late for some companies).
- Redundant versions: `Database.redundant_versions()` (same value re-stored later, dominated in
  availability and retrieval), counted by the audit; `python main.py dedupe` removes them after a full
  backup (live: 72,028 rows, mostly conservative SEC times superseded by calibrated ones).
- Form 4: each document read leaves a `form4:document` marker, so derivative-only filings no longer make
  the insider coverage partial; ingestion reaches back 90 + 21 days.
- Calendars: `collect` stores the FRED release calendars daily (with FOMC and BLS already daily).
- Fundamentals: margins, operating and free cash flow, dilution (Q2, official facts) and a derived
  valuation (P/S, P/E, P/FCF; market_fact + ESTIMATE). Live report: 86 strongly supported conclusions
  (71 before).
- Tests 460 → 473.

## P4.0 phase 2 — New data wired into the weekly report

- Catalysts (Q9): FOMC meetings from the Federal Reserve Board calendar (page version in force at the
  cutoff); BLS releases with times from the monthly calendars retrieved before the cutoff; next earnings
  date from the newest yfinance snapshot retrieved before the cutoff (aggregator, ESTIMATE). `collect`
  now stores a daily earnings-calendar snapshot.
- New section `positioning` (Q1, Q8): CFTC net positions by trader group, Cboe put/call weekly means,
  FINRA short interest per company, option implied volatility from snapshots retrieved before the
  cutoff; "large" = beyond 1 sd of past changes (heuristic, interpretation).
- New section `geopolitics` (Q4): Federal Register documents of OFAC, BIS, USTR and presidential
  documents published in the window (official facts; "no document" only with a covering search
  retrieved after the cutoff), GPR index and GDELT conflict counts (aggregators).
- New section `agencies` (Q3, Q5): BLS, BEA and EIA series read directly; a period is new only when the
  series was collected before T_p, and a BLS / EIA first retrieval never dates a release.
- Market (Q1): the SPY vs FRED SP500 cross-check works again (SP500 is not in ALFRED: requested without
  real-time parameters, dated the business day after the session).
- Removed the "host blocked by the proxy" items (FOMC calendar, GPR, GDELT, Federal Register, release
  times, implied volatility, short interest); the target-range statement cites the FOMC calendar.
- Live report for the week ending 2026-10-09 (v2): 71 strongly supported (61 in v1), 143 uncertain, 45
  data unavailable; 15 items of v1 resolved. The new unavailable items come from this session's fresh
  database (everything retrieved after the cutoff) and resolve with a daily `collect`.
- Tests 436 → 455.

## P4.0 — Live collection (`python main.py collect`, 2026-10-11)

- First live run of the 12 collectors into the project database: all OK, 7,553 values (CFTC, FINRA, Cboe,
  FOMC, BLS schedules and API, BEA, EIA, Federal Register, GPR, GDELT, options). A third run stored 0 rows;
  storage audit PASS.
- Fixes from the real responses: binary raw payloads (GDELT zip, GPR xls) were decoded as UTF-8 and stored
  corrupted, now kept byte for byte (`Database.read_raw_bytes`, audit reads bytes); the BLS per-release
  schedule pages omit the current month's releases (CPI 2026-10-14, PPI 10-15), so the monthly calendars of
  this month and the next are collected too (same rows, stored once); a value equal to the stored version
  keeps its publication date (GPR served two Last-Modified values for one file, Federal Register documents
  dated in the future were clamped to each retrieval: both re-stored every value at each run); a dropped
  connection or timeout is retried once (never a proxy refusal).
- Tests 430 → 435.

## P4.1 — Keyed agency APIs: BLS v2, BEA, EIA (`python main.py collect`)

- `src/agency_apis.py`, run by `collect_all`: 15 BLS series (CPI-U headline / core SA and NSA, shelter,
  energy, food, services less energy; PPI final demand; unemployment and participation rates; payrolls;
  hourly earnings, nominal and real; JOLTS openings), BEA NIPA tables 1.1.1 / 2.8.4 / 2.6 (real GDP and
  real PCE growth, PCE and core PCE price indexes, personal income, PCE, saving rate), 12 EIA series
  (WTI, Brent and Henry Hub spot prices; weekly crude, SPR, gasoline and distillate stocks, crude
  production, refinery utilisation, retail gasoline and diesel prices, natural gas storage).
  DATA UNAVAILABLE without its key, and no call is made.
- Publication dates: BLS and EIA = retrieval time (no date in either API; the BLS schedule pages list
  future releases only); BEA = the table's `LastRevised` date, end of day New York, and a value
  unchanged since the stored version keeps its earlier date (no duplicate version at each release).
- Echoed keys (BEA UserID in every response, BLS key in its error messages) are redacted from raw
  payloads, logged endpoints and reasons; `userid` / `registrationkey` added to the redacted parameters.
- Live check 2026-10-11: the three keys work. A trial collection into a scratch database stored 293 BLS,
  112 BEA and 1,317 EIA values; a second run stored none; storage audit PASS. BLS October 2025 CPI and
  unemployment rate are `-` ("lapse in appropriations") and are not stored.
- `main.py status` lists the three keys; tests 416 → 430.

## P2.2 — Stage 2 holdout replication (242 new stocks, pre-registered): 0 of 4 confirmed

- `python main.py research --stage 2` on every eligible S&P 500 stock not in stage 1 (242 with data,
  90,691 stock-dates, 2017-09 → 2026-10), after `--prefetch-insider` downloaded the Form 4 history
  since 2016-06-01 (one parse failure in the whole download).
- Confirmatory family (Holm, alpha 0.05): C1 accruals 252d IC +0.026 (t 1.28, Holm p 0.81), C2 accruals
  120d +0.020 (p 0.90), C3 insider net buying 120d -0.010 (p 1.0), C4 252d -0.009 (p 1.0): **none confirmed**.
- Exploratory: 225 tests, 0 significant after BH or Bonferroni. Results and limitations (including the SEC
  acceptance-label change of 2026-10-10) in `docs/research/STAGE2_RESULTS.md`.

## P3.0 / P3.1 — Weekly analyst report (`python main.py weekly`)

- `src/weekly/`: core contract (cutoff / week time model from observed sessions, evidence records
  that reject look-ahead, conclusion levels decided by the DATA_POLICY rules, mandatory reasons for
  DATA UNAVAILABLE, immutable versioned archive in `reports/weekly/<s_0>/`), shared point-in-time
  context, 8 sections answering the 14 questions: market (Q1), sec_events (Q2, Q7), macro (Q3, Q4
  indices, Q5), news (Q4, Q1), sector (Q6), risks (Q8), catalysts (Q9), quant (Q10, Q11); Q12–Q14 are
  built from the sections' records.
- Built by a 5-group workflow; every group was reviewed by two independent adversarial reviewers
  (policy / look-ahead and correctness) and fixed; macro and catalysts / quant were re-fixed and
  independently verified after a session-limit interruption.
- Integration fixes: fact ingestion reuses the stored submissions feed; no re-stored duplicate facts
  (1,076 duplicate rows removed after backup); run archives in `reports/history/`; thresholds v2.
- Data contamination found by a verifier and removed: 43 synthetic fetch rows written by test helpers
  run outside pytest isolation (backup in `data/backups/`); the audit now detects such rows.
- Environment limits (this sandbox): Yahoo options / earnings calendar, FINRA, federalreserve.gov,
  GDELT and the GPR index are blocked → reported as DATA UNAVAILABLE with the reason.

## P1.6 — Fixes from the weekly-report scouting critic

- **News component had a hidden neutral 50**: articles without any lexicon word scored exactly 50
  (56–86 % of real articles), pulling every average to ~50. Now such articles carry no sentiment;
  the score averages scored articles only; none scored → DATA UNAVAILABLE. Fixed 7-day window
  (`from`), coverage = returned / totalResults with a partial-coverage flag, status PROVISIONAL
  (naive lexicon, never validated).
- **Joint Form 4 filers** (a fund and its affiliates on one filing) counted as several insiders in
  the live tracker; now one insider per filing (primary reporting owner), as in the research code.
- **Validation statement** now says that the walk-forward tested the signal WITHOUT news, that the
  live signal's news component has never been validated, and cites the research stages from their
  results files. `walk_forward.latest_summary(now=)` evaluates at a given instant (a run computed
  after it is not visible).
- **DATA_POLICY**: 4 components, walk-forward universe, S&P list rank 3, weekly cadence (14 days),
  and the evidence levels STRONGLY SUPPORTED / UNCERTAIN / DATA UNAVAILABLE used by the weekly report.
- Tests: `tests/test_p16_news_insider_fixes.py` (6). Total 215.

## P2.1 — Expanded predictive-edge study, stage 1 (148 stocks, 2017-09 → 2026-09)

**Framework** (`src/research/`, `python main.py research --stage 1`): S&P 500 universe excl.
Financials / Real Estate (third-party list, provenance logged), seeded sample of 150, membership
from date added, one listing per company; point-in-time panel (prices, SEC XBRL replayed by
acceptance time, market cap with split unit conversion); 31 features in 6 groups with expected
sign and literature basis fixed in `factors.py` before any result; Newey-West IC tests,
Benjamini-Hochberg and Bonferroni corrections per family; non-overlapping quintile portfolios net
of 10 bp (turnover, Sharpe, Sortino, max drawdown, SPY and equal-weight benchmarks); strict
walk-forward logistic / L2 logistic / random forest (yearly folds, purged, ≥ 3 years history,
fixed hyperparameters); gradient boosting gated on a significant simpler model.

**Result** (full tables: `docs/research/STAGE1_RESULTS.md`): 58,348 stock-dates, 457 weekly dates,
205 tests. **0 significant after BH or Bonferroni.** Only 3 of 155 feature tests have uncorrected
p < 0.05, fewer than the ~7.8 expected by chance alone. Largest: accruals at 252d (IC +0.054 in the
expected direction, t = 2.87, p = 0.004, q = 0.63). Group composites: |t| ≤ 1.73; market structure
(low beta / low vol / small size) and value ran opposite to the literature (not significant).
Models out-of-sample 2021-2026: IC −0.044 … +0.019, |t| ≤ 1.26, AUC 0.47–0.51; L/S net Sharpe
−0.19 … 0.47 with 24–40 % drawdowns. Gradient boosting not run (not justified). Excluded: PSKY
(Yahoo returns 7 sessions in 10 years), Q (237 sessions, recent listing).

**Limits**: survivorship (current members only), current GICS sectors, 252-session portfolios have
9 periods, insider / macro / events / analyst revisions not in stage 1.

## P1.5 — Debt / equity XBRL mapping fixed

**Diagnosis** (40 tickers, 720 quarterly point-in-time checks 2022-05 → 2026-09): debt-to-equity
was missing in 33 % of walk-forward samples because the parser knew 3 debt concepts and one
equity concept, and only looked at the latest equity date. Real filers use others:
`LongTermNotesAndLoans` + `NotesPayableCurrent` (ORCL), `DebtLongtermAndShorttermCombinedAmount`
(GE, AMD), `LongTermDebtAndCapitalLeaseObligations` (HD, NUE, MU), `ConvertibleLongTermNotesPayable`
(DDOG), equity only including noncontrolling interests (CAT), debt tagged only in the 10-K (CAT, CVX).

**Fix** (`src/sec_xbrl.py`): 6 documented debt definitions in priority order, each stating how its
current portion is found and whether short-term borrowings are added (first of ShortTermBorrowings
/ CommercialPaper, never both; never on top of DebtCurrent, which includes them). Checked against
reported totals (ORCL 2024-05-31: 76.26 + 10.61 = 86.87 B combined; GE 2023-09-30: 19.49 + 1.33 =
20.82 B). Finance-lease-inclusive definition flagged (`debt_includes_finance_leases`). Equity falls
back to equity incl. NCI (flagged). D/E uses the latest date where both debt and equity are
reported (≤ 400 days before the latest equity date); outputs `balance_sheet_date`,
`latest_equity_date`, `debt_definition`, `equity_tag`.

**Result**: missing 33 % → 10.7 % (77 / 720). Every remaining gap is genuine and stays
DATA UNAVAILABLE (no estimate): negative equity, ratio not meaningful (BA 2022-25, ORCL 2022-23,
HD 2022); no debt concept because the company had no debt (ISRG; META before its first bond in
2022-08; PANW after its convertibles were retired); debt only in company-specific extension tags
absent from SEC company facts (DE; XOM except 2 dates). XOM revenue is also unavailable (only 4
standard revenue facts, no annual value).

**Tests**: `tests/test_p15_debt_mapping.py` (8). Total 177.

**Pipeline audit** (`python main.py audit`, `src/pipeline_audit.py`, `reports/pipeline_audit.json`):
PASS / WARN / FAIL checks on storage (publication after retrieval, raw SHA-256 sample, secrets),
prices (non-positive, gaps, |move| > 40 %, staleness), SEC (no look-ahead around the latest
10-K/10-Q acceptance, TTM vs 4 reported quarters, D/E reasons), Form 4 (unparsed documents,
P/S without price) and walk-forward timing. Exit code 1 on any FAIL.
Run on the 40 tickers: **0 FAIL**, 396 PASS, 8 WARN, all explained — MP +50.6 % on
2025-07-10 is a real move; 29 of 3,601 stored P/S transactions have their price only in a
footnote (value left unknown, so USD totals of LMT / CAT are understated); DE / ISRG D/E and XOM
revenue are the genuine gaps above. Limitation: the TTM cross-check against four 3-month facts
was possible for 1 ticker only (Q4 is usually reported only within the annual figure).
Tests: `tests/test_p15_pipeline_audit.py` (4). Total 183.

## P1.4 — Signals relabelled: quantitative signals, not trade recommendations

- Labels BUY / HOLD / SELL → POSITIVE / NEUTRAL / NEGATIVE (direction of a heuristic score)
  in every active module (technical, fundamentals, insider, news, combined, backtest check,
  walk-forward classes). Combined output keys: `quantitative_signal`, `signal_strength`,
  `signal_summary` (formerly `signal`, `combined_score`, `recommendation`), plus `disclaimer`.
- New per-ticker blocks: `validation` (walk-forward evidence: cross-sectional IC of the combined
  score, two-sided p, Bonferroni over horizons, IC > 0, not stale), `data_reliability`
  (coverage, freshness, source rank per input), and `model_prediction`,
  `prediction_confidence`, `risk_score` = NOT IMPLEMENTED with their reason. No score is
  turned into a probability.
- Report: banner stating whether predictive power was demonstrated (currently NOT
  DEMONSTRATED: p = 0.43 at 5d and 20d, 40 tickers), "Quantitative assessment (not a trade
  recommendation)" table per ticker; dashboard and console summary use the same terms.
- Tests: `tests/test_p14_relabel.py` (7, incl. no trade words in HTML / dashboard). Total 168.

## P1.3 — Continuous features and walk-forward-fitted model

- `src/features.py`: 12 point-in-time features (momentum 1/3/6/12-1 months, 3-month
  volatility, distance to 1-year high, revenue growth, log revenue, debt/equity, insider
  buyers, open-market and discretionary sale values). Missing stays `None`.
- `src/model.py`: ridge regression of cross-sectional return ranks on feature ranks; missing
  feature = median rank (contributes nothing); penalty fixed a priori. Refitted for each
  half-year fold on samples whose outcome was known before the fold (purged); scored
  out-of-sample with the cross-sectional IC and the top-minus-bottom quintile spread.
- Walk-forward output adds per-feature IC and the model; the daily report shows the model's
  out-of-sample IC. Tests: `tests/test_p13_model.py` (10, incl. no leakage of test-fold
  outcomes, recovery of a planted signal, no signal found in noise). Total 160.

**Results, 40 tickers, 8,800 weekly samples (2022-05 → 2026-09; model tested 2023-07 → 2026-09)**
- No feature has a significant cross-sectional IC (largest: 3-month volatility 0.059 at 20d,
  t = 1.44).
- Fitted model out-of-sample IC: −0.0002 (5d), −0.0045 (20d); positive in 3–4 of 7 folds.
  Fixed heuristic on the same dates: 0.016 / 0.030 (t ≤ 1.0). Neither has demonstrated skill.
- Heuristic BUY vs always long: +0.15 pp (5d), +0.45 pp (20d), not significant; no SELL issued.
- Debt/equity is missing for 33 % of samples (debt tags not reported in the recognised form).

## P1.2b — Wider validation universe

- `scheduler_config.json` → `validation_universe` (40 US domestic filers across software,
  semis, internet, industrials, materials, consumer, healthcare, energy; financials and REITs
  excluded) used by `python main.py walkforward`; the daily `stocks` list is unchanged.
  Tickers can also be passed on the command line. Chosen in 2026: selection / survivorship bias.
- Cross-sectional IC: Spearman across tickers on each date (≥ 10 tickers), averaged over dates
  with a t statistic from the dispersion of daily ICs (overlap-adjusted).
- SEC requests: one process-wide rate limiter (≤ 9 req/s); `SECParser.prefetch()` downloads
  Form 4 documents with 4 threads under it, storage and parsing stay single-threaded.
- One failing ticker is reported (`DATA UNAVAILABLE` + reason) and the run continues.
- Tests: 4 more in `tests/test_p12_walk_forward.py`. Total 148.

## P1.2 — Walk-forward validation (point-in-time, out-of-sample)

**New command** `python main.py walkforward` (`src/walk_forward.py`), results in
`reports/walk_forward.json`; the daily report shows a summary (stale after 7 days).
- Every 5 sessions over 5 years of prices (after 150 sessions of history), the signal is
  rebuilt as it would have been at that session's close: technical from closes up to T,
  fundamentals from XBRL facts accepted by T, insider from Form 4 filed in (T − 90 d, T].
  News is excluded (NewsAPI has no history). Insider is `None` (not "no trade") when the
  window is not covered by the downloaded filing history or contains an unreadable filing.
- Outcome: close T+1 → close T+1+H (H = 5, 20 sessions): the decision is made after T's close.
- Metrics: rank IC (Spearman) per component, pooled and per ticker, with an overlap-adjusted
  t statistic; combined-signal classes vs always-long; IC per calendar half-year fold.
- Nothing is fitted (fixed heuristics), so every date is out-of-sample.
- `PriceTechnical.score_closes()` and `ScoringFundamentals.score_inputs()` extracted so the
  production scoring is reused unchanged; SEC feed truncation (`coverage_start`) recorded.

**First result (2022-05 → 2026-09, 4 tickers, 880 dates)**: no component has a significant IC
(all |t| < 1): combined 0.004 (5d) / 0.031 (20d), insider slightly negative, combined IC > 0 in
4–5 of 10 folds. The heuristic signal has no demonstrated ranking skill yet.

**Performance**: first run ≈ 5.5 min (≈1,500 Form 4 documents downloaded once), then ≈ 45 s.

**Tests**: `tests/test_p12_walk_forward.py` (11 tests, offline) including a no-look-ahead test
(rewriting future prices leaves earlier scores unchanged). Total 144 tests.

## P0.3 — SEC XBRL fundamentals and Form 4 insider transactions

**Fundamentals (`src/sec_xbrl.py`, `SECParser.fundamentals`)**
- Source: SEC XBRL company facts (`data.sec.gov/api/xbrl/companyfacts`), 10-K / 10-Q facts in USD.
  Each fact is an observation (`xbrl:<Tag>` for balance-sheet values, `xbrl:<Tag>:<m>M` for
  3/6/9/12-month periods, period start in `value_text`) published at the filing's acceptance
  time (accession matched in the submissions feed), else the end of the `filed` date.
- Revenue TTM = 12M fact, else FY + YTD − prior-year YTD (tags never mixed); growth = TTM vs
  TTM one year earlier; debt = first reported definition (`LongTermDebt`, else
  `LongTermDebtNoncurrent` + current portion, else convertible debt), leases excluded;
  D/E unavailable when equity ≤ 0 or no debt tag is reported (never 0).
- Point-in-time: `fundamentals(known_at=T)` uses only facts public at T; restatements are new
  versions. Fundamental score has 3 components (revenue scale, revenue growth, leverage).

**Insider (`src/insider_tracker.py`)**
- Form 4 XML documents of the last 90 days parsed (owners, Rule 10b5-1 box, non-derivative
  transactions), each transaction stored as an event `form4:transaction` with the filing's
  acceptance time. Only open-market purchases (P) and sales (S) are scored; 10b5-1 planned
  sales are neutral. Heuristic score (60–90 for buys by 1–4+ insiders, 45 / 35 for
  discretionary sales by 1–2 / ≥3 insiders, else 50). Partial document failures →
  `PROVISIONAL`; all failed or SEC unreachable → `DATA UNAVAILABLE`.

**Combined signal**: insider is a 4th component (technical 0.25, fundamentals 0.40, news 0.20,
insider 0.15); coverage is now reported out of 4.

**Efficiency**: `Database.latest_fetch()` lets SEC documents be reused: ticker file 24 h,
company facts 12 h, Form 4 XML forever (immutable). A reused document keeps its original
fetch (and retrieval time) in the provenance. Second run of the day ≈ 2× faster.

**Report**: TTM revenue, growth, D/E with balance-sheet date; new "Insider activity" section;
Insider column in the summary.

**Tests**: `tests/test_p03_sec_fundamentals_insider.py` (21 tests, offline). Total 131 tests.

**Not changed in P0.3**: Form 4/A amendments and derivative transactions are not used;
other XBRL metrics (margins, cash flow) and vintage-consistent transforms are P0.4+.

## P0.2 — Provenance layer (database.py)

**Schema v2, single owner (`src/database.py`)**
- `source_fetches`: one row per call to a source (success or failure): endpoint and parameters
  with secrets removed, request / completion time (UTC), status, HTTP code, redacted error,
  record count, raw payload path, SHA-256 and size.
- `observations`: one row per value version: entity, metric, `as_of_date` (period the value
  refers to), `published_at` (when it became public at the source) + `published_at_basis`,
  `retrieved_at`, `fetch_id`, `source` + `source_rank`, `value_revisable`. Re-ingesting an
  identical value adds nothing; a revised value is stored as a new version (history never
  overwritten). Enforced: `published_at <= retrieved_at`.
- `backtest_results` rebuilt with `outcome_date` (session resolving the outcome),
  `price_fetch_id`, `method`, `computed_at`; enforced `signal_date < outcome_date`.
- Point-in-time access: `series()`, `get_point_in_time()`, `events()` only return values
  available at `known_at` (`COALESCE(published_at, retrieved_at) <= known_at`);
  `strict_vintage=True` also requires the stored version to have been retrieved by then.
- Freshness (`FRESH` / `STALE` / `UNKNOWN`) per update cadence, fixed source ranks
  (SEC, FRED = 1; yfinance = 2; NewsAPI = 3), conflicts between sources reported.

**Migration** (automatic on first run): the database is copied with the SQLite backup API and
every table exported to JSON in `data/backups/` (row counts verified) **before** the legacy
tables `sec_data`, `macro_data`, `backtest_results`, `backtest_fixed`, `insider_transactions`
(and the unused `fundamentals`, `prices`, `calendar_events`, `macro_indicators`) are dropped:
their publication times cannot be established and some carried invented `confidence` values.
They are refilled from the real sources by the next run. Unknown tables are left untouched.

**Raw payloads**: `data/raw/<source>/<sha[:2]>/<sha256>.<ext>.gz` (content-addressed, deduplicated,
SHA-256 checked on read). Secrets are redacted before writing and a payload still containing a
key is refused. `data/` is excluded from git.

**Sources**
- SEC: every filing of the submissions feed stored as an event (`filing:<form>`, accession number)
  timestamped from `acceptanceDateTime`. That field is labelled UTC but is inconsistent with
  `filingDate` on real data in both readings; it is read as New York time, which is never earlier
  than the UTC reading (conservative). The 90-day Form 4 count is computed point-in-time.
  The `sec_data` cache is removed.
- FRED: all vintages requested (`realtime_start` = window start), stored with
  `published_at` = end of the vintage day (New York, conservative). Displayed values use the
  current vintage; earlier releases remain queryable (61 revised values kept on the first run).
- yfinance: new `src/market_data.PriceFeed`, one download per ticker and run shared by the
  technical, backtest and base-rate modules (previously 3 separate downloads, nothing stored).
  Sessions whose close (21:00 UTC) is after retrieval are dropped (no intraday price used as a close).
  Adjusted prices are flagged `value_revisable` (Yahoo rewrites history after splits / dividends).
- NewsAPI: each article stored as an event with its `publishedAt`.
- Module outputs carry a `provenance` block; the HTML report has a "Data provenance" table.

**Secrets**
- FRED errors used to include the request URL, i.e. the API key, in the console and in
  `reports/analysis.*`. Errors now carry FRED's own message only; `redact()` masks keys in every
  reason, error, fetch log, raw payload and report.
- `secret_env()` rejects placeholder values such as `<key>` with an explicit reason (this was the
  cause of FRED HTTP 400 / NewsAPI HTTP 401) instead of calling the API.

**Tests**: `tests/test_p02_provenance.py` (35 tests, offline): migration + backup, constraints,
raw storage without secrets, point-in-time / no look-ahead, versioning, events, source rank,
freshness, SEC / FRED / NewsAPI / prices provenance, end-to-end report. Total 108 tests.

**Not changed in P0.2**: legacy modules not used by the pipeline (`backtester_fixed.py`,
`scoring_signal.py`, `scoring_confidence.py`, `scoring_reliability.py`) still reference the old
tables; vintage-consistent transforms (e.g. YoY as known at a past date) and anti-leakage tests
of the full pipeline are P0.4; XBRL / Form 4 transactions are P0.3.

## P0.1 — Remove invented data, explicit unavailability, runnable pipeline

**Removed invented or misleading values**
- `sec_parser`: hardcoded revenue and debt-to-equity removed (were presented as "SEC EDGAR, confidence 95").
  Previously cached invented values are purged from `sec_data`. Revenue / D/E are `DATA UNAVAILABLE` until P0.3.
- `sec_parser`: CIKs resolved from the official SEC ticker file (the hardcoded table pointed to wrong companies);
  `SEC_USER_AGENT` required; failures return `None` instead of `0`; cache expiry fixed.
- `insider_tracker`: always-NEUTRAL placeholder replaced by `DATA UNAVAILABLE`.
- `dashboard`: hardcoded recommendations, alerts and performance metrics removed; renders run results only.
- `integration`: fake walk-forward ("Data leakage: PREVENTED", `no_leakage`) removed -> `NOT IMPLEMENTED` (P1.2).
- `prediction_engine`: outputs relabelled as unconditional historical base rates (`is_model_prediction: false`);
  mean return now averages all returns (was: positive returns only); sample sizes and insufficient-sample flags added.
- `backtester`: invalid Sharpe / drawdown / total P&L / "win rate" removed; accuracy shown next to the
  majority-class baseline; status `PROVISIONAL` until P1.1.
- `macro_fred`: CPI shown as YoY % (was the raw index level shown as "310% inflation"); FRED REST API
  replaces `pandas_datareader` (broken on Python 3.12+); `FRED_API_KEY` required.

**Missing data handling**
- Technical, news and fundamental scores return `None` (not 50 / HOLD) when data is missing.
- Combined signal uses available components only (weights renormalized), requires 2/3 components,
  reports `coverage` and missing components; otherwise `INSUFFICIENT DATA`.
- News: zero articles or missing key -> unavailable; query uses company name (not "NET"/"MP");
  whole-word sentiment matching; publication date range reported.

**Robustness**
- `src/common.py`: shared status constants, paths (`data/`, `reports/` created automatically), config, UTC timestamps.
- Tickers read from `scheduler_config.json`; every module failure becomes an explicit unavailable payload.
- yfinance MultiIndex columns handled; `earnings_nlp.py` repaired (did not compile).
- `report_generator`: no crash on missing values, data-availability table, HTML escaping.
- `requirements.txt` updated for Python 3.10+; `.env.example` added.

**Tests**: `tests/` (pytest, fully offline, network blocked): 74 tests.
Run with `python -m pytest`.

**Not changed in P0.1** (planned): database schema / provenance (P0.2), XBRL + Form 4 parsing (P0.3),
point-in-time access and anti-leakage tests (P0.4), backtest / models (P1).
