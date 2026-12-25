# Runbook

## Requirements

- Windows PowerShell
- Python 3.11 or later and the existing `backend\.venv`
- Node.js and npm for frontend development/builds

Install the Python runtime and development dependencies when creating an environment:

```powershell
python -m venv backend\.venv
backend\.venv\Scripts\python.exe -m pip install -e ".[dev]"
```

`backend/requirements.txt` remains the runtime dependency source. The root
`.env.example` documents `INTERNAL_API_TOKEN` and `ALLOWED_ORIGINS`; environment variables
must be set in the process environment because the application does not automatically
load `.env` files.

## Start the application

From the repository root:

```powershell
.\scripts.ps1 dev
```

The API and built frontend are served at `http://127.0.0.1:8000`. For frontend
hot-reload, run the API in one terminal and this command in another:

```powershell
npm --prefix frontend run dev
```

The Vite development server is available at `http://localhost:5173`.

## Verify and build

```powershell
.\scripts.ps1 test
.\scripts.ps1 build
```

Create a timestamped SQLite copy under `backend\backups` with:

```powershell
.\scripts.ps1 backup
```

Backups and model outputs are local artifacts; store and handle them accordingly.

## Troubleshooting

- **Uvicorn reports `WinError 10013`:** the requested port may be reserved or unavailable.
  Use an allowed port, and update the browser URL and frontend proxy configuration
  consistently. Do not terminate an unknown process to free the port.
- **Pipeline endpoint returns `503 INTERNAL_API_TOKEN belum dikonfigurasi`:** set a
  non-empty `INTERNAL_API_TOKEN` in the same PowerShell process that launches the API.
  Keep the token out of source control and logs.
- **The UI cannot reach the API:** confirm the API is listening at `127.0.0.1:8000` and
  that `ALLOWED_ORIGINS` includes the browser origin.
- **Portfolio values are incomplete:** quotes may be stale or unavailable. The UI
  deliberately excludes stale quotes from the complete valuation rather than presenting
  them as current.
