-- Signatures printed on result cards, tabulation sheets and admit cards
ALTER TABLE "institutes" ADD COLUMN "head_teacher_name" TEXT;
ALTER TABLE "institutes" ADD COLUMN "head_signature_key" TEXT;
ALTER TABLE "users" ADD COLUMN "signature_key" TEXT;
