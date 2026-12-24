import mongoose from 'mongoose';

export async function connectTestDb(suiteTag = 'suite') {
  process.env.NODE_ENV = 'test';
  const dbName = `jobpilot_test_${suiteTag}_${process.pid}_${Date.now()}`;
  const uri = `mongodb://127.0.0.1:27017/${dbName}`;
  await mongoose.connect(uri);
  return uri;
}

export async function clearTestDb() {
  if (mongoose.connection.readyState !== 1) return;
  const collections = Object.values(mongoose.connection.collections);
  for (const col of collections) {
    await col.deleteMany({});
  }
}

export async function teardownTestDb() {
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
}
