const pool = require('../config/db');

const getAll = async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM incidents ORDER BY created_at DESC LIMIT 50');
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
};

const getById = async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM incidents WHERE id=$1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Incident not found' });
    const events = await pool.query('SELECT * FROM incident_events WHERE incident_id=$1 ORDER BY occurred_at ASC', [req.params.id]);
    res.json({ ...rows[0], timeline: events.rows });
  } catch (e) { res.status(500).json({ error: e.message }); }
};

const create = async (req, res) => {
  const { title, description, severity, affected_services, affected_users_count } = req.body;
  const plain = generatePlainEnglish(title, description, severity);
  const impact = generateBusinessImpact(title, affected_services);
  try {
    const { rows } = await pool.query(
      `INSERT INTO incidents (title,description,plain_english_summary,business_impact,severity,affected_services,affected_users_count,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [title, description, plain, impact, severity || 'medium', affected_services || [], affected_users_count || 0, req.user.userId]
    );
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
};

const update = async (req, res) => {
  const fields = ['title','description','severity','status','root_cause','resolution','affected_users_count'];
  const updates = [];
  const values = [];
  let i = 1;
  fields.forEach(f => { if (req.body[f] !== undefined) { updates.push(`${f}=$${i++}`); values.push(req.body[f]); } });
  if (req.body.status === 'resolved') { updates.push(`resolved_at=$${i++}`); values.push(new Date()); }
  updates.push(`updated_at=$${i++}`); values.push(new Date());
  values.push(req.params.id);
  try {
    const { rows } = await pool.query(`UPDATE incidents SET ${updates.join(',')} WHERE id=$${i} RETURNING *`, values);
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
};

const addEvent = async (req, res) => {
  const { message, event_type, plain_english, metadata } = req.body;
  try {
    const { rows } = await pool.query(
      'INSERT INTO incident_events (incident_id,event_type,message,plain_english,metadata) VALUES ($1,$2,$3,$4,$5) RETURNING *',
      [req.params.id, event_type || 'update', message, plain_english, metadata || {}]
    );
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
};

const getStats = async (req, res) => {
  try {
    const total = await pool.query('SELECT COUNT(*) FROM incidents');
    const open = await pool.query("SELECT COUNT(*) FROM incidents WHERE status='open'");
    const critical = await pool.query("SELECT COUNT(*) FROM incidents WHERE severity='critical' AND status!='resolved'");
    const resolved_today = await pool.query("SELECT COUNT(*) FROM incidents WHERE status='resolved' AND resolved_at > NOW()-INTERVAL '24h'");
    res.json({
      total: +total.rows[0].count,
      open: +open.rows[0].count,
      critical: +critical.rows[0].count,
      resolved_today: +resolved_today.rows[0].count
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
};

function generatePlainEnglish(title, description, severity) {
  const map = {
    critical: 'This is a critical issue that is severely impacting users right now.',
    high: 'This is a serious issue affecting a significant number of users.',
    medium: 'This issue is causing some disruption but the system is partially functional.',
    low: 'This is a minor issue with limited user impact.',
    info: 'This is an informational notice with no immediate user impact.'
  };
  return `${map[severity] || map.medium} ${description || title}`;
}

function generateBusinessImpact(title, services) {
  const impacts = {
    auth: 'Users may not be able to log in to the platform.',
    payment: 'Customers may experience issues completing purchases or transactions.',
    database: 'Data retrieval and storage operations may be slow or unavailable.',
    cache: 'Application performance may be degraded due to slower data access.',
    cdn: 'Users may experience slow page loads or missing assets.',
    notification: 'Email and push notifications may be delayed or not delivered.',
    analytics: 'Reporting and analytics data may be temporarily unavailable.',
    storage: 'File uploads and downloads may be affected.'
  };
  const lower = title.toLowerCase();
  for (const [key, val] of Object.entries(impacts)) {
    if (lower.includes(key)) return val;
  }
  return 'Some platform features may be temporarily unavailable or degraded.';
}

module.exports = { getAll, getById, create, update, addEvent, getStats };
