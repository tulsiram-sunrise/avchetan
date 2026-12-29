ALTER TABLE "server_meta" ADD COLUMN "screen_purged_before" timestamp(3) with time zone;--> statement-breakpoint
ALTER TABLE "server_meta" ADD COLUMN "screen_purged_through" bigint;