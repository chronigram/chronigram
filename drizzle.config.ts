import { defineConfig } from "drizzle-kit";

// CLI-only (drizzle-kit)
// the runtime `bun:sqlite` connection + pragmas live in src/backend/lib/db.ts
export default defineConfig({
  schema: "./src/backend/db/schema/index.ts",
  out: "./drizzle",
  dialect: "sqlite",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "./data/chronigram.db"
  }
});
