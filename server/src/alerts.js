/**
 * Proactive Notifications System
 * Pushes alerts when research finds high-value opportunities
 */

import { all, run, get } from './db.js';
import { broadcast } from './events.js';
import { config } from './config.js';

const ALERT_TYPES = [
  'high_value_idea',
  'research_breakthrough',
  'market_opportunity',
  'skill_gap',
  'budget_warning',
  'autonomy_milestone',
  'memory_milestone',
];

/** Initialize alert tables */
function initAlertTables() {
  run(`
    CREATE TABLE IF NOT EXISTS proactive_alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      source TEXT NOT NULL,
      data TEXT DEFAULT '{}',
      read INTEGER DEFAULT 0,
      created_at INTEGER NOT NULL
    )
  `);

  run(`CREATE INDEX IF NOT EXISTS idx_proactive_alerts_type ON proactive_alerts(type)`);
  run(`CREATE INDEX IF NOT EXISTS idx_proactive_alerts_read ON proactive_alerts(read)`);
  run(`CREATE INDEX IF NOT EXISTS idx_proactive_alerts_created ON proactive_alerts(created_at DESC)`);

  console.log('[Alerts] Proactive alert tables initialized');
}

/** Create a proactive alert */
function createAlert(
  type,
  title,
  body,
  source,
  data = {}
) {
  const now = Date.now();
  
  run(
    `INSERT INTO proactive_alerts (type, title, body, source, data, read, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?)`,
    [type, title, body, source, JSON.stringify(data), now]
  );
  
  const alert = get('SELECT last_insert_rowid() as id');
  const alertId = alert.id;
  
  // Broadcast to connected clients
  broadcast('proactive_alert', {
    id: alertId,
    type,
    title,
    body,
    source,
    data,
    created_at: now,
  });
  
  console.log(`[Alerts] Created ${type} alert: ${title}`);
  return alertId;
}

/** Get unread alerts */
function getUnreadAlerts(limit = 50) {
  return all(
    `SELECT * FROM proactive_alerts WHERE read = 0 ORDER BY created_at DESC LIMIT ?`,
    [limit]
  );
}

/** Get all alerts */
function getAllAlerts(limit = 100, offset = 0) {
  return all(
    `SELECT * FROM proactive_alerts ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    [limit, offset]
  );
}

/** Mark alert as read */
function markAlertRead(id) {
  run('UPDATE proactive_alerts SET read = 1 WHERE id = ?', [id]);
}

/** Mark all alerts as read */
function markAllAlertsRead() {
  run('UPDATE proactive_alerts SET read = 1 WHERE read = 0');
}

/** Delete an alert */
function deleteAlert(id) {
  run('DELETE FROM proactive_alerts WHERE id = ?', [id]);
}

/** Check for high-value opportunities in research */
async function checkResearchOpportunities(researchId) {
  const research = get('SELECT * FROM research WHERE id = ?', [researchId]);
  if (!research) return [];

  const alertIds = [];
  const summary = (research.summary || '').toLowerCase();
  const topic = (research.topic || '').toLowerCase();

  // High-value keywords
  const highValueKeywords = [
    { keyword: 'profitable', type: 'high_value_idea', threshold: 1 },
    { keyword: 'revenue', type: 'market_opportunity', threshold: 2 },
    { keyword: 'passive income', type: 'high_value_idea', threshold: 1 },
    { keyword: 'scalable', type: 'market_opportunity', threshold: 2 },
    { keyword: 'low competition', type: 'market_opportunity', threshold: 1 },
    { keyword: 'underserved', type: 'market_opportunity', threshold: 1 },
    { keyword: 'emerging market', type: 'market_opportunity', threshold: 1 },
    { keyword: 'high margin', type: 'high_value_idea', threshold: 1 },
    { keyword: 'recurring revenue', type: 'high_value_idea', threshold: 1 },
    { keyword: 'automation', type: 'skill_gap', threshold: 2 },
  ];

  for (const { keyword, type, threshold } of highValueKeywords) {
    const count = (summary.match(new RegExp(keyword, 'g')) || []).length;
    if (count >= threshold) {
      const id = createAlert(
        type,
        `Research opportunity: ${keyword}`,
        `Found "${keyword}" ${count}x in research on "${research.topic}". This could indicate a valuable opportunity.`,
        'research_analyzer',
        { researchId, keyword, count, topic: research.topic }
      );
      alertIds.push(id);
    }
  }

  return alertIds;
}

/** Check for autonomy milestones */
async function checkAutonomyMilestones() {
  const alertIds = [];
  
  // Check total research count
  const researchCount = get('SELECT COUNT(*) as count FROM research WHERE archived = 0')?.count || 0;
  const milestones = [10, 25, 50, 100, 250, 500, 1000];
  
  for (const milestone of milestones) {
    const existing = get('SELECT id FROM proactive_alerts WHERE type = ? AND data LIKE ? AND read = 0', 
      ['autonomy_milestone', `%"milestone":${milestone}%`]);
    if (!existing && researchCount >= milestone) {
      const id = createAlert(
        'autonomy_milestone',
        `Research milestone: ${milestone} topics`,
        `Soso has researched ${researchCount} topics! This is a significant milestone in autonomous learning.`,
        'autonomy_tracker',
        { milestone, totalResearch: researchCount }
      );
      alertIds.push(id);
    }
  }

  // Check ideas filed
  const ideaCount = get('SELECT COUNT(*) as count FROM ideas WHERE archived = 0')?.count || 0;
  const ideaMilestones = [5, 10, 25, 50, 100];
  
  for (const milestone of ideaMilestones) {
    const existing = get('SELECT id FROM proactive_alerts WHERE type = ? AND data LIKE ? AND read = 0',
      ['autonomy_milestone', `%"milestone":${milestone}%`]);
    if (!existing && ideaCount >= milestone) {
      const id = createAlert(
        'autonomy_milestone',
        `Idea milestone: ${milestone} ideas filed`,
        `Soso has filed ${ideaCount} ideas! ${milestone} ideas milestone reached.`,
        'autonomy_tracker',
        { milestone, totalIdeas: ideaCount }
      );
      alertIds.push(id);
    }
  }

  return alertIds;
}

/** Check for budget warnings */
async function checkBudgetWarnings() {
  const alertIds = [];
  
  // This would check the quota system
  const { quotaAvailable, quotaResetHint } = await import('./quota.js');
  
  if (!quotaAvailable()) {
    const existing = get('SELECT id FROM proactive_alerts WHERE type = ? AND read = 0', ['budget_warning']);
    if (!existing) {
      const id = createAlert(
        'budget_warning',
        'Daily brain budget exhausted',
        `Soso has used the daily LLM budget (${config.llmDailyBudget}/day). Full capacity returns in ${quotaResetHint()}.`,
        'quota_monitor',
        { budget: config.llmDailyBudget, resetIn: quotaResetHint() }
      );
      alertIds.push(id);
    }
  }

  return alertIds;
}

/** Check for memory milestones */
async function checkMemoryMilestones() {
  const alertIds = [];
  
  const factCount = get('SELECT COUNT(*) as count FROM facts WHERE archived = 0')?.count || 0;
  const milestones = [100, 250, 500, 1000, 2500, 5000];
  
  for (const milestone of milestones) {
    const existing = get('SELECT id FROM proactive_alerts WHERE type = ? AND data LIKE ? AND read = 0',
      ['memory_milestone', `%"milestone":${milestone}%`]);
    if (!existing && factCount >= milestone) {
      const id = createAlert(
        'memory_milestone',
        `Memory milestone: ${milestone} facts stored`,
        `Soso now knows ${factCount} facts! Memory is growing.`,
        'memory_tracker',
        { milestone, totalFacts: factCount }
      );
      alertIds.push(id);
    }
  }

  return alertIds;
}

/** Run all proactive checks */
async function runProactiveChecks() {
  const allAlertIds = [];
  
  try {
    // Check autonomy milestones
    const autonomyAlerts = await checkAutonomyMilestones();
    allAlertIds.push(...autonomyAlerts);
    
    // Check memory milestones
    const memoryAlerts = await checkMemoryMilestones();
    allAlertIds.push(...memoryAlerts);
    
    // Check budget warnings
    const budgetAlerts = await checkBudgetWarnings();
    allAlertIds.push(...budgetAlerts);
    
    console.log(`[Alerts] Proactive checks completed: ${allAlertIds.length} new alerts`);
  } catch (err) {
    console.error('[Alerts] Proactive check error:', err.message);
  }
  
  return allAlertIds;
}

/** Schedule proactive checks */
function scheduleProactiveChecks(intervalMs = 5 * 60 * 1000) {
  // Run initial check
  runProactiveChecks().catch(console.error);
  
  // Schedule recurring checks
  return setInterval(() => {
    runProactiveChecks().catch(console.error);
  }, intervalMs);
}

initAlertTables();

export { 
  initAlertTables, 
  createAlert, 
  getUnreadAlerts, 
  getAllAlerts, 
  markAlertRead, 
  markAllAlertsRead, 
  deleteAlert, 
  checkResearchOpportunities, 
  checkAutonomyMilestones, 
  checkBudgetWarnings, 
  checkMemoryMilestones, 
  runProactiveChecks, 
  scheduleProactiveChecks 
};