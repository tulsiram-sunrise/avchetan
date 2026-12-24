CREATE TABLE "preferences" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp(3) with time zone NOT NULL,
	"updated_at" timestamp(3) with time zone NOT NULL,
	"updated_by_device" text NOT NULL,
	"deleted_at" timestamp(3) with time zone,
	"server_seq" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"created_on_server_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"key" text NOT NULL,
	"value" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "preferences" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "preferences_server_seq_idx" ON "preferences" USING btree ("server_seq");