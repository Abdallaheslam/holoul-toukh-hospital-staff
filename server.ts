import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface FirebaseClientConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId: string;
}

function loadFirebaseConfig(): FirebaseClientConfig | null {
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = fs.readFileSync(configPath, 'utf-8');
    return JSON.parse(raw) as FirebaseClientConfig;
  } catch {
    return null;
  }
}

const BOOTSTRAPPED_ADMIN_EMAIL = 'abdallaheslam815@gmail.com';

async function verifyAdminBearerToken(
  authHeader: string | undefined,
  fbConfig: FirebaseClientConfig | null
): Promise<{ valid: boolean; email?: string; uid?: string; reason?: string }> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { valid: false, reason: 'Missing bearer token' };
  }
  if (!fbConfig?.apiKey || !fbConfig?.projectId) {
    return { valid: false, reason: 'Firebase configuration missing on server' };
  }

  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken || idToken.length > 4096) {
    return { valid: false, reason: 'Invalid token format' };
  }

  const lookupRes = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(fbConfig.apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    }
  );

  if (!lookupRes.ok) {
    return { valid: false, reason: 'Token verification failed' };
  }

  const lookupJson = (await lookupRes.json()) as {
    users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
  };
  const user = lookupJson.users?.[0];
  if (!user?.email || !user.localId || user.emailVerified !== true) {
    return { valid: false, reason: 'Verified email required' };
  }

  const normalizedEmail = user.email.toLowerCase();
  if (normalizedEmail === BOOTSTRAPPED_ADMIN_EMAIL) {
    return { valid: true, email: normalizedEmail, uid: user.localId };
  }

  const dbId = fbConfig.firestoreDatabaseId || '(default)';
  const allowlistUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    fbConfig.projectId
  )}/databases/${encodeURIComponent(dbId)}/documents/adminAllowlist/${encodeURIComponent(
    normalizedEmail
  )}`;

  const allowRes = await fetch(allowlistUrl, {
    headers: { Authorization: `Bearer ${idToken}` },
  });

  if (!allowRes.ok) {
    return { valid: false, reason: 'User is not an authorized HOLOUL administrator' };
  }

  return { valid: true, email: normalizedEmail, uid: user.localId };
}

function isValidAppsScriptUrl(urlString: string): boolean {
  try {
    const parsed = new URL(urlString);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'script.google.com' &&
      parsed.pathname.startsWith('/macros/s/')
    );
  } catch {
    return false;
  }
}

async function startServer(): Promise<void> {
  const app = express();
  const port = 3000;
  const fbConfig = loadFirebaseConfig();

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'holoul-toukh-onboarding' });
  });

  app.get('/api/sheets/status', async (req, res) => {
    const authCheck = await verifyAdminBearerToken(req.headers.authorization, fbConfig);
    if (!authCheck.valid) {
      res.status(401).json({ error: authCheck.reason || 'Unauthorized' });
      return;
    }

    const webhookUrl = (process.env.APPS_SCRIPT_WEBHOOK_URL || '').trim();
    const secretConfigured = Boolean((process.env.APPS_SCRIPT_SECRET || '').trim());
    const webhookConfigured = Boolean(webhookUrl && isValidAppsScriptUrl(webhookUrl));

    res.json({
      configured: webhookConfigured && secretConfigured,
      webhookConfigured,
      secretConfigured,
    });
  });

  app.post('/api/sheets/sync', async (req, res) => {
    const authCheck = await verifyAdminBearerToken(req.headers.authorization, fbConfig);
    if (!authCheck.valid) {
      res.status(401).json({ error: authCheck.reason || 'Unauthorized' });
      return;
    }

    const webhookUrl = (process.env.APPS_SCRIPT_WEBHOOK_URL || '').trim();
    const webhookSecret = (process.env.APPS_SCRIPT_SECRET || '').trim();

    if (!webhookUrl || !isValidAppsScriptUrl(webhookUrl) || !webhookSecret) {
      res.status(412).json({
        error:
          'Google Apps Script webhook is not configured on the server. Set APPS_SCRIPT_WEBHOOK_URL and APPS_SCRIPT_SECRET in environment secrets.',
      });
      return;
    }

    const body = req.body as { records?: unknown[] };
    if (!Array.isArray(body?.records) || body.records.length === 0) {
      res.status(400).json({ error: 'No approved records provided for Google Sheets sync.' });
      return;
    }

    if (body.records.length > 500) {
      res.status(400).json({ error: 'Batch exceeds 500 records limit.' });
      return;
    }

    const sanitizedRecords = body.records.map((item) => {
      const r = item as Record<string, unknown>;
      return {
        registrationId: String(r.registrationId || '').slice(0, 32),
        fullName: String(r.fullName || '').slice(0, 120),
        nationalId: String(r.nationalId || '').slice(0, 14),
        phone: String(r.phone || '').slice(0, 15),
        jobTitle: String(r.jobTitle || '').slice(0, 80),
        staffCategory: String(r.staffCategory || '').slice(0, 20),
        department: String(r.department || '').slice(0, 10),
        hospital: 'Toukh Hospital',
        registrationDate: String(r.registrationDate || '').slice(0, 40),
        approvalStatus: String(r.approvalStatus || '').slice(0, 20),
        accountCreationStatus: String(r.accountCreationStatus || '').slice(0, 25),
      };
    });

    const invalidRecord = sanitizedRecords.find((r) => r.approvalStatus !== 'APPROVED');
    if (invalidRecord) {
      res.status(400).json({
        error: 'Only APPROVED records can be synced to Google Sheets.',
      });
      return;
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      const upstreamRes = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          secret: webhookSecret,
          actorEmail: authCheck.email,
          hospital: 'Toukh Hospital',
          records: sanitizedRecords,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!upstreamRes.ok) {
        res.status(502).json({
          error: `Apps Script backend returned HTTP ${upstreamRes.status}`,
        });
        return;
      }

      const upstreamData = (await upstreamRes.json().catch(() => ({}))) as Record<string, unknown>;
      res.json({
        ok: true,
        syncedCount: sanitizedRecords.length,
        upstream: upstreamData,
      });
    } catch (error) {
      res.status(502).json({
        error: error instanceof Error ? error.message : 'Failed to reach Google Apps Script webhook',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`HOLOUL Toukh Hospital Onboarding running on port ${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
