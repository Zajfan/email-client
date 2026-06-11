import express from 'express';
import path from 'path';
import fs from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import * as db from './database.js';
import * as gmail from './gmail.js';
import * as rules from './rules.js';

dotenv.config();

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(join(__dirname, 'public')));

// Initialize database before starting server
try {
  await db.initDatabase();
} catch (err) {
  console.error('Failed to initialize database:', err);
  process.exit(1);
}

// --- Auth Endpoints ---

// Check authentication status
app.get('/api/auth/status', (req, res) => {
  const credentialsPath = join(__dirname, 'credentials.json');
  if (!fs.existsSync(credentialsPath)) {
    return res.json({ 
      status: 'no_credentials',
      message: 'Please place your downloaded "credentials.json" in the application root directory.'
    });
  }

  try {
    if (gmail.isAuthorized()) {
      return res.json({ status: 'authorized' });
    } else {
      return res.json({ 
        status: 'unauthorized', 
        authUrl: gmail.getAuthUrl()
      });
    }
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// OAuth Callback handler
app.get('/oauth2callback', async (req, res) => {
  const { code } = req.query;
  if (!code) {
    return res.status(400).send('Authentication code is missing from callback.');
  }

  try {
    await gmail.saveCredentialsFromCode(code);
    // Redirect user back to home page
    res.redirect('/');
  } catch (err) {
    console.error('Error in OAuth callback:', err);
    res.status(500).send(`Authentication failed: ${err.message}`);
  }
});

// --- Email Endpoints ---

// Get paginated and filtered emails
app.get('/api/emails', async (req, res) => {
  try {
    const data = await db.getEmails(req.query);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Sync emails in real-time using Server-Sent Events (SSE)
app.get('/api/sync/stream', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const onProgress = (data) => {
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  try {
    if (!gmail.isAuthorized()) {
      res.write(`data: ${JSON.stringify({ status: 'error', message: 'Not authorized. Please authenticate first.' })}\n\n`);
      return res.end();
    }
    const result = await gmail.syncEmails(onProgress);
    res.write(`data: ${JSON.stringify({ status: 'completed', message: 'Sync complete!', result })}\n\n`);
  } catch (err) {
    console.error('Error during email sync:', err);
    res.write(`data: ${JSON.stringify({ status: 'error', message: err.message })}\n\n`);
  } finally {
    res.end();
  }
});

// Batch operation on emails
app.post('/api/emails/batch', async (req, res) => {
  const { ids, action } = req.body;
  if (!ids || !Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: 'Missing or invalid email ids' });
  }

  try {
    if (action === 'delete') {
      await gmail.trashEmailsOnGmail(ids);
    } else if (action === 'archive') {
      await gmail.archiveEmailsOnGmail(ids);
    } else if (action === 'mark_read') {
      await gmail.markEmailsReadOnGmail(ids);
    } else {
      return res.status(400).json({ error: `Unsupported action: ${action}` });
    }

    res.json({ success: true, count: ids.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Clear cached emails and sync state
app.post('/api/cache/clear', async (req, res) => {
  try {
    await db.clearCacheDb();
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- Stats Endpoints ---


app.get('/api/stats', async (req, res) => {
  try {
    const stats = await db.getStats();
    res.json(stats);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- Rule Endpoints ---

// Get all rules
app.get('/api/rules', async (req, res) => {
  try {
    const rulesList = await db.query('SELECT * FROM rules ORDER BY id DESC');
    res.json(rulesList);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Create a new rule
app.post('/api/rules', async (req, res) => {
  const { name, field, operator, value, action } = req.body;
  if (!name || !field || !operator || !value || !action) {
    return res.status(400).json({ error: 'Missing required rule parameters' });
  }

  try {
    const result = await db.run(
      'INSERT INTO rules (name, field, operator, value, action, active) VALUES (?, ?, ?, ?, ?, 1)',
      [name, field, operator, value, action]
    );
    res.json({ success: true, id: result.id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Toggle rule active status or edit rule
app.put('/api/rules/:id', async (req, res) => {
  const { id } = req.params;
  const { active, name, field, operator, value, action } = req.body;
  
  try {
    if (active !== undefined && name === undefined) {
      // Simple active toggle
      await db.run('UPDATE rules SET active = ? WHERE id = ?', [active ? 1 : 0, id]);
    } else {
      // Full edit
      await db.run(
        'UPDATE rules SET name = ?, field = ?, operator = ?, value = ?, action = ?, active = ? WHERE id = ?',
        [name, field, operator, value, action, active ? 1 : 0, id]
      );
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete a rule
app.delete('/api/rules/:id', async (req, res) => {
  const { id } = req.params;
  try {
    await db.run('DELETE FROM rules WHERE id = ?', [id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Dry-run a rule configuration
app.post('/api/rules/dryrun', async (req, res) => {
  try {
    const result = await rules.dryRunRule(req.body);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Run rules (either a single rule or all active rules)
app.post('/api/rules/apply', async (req, res) => {
  const { ruleId } = req.body;
  try {
    if (ruleId) {
      const result = await rules.applyRule(ruleId);
      res.json({ success: true, results: [{ ruleId, count: result.count, success: true }] });
    } else {
      const results = await rules.applyAllRules();
      res.json({ success: true, results });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Catch-all to serve index.html for unknown routes
app.get('*', (req, res) => {
  res.sendFile(join(__dirname, 'public', 'index.html'));
});

// Start Express Server
app.listen(PORT, () => {
  console.log(`InboxClean Server is running at http://localhost:${PORT}`);
});
