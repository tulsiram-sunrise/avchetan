CREATE TABLE "screen_days" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp(3) with time zone NOT NULL,
	"updated_at" timestamp(3) with time zone NOT NULL,
	"updated_by_device" text NOT NULL,
	"deleted_at" timestamp(3) with time zone,
	"server_seq" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"created_on_server_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"device_id" text NOT NULL,
	"logged_date" date NOT NULL,
	"app" text NOT NULL,
	"app_name" text NOT NULL,
	"project_id" uuid,
	"context_name" text,
	"tag_paths" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"active_sec" integer NOT NULL,
	"evening_sec" integer NOT NULL,
	"morning_sec" integer NOT NULL,
	"switch_count" integer NOT NULL,
	"max_streak_sec" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "screen_days" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "screen_days_server_seq_idx" ON "screen_days" USING btree ("server_seq");--> statement-breakpoint
CREATE INDEX "screen_days_logged_date_idx" ON "screen_days" USING btree ("logged_date");