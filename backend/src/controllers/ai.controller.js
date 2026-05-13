const pool = require('../config/db');

// Rule-based AI engine — no external API needed
const KNOWLEDGE_BASE = {
  patterns: [
    { match: ['payment','down','fail'], response: 'The payment service is currently experiencing issues. This means customers cannot complete purchases. The team is investigating the root cause, which is likely a database connection timeout or an upstream API failure. Estimated recovery: 15-30 minutes.' },
    { match: ['auth','login','fail'], response: 'The authentication service is having trouble. Users cannot log in right now. This is typically caused by high traffic, a database issue, or a configuration change. The team should check database connections and recent deployments.' },
    { match: ['database','latency','slow'], response: 'The database is responding slowly. This causes delays across all services that depend on it. Common causes include high query load, missing indexes, or insufficient memory. Consider scaling up or optimizing slow queries.' },
    { match: ['cpu','high','spike'], response: 'CPU usage is unusually high. This can cause slow responses or crashes. It is often caused by a traffic spike, an infinite loop in code, or a runaway process. The team should identify the top CPU-consuming processes.' },
    { match: ['memory','leak','oom'], response: 'The system is running out of memory. This will cause services to crash and restart. A memory leak in the application code is the most common cause. Restarting the affected service is a temporary fix while the root cause is investigated.' },
    { match: ['timeout','503','upstream'], response: 'A service is not responding within the expected time. Users see errors or loading failures. This is usually caused by an overloaded backend, network issues, or a crashed service. Check service health and network connectivity.' },
    { match: ['pod','crash','restart','kubernetes'], response: 'An application component keeps restarting. This is called a crash loop. It is usually caused by a configuration error, missing environment variables, or the application running out of memory. Check the application logs for the exact error.' },
    { match: ['disk','storage','full'], response: 'The disk is running out of space. This will prevent new data from being written and can crash services. Clean up old logs, increase disk size, or archive old data immediately.' },
    { match: ['network','latency','packet'], response: 'Network communication between services is slow or unreliable. This causes cascading delays across the platform. Check network infrastructure, DNS resolution, and inter-service connectivity.' },
    { match: ['resilience','score'], response: 'Your resilience score measures how well your system can handle and recover from failures. A score above 80 is good. Focus on improving backup readiness, adding redundancy, and reducing recovery time to increase your score.' },
  ],
  greetings: ['hello','hi','hey','help'],
  fallback: 'I can help you understand incidents, service health, and recovery steps. Try asking about a specific service, an active incident, or what a particular error means. I will explain it in plain English.'
};

const chat = async (req, res) => {
  const { message, incident_id, conversation_id } = req.body;
  if (!message) return res.status(400).json({ error: 'Message required' });

  const lower = message.toLowerCase();
  let response = '';

  // Check greetings
  if (KNOWLEDGE_BASE.greetings.some(g => lower.includes(g))) {
    response = 'Hello! I am your cloud resilience assistant. I can explain incidents in plain English, help you understand what is happening in your infrastructure, and guide you through recovery steps. What would you like to know?';
  } else {
    // Pattern matching
    for (const pattern of KNOWLEDGE_BASE.patterns) {
      if (pattern.match.some(word => lower.includes(word))) {
        response = pattern.response;
        break;
      }
    }

    // Check for incident context
    if (!response && incident_id) {
      try {
        const { rows } = await pool.query('SELECT * FROM incidents WHERE id=$1', [incident_id]);
        if (rows.length) {
          const inc = rows[0];
          response = `Regarding the "${inc.title}" incident: ${inc.plain_english_summary || inc.description}. Business impact: ${inc.business_impact || 'Some users may be affected.'}. Current status: ${inc.status}. Severity: ${inc.severity}.`;
        }
      } catch {}
    }

    if (!response) response = KNOWLEDGE_BASE.fallback;
  }

  // Save conversation
  try {
    await pool.query(
      'INSERT INTO ai_conversations (user_id,incident_id,role,content) VALUES ($1,$2,$3,$4)',
      [req.user.userId, incident_id || null, 'user', message]
    );
    await pool.query(
      'INSERT INTO ai_conversations (user_id,incident_id,role,content) VALUES ($1,$2,$3,$4)',
      [req.user.userId, incident_id || null, 'assistant', response]
    );
  } catch {}

  res.json({ response, timestamp: new Date().toISOString() });
};

const getHistory = async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT * FROM ai_conversations WHERE user_id=$1 ORDER BY created_at ASC LIMIT 100',
      [req.user.userId]
    );
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
};

module.exports = { chat, getHistory };
