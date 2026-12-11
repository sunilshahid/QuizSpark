const fs = require('fs');
const path = require('path');
const { pool } = require('../db');

let firebaseApp = null;
let initAttempted = false;

function getFirebaseMessaging() {
  if (firebaseApp) {
    return firebaseApp.messaging();
  }
  if (initAttempted) return null;
  initAttempted = true;

  try {
    const admin = require('firebase-admin');
    let serviceAccount = null;

    if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON && process.env.FIREBASE_SERVICE_ACCOUNT_JSON.trim()) {
      serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON.trim());
    } else {
      const candidates = [
        process.env.FIREBASE_SERVICE_ACCOUNT_PATH,
        path.join(__dirname, '..', 'firebase-service-account.json'),
        path.join(__dirname, '..', '..', 'firebase-service-account.json'),
        '/app/firebase-service-account.json',
      ].filter(Boolean);

      for (const p of candidates) {
        if (fs.existsSync(p)) {
          serviceAccount = JSON.parse(fs.readFileSync(p, 'utf8'));
          break;
        }
      }
    }

    if (!serviceAccount) {
      console.log('[Firebase] No service account key found; push notifications disabled until configured.');
      return null;
    }

    firebaseApp = admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
    });
    console.log('[Firebase] Admin SDK initialized for push notifications.');
    return firebaseApp.messaging();
  } catch (err) {
    console.error('[Firebase] Failed to initialize Admin SDK:', err.message);
    return null;
  }
}

async function sendToTokens(tokens, { title, body, data = {} }) {
  const uniqueTokens = [...new Set((tokens || []).filter(Boolean))];
  if (!uniqueTokens.length) return;

  const messaging = getFirebaseMessaging();
  if (!messaging) return;

  const stringData = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined && v !== null) stringData[k] = String(v);
  }

  // Send in batches of 500 (FCM multicast limit)
  for (let i = 0; i < uniqueTokens.length; i += 500) {
    const batch = uniqueTokens.slice(i, i + 500);
    try {
      const res = await messaging.sendEachForMulticast({
        tokens: batch,
        notification: { title, body },
        data: stringData,
        android: {
          priority: 'high',
          notification: {
            channelId: stringData.channel_id || 'quizspark_general',
          },
        },
      });

      // Clean up invalid/unregistered tokens
      const invalidTokens = [];
      res.responses.forEach((r, idx) => {
        if (!r.success && r.error) {
          const code = r.error.code || '';
          if (
            code === 'messaging/registration-token-not-registered' ||
            code === 'messaging/invalid-registration-token'
          ) {
            invalidTokens.push(batch[idx]);
          }
        }
      });
      if (invalidTokens.length > 0) {
        await pool.query('DELETE FROM fcm_tokens WHERE token = ANY($1::text[])', [invalidTokens]);
      }
    } catch (err) {
      console.error('[Firebase] Multicast send failed:', err.message);
    }
  }
}

async function notifyStudents({ title, body, data = {} }) {
  try {
    const res = await pool.query(
      `SELECT token FROM fcm_tokens WHERE role = 'learner'`
    );
    await sendToTokens(
      res.rows.map((r) => r.token),
      { title, body, data: { ...data, channel_id: 'quizspark_tests' } }
    );
  } catch (err) {
    console.error('[Firebase] notifyStudents error:', err.message);
  }
}

async function notifyLearner(learnerId, { title, body, data = {} }) {
  if (!learnerId) return;
  try {
    const res = await pool.query(
      `SELECT token FROM fcm_tokens WHERE role = 'learner' AND learner_id = $1`,
      [learnerId]
    );
    await sendToTokens(
      res.rows.map((r) => r.token),
      { title, body, data: { ...data, channel_id: 'quizspark_general' } }
    );
  } catch (err) {
    console.error('[Firebase] notifyLearner error:', err.message);
  }
}

/**
 * Only sends to admins who currently have an active logged-in session token registered.
 */
async function notifyLoggedInAdmins({ title, body, data = {} }) {
  try {
    const res = await pool.query(
      `SELECT token FROM fcm_tokens WHERE role = 'admin' AND admin_id IS NOT NULL`
    );
    await sendToTokens(
      res.rows.map((r) => r.token),
      { title, body, data: { ...data, channel_id: 'quizspark_admin' } }
    );
  } catch (err) {
    console.error('[Firebase] notifyLoggedInAdmins error:', err.message);
  }
}

module.exports = {
  getFirebaseMessaging,
  notifyStudents,
  notifyLearner,
  notifyLoggedInAdmins,
};
