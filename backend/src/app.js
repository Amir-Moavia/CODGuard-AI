import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/env.js';
import { getDbStatus } from './config/db.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import authRoutes from './routes/authRoutes.js';
import orderRoutes from './routes/orderRoutes.js';
import storeKnowledgeRoutes from './routes/storeKnowledgeRoutes.js';
import whatsappRoutes from './routes/whatsappRoutes.js';

const app = express();

app.use(helmet());
app.use(
  cors({
    origin: env.CLIENT_URL,
    credentials: true,
  })
);
app.use('/api/whatsapp', whatsappRoutes);
app.use(express.json({ limit: '1mb' }));

// Liveness probe: confirms Express process is running
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'codguard-ai-backend',
    whatsappMode: env.WHATSAPP_MODE,
    timestamp: new Date().toISOString(),
  });
});

// Readiness probe: confirms required dependencies (MongoDB) are connected
app.get('/api/ready', (_req, res) => {
  const dbStatus = getDbStatus();
  const isReady = dbStatus === 'connected';

  res.status(isReady ? 200 : 503).json({
    status: isReady ? 'ready' : 'not_ready',
    database: dbStatus,
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/stores/current', storeKnowledgeRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
