<?php
declare(strict_types=1);

namespace LeadsDesk\Controllers;

use LeadsDesk\Auth;
use LeadsDesk\Context;
use LeadsDesk\Db;
use LeadsDesk\Materials;
use LeadsDesk\Permissions;
use LeadsDesk\Tickets;

/* Everything the browser needs after sign-in, filtered to what THIS user may see. */
final class BootstrapController
{
    public function __construct(private Context $c)
    {
    }

    public function show(array $p = [], array $b = []): array
    {
        return self::build($this->c);
    }

    public static function build(Context $c): array
    {
        $u = $c->user;
        $s = $c->settings();
        $db = $c->db;
        $out = [
            'user'        => $u,
            'csrf'        => Auth::csrf(),
            'perms'       => Permissions::forUser($u),
            'roleLabels'  => Permissions::ROLE_LABELS,
            'categories'  => $s->get('categories'),
            'departments' => $s->get('departments'),
            'reasons'     => $s->get('hold_reasons'),
            'days'        => $s->get('days'),
            'holidays'    => $s->get('holidays'),
            'rush'        => (int) $s->get('rush_limit'),
            'revisions'   => (int) $s->get('revisions'),
            'now'         => $s->get('test_now'),
            'catalog'     => [],
            'tickets'     => [],
            'users'       => [],
            'audit'       => [],
            'activity'    => null,
            'feedback'    => [],
        ];

        $out['slaStaff'] = SlaRatingController::staff($c);

        if ($c->can('ticket.create') || $c->can('settings.catalog')) {
            $out['catalog'] = Materials::all($db);
        }

        Tickets::expireHolds($c); /* holds whose duration is over go back to work before the list is read */
        if ($c->can('ticket.view.all')) {
            $rows = $db->all('SELECT * FROM tickets ORDER BY created_at DESC, id DESC');
        } elseif ($c->can('ticket.view.own')) {
            $rows = $db->all('SELECT * FROM tickets WHERE owner_id = ? ORDER BY created_at DESC, id DESC', [$u['id']]);
        } else {
            $rows = [];
        }
        $out['tickets'] = array_map([Tickets::class, 'fromRow'], $rows);

        /* People list: administrators (users.manage) see everyone; a Supervisor (users.view only) sees just the
           accounts in their own department; everyone else gets none. */
        if ($c->can('users.manage') || $c->can('users.view')) {
            $sql = 'SELECT id, email, name, role, dep, `position`, approval, active, created_at FROM users';
            $rows = $c->can('users.manage')
                ? $db->all($sql . ' ORDER BY name')
                : $db->all($sql . ' WHERE dep = ? ORDER BY name', [$u['dep']]);
            $out['users'] = array_map(
                fn($r) => ['id' => $r['id'], 'email' => $r['email'], 'name' => $r['name'], 'role' => $r['role'],
                           'dep' => $r['dep'], 'position' => $r['position'], 'approval' => $r['approval'],
                           'active' => (bool) $r['active'], 'created' => Db::iso($r['created_at'])],
                $rows
            );
        }
        if ($c->can('users.manage') || $c->can('users.view')) {
            $out['roleMatrix'] = Permissions::roleMatrix();
            $out['registry'] = Permissions::REGISTRY;
        }
        if ($c->can('audit.view')) {
            $log = $db->all('SELECT at, actor AS `by`, action, detail FROM audit_logs ORDER BY at DESC, id DESC LIMIT 200');
            foreach ($log as &$l) {
                $l['at'] = Db::iso($l['at']);
            }
            unset($l);
            $out['audit'] = array_reverse($log);
        }
        if ($c->can('dashboard.admin')) {
            $out['activity'] = self::activity($c);
        }
        if ($c->can('feedback.submit')) {
            /* Feedback history: staff with analytics access see everyone's submissions, others only their own.
               The newest of the user's own submissions pre-fills the checklist (the browser reads feedback.at(-1)). */
            $mine = $db->one('SELECT tester, created_at, results FROM feedback WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 1', [$u['id']]);
            if ($mine) {
                $out['feedback'] = [['tester' => $mine['tester'], 'at' => Db::iso($mine['created_at']), 'results' => Db::unjson($mine['results'], [])]];
            }
            $sql = 'SELECT f.id, f.tester, f.created_at, f.results, u.email FROM feedback f LEFT JOIN users u ON u.id = f.user_id';
            $rows = $c->can('analytics.view')
                ? $db->all($sql . ' ORDER BY f.created_at DESC, f.id DESC LIMIT 50')
                : $db->all($sql . ' WHERE f.user_id = ? ORDER BY f.created_at DESC, f.id DESC LIMIT 50', [$u['id']]);
            $out['feedbackHistory'] = array_map(fn($r) => [
                'id' => (int) $r['id'], 'tester' => $r['tester'], 'by' => $r['email'],
                'at' => Db::iso($r['created_at']), 'results' => Db::unjson($r['results'], []),
            ], $rows);
        }
        return $out;
    }

    /** Sign-in / denied counts for the last 7 days and each user's last sign-in. */
    private static function activity(Context $c): array
    {
        $since = gmdate('Y-m-d H:i:s', time() - 7 * 86400);
        $signIns = (int) $c->db->value("SELECT COUNT(*) FROM audit_logs WHERE action = 'login' AND at >= ?", [$since]);
        $denied = (int) $c->db->value("SELECT COUNT(*) FROM audit_logs WHERE action = 'access.denied' AND at >= ?", [$since]);
        $lastIn = [];
        foreach ($c->db->all("SELECT actor, MAX(at) AS at FROM audit_logs WHERE action = 'login' GROUP BY actor") as $r) {
            $lastIn[$r['actor']] = Db::iso($r['at']);
        }
        return ['signIns' => $signIns, 'denied' => $denied, 'lastIn' => (object) $lastIn];
    }
}
