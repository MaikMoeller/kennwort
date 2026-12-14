DROP INDEX `login_failures_account`;--> statement-breakpoint
ALTER TABLE `login_failures` ADD `origin` text DEFAULT '' NOT NULL;--> statement-breakpoint
CREATE INDEX `login_failures_origin` ON `login_failures` (`account_id`,`origin`,`at`);--> statement-breakpoint
CREATE INDEX `login_failures_at` ON `login_failures` (`at`);