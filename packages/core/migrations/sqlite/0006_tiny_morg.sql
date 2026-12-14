ALTER TABLE `scan_routes` ADD `execution_layer` text;--> statement-breakpoint
ALTER TABLE `scan_routes` ADD `timing_ms` real;--> statement-breakpoint
ALTER TABLE `scan_routes` ADD `warnings_count` integer;--> statement-breakpoint
ALTER TABLE `scan_routes` ADD `has_runtime_error` integer;