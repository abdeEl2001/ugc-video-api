import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as bcrypt from 'bcrypt';
import * as dotenv from 'dotenv';
import * as schema from '../schema';

dotenv.config();

async function seed() {
  const client = postgres(process.env.DATABASE_URL!, { max: 1 });
  const db = drizzle(client, { schema });

  console.log('🌱 Seeding database...');

  try {
    // Seed subscription plans
    console.log('  → Seeding subscription plans...');
    await db
      .insert(schema.subscriptionPlans)
      .values([
        {
          name: 'Free',
          stripePriceId: null,
          creditsPerMonth: 10,
          maxTeamMembers: 1,
          maxProjects: 3,
          maxStorageGb: 1,
          features: ['720p export', 'Watermark', '3 projects max'],
          priceCents: 0,
          interval: 'month',
        },
        {
          name: 'Starter Monthly',
          stripePriceId: process.env.STRIPE_PRICE_STARTER_MONTHLY,
          creditsPerMonth: 50,
          maxTeamMembers: 3,
          maxProjects: 20,
          maxStorageGb: 10,
          features: ['1080p export', 'No watermark', '20 projects', '3 team members', 'Brand kit'],
          priceCents: 2900,
          interval: 'month',
        },
        {
          name: 'Pro Monthly',
          stripePriceId: process.env.STRIPE_PRICE_PRO_MONTHLY,
          creditsPerMonth: 200,
          maxTeamMembers: 10,
          maxProjects: -1,
          maxStorageGb: 50,
          features: ['4K export', 'No watermark', 'Unlimited projects', '10 team members', 'Priority rendering', 'Advanced analytics'],
          priceCents: 7900,
          interval: 'month',
        },
        {
          name: 'Agency Monthly',
          stripePriceId: process.env.STRIPE_PRICE_AGENCY_MONTHLY,
          creditsPerMonth: 999999,
          maxTeamMembers: -1,
          maxProjects: -1,
          maxStorageGb: 500,
          features: ['Everything in Pro', 'Unlimited credits', 'Unlimited team', 'White label', 'API access', 'SLA support'],
          priceCents: 19900,
          interval: 'month',
        },
      ])
      .onConflictDoNothing();

    // Seed admin user
    console.log('  → Seeding admin user...');
    const adminEmail = process.env.ADMIN_EMAIL || 'admin@ugcbuilder.com';
    const adminPassword = process.env.ADMIN_PASSWORD || 'Admin@12345!';
    const passwordHash = await bcrypt.hash(adminPassword, 12);

    const [adminUser] = await db
      .insert(schema.users)
      .values({
        email: adminEmail,
        passwordHash,
        fullName: 'System Admin',
        isEmailVerified: true,
      })
      .onConflictDoNothing()
      .returning();

    if (adminUser) {
      // Create admin workspace
      const [adminWorkspace] = await db
        .insert(schema.workspaces)
        .values({
          name: "Admin Workspace",
          slug: 'admin-workspace',
          ownerId: adminUser.id,
          plan: 'agency',
          creditBalance: 999999,
          subscriptionStatus: 'active',
        })
        .onConflictDoNothing()
        .returning();

      if (adminWorkspace) {
        await db
          .insert(schema.workspaceMembers)
          .values({
            workspaceId: adminWorkspace.id,
            userId: adminUser.id,
            role: 'owner',
            acceptedAt: new Date(),
          })
          .onConflictDoNothing();
      }
    }

    console.log('✅ Seeding complete!');
    console.log(`   Admin email: ${adminEmail}`);
    console.log(`   Admin password: ${adminPassword}`);
  } catch (error) {
    console.error('❌ Seeding failed:', error);
    process.exit(1);
  } finally {
    await client.end();
  }
}

seed();
