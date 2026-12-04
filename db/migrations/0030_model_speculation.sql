CREATE TABLE `model_draft_links` (
	`model_id` integer PRIMARY KEY NOT NULL,
	`draft_id` integer NOT NULL,
	FOREIGN KEY (`model_id`) REFERENCES `model_data`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`draft_id`) REFERENCES `model_data`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "model_draft_not_self" CHECK("model_draft_links"."model_id" != "model_draft_links"."draft_id")
);
--> statement-breakpoint
CREATE INDEX `model_draft_links_draft_idx` ON `model_draft_links` (`draft_id`);--> statement-breakpoint
ALTER TABLE `model_data` ADD `model_type` text;--> statement-breakpoint
ALTER TABLE `model_data` ADD `tokenizer_model` text;--> statement-breakpoint
ALTER TABLE `model_data` ADD `speculation_enabled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `model_data` ADD `draft_tokens` integer DEFAULT 3 NOT NULL;