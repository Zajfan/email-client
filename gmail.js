import fs from 'fs';
import { google } from 'googleapis';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import * as db from './database.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const TOKEN_PATH = join(__dirname, 'token.json');
const CREDENTIALS_PATH = join(__dirname, 'credentials.json');

// OAuth2 scopes required: Read, modify, trash emails
const SCOPES = [
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/gmail.labels'
];

let oauth2Client = null;

// Initialize OAuth2 client from credentials.json
export const getOAuth2Client = () => {
  if (oauth2Client) return oauth2Client;

  if (!fs.existsSync(CREDENTIALS_PATH)) {
    throw new Error('credentials_missing');
  }

  const credentials = JSON.parse(fs.readFileSync(CREDENTIALS_PATH, 'utf-8'));
  const keyType = credentials.web ? 'web' : 'installed';
  const keys = credentials[keyType];
  
  if (!keys) {
    throw new Error('Invalid credentials.json format');
  }

  // Use the first redirect URI or fallback to a standard local port
  const redirectUri = keys.redirect_uris[0] || 'http://localhost:3000/oauth2callback';

  oauth2Client = new google.auth.OAuth2(
    keys.client_id,
    keys.client_secret,
    redirectUri
  );

  return oauth2Client;
};

// Check if we already have an authorized token.json
export const isAuthorized = () => {
  try {
    if (!fs.existsSync(TOKEN_PATH)) return false;
    const tokens = JSON.parse(fs.readFileSync(TOKEN_PATH, 'utf-8'));
    const client = getOAuth2Client();
    client.setCredentials(tokens);
    return true;
  } catch (err) {
    console.error('Error verifying authorization status:', err);
    return false;
  }
};

// Get the Google Auth URL for the user to visit
export const getAuthUrl = () => {
  const client = getOAuth2Client();
  return client.generateAuthUrl({
    access_type: 'offline',
    scope: SCOPES,
    prompt: 'consent' // Forces consent screen so we always get a refresh token
  });
};

// Exchange auth code for tokens and save them
export const saveCredentialsFromCode = async (code) => {
  const client = getOAuth2Client();
  const { tokens } = await client.getToken(code);
  client.setCredentials(tokens);
  fs.writeFileSync(TOKEN_PATH, JSON.stringify(tokens, null, 2));
  console.log('Token stored in token.json');
  return tokens;
};

// Retrieve a configured Gmail API Client instance
export const getGmailClient = () => {
  const client = getOAuth2Client();
  // Ensure token is loaded
  if (fs.existsSync(TOKEN_PATH)) {
    const tokens = JSON.parse(fs.readFileSync(TOKEN_PATH, 'utf-8'));
    client.setCredentials(tokens);
  } else {
    throw new Error('Unauthorized. Run OAuth flow first.');
  }

  // Listening for token refreshes and saving the updated token
  client.on('tokens', (newTokens) => {
    try {
      const existing = fs.existsSync(TOKEN_PATH) ? JSON.parse(fs.readFileSync(TOKEN_PATH, 'utf-8')) : {};
      const updated = { ...existing, ...newTokens };
      fs.writeFileSync(TOKEN_PATH, JSON.stringify(updated, null, 2));
      console.log('OAuth access token auto-refreshed and saved.');
    } catch (e) {
      console.error('Failed to save refreshed token:', e);
    }
  });

  return google.gmail({ version: 'v1', auth: client });
};

// Parse sender name and email from "From" header
const parseFromHeader = (fromValue) => {
  if (!fromValue) {
    return { sender: 'Unknown Sender', senderEmail: 'unknown@example.com' };
  }
  const match = fromValue.match(/(.*?)<([^>]+)>/);
  if (match) {
    return {
      sender: match[1].replace(/["']/g, '').trim() || match[2].trim(),
      senderEmail: match[2].trim().toLowerCase()
    };
  }
  return {
    sender: fromValue.trim(),
    senderEmail: fromValue.trim().toLowerCase()
  };
};

const getHeader = (headers, name) => {
  const header = headers.find(h => h.name.toLowerCase() === name.toLowerCase());
  return header ? header.value : '';
};

const extractCategory = (labelIds) => {
  if (!labelIds) return 'PRIMARY';
  const categoryLabel = labelIds.find(l => l.startsWith('CATEGORY_'));
  if (categoryLabel) {
    return categoryLabel.replace('CATEGORY_', '');
  }
  return 'PRIMARY';
};

// Fetch and sync all messages in incremental/full fashion
export const syncEmails = async (onProgress) => {
  const gmail = getGmailClient();
  let allMessageIds = [];
  let pageToken = null;

  onProgress({ status: 'fetching_list', message: 'Retrieving email list from Gmail...' });

  // 1. Fetch all message headers list (can specify maxResults up to 500 per call)
  do {
    const response = await gmail.users.messages.list({
      userId: 'me',
      maxResults: 500,
      pageToken: pageToken
    });

    if (response.data.messages) {
      allMessageIds.push(...response.data.messages);
    }
    pageToken = response.data.nextPageToken;
  } while (pageToken);

  console.log(`Total messages in Gmail account: ${allMessageIds.length}`);

  // 2. Load what we currently have in DB
  const dbEmails = await db.query('SELECT id, labels FROM emails');
  const dbEmailsMap = new Map(dbEmails.map(e => [e.id, JSON.parse(e.labels)]));

  // Determine emails to fetch, delete, and update labels
  const gmailIdsSet = new Set(allMessageIds.map(m => m.id));

  // A. Local emails no longer in Gmail (deleted on Gmail)
  const idsToDelete = [];
  for (const dbId of dbEmailsMap.keys()) {
    if (!gmailIdsSet.has(dbId)) {
      idsToDelete.push(dbId);
    }
  }

  if (idsToDelete.length > 0) {
    console.log(`Deleting ${idsToDelete.length} stale emails from local cache...`);
    await db.deleteEmailsFromDb(idsToDelete);
  }

  // B. Gmail emails not in local cache (new emails to fetch)
  const idsToFetch = allMessageIds.filter(m => !dbEmailsMap.has(m.id)).map(m => m.id);
  const totalToFetch = idsToFetch.length;

  console.log(`New emails to fetch: ${totalToFetch}`);

  if (totalToFetch > 0) {
    onProgress({ status: 'syncing_emails', total: totalToFetch, current: 0, message: `Caching ${totalToFetch} new emails...` });

    const CONCURRENCY_LIMIT = 40; // Fetch 40 messages in parallel
    for (let i = 0; i < totalToFetch; i += CONCURRENCY_LIMIT) {
      const chunk = idsToFetch.slice(i, i + CONCURRENCY_LIMIT);
      
      const emailDetails = await Promise.all(
        chunk.map(async (id) => {
          try {
            const msg = await gmail.users.messages.get({
              userId: 'me',
              id: id,
              format: 'metadata',
              metadataHeaders: ['Subject', 'From', 'To', 'Date']
            });

            const headers = msg.data.payload.headers || [];
            const dateStr = msg.data.internalDate; // unix timestamp in ms
            const fromValue = getHeader(headers, 'From');
            const { sender, senderEmail } = parseFromHeader(fromValue);
            
            return {
              id: msg.data.id,
              threadId: msg.data.threadId,
              sender,
              senderEmail,
              recipient: getHeader(headers, 'To'),
              subject: getHeader(headers, 'Subject') || '(No Subject)',
              snippet: msg.data.snippet || '',
              date: parseInt(dateStr, 10),
              size: msg.data.sizeEstimate || 0,
              labels: msg.data.labelIds || [],
              category: extractCategory(msg.data.labelIds)
            };
          } catch (err) {
            console.error(`Failed to fetch metadata for message ID ${id}:`, err.message);
            return null;
          }
        })
      );

      const validEmails = emailDetails.filter(e => e !== null);
      if (validEmails.length > 0) {
        await db.saveEmails(validEmails);
      }

      onProgress({ 
        status: 'syncing_emails', 
        total: totalToFetch, 
        current: Math.min(i + CONCURRENCY_LIMIT, totalToFetch),
        message: `Synced ${Math.min(i + CONCURRENCY_LIMIT, totalToFetch)} / ${totalToFetch} new emails...`
      });
    }
  }

  onProgress({ status: 'completed', message: 'Synchronization complete.' });
  return { fetched: totalToFetch, deleted: idsToDelete.length };
};

// Trash multiple messages on Gmail
export const trashEmailsOnGmail = async (ids) => {
  const gmail = getGmailClient();
  console.log(`Trashing ${ids.length} messages on Gmail...`);
  
  // Gmail API requires trashing message-by-message or using batchModify
  // batchModify is much more efficient than hitting API for individual trashing!
  try {
    await gmail.users.messages.batchModify({
      userId: 'me',
      requestBody: {
        ids: ids,
        addLabelIds: ['TRASH'],
        removeLabelIds: ['INBOX', 'SPAM']
      }
    });
    // Now delete locally
    await db.deleteEmailsFromDb(ids);
    console.log(`Successfully trashed ${ids.length} emails.`);
  } catch (err) {
    console.error('Error bulk trashing emails on Gmail:', err);
    throw err;
  }
};

// Archive messages (remove INBOX label) on Gmail
export const archiveEmailsOnGmail = async (ids) => {
  const gmail = getGmailClient();
  try {
    await gmail.users.messages.batchModify({
      userId: 'me',
      requestBody: {
        ids: ids,
        removeLabelIds: ['INBOX']
      }
    });
    // Update labels in local cache
    for (const id of ids) {
      const email = await db.get('SELECT labels FROM emails WHERE id = ?', [id]);
      if (email) {
        const labels = JSON.parse(email.labels).filter(l => l !== 'INBOX');
        await db.updateEmailLabelsInDb(id, labels);
      }
    }
  } catch (err) {
    console.error('Error bulk archiving emails on Gmail:', err);
    throw err;
  }
};

// Mark emails as read (remove UNREAD label) on Gmail
export const markEmailsReadOnGmail = async (ids) => {
  const gmail = getGmailClient();
  try {
    await gmail.users.messages.batchModify({
      userId: 'me',
      requestBody: {
        ids: ids,
        removeLabelIds: ['UNREAD']
      }
    });
    // Update local cache
    for (const id of ids) {
      const email = await db.get('SELECT labels FROM emails WHERE id = ?', [id]);
      if (email) {
        const labels = JSON.parse(email.labels).filter(l => l !== 'UNREAD');
        await db.updateEmailLabelsInDb(id, labels);
      }
    }
  } catch (err) {
    console.error('Error marking emails read on Gmail:', err);
    throw err;
  }
};
