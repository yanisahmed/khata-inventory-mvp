import { beforeAll } from 'vitest';

beforeAll(() => {
  process.env.NEXTAUTH_SECRET = 'test-secret-value-for-khatadesk-tests';
  process.env.NEXTAUTH_URL = 'http://localhost:3000';
  // The integration harness connects to its own in-memory replica set, so the
  // URI here is only a placeholder for module import.
  process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/khatadesk-test';
});
