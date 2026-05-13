const pool = require('../config/db');

const getStatus = async (req, res) => {
  // Load saved DB configs
  let dbConfigs = {};
  try {
    const { rows } = await pool.query('SELECT provider, config, is_active, last_sync FROM cloud_integrations');
    rows.forEach(r => { dbConfigs[r.provider] = r; });
  } catch (_) {}

  const providers = [
    {
      provider: 'aws',
      name: 'Amazon Web Services',
      connected: !!(process.env.AWS_ACCESS_KEY_ID || process.env.AWS_ROLE_ARN || (dbConfigs.aws?.is_active && dbConfigs.aws?.config)),
      region: process.env.AWS_REGION || dbConfigs.aws?.config?.region || null,
      last_sync: dbConfigs.aws?.last_sync || null,
    },
    {
      provider: 'gcp',
      name: 'Google Cloud Platform',
      connected: !!(process.env.GCP_PROJECT_ID || (dbConfigs.gcp?.is_active && dbConfigs.gcp?.config)),
      project: process.env.GCP_PROJECT_ID || dbConfigs.gcp?.config?.projectId || null,
      last_sync: dbConfigs.gcp?.last_sync || null,
    },
    {
      provider: 'azure',
      name: 'Microsoft Azure',
      connected: !!(process.env.AZURE_TENANT_ID || (dbConfigs.azure?.is_active && dbConfigs.azure?.config)),
      subscription: process.env.AZURE_SUBSCRIPTION_ID || dbConfigs.azure?.config?.subscriptionId || null,
      last_sync: dbConfigs.azure?.last_sync || null,
    },
  ];

  try {
    // Count services per provider prefix
    const { rows } = await pool.query(`
      SELECT
        CASE
          WHEN name LIKE 'EC2:%' OR name LIKE 'RDS:%' OR name LIKE 'ECS:%' OR name LIKE 'ALB:%' OR name LIKE 'Lambda:%' THEN 'aws'
          WHEN name LIKE 'GCE:%' OR name LIKE 'CloudSQL:%' OR name LIKE 'CloudRun:%' THEN 'gcp'
          WHEN name LIKE 'Azure VM:%' OR name LIKE 'Azure SQL:%' OR name LIKE 'App Service:%' THEN 'azure'
          ELSE 'custom'
        END as provider,
        COUNT(*) as service_count,
        MAX(updated_at) as last_sync
      FROM services
      GROUP BY 1
    `);

    const counts = {};
    rows.forEach(r => { counts[r.provider] = { count: +r.service_count, last_sync: r.last_sync }; });

    const result = providers.map(p => ({
      ...p,
      services_monitored: counts[p.provider]?.count || 0,
      last_sync: p.last_sync || counts[p.provider]?.last_sync || null,
    }));

    res.json(result);
  } catch (e) {
    res.json(providers);
  }
};

const saveConfig = async (req, res) => {
  const { provider, config } = req.body;
  try {
    const { rows } = await pool.query(
      `INSERT INTO cloud_integrations (provider, name, config, is_active)
       VALUES ($1,$2,$3,true)
       ON CONFLICT (provider) DO UPDATE SET config=$3, is_active=true, last_sync=NOW()
       RETURNING *`,
      [provider, `${provider.toUpperCase()} Integration`, JSON.stringify(config)]
    );
    res.json(rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};

module.exports = { getStatus, saveConfig };
