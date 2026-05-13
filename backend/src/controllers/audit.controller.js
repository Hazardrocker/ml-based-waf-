const pool = require('../config/db');

const getLogs = async (req, res) => {
  const { page = 1, limit = 50 } = req.query;
  const offset = (page - 1) * limit;
  try {
    const { rows } = await pool.query(
      `SELECT a.*, u.name as user_name, u.email as user_email
       FROM audit_logs a LEFT JOIN users u ON a.user_id=u.id
       ORDER BY a.created_at DESC LIMIT $1 OFFSET $2`,
      [limit, offset]
    );
    const count = await pool.query('SELECT COUNT(*) FROM audit_logs');
    res.json({ logs: rows, total: +count.rows[0].count, page: +page });
  } catch (e) { res.status(500).json({ error: e.message }); }
};

const log = async (userId, action, resource_type, resource_id, details, ip) => {
  try {
    await pool.query(
      'INSERT INTO audit_logs (user_id,action,resource_type,resource_id,details,ip_address) VALUES ($1,$2,$3,$4,$5,$6)',
      [userId, action, resource_type, resource_id, JSON.stringify(details), ip]
    );
  } catch {}
};

module.exports = { getLogs, log };
