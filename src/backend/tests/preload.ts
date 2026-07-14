process.env.DATABASE_URL = "./data/test/chronigram.test.db";
process.env.STORAGE_LOCAL_DIR = "./data/test/media";
process.env.STORAGE_DRIVER = "local";
process.env.BETTER_AUTH_SECRET = "test-secret-not-for-production";

const { runMigrations } = await import("@/backend/lib/db");
runMigrations();

const { seedBootstrapAdmin } = await import("@/backend/lib/bootstrap");
await seedBootstrapAdmin();
