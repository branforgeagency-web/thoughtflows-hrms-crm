import './utils/franchiseScope.js'; // first: its Mongoose plugin only reaches models loaded after it
import express from 'express';
import cors from 'cors';
import morgan from 'morgan';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { connectDB } from './config/db.js';
import apiRoutes from './routes/api.js';
import { startCallAnalysisWorker } from './utils/callAnalysis.js';
import { startFeeReminderWorker } from './utils/feeReminders.js';
import { startEmailBlockWorker } from './utils/emailBlocks.js';
import { startLogoutReminderWorker } from './utils/partTimeLogoutReminder.js';
import { startClassReminderWorker } from './routes/classSchedule.js';
import { requireStaffToken } from './middleware/auth.js';
import { compressResponses } from './middleware/compress.js';
import { requestTiming } from './middleware/timing.js';

dotenv.config();

// Prevent stray background promise rejections from crashing the Render instance
process.on('unhandledRejection', (reason) => {
  console.error('[Unhandled Rejection]:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[Uncaught Exception]:', err);
});

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Ensure recordings upload directory exists
const recordingsDir = path.join(__dirname, '../uploads/recordings');
if (!fs.existsSync(recordingsDir)) {
  fs.mkdirSync(recordingsDir, { recursive: true });
}

const app = express();
const PORT = process.env.PORT || 5001;

// Connect to MongoDB
connectDB();
// AI analysis of new call recordings (needs GEMINI_API_KEY)
startCallAnalysisWorker();
// Automatic fee reminders (7 / 3 / 1 day before, due date, overdue) on each student's chosen channels
startFeeReminderWorker();
// Bounced and complaining addresses, read from Amazon SES every 10 minutes and handled
startEmailBlockWorker();
// Part-time trainers: reminder 10 minutes before their hours for the day are over
startLogoutReminderWorker();
// Classes on the Trainer Calendar: reminder before each class to its trainer and students
startClassReminderWorker();

// Middleware
// Enable CORS for all frontends (Vercel, Render, Thoughtflows domains, local dev, or specified via CLIENT_URL)
const configuredOrigins = String(process.env.CLIENT_URL || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use(cors({
  origin: (origin, cb) => {
    // Non-browser or same-origin requests (mobile native, server-to-server, curl)
    if (!origin) return cb(null, true);

    // If explicit strict origins are configured in production without wildcard
    if (process.env.CLIENT_URL_STRICT === 'true' && configuredOrigins.length > 0 && !configuredOrigins.includes('*')) {
      return cb(null, configuredOrigins.includes(origin));
    }

    // Default: allow incoming request origin (reflects origin, allows Vercel, Render, localhost, etc.)
    return cb(null, true);
  },
  credentials: true,
  methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
  // The browser asks permission before each new address when the site and the API have different
  // domains. Remembered for 2 hours (the longest Chrome allows) instead of 5 seconds, so a page
  // no longer makes two trips to the server for every request.
  maxAge: 7200,
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin', 'X-View-As', 'X-View-As-Tl', 'X-View-As-Branch', 'X-Active-Branch', 'X-Franchise-Desk']
}));
app.options('*', cors());
// Compress JSON responses before anything else writes a body. Dashboard list
// endpoints return multi-MB payloads; gzip/brotli cuts them by ~85-90%.
app.use(requestTiming());
app.use(compressResponses());

app.use(express.json({ limit: '75mb', verify: (req, _res, buf) => { req.rawBody = buf; } }));
app.use(express.urlencoded({ limit: '75mb', extended: true }));
if (process.env.NODE_ENV !== 'production') app.use(morgan('dev'));

// Static serving for call recordings
app.use('/recordings', requireStaffToken, express.static(recordingsDir));

// Routes
app.use('/api', apiRoutes);

// Root greeting
app.get('/', (req, res) => {
  res.json({
    name: 'Thoughtflows HRMS & CRM API Server',
    status: 'running',
    docs: '/api/health'
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'Endpoint not found' });
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('[Server Error]:', err);
  res.status(500).json({ error: 'Internal Server Error', message: err.message });
});

const startServer = (port) => {
  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`🚀 [Thoughtflows Server] running at http://localhost:${port}`);
    const activeTelephonyProvider = String(process.env.TELEPHONY_PROVIDER || (process.env.KNOWLARITY_X_API_KEY && !process.env.EDESY_API_KEY ? 'knowlarity' : 'edesy')).toLowerCase();
    const knowlarityReady = !!((process.env.KNOWLARITY_X_API_KEY || process.env.KNOWLARITY_API_KEY) && (process.env.KNOWLARITY_SR_API_KEY || process.env.KNOWLARITY_AUTH_KEY) && process.env.KNOWLARITY_SR_NUMBER);
    const edesyReady = !!process.env.EDESY_API_KEY;
    const providerReady = activeTelephonyProvider === 'edesy' ? edesyReady : knowlarityReady;
    console.log(`📞 Telephony: ${activeTelephonyProvider.toUpperCase()} (${providerReady ? 'configured ✓' : 'NOT configured'}${process.env.PUBLIC_API_URL ? ' · webhook on' : ''})`);
  });
  // Keep-alive longer than Render's 60s load-balancer idle timeout to avoid 502/timeout races
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.warn(`[Port ${port} in use, automatically trying port ${Number(port) + 1}...]`);
      startServer(Number(port) + 1);
    } else {
      console.error('[Server Error]:', err);
    }
  });
};

startServer(PORT);
