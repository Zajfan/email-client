import sqlite3 from 'sqlite3';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dbPath = join(__dirname, 'inboxclean.db');

// Enable verbose mode to catch queries during development
const sqlite = sqlite3.verbose();
const db = new sqlite.Database(dbPath);

// Helper functions to wrap sqlite3 in Promises
export const run = (sql, params = []) => {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) return reject(err);
      resolve({ id: this.lastID, changes: this.changes });
    });
  });
};

export const query = (sql, params = []) => {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) return reject(err);
      resolve(rows);
    });
  });
};

export const get = (sql, params = []) => {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) return reject(err);
      resolve(row);
    });
  });
};

// Initialize DB schema
export const initDatabase = async () => {
  // 1. Create emails table
  await run(`
    CREATE TABLE IF NOT EXISTS emails (
      id TEXT PRIMARY KEY,
      thread_id TEXT,
      sender TEXT,
      sender_email TEXT,
      recipient TEXT,
      subject TEXT,
      snippet TEXT,
      date INTEGER,
      size INTEGER,
      labels TEXT,
      category TEXT
    )
  `);

  // Indexing for faster queries
  await run(`CREATE INDEX IF NOT EXISTS idx_emails_date ON emails(date)`);
  await run(`CREATE INDEX IF NOT EXISTS idx_emails_sender_email ON emails(sender_email)`);
  await run(`CREATE INDEX IF NOT EXISTS idx_emails_category ON emails(category)`);

  // 2. Create rules table
  await run(`
    CREATE TABLE IF NOT EXISTS rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT,
      field TEXT,        -- 'sender', 'subject', 'age_days', 'size_kb', 'category'
      operator TEXT,     -- 'contains', 'equals', 'older_than', 'larger_than'
      value TEXT,        -- e.g. 'linkedin.com', '30', '500'
      action TEXT,       -- 'delete' (trash), 'archive', 'mark_read'
      active INTEGER DEFAULT 1
    )
  `);

  // 3. Create sync state table
  await run(`
    CREATE TABLE IF NOT EXISTS sync_state (
      key TEXT PRIMARY KEY,
      value TEXT
    )
  `);

  console.log('Database initialized successfully.');
};

// --- Email Data Access Methods ---

export const saveEmails = async (emailsList) => {
  const statement = `
    INSERT OR REPLACE INTO emails (id, thread_id, sender, sender_email, recipient, subject, snippet, date, size, labels, category)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;
  
  // Use a transaction for bulk insertion speed
  return new Promise((resolve, reject) => {
    db.serialize(() => {
      db.run('BEGIN TRANSACTION');
      const stmt = db.prepare(statement);
      
      for (const email of emailsList) {
        stmt.run([
          email.id,
          email.threadId,
          email.sender,
          email.senderEmail,
          email.recipient,
          email.subject,
          email.snippet,
          email.date,
          email.size,
          JSON.stringify(email.labels || []),
          email.category
        ], (err) => {
          if (err) console.error('Error saving email:', email.id, err);
        });
      }
      
      stmt.finalize();
      db.run('COMMIT', (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  });
};

export const deleteEmailsFromDb = async (ids) => {
  if (!ids || ids.length === 0) return;
  const placeholders = ids.map(() => '?').join(',');
  await run(`DELETE FROM emails WHERE id IN (${placeholders})`, ids);
};

export const updateEmailLabelsInDb = async (id, labels) => {
  await run(`UPDATE emails SET labels = ? WHERE id = ?`, [JSON.stringify(labels), id]);
};

export const clearCacheDb = async () => {
  await run('DELETE FROM emails');
  await run('DELETE FROM sync_state');
};


// --- Stats Querying ---

export const getStats = async () => {
  const total = await get('SELECT COUNT(*) as count FROM emails');
  
  const categories = await query(`
    SELECT category, COUNT(*) as count 
    FROM emails 
    GROUP BY category
  `);
  
  const senders = await query(`
    SELECT sender, sender_email, COUNT(*) as count 
    FROM emails 
    GROUP BY sender_email 
    ORDER BY count DESC 
    LIMIT 15
  `);

  const unread = await get(`
    SELECT COUNT(*) as count 
    FROM emails 
    WHERE labels LIKE '%"UNREAD"%'
  `);

  const totalSize = await get('SELECT SUM(size) as size FROM emails');

  return {
    total: total.count,
    unread: unread.count,
    totalSize: totalSize.size || 0,
    categories: categories.reduce((acc, row) => {
      acc[row.category || 'UNKNOWN'] = row.count;
      return acc;
    }, {}),
    topSenders: senders
  };
};

export const getEmails = async (options = {}) => {
  const {
    page = 1,
    limit = 50,
    search = '',
    senderEmail = '',
    category = '',
    unread = null,
    sortBy = 'date',
    sortOrder = 'DESC'
  } = options;

  const offset = (page - 1) * limit;
  let whereClauses = [];
  const params = [];

  if (search) {
    whereClauses.push('(subject LIKE ? OR snippet LIKE ? OR sender LIKE ? OR sender_email LIKE ?)');
    const searchTerm = `%${search}%`;
    params.push(searchTerm, searchTerm, searchTerm, searchTerm);
  }

  if (senderEmail) {
    whereClauses.push('sender_email = ?');
    params.push(senderEmail);
  }

  if (category) {
    whereClauses.push('category = ?');
    params.push(category);
  }

  if (unread !== null && unread !== '') {
    if (unread === 'true' || unread === true || unread === 1 || unread === '1') {
      whereClauses.push('labels LIKE \'%"UNREAD"%\'');
    } else {
      whereClauses.push('labels NOT LIKE \'%"UNREAD"%\'');
    }
  }

  const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

  // Validate sorting options to prevent SQL injection
  const validSortFields = ['date', 'size', 'sender', 'subject'];
  const finalSortBy = validSortFields.includes(sortBy) ? sortBy : 'date';
  const finalSortOrder = sortOrder.toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

  const emailsQuery = `
    SELECT * FROM emails
    ${whereSql}
    ORDER BY ${finalSortBy} ${finalSortOrder}
    LIMIT ? OFFSET ?
  `;
  
  const countQuery = `
    SELECT COUNT(*) as count FROM emails
    ${whereSql}
  `;

  const emails = await query(emailsQuery, [...params, parseInt(limit), parseInt(offset)]);
  const countRow = await get(countQuery, params);
  const total = countRow.count;

  // Format labels back to Javascript array
  const formattedEmails = emails.map(e => ({
    ...e,
    labels: JSON.parse(e.labels || '[]')
  }));

  return {
    emails: formattedEmails,
    total,
    page: parseInt(page),
    pages: Math.ceil(total / limit)
  };
};

