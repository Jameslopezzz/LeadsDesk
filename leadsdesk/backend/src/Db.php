<?php
declare(strict_types=1);

namespace LeadsDesk;

use PDO;

/* Thin PDO wrapper. Every value is bound as a parameter (prepared statements), never concatenated.
   Dates are stored in UTC; ts() / iso() convert between ISO-8601 strings and DATETIME values. */
final class Db
{
    private ?PDO $pdo = null;
    private int $depth = 0;

    public function __construct(private array $cfg)
    {
    }

    public static function fromConfig(): self
    {
        return new self(require LD_ROOT . '/backend/config/database.php');
    }

    public function pdo(): PDO
    {
        if ($this->pdo) {
            return $this->pdo;
        }
        $c = $this->cfg;
        try {
            $this->pdo = new PDO(
                "mysql:host={$c['host']};port={$c['port']};dbname={$c['name']};charset=utf8mb4",
                $c['user'],
                $c['pass'],
                [
                    PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
                    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                    PDO::ATTR_EMULATE_PREPARES   => false,
                    PDO::ATTR_STRINGIFY_FETCHES  => false,
                ]
            );
            $this->pdo->exec("SET time_zone = '+00:00'");
        } catch (\PDOException $e) {
            error_log('DB connect failed: ' . $e->getMessage());
            throw new ApiException(503, 'Cannot connect to the database. Start MySQL in XAMPP and import database/leadsdesk_db.sql.');
        }
        return $this->pdo;
    }

    public function all(string $sql, array $params = []): array
    {
        $st = $this->pdo()->prepare($sql);
        $st->execute($params);
        return $st->fetchAll();
    }

    public function one(string $sql, array $params = []): ?array
    {
        $st = $this->pdo()->prepare($sql);
        $st->execute($params);
        $r = $st->fetch();
        return $r === false ? null : $r;
    }

    public function value(string $sql, array $params = []): mixed
    {
        $r = $this->one($sql, $params);
        return $r === null ? null : array_values($r)[0];
    }

    /** Runs INSERT/UPDATE/DELETE and returns the affected row count. */
    public function run(string $sql, array $params = []): int
    {
        $st = $this->pdo()->prepare($sql);
        $st->execute($params);
        return $st->rowCount();
    }

    /** Inserts one row (column => value) and returns the auto-increment id (0 for non-numeric keys). */
    public function insert(string $table, array $row): string
    {
        $cols = array_keys($row);
        $sql = 'INSERT INTO `' . $table . '` (`' . implode('`,`', $cols) . '`) VALUES (' . implode(',', array_fill(0, count($cols), '?')) . ')';
        try {
            $this->run($sql, array_values($row));
        } catch (\PDOException $e) {
            if (($e->errorInfo[1] ?? 0) === 1062) {
                throw new ApiException(409, 'That value already exists');
            }
            throw $e;
        }
        return $this->pdo()->lastInsertId();
    }

    /** UPDATE `table` SET col=? ... WHERE id = ? */
    public function update(string $table, array $patch, string $idCol, mixed $id): int
    {
        $set = implode(',', array_map(fn($c) => "`$c` = ?", array_keys($patch)));
        return $this->run("UPDATE `$table` SET $set WHERE `$idCol` = ?", [...array_values($patch), $id]);
    }

    /* ---- transactions: the front controller commits on success and rolls back on any error ---- */
    public function begin(): void
    {
        if ($this->depth === 0) {
            $this->pdo()->beginTransaction();
        }
        $this->depth++;
    }

    public function finish(): void
    {
        if ($this->depth > 0 && $this->pdo && $this->pdo->inTransaction()) {
            $this->pdo->commit();
        }
        $this->depth = 0;
    }

    public function abort(): void
    {
        if ($this->pdo && $this->pdo->inTransaction()) {
            $this->pdo->rollBack();
        }
        $this->depth = 0;
    }

    /* ---- date helpers ---- */
    /** ISO-8601 (any offset) -> 'Y-m-d H:i:s' in UTC. */
    public static function ts(?string $iso): ?string
    {
        if ($iso === null || $iso === '') {
            return null;
        }
        return (new \DateTimeImmutable($iso))->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d H:i:s');
    }

    /** 'Y-m-d H:i:s' (UTC) -> ISO-8601 with Z. */
    public static function iso(?string $utc): ?string
    {
        if ($utc === null || $utc === '') {
            return null;
        }
        return (new \DateTimeImmutable($utc, new \DateTimeZone('UTC')))->format('Y-m-d\TH:i:s\Z');
    }

    public static function json(mixed $v): string
    {
        return json_encode($v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    }

    public static function unjson(mixed $s, mixed $default = null): mixed
    {
        if ($s === null || $s === '') {
            return $default;
        }
        return json_decode((string) $s, true) ?? $default;
    }

    public static function uuid(): string
    {
        $b = random_bytes(16);
        $b[6] = chr((ord($b[6]) & 0x0f) | 0x40);
        $b[8] = chr((ord($b[8]) & 0x3f) | 0x80);
        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4));
    }
}
