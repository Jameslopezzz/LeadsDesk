<?php
declare(strict_types=1);

namespace LeadsDesk\Controllers;

use LeadsDesk\ApiException;
use LeadsDesk\Context;
use LeadsDesk\Sla;
use LeadsDesk\Tickets;
use LeadsDesk\Validate;

/* Individual SLA ratings of Marketing staff. The calculated rating is the share of the closed requests a person
   claimed that met their SLA. A Marketing Supervisor may replace it, with a reason. */
final class SlaRatingController
{
    public const PREFIX = 'sla_adj:'; /* one settings row per adjusted employee */

    public function __construct(private Context $c)
    {
    }

    /** The people whose rating this account may see: everyone (supervisor / admin), only itself (employee), or nobody. */
    public static function staff(Context $c): array
    {
        $all = $c->can('sla.ratings.view');
        if (!$all && $c->user['role'] !== 'employee') {
            return [];
        }
        $sql = "SELECT id, name, active FROM users WHERE role = 'employee' AND approval = 'approved'";
        $rows = $all ? $c->db->all($sql . ' ORDER BY name') : $c->db->all($sql . ' AND id = ?', [$c->user['id']]);
        $s = $c->settings();
        return array_map(fn($r) => ['id' => $r['id'], 'name' => $r['name'], 'active' => (bool) $r['active'],
                                    'adjustment' => $s->get(self::PREFIX . $r['id'])], $rows);
    }

    public function save(array $p, array $b): array
    {
        $c = $this->c;
        $c->authorize('sla.ratings.edit');
        $u = $c->db->one("SELECT id, email FROM users WHERE id = ? AND role = 'employee' AND approval = 'approved'", [$p['id']]);
        if (!$u) {
            throw new ApiException(404, 'Employee not found');
        }
        $key = self::PREFIX . $u['id'];
        if (!empty($b['reset'])) {
            $c->db->run('DELETE FROM settings WHERE setting_key = ?', [$key]);
            $c->audit('sla.rating.reset', $u['email']);
            $c->settings()->forget($key);
            return ['slaStaff' => self::staff($c)];
        }
        $rate = Validate::int($b['rate'] ?? null, 'SLA rating (%)', 0, 100);
        $reason = Validate::text($b['reason'] ?? '', 'Reason', 500);

        /* Remember what the calculation said at the time of the edit. */
        $met = $measured = 0;
        $now = $c->settings()->now();
        foreach ($c->db->all("SELECT * FROM tickets WHERE claimed_by = ? AND status = 'Closed'", [$u['id']]) as $row) {
            $left = Sla::remaining(Tickets::fromRow($row), $now);
            if ($left !== null) {
                $measured++;
                $met += $left >= 0 ? 1 : 0;
            }
        }
        $c->settings()->set($key, ['rate' => $rate, 'reason' => $reason, 'by' => $c->user['name'], 'at' => $now->format(DATE_ATOM),
                                   'calculated' => $measured ? (int) round($met / $measured * 100) : null, 'measured' => $measured]);
        $c->audit('sla.rating.edited', $u['email'] . ' -> ' . $rate . '% | ' . $reason);
        return ['slaStaff' => self::staff($c)];
    }
}
