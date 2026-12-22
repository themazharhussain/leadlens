-- Google Places as a discovery source and a tracked API provider. Additive only.
ALTER TYPE "DiscoverySource" ADD VALUE IF NOT EXISTS 'GOOGLE_PLACES';
ALTER TYPE "ApiProvider" ADD VALUE IF NOT EXISTS 'GOOGLE_PLACES';
