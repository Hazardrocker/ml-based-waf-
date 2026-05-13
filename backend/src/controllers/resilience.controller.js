const pool = require('../config/db');

const getScore = async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM resilience_scores ORDER BY recorded_at DESC LIMIT 1');
    if (rows.length) return res.json(rows[0]);

    // Generate a live score based on current service health
    const services = await pool.query('SELECT status, uptime_percent FROM services');
    const healthy = services.rows.filter(s => s.status === 'healthy').length;
    const total = services.rows.length || 1;
    const avgUptime = services.rows.reduce((a, s) => a + parseFloat(s.uptime_percent || 0), 0) / total;

    const backup_readiness = 75;
    const failover_readiness = Math.round((healthy / total) * 100);
    const monitoring_quality = 85;
    const recovery_speed = 70;
    const redundancy_level = 65;
    const sla_health = Math.round(avgUptime);
    const overall_score = Math.round((backup_readiness + failover_readiness + monitoring_quality + recovery_speed + redundancy_level + sla_health) / 6);

    const recommendations = [
      { priority: 'high', text: 'Enable automated failover for the Notification Service' },
      { priority: 'medium', text: 'Add a secondary database replica for improved redundancy' },
      { priority: 'medium', text: 'Configure automated backups with point-in-time recovery' },
      { priority: 'low', text: 'Implement circuit breakers for all external API calls' }
    ];

    const score = { overall_score, backup_readiness, failover_readiness, monitoring_quality, recovery_speed, redundancy_level, sla_health, recommendations };
    await pool.query(
      `INSERT INTO resilience_scores (overall_score,backup_readiness,failover_readiness,monitoring_quality,recovery_speed,redundancy_level,sla_health,recommendations)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [overall_score, backup_readiness, failover_readiness, monitoring_quality, recovery_speed, redundancy_level, sla_health, JSON.stringify(recommendations)]
    );
    res.json(score);
  } catch (e) { res.status(500).json({ error: e.message }); }
};

const getHistory = async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM resilience_scores ORDER BY recorded_at DESC LIMIT 30');
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
};

module.exports = { getScore, getHistory };
