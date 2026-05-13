/**
 * Azure Cloud Collector
 * Pulls real metrics from Azure Monitor
 *
 * Required setup:
 * 1. Create an App Registration in Azure Portal → Azure Active Directory → App registrations
 * 2. Grant roles: Monitoring Reader, Reader (on subscription)
 * 3. Create a client secret in Certificates & secrets
 * 4. Set AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET, AZURE_SUBSCRIPTION_ID in .env
 */

const pool = require('../config/db');

let credential, computeClient, monitorClient;

const init = () => {
  if (!process.env.AZURE_TENANT_ID) return false;
  try {
    const { ClientSecretCredential } = require('@azure/identity');
    const { ComputeManagementClient } = require('@azure/arm-compute');
    const { MetricsQueryClient } = require('@azure/monitor-query');

    credential = new ClientSecretCredential(
      process.env.AZURE_TENANT_ID,
      process.env.AZURE_CLIENT_ID,
      process.env.AZURE_CLIENT_SECRET
    );

    computeClient = new ComputeManagementClient(credential, process.env.AZURE_SUBSCRIPTION_ID);
    monitorClient = new MetricsQueryClient(credential);
    return true;
  } catch (e) {
    console.warn('[Azure] SDK not available:', e.message);
    return false;
  }
};

const getAzureMetric = async (resourceId, metricName, aggregation = 'Average') => {
  try {
    const now = new Date();
    const start = new Date(now - 10 * 60 * 1000);
    const result = await monitorClient.queryResource(
      resourceId,
      [metricName],
      { startTime: start, endTime: now, interval: 'PT1M', aggregations: [aggregation] }
    );
    if (!result.metrics.length || !result.metrics[0].timeseries.length) return null;
    const data = result.metrics[0].timeseries[0].data;
    if (!data.length) return null;
    const latest = data[data.length - 1];
    return latest[aggregation.toLowerCase()] ?? null;
  } catch (e) {
    console.warn(`[Azure] Metric ${metricName} failed:`, e.message);
    return null;
  }
};

const upsertService = async (name, category, status, uptime, region, team) => {
  const { rows } = await pool.query(
    `INSERT INTO services (name, category, status, uptime_percent, region, owner_team)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (name) DO UPDATE SET status=$3, uptime_percent=$4, updated_at=NOW()
     RETURNING id`,
    [name, category, status, uptime, region, team]
  );
  return rows[0].id;
};

// ─── Virtual Machines ────────────────────────────────────────────────────────

const collectVMs = async () => {
  try {
    const vms = [];
    for await (const vm of computeClient.virtualMachines.listAll()) {
      vms.push(vm);
    }
    console.log(`[Azure] Found ${vms.length} VMs`);

    for (const vm of vms) {
      const instanceView = await computeClient.virtualMachines.instanceView(
        vm.id.split('/')[4], // resource group
        vm.name
      );
      const powerState = instanceView.statuses?.find(s => s.code.startsWith('PowerState/'))?.code;
      const isRunning = powerState === 'PowerState/running';
      const status = isRunning ? 'healthy' : 'down';

      const serviceId = await upsertService(
        `Azure VM: ${vm.name}`, 'compute', status, isRunning ? 99.9 : 0,
        vm.location, 'Infrastructure'
      );

      if (isRunning) {
        const [cpu, networkIn, networkOut] = await Promise.all([
          getAzureMetric(vm.id, 'Percentage CPU'),
          getAzureMetric(vm.id, 'Network In Total'),
          getAzureMetric(vm.id, 'Network Out Total'),
        ]);

        await pool.query(
          `INSERT INTO metrics (service_id,cpu_percent,error_rate,requests_per_min)
           VALUES ($1,$2,$3,$4)`,
          [serviceId, cpu || 0, 0, networkIn ? Math.round(networkIn / 1000) : 0]
        );
      }
    }
  } catch (e) {
    console.error('[Azure] VM collection failed:', e.message);
  }
};

// ─── Azure SQL Databases ─────────────────────────────────────────────────────

const collectAzureSQL = async () => {
  try {
    const { SqlManagementClient } = require('@azure/arm-sql');
    const sqlClient = new SqlManagementClient(credential, process.env.AZURE_SUBSCRIPTION_ID);

    const servers = [];
    for await (const server of sqlClient.servers.list()) {
      servers.push(server);
    }

    for (const server of servers) {
      const dbs = [];
      for await (const db of sqlClient.databases.listByServer(server.id.split('/')[4], server.name)) {
        if (db.name !== 'master') dbs.push(db);
      }

      for (const db of dbs) {
        const serviceId = await upsertService(
          `Azure SQL: ${db.name}`, 'database', 'healthy', 99.95,
          db.location, 'Infrastructure'
        );

        const [cpu, connections, deadlocks] = await Promise.all([
          getAzureMetric(db.id, 'cpu_percent'),
          getAzureMetric(db.id, 'connection_successful', 'Total'),
          getAzureMetric(db.id, 'deadlock', 'Total'),
        ]);

        await pool.query(
          `INSERT INTO metrics (service_id,cpu_percent,error_rate,requests_per_min)
           VALUES ($1,$2,$3,$4)`,
          [serviceId, cpu || 0, deadlocks || 0, connections || 0]
        );
      }
    }
  } catch (e) {
    console.error('[Azure] SQL collection failed:', e.message);
  }
};

// ─── App Services ────────────────────────────────────────────────────────────

const collectAppServices = async () => {
  try {
    const { WebSiteManagementClient } = require('@azure/arm-appservice');
    const webClient = new WebSiteManagementClient(credential, process.env.AZURE_SUBSCRIPTION_ID);

    const apps = [];
    for await (const app of webClient.webApps.list()) {
      apps.push(app);
    }
    console.log(`[Azure] Found ${apps.length} App Services`);

    for (const app of apps) {
      const isRunning = app.state === 'Running';
      const serviceId = await upsertService(
        `App Service: ${app.name}`, 'webapp',
        isRunning ? 'healthy' : 'down', isRunning ? 99.9 : 0,
        app.location, 'Platform Team'
      );

      if (isRunning) {
        const [cpu, memory, requests, responseTime] = await Promise.all([
          getAzureMetric(app.id, 'CpuPercentage'),
          getAzureMetric(app.id, 'MemoryPercentage'),
          getAzureMetric(app.id, 'Requests', 'Total'),
          getAzureMetric(app.id, 'AverageResponseTime'),
        ]);

        await pool.query(
          `INSERT INTO metrics (service_id,cpu_percent,memory_percent,api_response_ms,requests_per_min)
           VALUES ($1,$2,$3,$4,$5)`,
          [serviceId, cpu || 0, memory || 0, responseTime ? responseTime * 1000 : null, requests || 0]
        );
      }
    }
  } catch (e) {
    console.error('[Azure] App Service collection failed:', e.message);
  }
};

const collectAll = async () => {
  if (!process.env.AZURE_TENANT_ID) {
    console.log('[Azure] No tenant ID configured — skipping Azure collection');
    return;
  }
  if (!init()) return;
  console.log('[Azure] Starting collection cycle...');
  await Promise.allSettled([collectVMs(), collectAzureSQL(), collectAppServices()]);
  console.log('[Azure] Collection cycle complete');
};

module.exports = { collectAll };
