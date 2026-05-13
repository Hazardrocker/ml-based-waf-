const pool = require('../config/db');

const getMetrics = async (req, res) => {
  const { service_id, range = '1h' } = req.query;
  const intervals = { '1h': '1 hour', '6h': '6 hours', '24h': '24 hours', '7d': '7 days' };
  const interval = intervals[range] || '1 hour';
  try {
    let query = `SELECT * FROM metrics WHERE recorded_at > NOW() - INTERVAL '${interval}' ORDER BY recorded_at ASC`;
    let params = [];
    if (service_id) {
      query = `SELECT * FROM metrics WHERE service_id=$1 AND recorded_at > NOW() - INTERVAL '${interval}' ORDER BY recorded_at ASC`;
      params = [service_id];
    }
    const { rows } = await pool.query(query, params);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
};

const getLatest = async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT DISTINCT ON (service_id) * FROM metrics ORDER BY service_id, recorded_at DESC
    `);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
};

const ingest = async (req, res) => {
  const { service_id, cpu_percent, memory_percent, disk_percent, network_latency_ms, api_response_ms, error_rate, requests_per_min } = req.body;
  try {
    const { rows } = await pool.query(
      `INSERT INTO metrics (service_id,cpu_percent,memory_percent,disk_percent,network_latency_ms,api_response_ms,error_rate,requests_per_min)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [service_id, cpu_percent, memory_percent, disk_percent, network_latency_ms, api_response_ms, error_rate, requests_per_min]
    );
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
};

module.exports = { getMetrics, getLatest, ingest };
