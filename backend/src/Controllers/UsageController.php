<?php
declare(strict_types=1);

namespace LeadsDesk\Controllers;

use LeadsDesk\ApiException;
use LeadsDesk\Context;
use LeadsDesk\Db;

/* Rush and revision usage of a department: how many were used and WHICH requests used them.
   Every signed-in account may read its OWN department. Staff who can already see every request
   (ticket.view.all) may pick another department. Only the few fields needed to identify a request are returned. */
final class UsageController
{
    public function __construct(private Context $c)
    {
    }

    public function show(array $p, array $b): array
    {
        $c = $this->c;
        $c->authorize('usage.view');
        $s = $c->settings();

        $dep = (string) $c->user['dep'];
        $asked = isset($_GET['dep']) ? trim((string) $_GET['dep']) : '';
        if ($asked !== '' && $asked !== $dep) {
            if (!$c->can('ticket.view.all')) {
                $c->deny('usage.view:' . $asked);
            }
            $dep = $asked;
        }

        /* Month: "YYYY-MM" (the month a request was submitted in, same rule as the monthly rush quota) or "all". */
        $m = isset($_GET['month']) ? (string) $_GET['month'] : '';
        $params = [$dep];
        $range = '';
        if ($m === 'all') {
            $month = 'all';
        } else {
            if (!preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $m)) {
                $m = $s->now()->format('Y-m');
            }
            $start = new \DateTimeImmutable($m . '-01 00:00:00', new \DateTimeZone(date_default_timezone_get()));
            $params[] = Db::ts($start->format(DATE_ATOM));
            $params[] = Db::ts($start->modify('+1 month')->format(DATE_ATOM));
            $range = ' AND created_at >= ? AND created_at < ?';
            $month = $m;
        }

        $rows = $c->db->all(
            'SELECT id, subject, person, `position`, status, rush, revision, created_at, material, policy FROM tickets'
            . ' WHERE dep = ?' . $range . ' AND (rush = 1 OR revision > 0) ORDER BY created_at DESC, id DESC',
            $params
        );

        $defaultLimit = (int) $s->get('revisions');
        $items = [];
        $rush = 0;
        $revTickets = 0;
        $revTotal = 0;
        foreach ($rows as $r) {
            $mat = Db::unjson($r['material'], []);
            $pol = Db::unjson($r['policy'], []);
            $rev = (int) $r['revision'];
            $isRush = (bool) $r['rush'];
            $rush += $isRush ? 1 : 0;
            $revTickets += $rev > 0 ? 1 : 0;
            $revTotal += $rev;
            $items[] = [
                'id'            => $r['id'],
                'subject'       => $r['subject'],
                'person'        => $r['person'],
                'position'      => $r['position'],
                'status'        => $r['status'],
                'material'      => ($mat['name'] ?? ''),
                'category'      => ($mat['category'] ?? ''),
                'created'       => Db::iso($r['created_at']),
                'rush'          => $isRush,
                'revision'      => $rev,
                'revisionLimit' => (int) ($pol['revisions'] ?? $defaultLimit),
            ];
        }

        return [
            'dep'            => $dep,
            'month'          => $month,
            'rushLimit'      => (int) $s->get('rush_limit'),
            'rushUsed'       => $rush,
            'revisionLimit'  => $defaultLimit,
            'revisionTickets'=> $revTickets,
            'revisionTotal'  => $revTotal,
            'items'          => $items,
        ];
    }
}
