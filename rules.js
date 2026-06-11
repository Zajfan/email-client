import * as db from './database.js';
import { trashEmailsOnGmail, archiveEmailsOnGmail, markEmailsReadOnGmail } from './gmail.js';

// Convert a rule configuration into SQL conditions and parameters
export const buildRuleSql = (rule) => {
  let whereClause = '';
  const params = [];

  switch (rule.field) {
    case 'sender':
      if (rule.operator === 'contains') {
        whereClause = '(sender_email LIKE ? OR sender LIKE ?)';
        params.push(`%${rule.value}%`, `%${rule.value}%`);
      } else {
        whereClause = 'sender_email = ?';
        params.push(rule.value.trim().toLowerCase());
      }
      break;
      
    case 'subject':
      if (rule.operator === 'contains') {
        whereClause = 'subject LIKE ?';
        params.push(`%${rule.value}%`);
      } else {
        whereClause = 'subject = ?';
        params.push(rule.value);
      }
      break;
      
    case 'age_days':
      const days = parseInt(rule.value, 10);
      if (isNaN(days)) throw new Error('Age must be a number of days');
      const ageMs = days * 24 * 60 * 60 * 1000;
      const cutoffTime = Date.now() - ageMs;
      whereClause = 'date < ?';
      params.push(cutoffTime);
      break;
      
    case 'size_kb':
      const sizeKb = parseInt(rule.value, 10);
      if (isNaN(sizeKb)) throw new Error('Size must be a number of KB');
      const sizeBytes = sizeKb * 1024;
      whereClause = 'size > ?';
      params.push(sizeBytes);
      break;
      
    case 'category':
      whereClause = 'category = ?';
      params.push(rule.value.toUpperCase());
      break;
      
    default:
      throw new Error(`Unsupported field: ${rule.field}`);
  }

  return { whereClause, params };
};

// Preview the effects of a rule (without running it)
export const dryRunRule = async (rule) => {
  const { whereClause, params } = buildRuleSql(rule);
  
  const countRow = await db.get(`SELECT COUNT(*) as count FROM emails WHERE ${whereClause}`, params);
  const sampleEmails = await db.query(
    `SELECT id, sender, sender_email, subject, date, size, category 
     FROM emails 
     WHERE ${whereClause} 
     ORDER BY date DESC 
     LIMIT 10`, 
    params
  );
  
  return {
    count: countRow.count,
    sample: sampleEmails
  };
};

// Apply a single rule: execute action in Gmail & update DB cache
export const applyRule = async (ruleId) => {
  const rule = await db.get('SELECT * FROM rules WHERE id = ?', [ruleId]);
  if (!rule) throw new Error('Rule not found');
  
  const { whereClause, params } = buildRuleSql(rule);
  
  // Find matching message IDs
  const matchingEmails = await db.query(`SELECT id FROM emails WHERE ${whereClause}`, params);
  const ids = matchingEmails.map(e => e.id);
  
  if (ids.length === 0) {
    return { count: 0 };
  }

  console.log(`Applying rule "${rule.name}" (${rule.action}) to ${ids.length} emails...`);

  if (rule.action === 'delete') {
    await trashEmailsOnGmail(ids);
  } else if (rule.action === 'archive') {
    await archiveEmailsOnGmail(ids);
  } else if (rule.action === 'mark_read') {
    await markEmailsReadOnGmail(ids);
  } else {
    throw new Error(`Unsupported action: ${rule.action}`);
  }

  return { count: ids.length };
};

// Run all active rules in order
export const applyAllRules = async () => {
  const activeRules = await db.query('SELECT id, name FROM rules WHERE active = 1');
  const results = [];
  
  for (const rule of activeRules) {
    try {
      const { count } = await applyRule(rule.id);
      results.push({ ruleId: rule.id, name: rule.name, count, success: true });
    } catch (err) {
      console.error(`Failed to apply rule "${rule.name}":`, err);
      results.push({ ruleId: rule.id, name: rule.name, count: 0, success: false, error: err.message });
    }
  }
  
  return results;
};
