<?php
declare(strict_types=1);

namespace LeadsDesk;

/* Ticket mapping between database rows and the JSON shape the browser uses, plus workflow rules. */
final class Tickets
{
    public const STATUSES = ['Pending Validation', 'In Progress', 'On Hold', 'Revision', 'For Approval', 'Closed'];

    public static function fromRow(array $r): array
    {
        return [
            'id'          => $r['id'],
            'ownerId'     => $r['owner_id'],
            'person'      => $r['person'],
            'dep'         => $r['dep'],
            'position'    => $r['position'] ?? '',
            'subject'     => $r['subject'],
            'url'         => $r['url'],
            'attachments' => Db::unjson($r['attachments'], []),
            'material'    => Db::unjson($r['material'], []),
            'answers'     => Db::unjson($r['answers'], []),
            'rush'        => (bool) $r['rush'],
            'created'     => Db::iso($r['created_at']),
            'status'      => $r['status'],
            'start'       => Db::iso($r['start_at']),
            'target'      => $r['target'] === null ? null : (int) $r['target'],
            'closed'      => Db::iso($r['closed_at']),
            'revision'    => (int) $r['revision'],
            'policy'      => Db::unjson($r['policy'], []),
            'holds'       => Db::unjson($r['holds'], []),
            'history'     => Db::unjson($r['history'], []),
            'beforeHold'  => $r['before_hold'],
            'approver'    => $r['approver'],
            'triaged'     => Db::iso($r['triaged_at']),
            'triageResult'=> Db::unjson($r['triage_result']),
            'responded'   => Db::iso($r['responded_at']),
            'claimedBy'     => $r['claimed_by'] ?? null,
            'claimedByName' => $r['claimed_by_name'] ?? null,
            'claimedAt'     => Db::iso($r['claimed_at'] ?? null),
        ];
    }

    /** Columns that workflow actions may change, encoded for MySQL. */
    public static function patch(array $t): array
    {
        return [
            'owner_id'      => $t['ownerId'],
            'answers'       => Db::json(array_values($t['answers'])),
            'attachments'   => Db::json(array_values($t['attachments'])),
            'status'        => $t['status'],
            'start_at'      => Db::ts($t['start']),
            'target'        => $t['target'],
            'closed_at'     => Db::ts($t['closed']),
            'revision'      => $t['revision'],
            'holds'         => Db::json(array_values($t['holds'])),
            'history'       => Db::json(array_values($t['history'])),
            'before_hold'   => $t['beforeHold'],
            'approver'      => $t['approver'],
            'triaged_at'    => Db::ts($t['triaged']),
            'triage_result' => $t['triageResult'] === null ? null : Db::json($t['triageResult']),
            'responded_at'  => Db::ts($t['responded']),
            'claimed_by'      => $t['claimedBy'],
            'claimed_by_name' => $t['claimedByName'],
            'claimed_at'      => Db::ts($t['claimedAt']),
        ];
    }

    /** If the open hold has run its course, ends it, returns the request to the status it had before the hold and logs it.
     *  Returns true when the ticket changed (the caller saves it). The history entry is stamped with the moment the hold ended. */
    public static function expireHold(array &$t, \DateTimeImmutable $now): bool
    {
        if ($t['status'] !== 'On Hold' || !$t['holds']) {
            return false;
        }
        $i = count($t['holds']) - 1;
        $h = $t['holds'][$i];
        if (!empty($h['end']) || empty($h['until'])) {
            return false;
        }
        $until = new \DateTimeImmutable($h['until']);
        if ($until > $now) {
            return false;
        }
        $back = $t['beforeHold'] ?: 'In Progress';
        $t['holds'][$i]['end'] = $h['until'];
        $t['status'] = $back;
        $t['history'][] = self::entry($h['until'], $back, 'On-hold duration ended. The SLA clock is running again; the request is back to ' . $back . '.', ['name' => 'System', 'id' => null]);
        return true;
    }

    /** Ends every on-hold period whose duration is over (called when the app loads data). */
    public static function expireHolds(Context $c): void
    {
        $ids = $c->db->all("SELECT id FROM tickets WHERE status = 'On Hold'");
        if (!$ids) {
            return;
        }
        $now = $c->settings()->now();
        $c->db->begin();
        foreach ($ids as $r) {
            $row = $c->db->one('SELECT * FROM tickets WHERE id = ? FOR UPDATE', [$r['id']]);
            if (!$row) {
                continue;
            }
            $t = self::fromRow($row);
            if (self::expireHold($t, $now)) {
                $c->db->update('tickets', self::patch($t), 'id', $t['id']);
            }
        }
        $c->db->finish();
    }

    /** Which statuses a ticket may move to from its current status. */
    public static function allowedNext(array $t): array
    {
        return match ($t['status']) {
            'Pending Validation' => ['In Progress'],
            'In Progress'        => ['On Hold', 'Revision', 'For Approval'],
            'On Hold'            => [$t['beforeHold'] ?: 'In Progress'],
            'Revision'           => ['In Progress', 'On Hold', 'For Approval'],
            'For Approval'       => ['Revision', 'On Hold', 'Closed'],
            default              => [],
        };
    }

    /** The catalog lists no SLA days ("TBD - Pending Marketing Confirmation") and nobody has estimated them yet. */
    public static function slaIsTbd(array $t): bool
    {
        return ($t['material']['days'] ?? null) === null && empty($t['target']);
    }

    public static function needsTriage(array $t): bool
    {
        return str_contains((string) ($t['material']['note'] ?? ''), 'triage');
    }

    public static function entry(string $at, string $status, string $comment, array $user, array $extra = []): array
    {
        return ['at' => $at, 'status' => $status, 'comment' => $comment, 'actor' => $user['name'], 'actorId' => $user['id']] + $extra;
    }
}
