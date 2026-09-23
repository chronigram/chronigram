ALTER TABLE `comments` ADD `parent_id` text REFERENCES comments(id) ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE `comments` ADD `reply_to_id` text REFERENCES comments(id) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE `comments` ADD `deleted_at` integer;--> statement-breakpoint
CREATE INDEX `comments_parent_idx` ON `comments` (`parent_id`,`created_at`);