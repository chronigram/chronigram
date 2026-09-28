CREATE TABLE `reactions` (
	`user_id` text NOT NULL,
	`post_id` text,
	`comment_id` text,
	`emoji` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`comment_id`) REFERENCES `comments`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "reactions_target_check" CHECK(((post_id IS NOT NULL) + (comment_id IS NOT NULL)) = 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reactions_post_holder_idx` ON `reactions` (`post_id`,`user_id`,`emoji`);--> statement-breakpoint
CREATE UNIQUE INDEX `reactions_comment_holder_idx` ON `reactions` (`comment_id`,`user_id`,`emoji`);--> statement-breakpoint
DROP TABLE `likes`;