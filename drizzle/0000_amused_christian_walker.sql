CREATE TABLE `batches` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`request_key` text NOT NULL,
	`report_date` text NOT NULL,
	`created_at` text NOT NULL,
	`mode` text NOT NULL,
	`provider` text NOT NULL,
	`model` text NOT NULL,
	`state` text NOT NULL,
	`row_count` integer NOT NULL,
	`input_rate` real,
	`output_rate` real
);
--> statement-breakpoint
CREATE UNIQUE INDEX `owner_request_key` ON `batches` (`owner`,`request_key`);--> statement-breakpoint
CREATE INDEX `owner_created` ON `batches` (`owner`,`created_at`);--> statement-breakpoint
CREATE TABLE `updates` (
	`id` text PRIMARY KEY NOT NULL,
	`batch_id` text NOT NULL,
	`position` integer NOT NULL,
	`raw` text NOT NULL,
	`data` text,
	`error` text,
	`attempts` text NOT NULL,
	`injection_warning` integer NOT NULL,
	`reported_days` integer,
	`repeated` text NOT NULL,
	`state` text NOT NULL,
	FOREIGN KEY (`batch_id`) REFERENCES `batches`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `updates_batch` ON `updates` (`batch_id`);