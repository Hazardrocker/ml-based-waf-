/**
 * GCP Cloud Collector
 * Pulls real metrics from Google Cloud Monitoring (formerly Stackdriver)
 *
 * Required setup:
 * 1. Create a Service Account in GCP Console → IAM → Service Accounts
 * 2. Grant roles: Monitoring Viewer, Compute Viewer, Cloud Run Viewer
 * 3. Create a JSON key and save as gcp-key.json in backend/
 * 4. Set GCP_PROJECT_ID and GCP_KEY_FILE in .env
 */

const pool = require('../config/db');

let monitoring, compute;

const init = () => {
  if (!process.env.GCP_PROJECT_ID) return false;
  try {
    const { MetricServiceClient } = require('@google-cloud/monitoring');
    const Compute = require('@google-cloud/compute');
    monitoring = new MetricServiceClient({
      keyFilename: process.env.GCP_KEY_FILE || './gcp-key.json',
    });
    compute = new Compute({
      projectId: process.env.GCP_PROJECT_ID,
      keyFilename: process.env.GCP_KEY_FILE || './gcp-key.json',
    });
    return true;
  } catch (e) {
    console.warn('[GCP] SDK not available:', e.message);
    return false;
  }
};

const getGCPMetric = async (metricType, resourceLabels, minutes = 10) => {
  const projectId = process.env.GCP_PROJECT_ID;
  const now = new Date();
  const start = new Date(now - minutes * 60 * 1000);

  const filter = [
    `metric.type="${metricType}"`,
    ...Object.entries(resourceLabels).map(([k, v]) => `resource.labels.${k}="${v}"`),
  ].join(' AND ');

  try {
    const [timeSeries] = await monitoring.listTimeSeries({
      name: `projects/${projectId}`,
      filter,
      interval: {
        startTime: { seconds: Math.floor(start.getTime() / 1000) },
        endTime: { seconds: Math.floor(now.getTime() / 1000) },
      },
      aggregation: {
        alignmentPeriod: { seconds: 60 },
        perSeriesAligner: 'ALIGN_MEAN',
      },
    });

    if (!timeSeries.length || !timeSeries[0].points.length) return null;
    const latest = timeSeries[0].points[0];
    return latest.value.doubleValue ?? latest.value.int64Value ?? null;
  } catch (e) {
    console.warn(`[GCP] Metric ${metricType} failed:`, e.message);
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

// ─── GCE VM Instances ────────────────────────────────────────────────────────

const collectGCEInstances = async () => {
  try {
    const [vms] = await compute.getVMs();
    console.log(`[GCP] Found ${vms.length} GCE instances`);

    for (const vm of vms) {
      const meta = vm.metadata;
      const isRunning = meta.status === 'RUNNING';
      const zone = meta.zone?.split('/').pop() || 'us-central1-a';
      const status = isRunning ? 'healthy' : 'down';

      const serviceId = await upsertService(
        `GCE: ${meta.name}`, 'compute', status, isRunning ? 99.9 : 0, zone, 'Infrastructure'
      );

      if (isRunning) {
        const labels = { instance_id: meta.id?.toString(), zone };
        const [cpu] = await Promise.all([
          getGCPMetric('compute.googleapis.com/instance/cpu/utilization', labels),
        ]);

        await pool.query(
          `INSERT INTO metrics (service_id,cpu_percent,memory_percent,disk_percent,error_rate,requests_per_min)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [serviceId, cpu ? cpu * 100 : 0, null, null, 0, 0]
        );
      }
    }
  } catch (e) {
    console.error('[GCP] GCE collection failed:', e.message);
  }
};

// ─── Cloud SQL ───────────────────────────────────────────────────────────────

const collectCloudSQL = async () => {
  try {
    const { google } = require('googleapis');
    const auth = new google.auth.GoogleAuth({
      keyFile: process.env.GCP_KEY_FILE || './gcp-key.json',
      scopes: ['https://www.googleapis.com/auth/cloud-platform'],
    });
    const sqladmin = google.sqladmin({ version: 'v1', auth });
    const { data } = await sqladmin.instances.list({ project: process.env.GCP_PROJECT_ID });

    for (const inst of (data.items || [])) {
      const isRunning = inst.state === 'RUNNABLE';
      const serviceId = await upsertService(
        `CloudSQL: ${inst.name}`, 'database',
        isRunning ? 'healthy' : 'down', isRunning ? 99.95 : 0,
        inst.region, 'Infrastructure'
      );

      if (isRunning) {
        const labels = { database_id: `${process.env.GCP_PROJECT_ID}:${inst.name}` };
        const [cpu, memory, connections] = await Promise.all([
          getGCPMetric('cloudsql.googleapis.com/database/cpu/utilization', labels),
          getGCPMetric('cloudsql.googleapis.com/database/memory/utilization', labels),
          getGCPMetric('cloudsql.googleapis.com/database/postgresql/num_backends', labels),
        ]);

        await pool.query(
          `INSERT INTO metrics (service_id,cpu_percent,memory_percent,error_rate,requests_per_min)
           VALUES ($1,$2,$3,$4,$5)`,
          [serviceId, cpu ? cpu * 100 : 0, memory ? memory * 100 : 0, 0, connections || 0]
        );
      }
    }
  } catch (e) {
    console.error('[GCP] CloudSQL collection failed:', e.message);
  }
};

// ─── Cloud Run ───────────────────────────────────────────────────────────────

const collectCloudRun = async () => {
  try {
    const { google } = require('googleapis');
    const auth = new google.auth.GoogleAuth({
      keyFile: process.env.GCP_KEY_FILE || './gcp-key.json',
      scopes: ['https://www.googleapis.com/auth/cloud-platform'],
    });
    const run = google.run({ version: 'v1', auth });
    const { data } = await run.namespaces.services.list({
      parent: `namespaces/${process.env.GCP_PROJECT_ID}`,
    });

    for (const svc of (data.items || [])) {
      const ready = svc.status?.conditions?.find(c => c.type === 'Ready');
      const isReady = ready?.status === 'True';
      const serviceId = await upsertService(
        `CloudRun: ${svc.metadata.name}`, 'serverless',
        isReady ? 'healthy' : 'degraded', isReady ? 99.9 : 80,
        svc.metadata.labels?.['cloud.googleapis.com/location'] || 'us-central1', 'Platform Team'
      );

      const labels = { service_name: svc.metadata.name, location: svc.metadata.labels?.['cloud.googleapis.com/location'] || 'us-central1' };
      const [requestCount, latency] = await Promise.all([
        getGCPMetric('run.googleapis.com/request_count', labels),
        getGCPMetric('run.googleapis.com/request_latencies', labels),
      ]);

      await pool.query(
        `INSERT INTO metrics (service_id,api_response_ms,network_latency_ms,requests_per_min)
         VALUES ($1,$2,$3,$4)`,
        [serviceId, latency || null, latency || null, requestCount || 0]
      );
    }
  } catch (e) {
    console.error('[GCP] Cloud Run collection failed:', e.message);
  }
};

const collectAll = async () => {
  if (!process.env.GCP_PROJECT_ID) {
    console.log('[GCP] No project ID configured — skipping GCP collection');
    return;
  }
  if (!init()) return;
  console.log('[GCP] Starting collection cycle...');
  await Promise.allSettled([collectGCEInstances(), collectCloudSQL(), collectCloudRun()]);
  console.log('[GCP] Collection cycle complete');
};

module.exports = { collectAll };
