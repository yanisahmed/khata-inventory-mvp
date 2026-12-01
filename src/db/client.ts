import mongoose from 'mongoose';

/**
 * Mongoose connection with Next.js hot-reload caching (plan §12).
 *
 * A single cached connection is reused across server restarts in development
 * so the dev server does not open a new pool on every hot reload.
 *
 * The URI is read lazily so importing this module never throws — the test
 * harness connects to its own in-memory replica set instead.
 */

interface MongooseCache {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
}

const globalForMongoose = globalThis as unknown as {
  __khatadeskMongoose?: MongooseCache;
};

const cached: MongooseCache = globalForMongoose.__khatadeskMongoose ?? {
  conn: null,
  promise: null,
};

globalForMongoose.__khatadeskMongoose = cached;

/** The configured connection string, or null when it is not set. */
export function getMongoUri(): string | null {
  return process.env.MONGODB_URI ?? null;
}

export async function connectToDatabase(): Promise<typeof mongoose> {
  // Already connected — either by this helper or by a test harness that
  // points mongoose at its own replica set.
  if (cached.conn) {
    return cached.conn;
  }

  if (mongoose.connection.readyState === 1) {
    cached.conn = mongoose;
    return cached.conn;
  }

  const uri = getMongoUri();
  if (!uri) {
    throw new Error(
      'MONGODB_URI is not set. Copy .env.example to .env.local and fill it in.',
    );
  }

  if (!cached.promise) {
    cached.promise = mongoose
      .connect(uri, {
        bufferCommands: false,
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 10_000,
      })
      .then((m) => m);
  }

  try {
    cached.conn = await cached.promise;
  } catch (error) {
    cached.promise = null;
    throw error;
  }

  return cached.conn;
}

/** Disconnect — used by test teardown and scripts. */
export async function disconnectFromDatabase(): Promise<void> {
  if (cached.promise) {
    await cached.promise.then((m) => m.disconnect()).catch(() => undefined);
  }
  cached.conn = null;
  cached.promise = null;
}

export function isDatabaseConnected(): boolean {
  return mongoose.connection.readyState === 1;
}
