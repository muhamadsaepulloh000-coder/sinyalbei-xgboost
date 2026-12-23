from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
BACKEND_DIR = Path(__file__).resolve().parent.parent
DB_PATH = BACKEND_DIR / "data" / "sinyalbei.db"
MODEL_DIR = BACKEND_DIR / "models"
FRONTEND_DIST = ROOT_DIR / "frontend" / "dist"

DB_PATH.parent.mkdir(parents=True, exist_ok=True)
MODEL_DIR.mkdir(parents=True, exist_ok=True)

# IDX Trading Mechanics
IDX_LOT_SIZE = 100
IDX_FEE_BUY = 0.0015   # 0.15%
IDX_FEE_SELL = 0.0025  # 0.25% incl. final income tax 0.10%

# Default pipeline config
DEFAULT_HISTORY_YEARS = 5
DEFAULT_HORIZON = 5
DEFAULT_ALPHA = 0.10
DEFAULT_Z_WARN = 1.8
DEFAULT_Z_BLOCK = 2.0   # matches user's "volume > mean + 2σ" baseline, configurable in UI
DEFAULT_IF_WARN = 0.50
DEFAULT_IF_BLOCK = 0.65
DEFAULT_CP_WINDOW = 250  # sliding calibration window (addresses non-exchangeability)
DEFAULT_TRAIN_WINDOW = 500
DEFAULT_RETRAIN_STEP = 60  # walk-forward retrain every ~3 months of trading days
DEFAULT_MIN_HISTORY_ROWS = 260
