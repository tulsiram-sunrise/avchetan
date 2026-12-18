CREATE TABLE "focus_blocks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp(3) with time zone NOT NULL,
	"updated_at" timestamp(3) with time zone NOT NULL,
	"updated_by_device" text NOT NULL,
	"deleted_at" timestamp(3) with time zone,
	"server_seq" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"created_on_server_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"device_id" text NOT NULL,
	"logged_date" date NOT NULL,
	"started_at" timestamp(3) with time zone NOT NULL,
	"ended_at" timestamp(3) with time zone NOT NULL,
	"active_sec" integer NOT NULL,
	"project_id" uuid,
	"app" text,
	"activity_id" uuid
);
--> statement-breakpoint
ALTER TABLE "focus_blocks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "screen_buckets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp(3) with time zone NOT NULL,
	"updated_at" timestamp(3) with time zone NOT NULL,
	"updated_by_device" text NOT NULL,
	"deleted_at" timestamp(3) with time zone,
	"server_seq" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"created_on_server_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"device_id" text NOT NULL,
	"logged_date" date NOT NULL,
	"hour" integer NOT NULL,
	"app" text NOT NULL,
	"app_name" text NOT NULL,
	"project_id" uuid,
	"tag_paths" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"active_sec" integer NOT NULL,
	"switch_count" integer NOT NULL,
	"max_streak_sec" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "screen_buckets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "screen_ignored_apps" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp(3) with time zone NOT NULL,
	"updated_at" timestamp(3) with time zone NOT NULL,
	"updated_by_device" text NOT NULL,
	"deleted_at" timestamp(3) with time zone,
	"server_seq" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"created_on_server_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"app" text NOT NULL,
	"app_name" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "screen_ignored_apps" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "focus_blocks_server_seq_idx" ON "focus_blocks" USING btree ("server_seq");--> statement-breakpoint
CREATE INDEX "focus_blocks_logged_date_idx" ON "focus_blocks" USING btree ("logged_date");--> statement-breakpoint
CREATE INDEX "screen_buckets_server_seq_idx" ON "screen_buckets" USING btree ("server_seq");--> statement-breakpoint
CREATE INDEX "screen_buckets_logged_date_idx" ON "screen_buckets" USING btree ("logged_date");--> statement-breakpoint
CREATE INDEX "screen_ignored_apps_server_seq_idx" ON "screen_ignored_apps" USING btree ("server_seq");