CREATE TABLE "app_icons" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp(3) with time zone NOT NULL,
	"updated_at" timestamp(3) with time zone NOT NULL,
	"updated_by_device" text NOT NULL,
	"deleted_at" timestamp(3) with time zone,
	"server_seq" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"created_on_server_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"app" text NOT NULL,
	"png" text NOT NULL,
	"content_hash" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "app_icons" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "app_icons_server_seq_idx" ON "app_icons" USING btree ("server_seq");