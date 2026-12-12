import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { reconcileHistoricalRtoCounts } from '../src/services/rtoReconciliationService.js';

const apply = process.argv.includes('--apply');
const confirmationArg = process.argv.find((arg) => arg.startsWith('--confirm-plan='));
const confirmationHash = confirmationArg?.slice('--confirm-plan='.length);

try {
  if (!apply && confirmationHash) {
    throw new Error('--confirm-plan can only be used together with --apply');
  }
  if (apply && !confirmationHash) {
    throw new Error('Apply mode requires --confirm-plan=<hash> from a reviewed dry-run');
  }
  if (!(await connectDB())) {
    throw new Error('Database connection is unavailable');
  }

  const result = await reconcileHistoricalRtoCounts({ apply, confirmationHash });
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error('RTO reconciliation failed:', error.code ?? error.name ?? 'UnknownError');
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
