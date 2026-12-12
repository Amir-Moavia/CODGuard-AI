import app from './app.js';
import { env } from './config/env.js';
import { connectDB } from './config/db.js';

async function startServer() {
  try {
    await connectDB();
    app.listen(env.PORT, () => {
      console.log(`CODGuard AI backend running on http://localhost:${env.PORT} (${env.NODE_ENV})`);
    });
  } catch (error) {
    if (env.NODE_ENV === 'production') {
      console.error('Failed to start server: service initialization failed');
    } else {
      console.error('Failed to start server:', error.message);
    }
    process.exit(1);
  }
}

startServer();
