import { connectDB, disconnectDB } from '../server/config/db.js';
import { ensureDemoUser, seedDemoDataForUser } from '../server/services/demo/demoService.js';

async function main() {
  await connectDB();
  const user = await ensureDemoUser();
  const res = await seedDemoDataForUser(user._id, { resetExisting: false });
  console.log('Seeded Demo User:', user.email);
  console.log('Seed Summary:', {
    jobsSeeded: res.jobsSeeded,
    newlyImported: res.newlyImported,
  });
  await disconnectDB();
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
