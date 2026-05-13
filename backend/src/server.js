require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const pool = require('./config/db');
const awsCollector = require('./services/aws.collector');
const gcpCollector = require('./services/gcp.collector');
const azureCollector = require('./services/azure.collector');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: process.env.FRONTEND_URL || 'http://localhost:3000', methods: ['GET', 'POST'] }
});

// Middleware
app.use(helmet());
app.use(cors({ origin: process.env.FRONTEND_URL || 'http://localhost:3000', credentials: true }));
app.use(express.json());
app.use(morgan('dev'));
app.use(rateLimit({ windowMs: 15 * 60 * 1000, max: 500 }));

// Routes
app.use('/api/auth', require('./routes/auth.routes'));
app.use('/api/incidents', require('./routes/incidents.routes'));
app.use('/api/services', require('./routes/services.routes'));
app.use('/api/alerts', require('./routes/alerts.routes'));
app.use('/api/metrics', require('./routes/metrics.routes'));
app.use('/api/ai', require('./routes/ai.routes'));
app.use('/api/resilience', require('./routes/resilience.routes'));
app.use('/api/audit', require('./routes/audit.routes'));
app.use('/api/cloud', require('./routes/cloud.routes'));

app.get('/api/health', (req, res) => res.json({ status: 'ok', timestamp: new Date().toISOString() }));

// Socket.IO — real-time updates
io.on('connection', (socket) => {
  console.log('Client connected:', socket.id);
  socket.on('disconnect', () => console.log('Client disconnected:', socket.id));
});

// Simulate real-time metrics every 5 seconds
const simulateMetrics = async () => {
  try {
    const { rows: services } = await pool.query('SELECT id, status FROM services');
    const metrics = services.map(s => ({
      service_id: s.id,
      cpu_percent: +(Math.random() * (s.status === 'down' ? 95 : s.status === 'degraded' ? 75 : 45) + 5).toFixed(1),
      memory_percent: +(Math.random() * 40 + 30).toFixed(1),
      disk_percent: +(Math.random() * 20 + 40).toFixed(1),
      network_latency_ms: +(Math.random() * (s.status === 'degraded' ? 300 : 80) + 10).toFixed(0),
      api_response_ms: +(Math.random() * (s.status === 'down' ? 5000 : s.status === 'degraded' ? 800 : 200) + 50).toFixed(0),
      error_rate: +(Math.random() * (s.status === 'down' ? 80 : s.status === 'degraded' ? 15 : 2)).toFixed(2),
      requests_per_min: Math.floor(Math.random() * 500 + 50)
    }));

    for (const m of metrics) {
      await pool.query(
        `INSERT INTO metrics (service_id,cpu_percent,memory_percent,disk_percent,network_latency_ms,api_response_ms,error_rate,requests_per_min)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [m.service_id, m.cpu_percent, m.memory_percent, m.disk_percent, m.network_latency_ms, m.api_response_ms, m.error_rate, m.requests_per_min]
      );
    }
    io.emit('metrics:update', metrics);
  } catch {}
};

// Simulate alerts occasionally
const simulateAlerts = async () => {
  const chance = Math.random();
  if (chance > 0.7) {
    const alerts = [
      { title: 'High CPU Usage Detected', message: 'CPU usage exceeded 85% threshold', plain_english: 'The server is working very hard and may slow down soon.', business_impact: 'Users may experience slower response times.', severity: 'high' },
      { title: 'Memory Usage Warning', message: 'Memory utilization at 78%', plain_english: 'The system is using most of its available memory.', business_impact: 'Application performance may degrade if memory runs out.', severity: 'medium' },
      { title: 'API Response Time Elevated', message: 'P95 response time exceeded 500ms', plain_english: 'The API is responding slower than usual.', business_impact: 'Users may notice delays when using the platform.', severity: 'medium' },
    ];
    const alert = alerts[Math.floor(Math.random() * alerts.length)];
    try {
      const { rows: services } = await pool.query('SELECT id FROM services ORDER BY RANDOM() LIMIT 1');
      if (services.length) {
        const { rows } = await pool.query(
          'INSERT INTO alerts (service_id,title,message,plain_english,business_impact,severity) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
          [services[0].id, alert.title, alert.message, alert.plain_english, alert.business_impact, alert.severity]
        );
        io.emit('alert:new', rows[0]);
      }
    } catch {}
  }
};

// Start DB and server
const start = async () => {
  try {
    await pool.query('SELECT 1');
    console.log('✅ Database connected');
    server.listen(process.env.PORT || 5000, () => {
      console.log(`🚀 Server running on port ${process.env.PORT || 5000}`);
      setInterval(simulateMetrics, 5000);
      setInterval(simulateAlerts, 30000);
      // Real cloud collection every 60 seconds
      if (process.env.AWS_ACCESS_KEY_ID || process.env.AWS_ROLE_ARN) {
        awsCollector.collectAll();
        setInterval(awsCollector.collectAll, 60000);
        console.log('☁️  AWS collection enabled — polling every 60s');
      } else {
        console.log('ℹ️  No AWS credentials — using simulated metrics');
      }
      if (process.env.GCP_PROJECT_ID) {
        gcpCollector.collectAll();
        setInterval(gcpCollector.collectAll, 60000);
        console.log('☁️  GCP collection enabled — polling every 60s');
      }
      if (process.env.AZURE_TENANT_ID) {
        azureCollector.collectAll();
        setInterval(azureCollector.collectAll, 60000);
        console.log('☁️  Azure collection enabled — polling every 60s');
      }
    });
  } catch (e) {
    console.error('❌ Database connection failed:', e.message);
    console.log('⚠️  Starting server without DB (demo mode)');
    server.listen(process.env.PORT || 5000, () => {
      console.log(`🚀 Server running on port ${process.env.PORT || 5000} (no DB)`);
    });
  }
};

start();
module.exports = { io };
