# SinyalBEI ML Evaluation and Improvement Plan

> **For agentic workers:** Use the executing-plans skill to implement this plan task-by-task. Each task is independently testable.

**Goal:** Improve model selection only when leakage-safe walk-forward evidence shows better performance than simple baselines while preserving calibrated uncertainty and existing risk gates.

**Architecture:** Keep causal feature generation and the existing XGBoost/conformal pipeline. First audit target alignment and evaluation integrity, then integrate baseline comparisons and regime-aware diagnostic metrics into walk-forward evaluation. Tune only through temporal validation and retain the incumbent when a candidate does not meet predeclared criteria.

**Tech Stack:** Python, pandas, NumPy, scikit-learn, XGBoost, pytest.

**Spec:** `docs/PRD.md` sections 1.1, 3.3, 4 FR-08/FR-10/FR-11; existing code in `backend/app/ml/features.py`, `backend/app/ml/trainer.py`, `backend/app/ml/conformal.py`, `backend/app/ml/baseline.py`, and tests under `backend/tests/`.

## Global Constraints

- No look-ahead: feature, target, calibration, retraining, and baseline fitting use only data available at each walk-forward point.
- Do not change trading thresholds, sizing multipliers, or decision policy as a side effect of model tuning.
- Do not claim profitability or “best” accuracy without dated out-of-sample evidence, costs, sample size, and baseline comparisons.
- Preserve model artifact verification and existing API contracts.
- Do not train or test against fabricated market data as evidence of real-world performance; synthetic fixtures are permitted only for deterministic unit tests.

## Review Focus

- Target column and `target_date` alignment must match the advertised forecast horizon and entry/exit convention.
- Repeated or overlapping horizon labels must not leak into train/calibration/test boundaries.
- A model that predicts the majority sign must not appear strong from accuracy alone.
- Conformal coverage must be reported with interval width and sample count, not in isolation.
- Results across tickers/regimes must not be hidden by aggregate metrics or an insufficient OOS sample.

---

### Task 1: Evaluation integrity and target alignment

**Files:**
- Modify only if needed: `backend/app/ml/features.py`, `backend/app/ml/trainer.py`
- Test: `backend/tests/unit/test_pipeline.py`, `backend/tests/unit/test_ml_evaluation.py` (create if no equivalent)

**Interfaces:**
- Preserve existing trainer entry points and feature schema unless a proven defect requires a backward-compatible migration.

- [ ] Add tests for exact horizon target dates, open-to-close target alignment, corporate-action filtering, and strict train/calibration/OOS separation.
- [ ] Run these tests against the current implementation and document which invariants already pass or fail.
- [ ] Fix only demonstrated alignment/leakage defects; do not retune model parameters in this task.
- [ ] Run pipeline and feature integration tests; expected: causal boundary assertions pass.

### Task 2: Baseline comparison on the same walk-forward slices

**Files:**
- Modify: `backend/app/ml/baseline.py`
- Modify: `backend/app/ml/trainer.py`
- Test: `backend/tests/unit/test_ml_evaluation.py`

**Interfaces:**
- Reuse the existing `NaiveZeroBaseline`, `NaiveLastReturnBaseline`, `MeanReturnBaseline`, and `evaluate_baseline` where valid.
- Evaluation output must identify model, horizon, ticker/sample scope, and OOS count.

- [ ] Add tests proving baselines are fitted only on each training slice and evaluated on the same OOS dates as XGBoost.
- [ ] Run focused tests and verify they detect any full-dataset fit or differing comparison window.
- [ ] Add comparable MAE, RMSE, directional metrics, and sample counts to persisted evaluation diagnostics without changing signal decisions.
- [ ] Run trainer and API integration tests; confirm old response fields remain compatible.

### Task 3: Calibration and robustness reporting

**Files:**
- Modify: `backend/app/ml/trainer.py` and relevant model-performance route only where existing output lacks diagnostics
- Test: `backend/tests/unit/test_ml_evaluation.py`, `backend/tests/integration/test_api_routes.py`

**Interfaces:**
- Existing model-performance API paths remain stable; any fields added are optional/additive.

- [ ] Add tests for empirical coverage, interval width, low sample counts, and reporting by ticker/horizon or available regime bucket.
- [ ] Verify the tests fail if coverage is presented without sample context or if split/sliding conformal results are mislabeled.
- [ ] Report calibration and robustness diagnostics alongside baselines; flag insufficient evidence rather than assigning a winner.
- [ ] Run all ML, model registry, and model-performance API tests.

### Task 4: Candidate tuning and promotion gate

**Files:**
- Modify: `backend/app/ml/trainer.py` only after Tasks 1–3 establish reliable measurements
- Test: `backend/tests/unit/test_ml_evaluation.py`
- Documentation: `docs/runbook.md` or model documentation that already owns promotion instructions

**Interfaces:**
- Keep current production artifact and decision policy unless a candidate meets the documented evidence gate.

- [ ] Add deterministic tests for candidate comparison and “retain incumbent” behavior when improvement is absent or OOS evidence is insufficient.
- [ ] Run the tests and verify an unproven candidate cannot be promoted.
- [ ] Evaluate a small, predeclared XGBoost candidate set using temporal splits and the existing fee-aware backtest; record exact data dates, sample count, metrics, and configuration.
- [ ] Promote no candidate unless it improves the chosen primary OOS metric without materially degrading calibration or fee-aware risk results; otherwise retain incumbent and report no demonstrated improvement.
- [ ] Run the full backend suite and inspect model artifacts only through the existing verified registry workflow.

