<?php
declare(strict_types=1);

namespace LeadsDesk\Controllers;

use LeadsDesk\ApiException;
use LeadsDesk\Context;
use LeadsDesk\Db;
use LeadsDesk\Materials;
use LeadsDesk\Permissions;
use LeadsDesk\Sla;
use LeadsDesk\Tickets;
use LeadsDesk\Validate;

/* Ticket actions. Each one: authorize -> validate -> apply -> save -> return the updated ticket. */
final class TicketController
{
    public function __construct(private Context $c)
    {
    }

    private function iso(): string
    {
        return $this->c->settings()->now()->format(DATE_ATOM);
    }

    /** Loads a ticket the user may view; anything else looks like "not found".
     *  Mutating actions run in a transaction and lock the row, so two staff editing the same
     *  request cannot overwrite each other (the front controller commits or rolls back). */
    private function load(string $id, bool $lock = true): array
    {
        if ($lock) {
            $this->c->db->begin();
        }
        $row = $this->c->db->one('SELECT * FROM tickets WHERE id = ?' . ($lock ? ' FOR UPDATE' : ''), [$id]);
        $t = $row ? Tickets::fromRow($row) : null;
        /* An on-hold period has a fixed length: when it is over the request is back in work (SLA running) before anything else happens. */
        if ($t && $lock && Tickets::expireHold($t, $this->c->settings()->now())) {
            $this->c->db->update('tickets', Tickets::patch($t), 'id', $t['id']);
        }
        if (!$t || !Permissions::canTicket('view', $this->c->user, $t)) {
            throw new ApiException(404, 'Request not found');
        }
        return $t;
    }

    private function allow(string $action, array $t): void
    {
        if (!Permissions::canTicket($action, $this->c->user, $t)) {
            $this->c->deny("ticket.$action:" . $t['id']);
        }
    }

    /** Staff may process a request only after claiming it, and only the claimer (or a supervisor / administrator) may then work on it.
     *  Requests that were never claimed and are already past validation (created before claiming existed) stay open to all staff. */
    private function allowProcess(array $t): void
    {
        $this->allow('manage', $t);
        $me = $this->c->user;
        if (empty($t['claimedBy'])) {
            if ($t['status'] === 'Pending Validation') {
                throw new ApiException(422, 'Claim this request from the Pending Requests tab before working on it');
            }
            return;
        }
        if ($t['claimedBy'] !== $me['id'] && !$this->c->can('ticket.takeover')) {
            throw new ApiException(403, 'This request was claimed by ' . ($t['claimedByName'] ?: 'another employee') . '. Only they, a supervisor or an administrator can work on it.');
        }
    }

    private function save(array $t): array
    {
        $this->c->db->update('tickets', Tickets::patch($t), 'id', $t['id']);
        $row = $this->c->db->one('SELECT * FROM tickets WHERE id = ?', [$t['id']]);
        if (!$row) {
            throw new ApiException(404, 'Request not found');
        }
        return ['ticket' => Tickets::fromRow($row)];
    }

    private function rushUsed(string $dep): int
    {
        $now = $this->c->settings()->now();
        $start = $now->modify('first day of this month')->setTime(0, 0, 0);
        $end = $start->modify('+1 month');
        return (int) $this->c->db->value(
            'SELECT COUNT(*) FROM tickets WHERE dep = ? AND rush = 1 AND created_at >= ? AND created_at < ?',
            [$dep, Db::ts($start->format(DATE_ATOM)), Db::ts($end->format(DATE_ATOM))]
        );
    }

    /** Next MKT-0001 style number. The UPDATE locks the counter row until commit, so creates are serialized
     *  and a rolled-back submission does not burn a number. */
    private function nextId(): string
    {
        $this->c->db->run('UPDATE ticket_counter SET n = LAST_INSERT_ID(n + 1) WHERE id = 1');
        return 'MKT-' . str_pad((string) $this->c->db->value('SELECT LAST_INSERT_ID()'), 4, '0', STR_PAD_LEFT);
    }

    public function create(array $p, array $b): array
    {
        $c = $this->c;
        $c->authorize('ticket.create');
        $u = $c->user;
        $s = $c->settings();

        $m = Materials::find($c->db, Validate::int($b['materialId'] ?? null, 'Material', 1, 2147483647));
        if (!$m) {
            throw new ApiException(422, 'Select a material');
        }
        $behalf = $c->can('ticket.create.behalf');
        $dep = $behalf ? Validate::oneOf($b['dep'] ?? null, $s->get('departments'), 'department') : $u['dep'];
        $person = $behalf ? Validate::text($b['person'] ?? '', 'Requester name', 100) : $u['name'];
        /* Job title of the requester (e.g. "IT Executive"), kept on the ticket so staff can see who it is from. */
        $position = $behalf ? Validate::text($b['position'] ?? '', 'Requester position', 100, false) : (string) ($u['position'] ?? '');
        $subject = Validate::text($b['subject'] ?? '', 'Request title', 200);
        $rush = !empty($b['rush']);
        $id = null;
        $c->db->begin();
        $id = $this->nextId();
        if ($rush && $this->rushUsed($dep) >= (int) $s->get('rush_limit')) {
            throw new ApiException(422, 'Monthly rush limit reached');
        }

        $answers = [];
        foreach (array_keys($m['fields']) as $i) {
            $answers[] = Validate::text($b['answers'][$i] ?? '', 'Answer', 1000, false);
        }
        $now = $this->iso();
        $special = str_contains((string) $m['note'], '20+') || str_starts_with((string) $m['name'], 'Rebrand asset rollout');

        $material = ['id' => $m['id'], 'category' => $m['category'], 'name' => $m['name'], 'days' => $m['days'],
                     'note' => $m['note'], 'brief' => $m['brief'], 'fields' => $m['fields']];
        $c->db->insert('tickets', [
            'id'          => $id,
            'owner_id'    => $u['id'],
            'person'      => $person,
            'dep'         => $dep,
            'position'    => $position,
            'subject'     => $subject,
            'url'         => Validate::url($b['url'] ?? ''),
            'attachments' => Db::json(Validate::names($b['attachments'] ?? [])),
            'material'    => Db::json($material),
            'answers'     => Db::json($answers),
            'rush'        => $rush ? 1 : 0,
            'status'      => 'Pending Validation',
            'created_at'  => Db::ts($now),
            /* The SLA clock starts the moment the request is submitted, whether or not an employee has claimed it yet. */
            'start_at'    => Db::ts($now),
            'target'      => $special ? null : $m['days'],
            'policy'      => Db::json(['days' => $s->get('days'), 'holidays' => $s->get('holidays'), 'revisions' => (int) $s->get('revisions')]),
            'holds'       => '[]',
            'history'     => Db::json([Tickets::entry($now, 'Pending Validation', 'Request submitted', $u)]),
        ]);
        $c->audit('ticket.created', $id);
        return ['ticket' => Tickets::fromRow($c->db->one('SELECT * FROM tickets WHERE id = ?', [$id]))];
    }

    public function answers(array $p, array $b): array
    {
        $t = $this->load($p['id']);
        $this->allowProcess($t);
        if ($t['status'] !== 'Pending Validation') {
            throw new ApiException(422, 'Information can only be edited before validation');
        }
        $list = is_array($b['answers'] ?? null) ? $b['answers'] : [];
        $t['answers'] = [];
        foreach (array_keys($t['material']['fields']) as $i) {
            $t['answers'][] = Validate::text($list[$i] ?? '', 'Answer', 1000, false);
        }
        return $this->save($t);
    }

    public function transition(array $p, array $b): array
    {
        $c = $this->c;
        $t = $this->load($p['id']);
        $this->allowProcess($t);
        $user = $c->user;
        $now = $this->iso();

        $n = (string) ($b['next'] ?? '');
        if (!in_array($n, Tickets::allowedNext($t), true)) {
            throw new ApiException(422, 'That status change is not allowed');
        }
        if ($n === 'Closed' && !$c->can('ticket.approve')) {
            throw new ApiException(403, 'Only the Marketing Supervisor or an Administrator can approve and close a request. Send it For Approval instead.');
        }
        $comment = Validate::text($b['comment'] ?? '', 'Comments', 2000);

        if ($t['status'] === 'Pending Validation') {
            foreach ($t['material']['fields'] as $i => $f) {
                if (!empty($f['required']) && trim((string) ($t['answers'][$i] ?? '')) === '') {
                    throw new ApiException(422, 'Complete and save all mandatory information first');
                }
            }
            if (empty($t['target'])) {
                $t['target'] = Validate::leadTime($b['agreed'] ?? null, 'Agreed lead time');
            }
            if (empty($t['start'])) { /* normally set at submission; only older requests lack it */
                $t['start'] = $t['created'] ?: $now;
            }
        }
        if ($n === 'On Hold') {
            $reason = Validate::oneOf($b['reason'] ?? null, $c->settings()->get('hold_reasons'), 'hold reason');
            $detail = Validate::text($b['detail'] ?? '', 'Hold details', 500, false);
            if (preg_match('/other/i', $reason) && $detail === '') {
                throw new ApiException(422, 'Specify other reason');
            }
            /* The employee says how long the request stays on hold (working days). When that time is up the SLA clock
               continues by itself, and the employee can put the request on hold again. */
            $days = Validate::int($b['holdDays'] ?? null, 'Hold duration (working days)', 1, 30);
            $until = Sla::addWorkingDays($c->settings()->now(), $days, $t['policy'])->format(DATE_ATOM);
            $t['beforeHold'] = $t['status'];
            $t['holds'][] = ['start' => $now, 'end' => null, 'reason' => $reason, 'detail' => $detail, 'days' => $days, 'until' => $until];
            $comment .= ' | ' . trim($reason . ' ' . $detail) . ' | On hold for ' . $days . ' working day' . ($days === 1 ? '' : 's')
                . ', until ' . Sla::parse($until)->format('M j, Y g:i A');
        }
        if ($t['status'] === 'On Hold' && $t['holds']) { /* resumed early by hand */
            $t['holds'][count($t['holds']) - 1]['end'] = $now;
        }
        if ($n === 'Revision' && $t['status'] !== 'On Hold') {
            if ($t['revision'] >= (int) $t['policy']['revisions']) {
                throw new ApiException(422, 'Included revision limit reached. Additional revision policy needs Marketing confirmation.');
            }
            $t['revision']++;
        }
        if ($n === 'Closed') {
            if (Tickets::needsTriage($t) && empty($t['triaged'])) {
                throw new ApiException(422, 'Record triage and agreed production target first');
            }
            $approver = Validate::text($b['approver'] ?? '', 'Named approver', 100);
            $t['approver'] = $approver;
            $t['closed'] = $now;
            $comment .= ' | Approved by ' . $approver;
        }
        if ($t['status'] === 'Revision') { /* leaving Revision always ends the revision pause */
            Tickets::endRevisionPause($t, $now);
        }
        $t['responded'] = null;
        if ($n === 'Revision') {
            Tickets::enterRevision($t, $now, $t['status'] === 'On Hold');
            if (empty($t['responded'])) {
                $comment .= ' | SLA clock paused until the requester sends the revision';
            }
        }
        $t['status'] = $n;
        $t['history'][] = Tickets::entry($now, $n, $comment, $user);
        $c->audit('ticket.transition', $t['id'] . ' -> ' . $n);
        return $this->save($t);
    }

    public function triage(array $p, array $b): array
    {
        $t = $this->load($p['id']);
        $this->allowProcess($t);
        if (!Tickets::needsTriage($t) || !empty($t['triaged']) || $t['status'] !== 'In Progress') {
            throw new ApiException(422, 'Triage does not apply to this request');
        }
        $v = Validate::leadTime($b['production'] ?? null, 'Agreed production days');
        $comment = Validate::text($b['comment'] ?? '', 'Triage decision', 2000);
        $nowDt = $this->c->settings()->now();
        $now = $nowDt->format(DATE_ATOM);

        $rem = Sla::remaining($t, $nowDt);
        $t['triageResult'] = ['remaining' => $rem === null ? null : $rem * 1000, 'completed' => $now];
        $t['triaged'] = $now;
        $t['start'] = $now;
        $t['target'] = $v;
        $t['holds'] = [];
        $t['history'][] = Tickets::entry($now, 'Triage completed', $comment, $this->c->user);
        return $this->save($t);
    }

    /** An employee takes a request from the Pending Requests queue. The row is locked, so when two people
     *  click Claim at the same moment exactly one wins and the other gets a clear message.
     *  When the catalog says the SLA days are "TBD - Pending Marketing Confirmation" the claimer must enter an estimate now. */
    public function claim(array $p, array $b): array
    {
        $c = $this->c;
        $c->authorize('ticket.claim');
        $t = $this->load($p['id']);
        if ($t['status'] !== 'Pending Validation') {
            throw new ApiException(422, 'Only requests that are waiting in Pending Requests can be claimed');
        }
        if (!empty($t['claimedBy'])) {
            throw new ApiException(409, 'This request was already claimed by ' . ($t['claimedByName'] ?: 'another employee'));
        }
        $note = 'Claimed by ' . $c->user['name'];
        if (Tickets::slaIsTbd($t)) {
            $days = Validate::leadTime($b['days'] ?? null, 'Estimated SLA days');
            $t['target'] = $days;
            $note .= " | Estimated SLA: $days working day" . ($days === 1 ? '' : 's');
        }
        $now = $this->iso();
        $t['claimedBy'] = $c->user['id'];
        $t['claimedByName'] = $c->user['name'];
        $t['claimedAt'] = $now;
        $t['history'][] = Tickets::entry($now, 'Claimed', $note, $c->user);
        $c->audit('ticket.claimed', $t['id']);
        return $this->save($t);
    }

    public function attach(array $p, array $b): array
    {
        $t = $this->load($p['id']);
        $this->allow('attach', $t);
        $names = Validate::names($b['attachments'] ?? []);
        if (!$names) {
            throw new ApiException(422, 'Select at least one file');
        }
        $t['attachments'] = array_merge($t['attachments'], $names);
        $t['history'][] = Tickets::entry($this->iso(), 'Attachments added', count($names) . ' file(s) added', $this->c->user, ['attachments' => $names]);
        return $this->save($t);
    }

    public function respond(array $p, array $b): array
    {
        $t = $this->load($p['id']);
        $this->allow('respond', $t);
        $comment = Validate::text($b['comment'] ?? '', 'Response', 2000);
        $names = Validate::names($b['attachments'] ?? []);
        $now = $this->iso();
        $t['attachments'] = array_merge($t['attachments'], $names);
        $t['responded'] = $now;
        Tickets::answerRevision($t, $now);
        $t['history'][] = Tickets::entry($now, 'Revision response', $comment, $this->c->user, ['attachments' => $names]);
        return $this->save($t);
    }

    public function owner(array $p, array $b): array
    {
        $t = $this->load($p['id']);
        $this->allow('reassign', $t);
        $id = $b['ownerId'] ?? null;
        $u = null;
        if ($id !== null && $id !== '') {
            $u = $this->c->db->one("SELECT id, name, email FROM users WHERE id = ? AND active = 1 AND approval = 'approved'", [(string) $id]);
            if (!$u) {
                throw new ApiException(422, 'Select an active user');
            }
        }
        $new = $u['id'] ?? null;
        if (($t['ownerId'] ?? null) === $new) {
            return ['ticket' => $t];
        }
        $t['ownerId'] = $new;
        $t['history'][] = Tickets::entry($this->iso(), 'Owner reassigned', 'Request owner set to ' . ($u['name'] ?? 'Unassigned'), $this->c->user);
        $this->c->audit('ticket.reassign', $t['id'] . ' -> ' . ($u['email'] ?? 'none'));
        return $this->save($t);
    }
}
