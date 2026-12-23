-- STAFF role: content-only logins (projects, companies, content, analytics,
-- community, events, news). Not an admin.
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'STAFF' BEFORE 'ADMIN';

-- Landing page #partners logos, managed under Admin -> Content.
CREATE TABLE "partner_logos" (
    "id" TEXT NOT NULL,
    "name" TEXT,
    "src" TEXT,
    "file" TEXT,
    "mimeType" TEXT,
    "category" TEXT,
    "industry" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "partner_logos_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "partner_logos_sortOrder_idx" ON "partner_logos"("sortOrder");

-- The logos the landing page shipped with, in their original order, so the
-- section looks the same on the day this deploys.
INSERT INTO "partner_logos" ("id", "name", "src", "category", "industry", "sortOrder", "updatedAt")
SELECT gen_random_uuid()::text, v.name, v.src, v.category, v.industry, v.ord, CURRENT_TIMESTAMP
FROM (VALUES
  ('Jo-crop', '/images/partners/webp/jo-corp.png', 'partner', NULL, 10),
  ('Nat', '/images/partners/webp/nat.webp', 'partner', NULL, 20),
  ('Sarni Oils', '/images/brands/Sarni.png', 'partner', 'Petrol Oil & Gas', 30),
  ('Global Green International Holdings', '/images/brands/global-green.png', 'partner', NULL, 40),
  ('Imolese FC', '/images/brands/imolese-fc.png', 'partner', NULL, 50),
  ('Bragone', '/images/brands/bragone.png', 'partner', 'Agriculture', 60),
  ('UPS Randazzo', '/images/brands/ups-randazzo.webp', 'partner', 'Logistics', 70),
  ('Dragon Discotheque', '/images/brands/dragon-discotheque.webp', 'partner', NULL, 80),
  ('Villa Florio', '/images/brands/villa-fl.png', 'partner', 'Hotel & Restaurant', 90),
  ('Si Vallé', '/images/brands/su-vall.png', 'partner', NULL, 100),
  ('Sebex Aviations', '/images/partners/webp/sebex-aviations.webp', NULL, NULL, 110),
  ('ASRA', '/images/partners/webp/arazsam.png', 'partner', NULL, 120),
  ('Alco', '/images/partners/webp/falcon-bio.png', 'partner', NULL, 130),
  ('Scurri', '/images/brands/scurria.png', 'service', NULL, 140),
  ('MIB constructions', '/images/partners/webp/l1.webp', 'partner', 'Interior & construction', 150),
  ('Agriper', '/images/partners/webp/extra1.webp', 'partner', NULL, 160),
  ('Plus Salus', '/images/partners/webp/extra3.webp', 'service', 'Medical & Hospital', 170),
  ('Energy Division', '/images/brands/energy-division.png', 'partner', 'Energy & solar', 180),
  ('CMS', '/images/brands/cms.webp', 'partner', NULL, 190),
  ('BCL', '/images/brands/BCL.png', 'partner', NULL, 200),
  ('Kalaani Realtors', '/images/brands/kalaani-realtors.png', 'brand', 'Real Estate', 210),
  ('IVF Mediterranean Centre', '/images/brands/ivf.png', 'partner', 'Medical & Hospital', 220),
  ('Commissionaria Falcon', '/images/brands/falcon-com.png', 'partner', 'Petrol Oil & Gas', 230),
  ('Sicily Restaurant', '/images/brands/sicily.png', 'brand', 'Restaurant & cafe', 240)
) AS v(name, src, category, industry, ord);
