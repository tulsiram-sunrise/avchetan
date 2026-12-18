CREATE TABLE "recovery_key_copies" (
	"device_id" uuid PRIMARY KEY NOT NULL,
	"copy" text NOT NULL,
	"recipient" text NOT NULL,
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "recovery_key_copies" ENABLE ROW LEVEL SECURITY;