UPDATE `scans` SET `site_id` = NULL WHERE (`site_id` IS NOT NULL AND `site_id` NOT IN (SELECT `id` FROM `sites`));--> statement-breakpoint
DELETE FROM `comparisons` WHERE (`base_scan_id` IS NOT NULL AND `base_scan_id` NOT IN (SELECT `scan_id` FROM `scans`)) OR (`current_scan_id` IS NOT NULL AND `current_scan_id` NOT IN (SELECT `scan_id` FROM `scans`));--> statement-breakpoint
DELETE FROM `comparison_diffs` WHERE (`comparison_id` IS NOT NULL AND `comparison_id` NOT IN (SELECT `id` FROM `comparisons`));--> statement-breakpoint
DELETE FROM `scan_routes` WHERE (`scan_id` IS NOT NULL AND `scan_id` NOT IN (SELECT `scan_id` FROM `scans`));--> statement-breakpoint
DELETE FROM `pack_runs` WHERE (`scan_id` IS NOT NULL AND `scan_id` NOT IN (SELECT `scan_id` FROM `scans`));--> statement-breakpoint
DELETE FROM `assertions` WHERE (`scan_id` IS NOT NULL AND `scan_id` NOT IN (SELECT `scan_id` FROM `scans`));--> statement-breakpoint
DELETE FROM `scan_crux` WHERE (`scan_id` IS NOT NULL AND `scan_id` NOT IN (SELECT `scan_id` FROM `scans`));
