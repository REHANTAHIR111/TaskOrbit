-- Select your TaskOrbit database in phpMyAdmin, back it up, then import this file.
-- Adds only the OAuth identity mapping. Existing users and tasks are unchanged.
CREATE TABLE IF NOT EXISTS `social_accounts` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `provider` VARCHAR(16) NOT NULL,
    `provider_user_id` VARCHAR(191) NOT NULL,
    `created_at` TIMESTAMP NULL DEFAULT NULL,
    `updated_at` TIMESTAMP NULL DEFAULT NULL,
    PRIMARY KEY (`id`),
    KEY `social_accounts_user_id_index` (`user_id`),
    UNIQUE KEY `social_accounts_provider_provider_user_id_unique` (`provider`, `provider_user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
