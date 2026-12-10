# MCQ Master — Self-Hostable 50,000+ MCQ Platform

A responsive (mobile, tablet, laptop/desktop) full-stack MCQ Practice, Custom Test, and Question Bank platform built with **React + Vite + Tailwind CSS**, **Node.js + Express**, and **PostgreSQL**, engineered to run smoothly on a **2 GB RAM AWS Lightsail instance** and share its REST API with a future mobile app.

## Key Features
- **Zero-AI Core Runtime:** Practice Mode, Test Builder, Streak Celebrations, Progress Tracking, Admin RBAC, Bulk Regex Uploader, and Text-PDF extraction run **100% without AI API costs**. Optional Gemini Vision (`GEMINI_API_KEY`) is only used if an admin explicitly scans images or scanned PDFs.
- **50,000+ MCQ PostgreSQL Performance:** Indexed `chapter`, `unit_topic`, and GIN-indexed `tags` (`Past Paper`, `General`, `Book Question`) with fast indexed ID sampling (never slow `ORDER BY RANDOM()` full-table scans) and 500-row batched bulk inserts.
- **Gemini / NotebookLM-Style Streak Greetings:** Celebrates **3, 5, 10, 15, 20, 25, 30+** consecutive right answers with personalized greeting cards + subtle confetti and live score counters.
- **Responsive Across All Screens:** Mobile sticky bottom navigation bar + touch-friendly choices, Tablet adaptive layout, Laptop/Desktop 2-column exam view with sticky Question Navigator.
- **Admin Portal & Granular Permissions (`/admin`):**
  - Role-Based Access Control: toggle `Upload MCQs`, `View Data & Progress`, and `Create Admins` individually per staff member.
  - 3-Path Uploader (Bulk Regex Text, PDF, Images) feeding a **mandatory Verification Queue** where uploaders review, edit, fix warnings, and approve before saving to PostgreSQL.
  - Learner Analytics Dashboard with search, individual chapter-by-chapter progress drill-down, and CSV export.

## Quick Deploy on 2 GB AWS Lightsail (Option A: Direct Ubuntu + PM2)

1. Upload and unzip `mcq-platform.zip` on your Lightsail Ubuntu instance:
   ```bash
   unzip mcq-platform.zip && cd mcq-platform
   chmod +x deploy/lightsail-setup.sh
   ./deploy/lightsail-setup.sh "YourStrongDbPassword123!"
   ```
2. Configure `.env`:
   ```bash
   cp .env.example .env
   nano .env
   ```
   Update `DATABASE_URL` with your password, set a strong `JWT_SECRET`, and change `DEFAULT_ADMIN_PASSWORD`. (Leave `GEMINI_API_KEY` blank unless you want AI scanning for images/scanned PDFs.)
3. Install, build, and launch:
   ```bash
   npm run install:all
   npm run build
   pm2 start server/index.js --name mcq-platform
   pm2 save && pm2 startup
   ```
4. Enable Nginx reverse proxy (and optional free HTTPS via Certbot):
   ```bash
   sudo cp deploy/nginx.conf /etc/nginx/sites-available/mcq-platform
   sudo ln -sf /etc/nginx/sites-available/mcq-platform /etc/nginx/sites-enabled/default
   sudo nginx -t && sudo systemctl reload nginx
   ```
   For free HTTPS once your domain points to Lightsail:
   ```bash
   sudo apt-get install -y certbot python3-certbot-nginx
   sudo certbot --nginx -d yourdomain.com
   ```

## Quick Deploy with Docker Compose (Option B)
```bash
cp .env.example .env
# Edit .env with your passwords/secrets
docker compose up -d --build
```
The app will be live on port `4000` (put Nginx or Cloudflare in front for HTTPS).

## Default Admin Login
On first startup, the server auto-creates all tables, indexes, 18 sample MCQs, and 1 Super Admin using `DEFAULT_ADMIN_EMAIL` / `DEFAULT_ADMIN_PASSWORD` from `.env` (defaults: `admin@mcqbank.com` / `ChangeMe123!`).

## AI Prompt for Generating Regex-Ready MCQs
You can also copy this directly inside **Admin -> Upload & Verify -> Copy AI MCQ Prompt**:

```text
Generate 30 multiple-choice questions on the topic: "[CHAPTER / TOPIC NAME]".

You MUST follow this EXACT plain-text format for every question so my automated regex parser can read it without errors. Do not add numbering, markdown bolding (**), bullet points, or any intro/outro text.

===MCQ_START===
CHAPTER: [Exact Chapter Name]
UNIT: [Unit or Subtopic Name]
TAGS: [Comma-separated list using ONLY: Past Paper, General, Book Question]
Q: [Write the full question text here on one line]
A: [Option A text]
B: [Option B text]
C: [Option C text]
D: [Option D text]
ANS: [Single uppercase letter ONLY: A, B, C, or D]
EXP: [Clear 1-3 sentence explanation of why the correct option is right]
===MCQ_END===
```
