# AL-Dawaa Backend — Deployment Guide

## Overview

This is a Node.js + Express + SQLite backend for the AL-Dawaa Analytics Platform.

- **Runtime:** Node.js 18+
- **Database:** SQLite (file-based, zero-config)
- **Auth:** JWT (RS256 / HS256)
- **File Upload:** Excel / CSV via `multer` + `xlsx`

---

## Option A: Deploy on Railway (Recommended)

### 1. Push backend to GitHub

```bash
# From the project root
git init
git add .
git commit -m "Initial backend"
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

### 2. Create Railway project

1. Go to [railway.app](https://railway.app) → New Project
2. Choose **"Deploy from GitHub repo"**
3. Select your repository
4. Railway auto-detects Node.js — it will run `npm install && npm start`

### 3. Set Environment Variables in Railway

Go to your service → **Variables** tab and add:

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` |
| `JWT_SECRET` | *(generate a long random string)* |
| `JWT_EXPIRES_IN` | `7d` |
| `DB_PATH` | `/data/aldawaa.db` |
| `FRONTEND_URL` | `https://your-netlify-site.netlify.app` |
| `MAX_FILE_SIZE_MB` | `50` |

> **Tip:** Generate JWT_SECRET with: `node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"`

### 4. Add Persistent Volume (for SQLite)

1. In Railway → your service → **Storage** tab
2. Click **Add Volume**
3. Mount path: `/data`
4. This ensures the SQLite DB survives redeploys

### 5. Get your backend URL

After deployment, Railway gives you a URL like:
`https://al-dawaa-backend-production.up.railway.app`

---

## Option B: Deploy on Render

### 1. Create a new Web Service

1. Go to [render.com](https://render.com) → New → Web Service
2. Connect your GitHub repo
3. Set:
   - **Build Command:** `npm install`
   - **Start Command:** `node server.js`
   - **Environment:** Node

### 2. Set Environment Variables

Same variables as Railway (see table above).

### 3. Add a Persistent Disk

1. In your Render service → **Disks** section
2. Add disk, mount path: `/data`
3. Set `DB_PATH=/data/aldawaa.db`

---

## Connect Frontend to Backend

After deploying the backend, update your Netlify frontend:

### Option 1: Environment Variable (recommended)

In Netlify → Site settings → Environment variables, add:
```
VITE_API_URL=https://al-dawaa-backend-production.up.railway.app
```

Then update `frontend/src/api/client.ts` line 36:
```typescript
const api = axios.create({ baseURL: import.meta.env.VITE_API_URL || '/api' });
```

And update `isBackendAvailable()` to use `import.meta.env.VITE_API_URL` as the base URL.

### Option 2: Netlify Proxy (keep `/api` prefix)

In `frontend/netlify.toml`:
```toml
[[redirects]]
  from = "/api/*"
  to = "https://al-dawaa-backend-production.up.railway.app/api/:splat"
  status = 200
  force = true
```

Remove the `/api/*  /index.html  404` line from `_redirects` when using this approach.

---

## First-Time Setup (auto-runs on first start)

When the server starts for the first time, it automatically:

1. Creates all database tables
2. Seeds 8 default projects
3. Creates 3 default users:

| Username | Password | Role |
|---|---|---|
| `admin` | `admin123` | admin |
| `manager1` | `admin123` | manager |
| `viewer1` | `admin123` | viewer |

**⚠️ Change these passwords immediately after first login!**

---

## API Endpoints

### Auth
| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/api/auth/login` | ❌ | Login |
| GET | `/api/auth/me` | ✅ | Current user |
| POST | `/api/auth/logout` | ✅ | Logout |

### Projects
| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/projects` | ✅ | List all projects |
| GET | `/api/projects/global-summary` | ✅ | All projects with KPIs |
| GET | `/api/projects/:id` | ✅ | Single project |
| POST | `/api/projects` | admin | Create project |
| PUT | `/api/projects/:id` | admin | Update project |
| DELETE | `/api/projects/:id` | admin | Archive project |

### Data
| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/data/:projectId/records` | ✅ | Paginated records |
| GET | `/api/data/:projectId/kpis` | ✅ | KPI summary |
| GET | `/api/data/:projectId/charts/:type` | ✅ | Chart data |
| GET | `/api/data/:projectId/filter-options` | ✅ | Filter dropdowns |
| GET | `/api/data/:projectId/rankings` | ✅ | Top/bottom rankings |
| DELETE | `/api/data/:projectId/records/:id` | manager,admin | Delete record |
| PUT | `/api/data/:projectId/records/:id` | manager,admin | Update record |

### Upload
| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/api/upload/:projectId` | manager,admin | Upload Excel/CSV |
| GET | `/api/upload/:projectId/batches` | ✅ | Upload history |
| POST | `/api/upload/batches/:id/rollback` | admin | Rollback batch |
| DELETE | `/api/upload/batches/:id` | admin | Delete batch |

### Admin
| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/admin/users` | admin | List users |
| POST | `/api/admin/users` | admin | Create user |
| PUT | `/api/admin/users/:id` | admin | Update user |
| DELETE | `/api/admin/users/:id` | admin | Deactivate user |
| GET | `/api/admin/audit-logs` | admin | Audit log |
| GET | `/api/admin/notes/:projectId` | ✅ | Project notes |
| POST | `/api/admin/notes/:projectId` | manager,admin | Add note |

### Health Check
```
GET /api/health → { status: "ok", timestamp: "..." }
```

---

## Excel Upload Format

The upload API accepts `.xlsx` or `.csv` files. Column mapping is flexible:

### Standard Column Names (auto-detected)
```
patient_id, national_id, patient_name, phone,
region, city, branch, pharmacy_name,
senior, supervisor, status,
month_year, dispensed_date, upload_date,
invoiced_value, dispensed_value, net_value
```

### Custom Column Mapping
If your Excel has different column names, pass a `columnMapping` JSON:
```json
{
  "رقم المريض": "patient_id",
  "المنطقة": "region",
  "الاسم": "patient_name",
  "الحالة": "status"
}
```

---

## Local Development

```bash
cd backend
npm install
cp .env.example .env
# Edit .env with your settings
node src/utils/seed.js   # Initialize DB + seed data
node server.js           # Start server on port 5000
```

Test the API:
```bash
curl http://localhost:5000/api/health
curl -X POST http://localhost:5000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"admin123"}'
```

---

## Security Checklist Before Production

- [ ] Change `JWT_SECRET` to a strong random value (64+ chars)
- [ ] Change all default user passwords
- [ ] Set `FRONTEND_URL` to your exact Netlify domain
- [ ] Enable HTTPS (Railway/Render do this automatically)
- [ ] Set `NODE_ENV=production`
- [ ] Review rate limiting settings in `src/app.js`
