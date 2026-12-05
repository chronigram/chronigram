CREATE TABLE `gif_picker_settings` (
	`id` text PRIMARY KEY NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`provider` text DEFAULT 'klipy' NOT NULL,
	`klipy_api_key` text,
	`giphy_api_key` text,
	`content_rating` text DEFAULT 'pg' NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL
);
