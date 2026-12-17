<?php
declare(strict_types=1);

namespace LeadsDesk;

/* Configuration stored in the `settings` table (key -> JSON value). */
final class Settings
{
    public const DEFAULTS = [
        'days'         => [1, 2, 3, 4, 5],
        'holidays'     => [],
        'rush_limit'   => 2,
        'revisions'    => 2,
        'test_now'     => null,
        'categories'   => [],
        'departments'  => [],
        'hold_reasons' => [],
    ];

    private array $values;

    public function __construct(private Db $db)
    {
        $this->values = self::DEFAULTS;
        foreach ($db->all('SELECT setting_key, setting_value FROM settings') as $row) {
            $this->values[$row['setting_key']] = Db::unjson($row['setting_value']);
        }
    }

    public function get(string $key): mixed
    {
        return $this->values[$key] ?? null;
    }

    public function all(): array
    {
        return $this->values;
    }

    public function set(string $key, mixed $value): void
    {
        $this->db->run(
            'INSERT INTO settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)',
            [$key, Db::json($value)]
        );
        $this->values[$key] = $value;
    }

    /** Drops a value that was deleted from the table. */
    public function forget(string $key): void
    {
        unset($this->values[$key]);
    }

    /** Current time; honours the administrator's test clock. */
    public function now(): \DateTimeImmutable
    {
        $t = $this->values['test_now'];
        if (is_string($t) && $t !== '') {
            try {
                return new \DateTimeImmutable($t, new \DateTimeZone(date_default_timezone_get()));
            } catch (\Throwable) {
            }
        }
        return new \DateTimeImmutable('now', new \DateTimeZone(date_default_timezone_get()));
    }
}
