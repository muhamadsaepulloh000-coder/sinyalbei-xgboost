# Deployment Guide - SinyalBEI v3

## Prerequisites

- Python 3.11+
- Node.js 18+ and npm
- Git

## Backend Deployment

### 1. Environment Setup

```bash
# Clone the repository
git clone <repository-url>
cd XGBoost

# Create and activate virtual environment
python -m venv .venv
.\.venv\Scripts\activate

# Install dependencies
pip install -e .
pip install -r requirements.txt
```

### 2. Database Initialization

```bash
# Initialize the database with migrations
cd backend
cd .venv\Scripts\activate
python -m pytest backend/tests::test_init_db_records_portfolio_migration_and_table -v

# Run integrity check
python -c "
import sqlite3
conn = sqlite3.connect('sinyalbei.db')
cursor = conn.cursor()
cursor.execute('PRAGMA integrity_check')
print('Integrity:', cursor.fetchone())
cursor.execute('PRAGMA foreign_key_check')
print('FK Check:', cursor.fetchall())
conn.close()
"
```

### 3. Start the Backend

```bash
# From the backend directory
cd ..

# Start the FastAPI server
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

### 4. Environment Variables

Create a `.env` file in the backend root:

```
ENVIRONMENT=production
ADMIN_API_TOKEN=your-admin-token
RESEARCHER_API_TOKEN=your-researcher-token
```

## Frontend Deployment

### 1. Build the Frontend

```bash
cd frontend
npm run build
```

### 2. Serve the Frontend

```bash
# Using serve (recommended for production)
npm install -g serve
serve -s dist -l 4173

# Or using vite
npm run preview -- --port 4173
```

### 3. Configure API Base URL

The frontend proxies API requests to `http://127.0.0.1:8000` by default (configured in `vite.config.ts`). 

If the backend is on a different host/port, update `vite.config.ts`:

```js
server: {
  proxy: {
    "/api": {
      target: "http://YOUR_BACKEND_HOST:8000",
      changeOrigin: true,
    },
  },
},
```

## Production Checklist

- [ ] Database migrations run successfully
- [ ] PRAGMA integrity_check passes
- [ ] PRAGMA foreign_key_check passes
- [ ] Backend CORS configured for production domain
- [ ] Frontend build completes without errors
- [ ] API tokens configured in environment
- [ ] Theme preference stored in localStorage
- [ ] CSV export functionality tested
- [ ] Responsiveness verified at 375, 768, 1024, 1440px viewports
- [ ] No console errors in production
- [ ] Audit logging verified
- [ ] RBAC policies tested (admin/researcher roles)