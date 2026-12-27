CREATE TABLE `screen_goals` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`updated_by_device` text NOT NULL,
	`deleted_at` text,
	`subject` text NOT NULL,
	`app` text,
	`app_name` text,
	`project_id` text,
	`devices` text NOT NULL,
	`direction` text NOT NULL,
	`minutes` integer NOT NULL,
	`on_card` integer DEFAULT true NOT NULL,
	`on_widget` integer DEFAULT true NOT NULL,
	`notify` integer DEFAULT false NOT NULL
);
