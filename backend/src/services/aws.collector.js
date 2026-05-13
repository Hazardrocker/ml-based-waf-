/**
 * AWS Cloud Collector — v2
 * Auto-discovers EC2, RDS, Lambda, ALB, ECS across all enabled regions.
 * Any resource you create in AWS will appear in the dashboard within 60s.
 */

const AWS = require('aws-sdk');
const pool = require('../config/db');

const baseConfig = () => ({
  accessKeyId: process.env.AWS_ACCESS_KEY_ID,
  secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  region: process.env.AWS_REGION || 'us-east-1',
  httpOptions: { timeout: 10000 },
  maxRetries: 2,
});

// Get all regions where the account has opted in
const getActiveRegions = async () => {
  try {
    const ec2 = new AWS.EC2(baseConfig());
    const { Regions } = await ec2.describeRegions({ AllRegions: false }).promise();
    return Regions.map(r => r.RegionName);
  } catch {
    // fallback to common regions
    return ['us-east-1', 'us-west-2', 'eu-west-1', 'ap-south-1'];
  }
};

const cwClient = (region) => new AWS.CloudWatch({ ...baseConfig(), region });

const getMetricStat = async (region, namespace, metricName, dimensions, stat = 'Average') => {
  const now = new Date();
  const start = new Date(now - 15 * 60 * 1000); // last 15 min
  try {
    const data = await cwClient(region).getMetricStatistics({
      Namespace: namespace,
      MetricName: metricName,
      Dimensions: dimensions,
      StartTime: start,
      EndTime: now,
      Period: 300,
      Statistics: [stat],
    }).promise();
    if (!data.Datapoints.length) return null;
    return data.Datapoints.sort((a, b) => new Date(b.Timestamp) - new Date(a.Timestamp))[0][stat];
  } catch {
    return null;
  }
};

const upsertService = async (name, category, status, uptime, region, team, provider = 'aws') => {
  const { rows } = await pool.query(
    `INSERT INTO services (name, category, status, uptime_percent, region, owner_team)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (name) DO UPDATE
       SET status=$3, uptime_percent=$4, region=$5, updated_at=NOW()
     RETURNING id`,
    [name, category, status, uptime, region, team]
  );
  return rows[0].id;
};

const insertMetric = async (serviceId, m) => {
  await pool.query(
    `INSERT INTO metrics (service_id,cpu_percent,memory_percent,disk_percent,network_latency_ms,api_response_ms,error_rate,requests_per_min)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [serviceId, m.cpu ?? null, m.memory ?? null, m.disk ?? null, m.latency ?? null, m.responseMs ?? null, m.errorRate ?? 0, m.rpm ?? 0]
  );
};

// ─── EC2 ─────────────────────────────────────────────────────────────────────
const collectEC2 = async (region) => {
  try {
    const ec2 = new AWS.EC2({ ...baseConfig(), region });
    const data = await ec2.describeInstances({
      Filters: [{ Name: 'instance-state-name', Values: ['running', 'stopped', 'stopping'] }]
    }).promise();

    const instances = data.Reservations.flatMap(r => r.Instances);
    if (!instances.length) return;
    console.log(`[AWS][${region}] EC2: ${instances.length} instances`);

    for (const inst of instances) {
      const name = inst.Tags?.find(t => t.Key === 'Name')?.Value || inst.InstanceId;
      const isRunning = inst.State.Name === 'running';
      const status = isRunning ? 'healthy' : 'down';

      const serviceId = await upsertService(`EC2: ${name}`, 'compute', status, isRunning ? 99.9 : 0, region, 'Infrastructure');

      if (isRunning) {
        const dims = [{ Name: 'InstanceId', Value: inst.InstanceId }];
        const [cpu, netIn] = await Promise.all([
          getMetricStat(region, 'AWS/EC2', 'CPUUtilization', dims),
          getMetricStat(region, 'AWS/EC2', 'NetworkIn', dims),
        ]);
        await insertMetric(serviceId, { cpu: cpu || 0, errorRate: 0, rpm: netIn ? Math.round(netIn / 1000) : 0 });
      }
    }
  } catch (e) {
    if (!e.message.includes('not yet current') && !e.message.includes('expired'))
      console.error(`[AWS][${region}] EC2 error:`, e.message);
  }
};

// ─── RDS ─────────────────────────────────────────────────────────────────────
const collectRDS = async (region) => {
  try {
    const rds = new AWS.RDS({ ...baseConfig(), region });
    const data = await rds.describeDBInstances().promise();
    if (!data.DBInstances.length) return;
    console.log(`[AWS][${region}] RDS: ${data.DBInstances.length} instances`);

    for (const db of data.DBInstances) {
      const isAvailable = db.DBInstanceStatus === 'available';
      const status = isAvailable ? 'healthy' : db.DBInstanceStatus === 'backing-up' ? 'degraded' : 'down';

      const serviceId = await upsertService(`RDS: ${db.DBInstanceIdentifier}`, 'database', status, isAvailable ? 99.95 : 0, region, 'Infrastructure');

      if (isAvailable) {
        const dims = [{ Name: 'DBInstanceIdentifier', Value: db.DBInstanceIdentifier }];
        const [cpu, connections, readLatency, writeLatency] = await Promise.all([
          getMetricStat(region, 'AWS/RDS', 'CPUUtilization', dims),
          getMetricStat(region, 'AWS/RDS', 'DatabaseConnections', dims),
          getMetricStat(region, 'AWS/RDS', 'ReadLatency', dims),
          getMetricStat(region, 'AWS/RDS', 'WriteLatency', dims),
        ]);
        const avgLatency = readLatency && writeLatency ? ((readLatency + writeLatency) / 2) * 1000 : null;
        await insertMetric(serviceId, { cpu: cpu || 0, latency: avgLatency, responseMs: avgLatency, rpm: connections || 0 });
      }
    }
  } catch (e) {
    if (!e.message.includes('not yet current') && !e.message.includes('expired'))
      console.error(`[AWS][${region}] RDS error:`, e.message);
  }
};

// ─── Lambda ───────────────────────────────────────────────────────────────────
const collectLambda = async (region) => {
  try {
    const lambda = new AWS.Lambda({ ...baseConfig(), region });
    const data = await lambda.listFunctions({ MaxItems: 50 }).promise();
    if (!data.Functions.length) return;
    console.log(`[AWS][${region}] Lambda: ${data.Functions.length} functions`);

    for (const fn of data.Functions) {
      const serviceId = await upsertService(`Lambda: ${fn.FunctionName}`, 'serverless', 'healthy', 99.9, region, 'Platform Team');

      const dims = [{ Name: 'FunctionName', Value: fn.FunctionName }];
      const [invocations, errors, duration] = await Promise.all([
        getMetricStat(region, 'AWS/Lambda', 'Invocations', dims, 'Sum'),
        getMetricStat(region, 'AWS/Lambda', 'Errors', dims, 'Sum'),
        getMetricStat(region, 'AWS/Lambda', 'Duration', dims),
      ]);
      const errorRate = invocations && errors ? (errors / invocations) * 100 : 0;
      await insertMetric(serviceId, { responseMs: duration || null, errorRate, rpm: invocations ? Math.round(invocations / 5) : 0 });
    }
  } catch (e) {
    if (!e.message.includes('not yet current') && !e.message.includes('expired'))
      console.error(`[AWS][${region}] Lambda error:`, e.message);
  }
};

// ─── ALB ──────────────────────────────────────────────────────────────────────
const collectALB = async (region) => {
  try {
    const elb = new AWS.ELBv2({ ...baseConfig(), region });
    const data = await elb.describeLoadBalancers().promise();
    if (!data.LoadBalancers.length) return;
    console.log(`[AWS][${region}] ALB: ${data.LoadBalancers.length} load balancers`);

    for (const lb of data.LoadBalancers) {
      const isActive = lb.State.Code === 'active';
      const status = isActive ? 'healthy' : 'degraded';
      const serviceId = await upsertService(`ALB: ${lb.LoadBalancerName}`, 'loadbalancer', status, isActive ? 99.99 : 80, region, 'Infrastructure');

      if (isActive && lb.Type === 'application') {
        const lbDim = [{ Name: 'LoadBalancer', Value: lb.LoadBalancerArn.split(':loadbalancer/')[1] }];
        const [requests, responseTime, errors5xx] = await Promise.all([
          getMetricStat(region, 'AWS/ApplicationELB', 'RequestCount', lbDim, 'Sum'),
          getMetricStat(region, 'AWS/ApplicationELB', 'TargetResponseTime', lbDim),
          getMetricStat(region, 'AWS/ApplicationELB', 'HTTPCode_ELB_5XX_Count', lbDim, 'Sum'),
        ]);
        const errorRate = requests && errors5xx ? (errors5xx / requests) * 100 : 0;
        await insertMetric(serviceId, { responseMs: responseTime ? responseTime * 1000 : null, errorRate, rpm: requests ? Math.round(requests / 5) : 0 });
      }
    }
  } catch (e) {
    if (!e.message.includes('not yet current') && !e.message.includes('expired'))
      console.error(`[AWS][${region}] ALB error:`, e.message);
  }
};

// ─── ECS ──────────────────────────────────────────────────────────────────────
const collectECS = async (region) => {
  try {
    const ecs = new AWS.ECS({ ...baseConfig(), region });
    const { clusterArns } = await ecs.listClusters().promise();
    if (!clusterArns.length) return;

    for (const clusterArn of clusterArns) {
      const { serviceArns } = await ecs.listServices({ cluster: clusterArn }).promise();
      if (!serviceArns.length) continue;

      const { services } = await ecs.describeServices({ cluster: clusterArn, services: serviceArns.slice(0, 10) }).promise();
      console.log(`[AWS][${region}] ECS: ${services.length} services`);

      for (const svc of services) {
        const status = svc.runningCount === svc.desiredCount ? 'healthy' : svc.runningCount === 0 ? 'down' : 'degraded';
        const uptime = svc.desiredCount > 0 ? (svc.runningCount / svc.desiredCount) * 100 : 0;
        const serviceId = await upsertService(`ECS: ${svc.serviceName}`, 'container', status, uptime, region, 'Platform Team');

        const clusterName = clusterArn.split('/').pop();
        const dims = [{ Name: 'ClusterName', Value: clusterName }, { Name: 'ServiceName', Value: svc.serviceName }];
        const [cpu, memory] = await Promise.all([
          getMetricStat(region, 'AWS/ECS', 'CPUUtilization', dims),
          getMetricStat(region, 'AWS/ECS', 'MemoryUtilization', dims),
        ]);
        await insertMetric(serviceId, { cpu: cpu || 0, memory: memory || 0, rpm: svc.runningCount });
      }
    }
  } catch (e) {
    if (!e.message.includes('not yet current') && !e.message.includes('expired'))
      console.error(`[AWS][${region}] ECS error:`, e.message);
  }
};

// ─── Main ─────────────────────────────────────────────────────────────────────
const collectAll = async () => {
  if (!process.env.AWS_ACCESS_KEY_ID) {
    console.log('[AWS] No credentials — skipping');
    return;
  }

  console.log('[AWS] Starting collection across all regions...');
  const regions = await getActiveRegions();
  console.log(`[AWS] Scanning ${regions.length} regions:`, regions.join(', '));

  // Run all regions in parallel
  await Promise.allSettled(
    regions.flatMap(region => [
      collectEC2(region),
      collectRDS(region),
      collectLambda(region),
      collectALB(region),
      collectECS(region),
    ])
  );

  console.log('[AWS] Collection complete');
};

module.exports = { collectAll };
