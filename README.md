# ScamShield

> **Multi-signal fraud intelligence and scam detection platform.**

ScamShield evaluates job postings, recruiter profiles, phishing messages, advance-fee payment requests, suspicious URLs, and company domains using deterministic weighted risk scoring, real-time external threat intelligence, and grounded Gemini AI explanations.

---

## Architecture

1. **Deterministic Risk Engine (`backend/src/services/riskEngine.js`)**
   - Weighted multi-signal scoring model (`0–100`) with correlation-group deduplication so correlated signals are not double-counted.
   - Separately tracks `confidence` and `evidenceCoverage` (`checkedSignals / totalSignals`).
   - Risk tiers:
     - `0–24`: **Low Risk**
     - `25–49`: **Moderate Risk**
     - `50–74`: **High Risk**
     - `75–100`: **Critical Risk**

2. **External Threat & Domain Intelligence (`backend/src/services/urlIntelligenceService.js`)**
   - **Google Safe Browsing Lookup API v4** (optional `GOOGLE_SAFE_BROWSING_API_KEY`)
   - **VirusTotal Community API v3** (optional `VIRUSTOTAL_API_KEY`)
   - **URLhaus API (abuse.ch)** (free, no key required)
   - **OpenPhish Public Feed** + optional **PhishTank API** (`PHISHTANK_API_KEY`)
   - **DNS Resolution** (`A`, `AAAA`, `MX`, `TXT` SPF/DMARC)
   - **SSL/TLS Certificate Validation** (issuer, validity, expiration)
   - **WHOIS / RDAP** (`rdap.org` domain registration age and registrar)
   - **SSRF-Safe Redirect Inspection** (blocks private/loopback/link-local IPs)
   - **Typosquatting & Disposable Email Detection** (`backend/src/data/disposableDomains.js`)

3. **Hybrid Scoring & Grounded AI (`backend/src/controllers/scanController.js`, `aiService.js`)**
   - Combines Rule Engine + Threat Intelligence + Gemini AI (`gemini-2.5-flash`) with dynamic weight redistribution when optional APIs are unavailable.
   - Confirmed malicious matches from Safe Browsing, URLhaus, OpenPhish, or VirusTotal enforce a minimum Critical Risk floor (`>= 85/100`).
   - Deterministic detection continues working even if Gemini AI or external APIs are unavailable.

---

## Tech Stack

- **Frontend:** React, Vite, Tailwind CSS, React Router, Recharts, jsPDF
- **Backend:** Node.js, Express 5, PostgreSQL (`pg`), JWT, bcryptjs
- **AI & Threat Intel:** Google Gemini API (`@google/generative-ai`), Safe Browsing, VirusTotal, URLhaus, OpenPhish, RDAP, Node `dns` & `tls`

---

## Database Schema (PostgreSQL)

- `users` (`id`, `name`, `email`, `password`, `role`, `created_at`)
- `scans` (`id`, `user_id`, `scan_type`, `input_data`, `risk_score`, `risk_level`, `ai_explanation`, `metadata`, `created_at`)
- `risk_factors` (`id`, `scan_id`, `category`, `reason`, `score`, `severity`)
- `domain_intel_cache` (`id`, `domain`, `safe_browsing_result`, `virustotal_result`, `whois_result`, `cached_at`)
- `companies` (`id`, `name`, `website`, `verification_status`, `risk_score`, `created_at`)
- `reports` (`id`, `user_id`, `scan_id`, `scam_type`, `company_name`, `recruiter_info`, `description`, `evidence`, `target_identifier`, `status`, `created_at`, `updated_at`)
- `resume_matches` (`id`, `user_id`, `job_title`, `company_name`, `compatibility_score`, `match_summary`, `missing_skills`, `improvement_tips`, `learning_path`, `created_at`)

---

## API Endpoints

### Authentication & Profile
- `POST /api/auth/register` — Register account
- `POST /api/auth/login` — Login with email & password
- `POST /api/auth/google` — Google OAuth login
- `GET /api/users/profile` — Get authenticated user profile & role

### Scanners & Analytics (Protected)
- `POST /api/scans/job` — Job scam analysis
- `POST /api/scans/message` — Message / SMS / WhatsApp / Email analysis
- `POST /api/scans/payment` — Advance-fee payment request analysis
- `POST /api/scans/recruiter` — Recruiter identity & domain verification
- `POST /api/scans/url` — Full URL & threat intelligence scan
- `GET /api/scans/analytics` — Real PostgreSQL analytics (supports `startDate`, `endDate`, `scanType`)
- `GET /api/scans/history` — User's private scan history
- `GET /api/scans/:id` — Single scan details (owner only)
- `DELETE /api/scans/:id` — Delete scan record (owner only)

### Company Verification & Community Reports (Protected)
- `POST /api/companies/verify` — Live DNS, SSL, RDAP, email consistency, and MCA CIN format verification
- `POST /api/reports` — Submit scam report (with 24h duplicate detection)
- `GET /api/reports/community` — Privacy-safe community report feed (`q`, `scamType`, `status`)
- `GET /api/reports/my-reports` — User's submitted reports
- `PATCH /api/reports/:id/status` — Update report status (admin moderation or owner marking `Resolved`)

### Admin & Assistant
- `GET /api/admin/stats` — Platform metrics (admin role required)
- `GET /api/admin/reports` — Full moderation queue (admin role required)
- `PATCH /api/admin/reports/:id` — Update report status (admin role required)
- `POST /api/chat` — Security Assistant chat

---

## Environment Variables

See `backend/.env.example`:
- **Required:** `DATABASE_URL`, `JWT_SECRET`
- **Optional:** `PORT`, `CORS_ORIGINS`, `GOOGLE_CLIENT_ID`, `GEMINI_API_KEY`, `GOOGLE_SAFE_BROWSING_API_KEY`, `VIRUSTOTAL_API_KEY`, `PHISHTANK_API_KEY`

Frontend (`frontend/.env`):
- `VITE_API_URL=http://localhost:5000/api`

---

## Local Setup & Testing

```bash
# Backend
cd backend
npm install
cp .env.example .env
node src/tests/detectionTests.js
npm run dev

# Frontend
cd frontend
npm install
npm run lint
npm run build
npm run dev
```

---

## Known Limitations

- **Indian MCA21 Registry:** Live corporate master data on `mca.gov.in` requires CAPTCHA/session authentication; ScamShield validates the 21-character CIN structure and links to the official MCA portal for manual lookup.
- **ML Model:** ScamShield uses deterministic weighted rules + external threat intelligence + Gemini AI rather than a custom-trained ML classifier, avoiding unverified synthetic training claims.
- **External API Rate Limits:** VirusTotal Community tier is limited to 4 requests/minute; results are cached for 24 hours in PostgreSQL (`domain_intel_cache`).
