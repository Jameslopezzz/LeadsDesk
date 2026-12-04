<?php
declare(strict_types=1);

namespace LeadsDesk;

/* Material catalog rows <-> the JSON shape the browser uses. */
final class Materials
{
    public static function fromRow(array $r): array
    {
        return [
            'id'       => (int) $r['id'],
            'category' => $r['category'],
            'name'     => $r['name'],
            'days'     => $r['days'] === null ? null : (int) $r['days'],
            'note'     => $r['note'],
            'brief'    => $r['brief'],
            'fields'   => Db::unjson($r['fields'], []),
        ];
    }

    public static function all(Db $db): array
    {
        return array_map([self::class, 'fromRow'], $db->all('SELECT * FROM materials ORDER BY id'));
    }

    public static function find(Db $db, int $id): ?array
    {
        $r = $db->one('SELECT * FROM materials WHERE id = ?', [$id]);
        return $r ? self::fromRow($r) : null;
    }
}
