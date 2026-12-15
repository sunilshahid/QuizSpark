# QuizSpark — Self-Hosted MCQ Practice, Exam & AI Study Platform

A responsive (mobile, tablet, desktop & PWA) full-stack MCQ Practice, Self-Test, Assigned Exam, Question Bank, and AI Study platform built with **React + Vite + Tailwind CSS**, **Node.js + Express**, and **PostgreSQL**, paired with a native **Jetpack Compose Android companion app** (`com.sunilshahid.quizspark`).

## Core Features

### Student Experience
- **Standalone `/login` Route & Profile Controls:** Dedicated sign-in / onboarding screen, username & password recovery, streak tracking, dark/light theme, and one-tap **Log Out** back to `/login`.
- **Three Study Modes:**
  - **Practice Mode:** Instant answer reveal, detailed explanations, milestone streak celebrations (3, 5, 10, 15, 20, 25, 30+), and optional per-question or total timers.
  - **Self-Test Mode:** Timed custom exams with question flagging, navigator, and end-of-test grading + missed-question retry.
  - **Assigned Tests:** Official tests published by instructors with live home banners, scorecards, and optional FCM push notifications.
- **Cascading Category & Multi-Tag Filters:** Smart **Book → Unit → Chapter → Topic** dropdowns that automatically narrow options and hide empty levels, plus multi-select tag pills (`Book Question`, `General`, `Past Paper`, and custom tags).
- **Sparkly Student AI Tutor (`/sparkly`):** Request-based student AI assistant with persistent chat history, progress-aware study coaching, 3 dynamic startup suggestions, up to 5 image uploads per message, and URL reload persistence.
- **Progress Analytics (`/progress`):** Overall accuracy, streaks, weak-topic drill-down, recent test history, and attempt review.

### Admin Portal (`/admin`)
- **Granular Role-Based Access Control (RBAC):** Toggle `AI Assistant`, `Bookly LM`, `Upload MCQs`, `Manage Bank`, `Create Tests`, `View Test Results`, `View Data & Requests`, and `Create Admins` (Super Admin controlled).
- **Live Red Notification Badges:** Real-time pending counts on **User Requests** and **Sparkly Portal** (plus a mobile menu indicator dot).
- **Admin AI Assistant:** Full-screen Gemini workspace with SSE live streaming, thinking-level selector, stop button, persistent multi-turn chat history, cross-chat memory toggle, custom personas, image uploads (up to 10/request), and direct MCQ extraction to Drafts or Question Bank.
- **Bookly LM (Shared NotebookLM-Style Workspace):** Powered by Gemini File Search (`fileSearchStores`), shared across all Bookly-enabled admins. Supports automatic **Ghostscript PDF compression** (~144 DPI / 50% JPEG quality for PDFs > 3 MB), automatic **PDF splitting** into ≤ 1.9 MB parts with background indexing, grouped collapsible part checkboxes (`metadataFilter`), 1-tap **Split** retry on failed parts, Office/PPTX/CSV/PDF/image uploads, grounded chat with citations, and inline MCQ generation/publishing.
- **Sparkly Control Portal:** Global On/Off toggle, student model selector, default & per-student daily message limits, Approve / Reject / Revoke workflow, and usage stats.
- **Bulk Import & Verification Queue:** Supports strict `===MCQ_START===` blocks, unwrapped `Q:/A:/B:/C:/D:/ANS:` blocks, standard numbered MCQs (with or without markdown bolding), PDFs, and images. **Chapter labeling is optional**—omit `CHAPTER:` whenever your subject organizes by Book, Unit, or Topic only.
- **Drafts, Question Bank, Categories & Published Tests:** Full CRUD, cascading filters, custom test builder, and learner analytics with CSV export.

## Quick Deploy with Docker Compose

```bash
cp .env.example .env
# Edit .env with your DATABASE_URL, JWT_SECRET, DEFAULT_ADMIN_*, and optional GEMINI_API_KEY
docker compose up -d --build
```

The Dockerfile automatically installs **Ghostscript** (`apk add --no-cache ghostscript`) for Bookly LM PDF compression and serves the built React client + Express API on port `4000`.

## Quick Deploy on Ubuntu + PM2

```bash
unzip quizspark-platform.zip && cd mcq-platform
chmod +x deploy/lightsail-setup.sh
./deploy/lightsail-setup.sh "YourStrongDbPassword123!"
cp .env.example .env && nano .env
npm run install:all
npm run build
pm2 start server/index.js --name quizspark
pm2 save && pm2 startup
```

## AI Prompt for Generating Bulk-Import MCQs (No Chapter Required)

Copy this prompt (also available inside **Admin → Bulk Import**). `BOOK`, `UNIT`, `CHAPTER`, and `TOPIC` are all optional—leave out `CHAPTER:` if you don't use chapter labels:

```text
Generate 30 multiple-choice questions on the topic: "[UNIT / TOPIC NAME]".

You MUST follow this EXACT plain-text format for every question so my automated regex parser can read it without errors. Do not add numbering, markdown bolding (**), bullet points, or any intro/outro text. (CHAPTER is optional — omit it if your subject does not use chapters.)

===MCQ_START===
BOOK: [Book Name]
UNIT: [Unit Name]
TOPIC: [Specific Topic Name]
TAGS: [Comma-separated tags, e.g., Past Paper, Book Question, General]
Q: [Write the full question text here on one line]
A: [Option A text]
B: [Option B text]
C: [Option C text]
D: [Option D text]
ANS: [Single uppercase letter ONLY: A, B, C, or D]
EXP: [Clear 1-3 sentence explanation of why the correct option is right]
===MCQ_END===
```

The regex parser also accepts:
- **Unwrapped key-value blocks** (`Q: ...`, `A: ...`, `B: ...`, `C: ...`, `D: ...`, `ANS: ...`, `EXP: ...`) with or without `===MCQ_START===` and with or without `CHAPTER:`.
- **Standard numbered MCQs** (`1. Question...`, `A) ...`, `B) ...`, `C) ...`, `D) ...`, `Answer: B`, `Explanation: ...`), including bold markdown labels like `**Q:**` or `**1.**`.
