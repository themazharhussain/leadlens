-- Google Maps rating and review count. Additive only.
ALTER TABLE "Business" ADD COLUMN "googleRating" DOUBLE PRECISION;
ALTER TABLE "Business" ADD COLUMN "googleReviewCount" INTEGER;
