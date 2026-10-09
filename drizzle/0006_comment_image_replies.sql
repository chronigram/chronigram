ALTER TABLE `comments` ADD `media_id` text REFERENCES media(id) ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE `media` ADD `animated` integer DEFAULT false NOT NULL;