CREATE TABLE "day_plans" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp(3) with time zone NOT NULL,
	"updated_at" timestamp(3) with time zone NOT NULL,
	"updated_by_device" text NOT NULL,
	"deleted_at" timestamp(3) with time zone,
	"server_seq" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"created_on_server_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"plan_date" date NOT NULL,
	"free_hours" jsonb NOT NULL,
	"notify" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "day_plans" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "plan_items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp(3) with time zone NOT NULL,
	"updated_at" timestamp(3) with time zone NOT NULL,
	"updated_by_device" text NOT NULL,
	"deleted_at" timestamp(3) with time zone,
	"server_seq" bigint DEFAULT nextval('sync_seq') NOT NULL,
	"created_on_server_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"plan_id" uuid NOT NULL,
	"task_id" uuid,
	"title" text,
	"kind" text NOT NULL,
	"start_min" integer NOT NULL,
	"length_min" integer NOT NULL,
	"fixed" boolean NOT NULL,
	"length_source" text NOT NULL,
	"done_at" timestamp(3) with time zone,
	"actual_min" integer
);
--> statement-breakpoint
ALTER TABLE "plan_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "routines" ADD COLUMN "holds_tasks" boolean;--> statement-breakpoint
CREATE INDEX "day_plans_server_seq_idx" ON "day_plans" USING btree ("server_seq");--> statement-breakpoint
CREATE INDEX "plan_items_server_seq_idx" ON "plan_items" USING btree ("server_seq");--> statement-breakpoint
CREATE INDEX "plan_items_plan_id_idx" ON "plan_items" USING btree ("plan_id");