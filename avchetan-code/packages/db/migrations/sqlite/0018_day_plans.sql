CREATE TABLE `day_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`updated_by_device` text NOT NULL,
	`deleted_at` text,
	`plan_date` text NOT NULL,
	`free_hours` text NOT NULL,
	`notify` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `plan_items` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`updated_by_device` text NOT NULL,
	`deleted_at` text,
	`plan_id` text NOT NULL,
	`task_id` text,
	`title` text,
	`kind` text NOT NULL,
	`start_min` integer NOT NULL,
	`length_min` integer NOT NULL,
	`fixed` integer NOT NULL,
	`length_source` text NOT NULL,
	`done_at` text,
	`actual_min` integer
);
--> statement-breakpoint
CREATE INDEX `plan_items_plan_id_idx` ON `plan_items` (`plan_id`);--> statement-breakpoint
ALTER TABLE `routines` ADD `holds_tasks` integer;