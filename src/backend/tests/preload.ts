process.env.LOG_LEVEL ??= "error";
process.env.DATABASE_URL = "./data/test/chronigram.test.db";
process.env.STORAGE_LOCAL_DIR = "./data/test/media";
process.env.STORAGE_DRIVER = "local";
process.env.BETTER_AUTH_SECRET = "test-secret-not-for-production";
process.env.BETTER_AUTH_URL = "http://localhost:3000";

const { runMigrations } = await import("@/backend/lib/db");
await runMigrations();

const { seedBootstrapAdmin } = await import("@/backend/lib/bootstrap");
await seedBootstrapAdmin();
