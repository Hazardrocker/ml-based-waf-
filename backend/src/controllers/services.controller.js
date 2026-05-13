const pool = require('../config/db');

const getAll = async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM services ORDER BY name ASC');
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
};

const getById = async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM services WHERE id=$1', [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Service not found' });
    const metrics = await pool.query(
      'SELECT * FROM metrics WHERE service_id=$1 ORDER BY recorded_at DESC LIMIT 60',
      [req.params.id]
    );
    res.json({ ...rows[0], metrics: metrics.rows });
  } catch (e) { res.status(500).json({ error: e.message }); }
};

const getHealth = async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT s.id, s.name, s.status, s.uptime_percent, s.category, s.region,
             m.cpu_percent, m.memory_percent, m.api_response_ms, m.error_rate
      FROM services s
      LEFT JOIN LATERAL (
        SELECT * FROM metrics WHERE service_id=s.id ORDER BY recorded_at DESC LIMIT 1
      ) m ON true
      ORDER BY s.name
    `);
    const summary = {
      healthy: rows.filter(r => r.status === 'healthy').length,
      degraded: rows.filter(r => r.status === 'degraded').length,
      down: rows.filter(r => r.status === 'down').length,
      total: rows.length
    };
    res.json({ services: rows, summary });
  } catch (e) { res.status(500).json({ error: e.message }); }
};

const updateStatus = async (req, res) => {
  const { status, uptime_percent } = req.body;
  try {
    const { rows } = await pool.query(
      'UPDATE services SET status=$1, uptime_percent=$2, updated_at=NOW() WHERE id=$3 RETURNING *',
      [status, uptime_percent, req.params.id]
    );
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
};

module.exports = { getAll, getById, getHealth, updateStatus };
