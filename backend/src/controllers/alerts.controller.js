const pool = require('../config/db');

const getAll = async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT a.*, s.name as service_name FROM alerts a LEFT JOIN services s ON a.service_id=s.id ORDER BY a.created_at DESC LIMIT 100'
    );
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
};

const acknowledge = async (req, res) => {
  try {
    const { rows } = await pool.query(
      "UPDATE alerts SET status='acknowledged', acknowledged_at=NOW() WHERE id=$1 RETURNING *",
      [req.params.id]
    );
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
};

const resolve = async (req, res) => {
  try {
    const { rows } = await pool.query(
      "UPDATE alerts SET status='resolved', resolved_at=NOW() WHERE id=$1 RETURNING *",
      [req.params.id]
    );
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
};

const create = async (req, res) => {
  const { service_id, title, message, severity, plain_english, business_impact } = req.body;
  try {
    const { rows } = await pool.query(
      'INSERT INTO alerts (service_id,title,message,severity,plain_english,business_impact) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
      [service_id, title, message, severity || 'medium', plain_english, business_impact]
    );
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
};

module.exports = { getAll, acknowledge, resolve, create };
