<?php
declare(strict_types=1);

namespace LeadsDesk;

final class Audit
{
    public static function log(Db $db, string $action, string $detail = '', ?string $by = null): void
    {
        try {
            $db->insert('audit_logs', [
                'actor'  => mb_substr($by ?? '-', 0, 190),
                'action' => mb_substr($action, 0, 64),
                'detail' => mb_substr($detail, 0, 500),
            ]);
        } catch (\Throwable $e) {
            error_log('Audit write failed: ' . $e->getMessage());
        }
    }
}
