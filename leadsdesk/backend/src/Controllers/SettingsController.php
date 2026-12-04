<?php
declare(strict_types=1);

namespace LeadsDesk\Controllers;

use LeadsDesk\ApiException;
use LeadsDesk\Context;
use LeadsDesk\Validate;

final class SettingsController
{
    public function __construct(private Context $c)
    {
    }

    public function policies(array $p, array $b): array
    {
        $this->c->authorize('settings.policies');
        $s = $this->c->settings();
        $s->set('rush_limit', Validate::int($b['rush'] ?? null, 'Rush limit', 0, 100));
        $s->set('revisions', Validate::int($b['revisions'] ?? null, 'Included revisions', 0, 100));
        $this->c->audit('settings.policies', 'rush=' . $s->get('rush_limit') . ' revisions=' . $s->get('revisions'));
        return ['ok' => true];
    }

    public function calendar(array $p, array $b): array
    {
        $this->c->authorize('settings.calendar');
        $days = array_values(array_unique(array_map('intval', is_array($b['days'] ?? null) ? $b['days'] : [])));
        sort($days);
        $holidays = Validate::lines($b['holidays'] ?? [], 'Holidays');
        if (!$days || array_filter($days, fn($d) => $d < 0 || $d > 6) || array_filter($holidays, fn($h) => !Validate::date($h))) {
            throw new ApiException(422, 'Select working days and valid holiday dates (YYYY-MM-DD)');
        }
        sort($holidays);
        $s = $this->c->settings();
        $s->set('days', $days);
        $s->set('holidays', $holidays);
        $this->c->audit('settings.calendar', count($days) . ' working days, ' . count($holidays) . ' holidays');
        return ['ok' => true];
    }

    public function lists(array $p, array $b): array
    {
        $c = $this->c;
        $c->authorize('settings.lists');
        $cats = Validate::lines($b['categories'] ?? null, 'Project types');
        $deps = Validate::lines($b['departments'] ?? null, 'Departments');
        $reasons = Validate::lines($b['reasons'] ?? null, 'Hold reasons');
        if (!$deps || !$reasons) {
            throw new ApiException(422, 'Keep at least one department and one hold reason');
        }

        /* Never orphan data that still points at a removed category or department. */
        $usedCats = array_column($c->db->all('SELECT DISTINCT category FROM materials'), 'category');
        $usedDeps = array_unique(array_merge(
            array_column($c->db->all('SELECT DISTINCT dep FROM tickets'), 'dep'),
            array_column($c->db->all('SELECT DISTINCT dep FROM users'), 'dep')
        ));
        if (array_diff($usedCats, $cats) || array_diff($usedDeps, $deps)) {
            throw new ApiException(422, 'Keep existing referenced categories and departments');
        }
        $s = $c->settings();
        $s->set('categories', $cats);
        $s->set('departments', $deps);
        $s->set('hold_reasons', $reasons);
        $c->audit('settings.lists', count($cats) . ' types, ' . count($deps) . ' departments, ' . count($reasons) . ' reasons');
        return ['ok' => true];
    }
}
