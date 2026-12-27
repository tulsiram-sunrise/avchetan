CREATE TABLE "screen_goals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp(3) with time zone NOT NULL,
	"updated_at" timestamp(3) with time zone NOT NULL,
	"updated_by_device" text NOT NULL,
	"deleted_at" timestamp(3) with time zone,
	"server_seq" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"created_on_server_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"subject" text NOT NULL,
	"app" text,
	"app_name" text,
	"project_id" uuid,
	"devices" text NOT NULL,
	"direction" text NOT NULL,
	"minutes" integer NOT NULL,
	"on_card" boolean DEFAULT true NOT NULL,
	"on_widget" boolean DEFAULT true NOT NULL,
	"notify" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "screen_goals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "screen_goals_server_seq_idx" ON "screen_goals" USING btree ("server_seq");