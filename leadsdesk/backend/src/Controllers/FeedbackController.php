<?php
declare(strict_types=1);

namespace LeadsDesk\Controllers;

use LeadsDesk\ApiException;
use LeadsDesk\Context;
use LeadsDesk\Db;
use LeadsDesk\Validate;

final class FeedbackController
{
    private const RESULTS = ['Not tested', 'Pass', 'Fail', 'Change requested'];

    public function __construct(private Context $c)
    {
    }

    public function save(array $p, array $b): array
    {
        $this->c->authorize('feedback.submit');
        $tester = Validate::text($b['tester'] ?? '', 'Tester name', 100);
        $list = $b['results'] ?? null;
        if (!is_array($list) || count($list) > 50) {
            throw new ApiException(422, 'Invalid feedback');
        }
        $results = array_map(fn($r) => [
            'test'    => Validate::text($r['test'] ?? '', 'Test', 200),
            'result'  => Validate::oneOf($r['result'] ?? null, self::RESULTS, 'result'),
            'remarks' => Validate::text($r['remarks'] ?? '', 'Remarks', 500, false),
        ], array_values($list));
        $this->c->db->insert('feedback', ['user_id' => $this->c->user['id'], 'tester' => $tester, 'results' => Db::json($results)]);
        $this->c->audit('feedback.saved', $tester);
        return ['ok' => true];
    }
}
