// channel-api/server.js
// Deploy this as a separate Node.js Web Service on Render
// Environment variables needed: WEBHOOK_SECRET, N8N_REFERRAL_WEBHOOK_URL, PORT

const express = require('express');
const crypto = require('crypto');
const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET;
const N8N_REFERRAL_WEBHOOK_URL = process.env.N8N_REFERRAL_WEBHOOK_URL;
const N8N_SKIP_WEBHOOK_URL = process.env.N8N_SKIP_WEBHOOK_URL;

function generateToken(toolId) {
  return crypto
    .createHmac('sha256', WEBHOOK_SECRET)
    .update(toolId)
    .digest('hex')
    .substring(0, 16);
}

// ── Health check ──────────────────────────────────────────────────────────────
app.get('/health', (req, res) => {
  res.json({ status: 'ok', ts: new Date().toISOString() });
});

// ── GET /submit-referral  →  show HTML form ───────────────────────────────────
app.get('/submit-referral', (req, res) => {
  const { token, tool, toolId } = req.query;
  if (!token || !toolId) {
    return res.status(400).send('Invalid link. Check your email again.');
  }
  const expected = generateToken(toolId);
  if (token !== expected) {
    return res.status(403).send('This link is invalid or has expired.');
  }

  const toolName = decodeURIComponent(tool || toolId);
  res.send(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>Paste Referral Link — AI Tool Hunter</title>
      <style>
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body {
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
          background: #f5f7ff;
          min-height: 100vh;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 20px;
        }
        .card {
          background: white;
          border-radius: 16px;
          padding: 40px;
          max-width: 480px;
          width: 100%;
          box-shadow: 0 4px 24px rgba(0,0,0,0.08);
        }
        h2 { color: #1a1a2e; margin-bottom: 8px; font-size: 22px; }
        .tool-badge {
          background: #f0f4ff;
          border: 1px solid #c7d2fe;
          padding: 8px 14px;
          border-radius: 8px;
          font-weight: 600;
          color: #3730a3;
          display: inline-block;
          margin-bottom: 20px;
          font-size: 14px;
        }
        .steps {
          color: #555;
          font-size: 14px;
          line-height: 1.7;
          margin-bottom: 24px;
          background: #fafafa;
          padding: 16px;
          border-radius: 8px;
          border-left: 3px solid #4f46e5;
        }
        input[type=url] {
          width: 100%;
          padding: 14px;
          font-size: 15px;
          border: 2px solid #e5e7eb;
          border-radius: 10px;
          outline: none;
          transition: border-color 0.2s;
        }
        input[type=url]:focus { border-color: #4f46e5; }
        button {
          margin-top: 14px;
          width: 100%;
          padding: 15px;
          background: #4f46e5;
          color: white;
          border: none;
          border-radius: 10px;
          font-size: 16px;
          font-weight: 600;
          cursor: pointer;
          transition: background 0.2s;
        }
        button:hover { background: #3730a3; }
        .skip-link {
          display: block;
          text-align: center;
          margin-top: 16px;
          color: #9ca3af;
          font-size: 13px;
          text-decoration: none;
        }
        .skip-link:hover { color: #6b7280; }
      </style>
    </head>
    <body>
      <div class="card">
        <h2>🔗 Add Referral Link</h2>
        <div class="tool-badge">🛠️ ${toolName}</div>
        <div class="steps">
          <strong>Step 1:</strong> Visit the tool's website and find their referral/affiliate program (check footer or navigation).<br>
          Try: <code>${decodeURIComponent(tool || toolId)}.com/referral</code><br><br>
          <strong>Step 2:</strong> Sign up and copy your unique referral link.<br><br>
          <strong>Step 3:</strong> Paste it below and click Submit. Post goes live automatically.
        </div>
        <form method="POST" action="/submit-referral">
          <input type="hidden" name="token" value="${token}">
          <input type="hidden" name="toolId" value="${toolId}">
          <input
            type="url"
            name="referralUrl"
            placeholder="https://example.com/ref/your-unique-code"
            required
            autofocus
          >
          <button type="submit">✅ Submit &amp; Publish Post</button>
        </form>
        <a class="skip-link" href="/skip-referral?token=${token}&toolId=${toolId}">
          No referral program available? Click here to publish without one →
        </a>
      </div>
    </body>
    </html>
  `);
});

// ── POST /submit-referral  →  validate + forward to n8n ──────────────────────
app.post('/submit-referral', async (req, res) => {
  const { token, toolId, referralUrl } = req.body;

  if (!token || !toolId) {
    return res.status(400).send('Missing required fields.');
  }

  const expected = generateToken(toolId);
  if (token !== expected) {
    return res.status(403).send('Invalid or expired link.');
  }

  if (!referralUrl || !referralUrl.startsWith('http')) {
    return res.status(400).send('Please paste a valid URL starting with http.');
  }

  try {
    const fetch = (await import('node-fetch')).default;
    const resp = await fetch(N8N_REFERRAL_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        toolId,
        referralUrl,
        skip: false,
        submittedAt: new Date().toISOString()
      })
    });

    if (!resp.ok) {
      throw new Error(`n8n returned ${resp.status}`);
    }

    res.send(`
      <!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8">
        <title>Submitted!</title>
        <style>
          body { font-family: -apple-system, sans-serif; max-width: 400px; margin: 80px auto; text-align: center; padding: 20px; }
          h1 { color: #16a34a; font-size: 28px; margin-bottom: 12px; }
          p { color: #555; line-height: 1.6; }
        </style>
      </head>
      <body>
        <h1>✅ Done!</h1>
        <p>Your referral link has been saved.<br>The post will go live within 2 minutes.</p>
        <p style="margin-top:20px;color:#9ca3af;font-size:13px;">You can close this tab.</p>
      </body>
      </html>
    `);
  } catch (err) {
    console.error('Failed to forward to n8n:', err.message);
    res.status(500).send(`
      <p>Something went wrong (${err.message}). Please try again or reply to the email with your referral link directly.</p>
    `);
  }
});

// ── GET /skip-referral  →  tell n8n to publish without referral ───────────────
app.get('/skip-referral', async (req, res) => {
  const { token, toolId } = req.query;

  if (!token || !toolId) {
    return res.status(400).send('Invalid link.');
  }

  const expected = generateToken(toolId);
  if (token !== expected) {
    return res.status(403).send('Invalid or expired link.');
  }

  try {
    const fetch = (await import('node-fetch')).default;
    await fetch(N8N_REFERRAL_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        toolId,
        referralUrl: null,
        skip: true,
        submittedAt: new Date().toISOString()
      })
    });

    res.send(`
      <!DOCTYPE html>
      <html lang="en">
      <head><meta charset="UTF-8"><title>Skipped</title>
      <style>body{font-family:-apple-system,sans-serif;max-width:400px;margin:80px auto;text-align:center;padding:20px;}</style>
      </head>
      <body>
        <h1 style="color:#4f46e5;">👍 Got it!</h1>
        <p>The post will go live with a direct link instead of a referral link.</p>
        <p style="margin-top:20px;color:#9ca3af;font-size:13px;">You can close this tab.</p>
      </body>
      </html>
    `);
  } catch (err) {
    res.status(500).send('Something went wrong. Please reply to the email instead.');
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`channel-api running on port ${PORT}`);
});
