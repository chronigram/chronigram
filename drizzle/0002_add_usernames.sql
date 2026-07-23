ALTER TABLE `user` ADD `username` text;--> statement-breakpoint
CREATE UNIQUE INDEX `user_username_unique` ON `user` (`username`);--> statement-breakpoint

UPDATE `user` SET `username` = 'admin' WHERE `is_bootstrap` = 1 AND `username` IS NULL;
