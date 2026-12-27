CREATE TABLE `app_icons` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`updated_by_device` text NOT NULL,
	`deleted_at` text,
	`app` text NOT NULL,
	`png` text NOT NULL,
	`content_hash` text NOT NULL
);
