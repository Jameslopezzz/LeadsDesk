<?php
declare(strict_types=1);

namespace LeadsDesk;

/* Per-request services: database, settings and the signed-in user. */
final class Context
{
    public Db $db;
    public ?array $user = null;
    private ?Settings $settings = null;

    public function __construct()
    {
        $this->db = Db::fromConfig();
    }

    public function settings(): Settings
    {
        return $this->settings ??= new Settings($this->db);
    }

    public function reloadSettings(): void
    {
        $this->settings = null;
    }

    public function can(string $perm): bool
    {
        return Permissions::has($this->user, $perm);
    }

    /** Enforcement point: call at the top of every protected action. */
    public function authorize(string $perm): void
    {
        if (!$this->can($perm)) {
            $this->deny($perm);
        }
    }

    public function deny(string $what): never
    {
        Audit::log($this->db, 'access.denied', $what, $this->user['email'] ?? null);
        $this->db->finish(); /* keep the audit row even though the request fails */
        throw new ApiException(403, 'Access denied: your role does not permit this action.');
    }

    public function audit(string $action, string $detail = ''): void
    {
        Audit::log($this->db, $action, $detail, $this->user['email'] ?? null);
    }
}
