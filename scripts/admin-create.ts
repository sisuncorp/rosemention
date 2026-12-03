import { eq } from 'drizzle-orm';
import { getDb, runMigrations } from '../src/db/client';
import { admins } from '../src/db/schema';
import { hashPassword } from '../src/lib/auth/password';
import { PASSWORD_POLICY_MESSAGE, passwordMeetsPolicy } from '../src/lib/queries/admins';

async function main() {
  const [username, name, password] = process.argv.slice(2);
  if (!username || !name || !password) {
    console.error('usage: npm run admin:create -- <username> <name> <password>');
    process.exit(1);
  }
  if (!passwordMeetsPolicy(password, username)) {
    console.error(PASSWORD_POLICY_MESSAGE);
    process.exit(1);
  }
  await runMigrations();
  const db = getDb();
  const [existing] = await db.select({ id: admins.id }).from(admins).where(eq(admins.username, username)).limit(1);
  const passwordHash = await hashPassword(password);
  if (existing) {
    await db
      .update(admins)
      .set({ name, passwordHash, failedLoginCount: 0, lockedUntil: null })
      .where(eq(admins.id, existing.id));
    console.log(`updated admin "${username}"`);
  } else {
    await db.insert(admins).values({ username, name, passwordHash });
    console.log(`created admin "${username}"`);
  }
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
