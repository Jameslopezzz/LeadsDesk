<?php
declare(strict_types=1);

namespace LeadsDesk\Controllers;

use LeadsDesk\ApiException;
use LeadsDesk\Context;
use LeadsDesk\Db;
use LeadsDesk\Settings;

final class SystemController
{
    public function __construct(private Context $c)
    {
    }

    public function clock(array $p, array $b): array
    {
        $this->c->authorize('system.manage');
        $v = $b['now'] ?? null;
        if ($v === null || $v === '') {
            $this->c->settings()->set('test_now', null);
            $this->c->audit('system.clock', 'real time');
            return ['ok' => true];
        }
        if (!is_string($v) || !preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/', $v) || strtotime($v) === false) {
            throw new ApiException(422, 'Select date and time');
        }
        $this->c->settings()->set('test_now', $v);
        $this->c->audit('system.clock', $v);
        return ['ok' => true];
    }

    /** Erases tickets and feedback and restores policies, calendar and clock to defaults.
     *  Users, the catalog, master lists and the access log are kept. */
    public function reset(array $p, array $b): array
    {
        $c = $this->c;
        $c->authorize('system.manage');
        $c->db->begin();
        $c->db->run('DELETE FROM tickets');
        $c->db->run('DELETE FROM feedback');
        $c->db->run('UPDATE ticket_counter SET n = 0 WHERE id = 1');
        $c->db->run("DELETE FROM settings WHERE setting_key LIKE 'sla\\_adj:%'");
        foreach (['days', 'holidays', 'rush_limit', 'revisions', 'test_now'] as $k) {
            $c->settings()->set($k, Settings::DEFAULTS[$k]);
        }
        $c->audit('system.reset', 'demo data reset');
        return ['ok' => true];
    }

    public function export(array $p, array $b): array
    {
        $c = $this->c;
        $c->authorize('data.export');
        $c->audit('data.export', 'Marketing-UAT-results.json');
        $users = $c->db->all('SELECT id, email, name, role, dep, `position`, active, approval, created_at FROM users');
        return [
            'exportedAt' => gmdate('c'),
            'settings'   => $c->settings()->all(),
            'materials'  => \LeadsDesk\Materials::all($c->db),
            'tickets'    => array_map([\LeadsDesk\Tickets::class, 'fromRow'], $c->db->all('SELECT * FROM tickets ORDER BY created_at')),
            'feedback'   => array_map(fn($r) => ['id' => (int) $r['id'], 'tester' => $r['tester'], 'at' => Db::iso($r['created_at']),
                                                 'results' => Db::unjson($r['results'], [])], $c->db->all('SELECT * FROM feedback ORDER BY created_at')),
            /* credentials are never exported */
            'users'      => $users,
        ];
    }
}
