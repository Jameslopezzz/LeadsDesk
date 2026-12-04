-- =====================================================================
-- Upgrade for an EXISTING LeadsDesk database (do not run on a fresh import:
-- leadsdesk_db.sql already contains all of this).
--   1. sign in by e-mail address instead of username
--   2. new Supervisor role
--   3. claiming of requests (Pending Requests tab)
-- Data is kept. Take a backup (phpMyAdmin > Export) before running.
-- =====================================================================
USE `leadsdesk_db`;

-- 1. username -> email (the three demo accounts get @leads.com addresses;
--    any other existing username becomes "<username>@leads.com" - edit them in User Management).
ALTER TABLE `users` DROP INDEX `users_username_uq`;
ALTER TABLE `users` CHANGE `username` `email` VARCHAR(190) NOT NULL;
UPDATE `users` SET `email` = CONCAT(LOWER(`email`), '@leads.com') WHERE `email` NOT LIKE '%@%';
ALTER TABLE `users` ADD UNIQUE KEY `users_email_uq` (`email`);
ALTER TABLE `audit_logs` MODIFY `actor` VARCHAR(190) NOT NULL DEFAULT '-';

-- 2. Supervisor role
ALTER TABLE `users` MODIFY `role` ENUM('requestor','employee','supervisor','admin') NOT NULL DEFAULT 'requestor';
INSERT IGNORE INTO `users` (`id`,`email`,`name`,`role`,`dep`,`position`,`active`,`approval`,`password_hash`)
SELECT '00000000-0000-4000-8000-000000000004','supervisor@leads.com','Marketing Supervisor','supervisor','Marketing','Marketing Supervisor',1,'approved',`password_hash`
FROM `users` WHERE `id` = '00000000-0000-4000-8000-000000000001';

-- 3. claiming (existing unclaimed "Pending Validation" requests simply show up in Pending Requests)
ALTER TABLE `tickets`
  ADD COLUMN `claimed_by`      CHAR(36)     NULL AFTER `responded_at`,
  ADD COLUMN `claimed_by_name` VARCHAR(100) NULL AFTER `claimed_by`,
  ADD COLUMN `claimed_at`      DATETIME     NULL AFTER `claimed_by_name`,
  ADD KEY `tickets_claimed_idx` (`claimed_by`),
  ADD CONSTRAINT `tickets_claimed_fk` FOREIGN KEY (`claimed_by`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- Accounts must follow the department rule (Marketing = employee, others = requestor).
-- Admins and supervisors are left as they are.
UPDATE `users` SET `role` = 'employee'  WHERE `role` IN ('employee','requestor') AND `dep` = 'Marketing';
UPDATE `users` SET `role` = 'requestor' WHERE `role` IN ('employee','requestor') AND `dep` <> 'Marketing';
