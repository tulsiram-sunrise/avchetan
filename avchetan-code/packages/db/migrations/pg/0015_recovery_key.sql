ALTER TABLE "pairing_codes" ADD COLUMN "sealed_recovery_key" text;--> statement-breakpoint
ALTER TABLE "server_meta" ADD COLUMN "recovery_recipient" text;