require('dotenv').config();
const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const { initDb } = require('./db');

const authRoutes = require('./routes/auth');
const learnerRoutes = require('./routes/learners');
const mcqRoutes = require('./routes/mcqs');
const testRoutes = require('./routes/tests');
const adminRoutes = require('./routes/admin');
const aiRoutes = require('./routes/ai');
const booklyRoutes = require('./routes/bookly');
const sparklyRoutes = require('./routes/sparkly');

const app = express();
const PORT = Number(process.env.PORT || 4000);
const SERVER_STARTED_AT = new Date().toISOString();

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Health check & build/version signal for update detection
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    ai_extractor_enabled: Boolean(process.env.GEMINI_API_KEY),
    version: SERVER_STARTED_AT,
  });
});

// REST API Routes (shared by Web App now & future Mobile App)
app.use('/api/auth', authRoutes);
app.use('/api/learners', learnerRoutes);
app.use('/api/mcqs', mcqRoutes);
app.use('/api/tests', testRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/bookly', booklyRoutes);
app.use('/api/sparkly', sparklyRoutes);

// Serve built React frontend in production
const distPath = path.join(__dirname, '..', 'dist');
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

// Centralized error handler
app.use((err, _req, res, _next) => {
  console.error('[Server Error]', err);
  const status = err.statusCode || 500;
  res.status(status).json({ error: err.message || 'Internal server error.' });
});

async function start() {
  try {
    await initDb();
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`[MCQ Platform] Server running on http://0.0.0.0:${PORT}`);
    });
  } catch (err) {
    console.error('[Startup Failed] Could not initialize PostgreSQL:', err);
    process.exit(1);
  }
}

start();
