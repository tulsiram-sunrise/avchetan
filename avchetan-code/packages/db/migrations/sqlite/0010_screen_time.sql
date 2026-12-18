CREATE TABLE `focus_blocks` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`updated_by_device` text NOT NULL,
	`deleted_at` text,
	`device_id` text NOT NULL,
	`logged_date` text NOT NULL,
	`started_at` text NOT NULL,
	`ended_at` text NOT NULL,
	`active_sec` integer NOT NULL,
	`project_id` text,
	`app` text,
	`activity_id` text
);
--> statement-breakpoint
CREATE INDEX `focus_blocks_logged_date_idx` ON `focus_blocks` (`logged_date`);--> statement-breakpoint
CREATE TABLE `screen_buckets` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`updated_by_device` text NOT NULL,
	`deleted_at` text,
	`device_id` text NOT NULL,
	`logged_date` text NOT NULL,
	`hour` integer NOT NULL,
	`app` text NOT NULL,
	`app_name` text NOT NULL,
	`project_id` text,
	`tag_paths` text DEFAULT '[]' NOT NULL,
	`active_sec` integer NOT NULL,
	`switch_count` integer NOT NULL,
	`max_streak_sec` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `screen_buckets_logged_date_idx` ON `screen_buckets` (`logged_date`);--> statement-breakpoint
CREATE TABLE `screen_ignored_apps` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`updated_by_device` text NOT NULL,
	`deleted_at` text,
	`app` text NOT NULL,
	`app_name` text NOT NULL
);
