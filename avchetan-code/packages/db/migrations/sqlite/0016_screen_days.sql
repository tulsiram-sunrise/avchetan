CREATE TABLE `screen_days` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`updated_by_device` text NOT NULL,
	`deleted_at` text,
	`device_id` text NOT NULL,
	`logged_date` text NOT NULL,
	`app` text NOT NULL,
	`app_name` text NOT NULL,
	`project_id` text,
	`context_name` text,
	`tag_paths` text DEFAULT '[]' NOT NULL,
	`active_sec` integer NOT NULL,
	`evening_sec` integer NOT NULL,
	`morning_sec` integer NOT NULL,
	`switch_count` integer NOT NULL,
	`max_streak_sec` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `screen_days_logged_date_idx` ON `screen_days` (`logged_date`);