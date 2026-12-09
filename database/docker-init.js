import { spawnSync } from "node:child_process";
import db, { ensureSchema } from "./db.js";

try {
  const result = await ensureSchema();
  console.log(`Esquema listo (v${result.version}).`);
} finally {
  await db.pool.end();
}

const seed = spawnSync(process.execPath, ["database/seed_demo.js"], {
  stdio: "inherit",
  env: process.env,
});

if (seed.error) throw seed.error;
if (seed.status !== 0) {
  process.exitCode = seed.status ?? 1;
}
