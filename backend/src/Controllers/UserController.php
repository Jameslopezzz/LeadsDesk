<?php
declare(strict_types=1);

namespace LeadsDesk\Controllers;

use LeadsDesk\ApiException;
use LeadsDesk\Auth;
use LeadsDesk\Context;
use LeadsDesk\Db;
use LeadsDesk\Permissions;
use LeadsDesk\Validate;

final class UserController
{
    public function __construct(private Context $c)
    {
    }

    private function activeAdminsExcept(string $id): int
    {
        return (int) $this->c->db->value("SELECT COUNT(*) FROM users WHERE role = 'admin' AND active = 1 AND approval = 'approved' AND id <> ?", [$id]);
    }

    /** Fields shared by create and update. The role is read separately (see roleFrom). */
    private function common(array $b): array
    {
        return [
            'name'     => Validate::text($b['name'] ?? '', 'Full name', 100),
            'dep'      => Validate::oneOf($b['dep'] ?? null, $this->c->settings()->get('departments'), 'department'),
            'position' => Validate::text($b['position'] ?? '', 'Position / job title', 100, false),
            'active'   => !isset($b['active']) || (bool) $b['active'],
        ];
    }

    /** The role chosen in the dropdown: requestor, employee, supervisor or admin. */
    private function roleFrom(array $b): string
    {
        return Validate::oneOf($b['role'] ?? null, array_keys(Permissions::ROLE_LABELS), 'role');
    }

    /** Only administrators create accounts, and they choose the role (Requestor, Employee, Supervisor, Administrator). */
    public function create(array $p, array $b): array
    {
        $c = $this->c;
        $c->authorize('users.create');
        $c->authorize('users.roles');
        $email = Auth::normalizeEmail($b['email'] ?? '');
        $row = $this->common($b);
        $row['role'] = $this->roleFrom($b);
        $row['active'] = $row['active'] ? 1 : 0;
        $row += [
            'id'            => Db::uuid(),
            'email'         => $email,
            'approval'      => 'approved', /* accounts created by an administrator need no approval */
            'password_hash' => password_hash(Auth::validatePassword($b['password'] ?? null), PASSWORD_DEFAULT),
        ];
        if ($c->db->one('SELECT id FROM users WHERE email = ?', [$email])) {
            throw new ApiException(409, 'An account with that email address already exists');
        }
        $c->db->insert('users', $row);
        $c->audit('user.created', "$email as {$row['role']} ({$row['dep']})");
        return ['ok' => true];
    }

    /** Elevated accounts (Supervisor / Administrator) can only be edited by an administrator. */
    private const ELEVATED = ['supervisor', 'admin'];

    public function update(array $p, array $b): array
    {
        $c = $this->c;
        $c->authorize('users.manage');
        $id = (string) $p['id'];
        $old = $c->db->one('SELECT id, email, name, role, dep, `position`, active, approval FROM users WHERE id = ?', [$id]);
        if (!$old) {
            throw new ApiException(404, 'User not found');
        }
        if (in_array($old['role'], self::ELEVATED, true) && $old['id'] !== $c->user['id']) {
            $c->authorize('users.roles');
        }
        $new = $this->common($b);
        $self = $old['id'] === $c->user['id'];

        /* Role: chosen from the dropdown. Changing it needs users.roles (Administrator only); your own role is fixed. */
        if ($self) {
            $new['role'] = $old['role'];
            $new['active'] = true;
        } else {
            $new['role'] = isset($b['role']) ? $this->roleFrom($b) : $old['role'];
            if ($new['role'] !== $old['role']) {
                $c->authorize('users.roles');
            }
        }
        if ($old['role'] === 'admin' && ($new['role'] !== 'admin' || !$new['active']) && $this->activeAdminsExcept($id) < 1) {
            throw new ApiException(422, 'At least one active administrator is required');
        }
        $changes = [];
        if ($old['role'] !== $new['role']) $changes[] = "role {$old['role']} -> {$new['role']}";
        if ((bool) $old['active'] !== $new['active']) $changes[] = $new['active'] ? 'activated' : 'deactivated';
        if ($old['dep'] !== $new['dep']) $changes[] = "department {$old['dep']} -> {$new['dep']}";
        if ($old['name'] !== $new['name']) $changes[] = 'name changed';
        if ($old['position'] !== $new['position']) $changes[] = 'position changed';

        $patch = $new;
        if (isset($b['password']) && $b['password'] !== '') { /* password reset */
            $patch['password_hash'] = password_hash(Auth::validatePassword($b['password']), PASSWORD_DEFAULT);
            $changes[] = 'password reset';
        }
        $patch['active'] = $patch['active'] ? 1 : 0;
        $c->db->update('users', $patch, 'id', $id);
        $c->audit('user.updated', $old['email'] . ': ' . ($changes ? implode(', ', $changes) : 'no changes'));
        return ['ok' => true];
    }

    /** Permanently delete an account (Administrator only). Their requests and feedback are kept, but no longer
     *  point at a user. You cannot delete yourself or the last active administrator. */
    public function delete(array $p, array $b): array
    {
        $c = $this->c;
        $c->authorize('users.delete');
        $id = (string) $p['id'];
        $u = $c->db->one('SELECT id, email, role, active, approval FROM users WHERE id = ?', [$id]);
        if (!$u) {
            throw new ApiException(404, 'User not found');
        }
        if ($u['id'] === $c->user['id']) {
            throw new ApiException(422, 'You cannot delete your own account');
        }
        if ($u['role'] === 'admin' && $this->activeAdminsExcept($id) < 1) {
            throw new ApiException(422, 'At least one active administrator is required');
        }
        $c->db->run('DELETE FROM users WHERE id = ?', [$id]);
        $c->audit('user.deleted', $u['email'] . ' (' . $u['role'] . ')');
        return ['ok' => true];
    }

    /** Loads a sign-up that is still awaiting a decision (or was rejected earlier). */
    private function applicant(string $id): array
    {
        $u = $this->c->db->one('SELECT id, email, name, role, dep, approval FROM users WHERE id = ?', [$id]);
        if (!$u) {
            throw new ApiException(404, 'User not found');
        }
        return $u;
    }

    /** Approve an account that is still pending (legacy sign-ups). The role follows the department. */
    public function approve(array $p, array $b): array
    {
        $c = $this->c;
        $c->authorize('users.manage');
        $u = $this->applicant((string) $p['id']);
        if ($u['approval'] === 'approved') {
            throw new ApiException(422, 'This account is already approved');
        }
        $role = Permissions::roleForDepartment((string) $u['dep']); /* never chosen by hand */
        $c->db->update('users', ['approval' => 'approved', 'active' => 1, 'role' => $role], 'id', $u['id']);
        $c->audit('user.approved', $u['email'] . ' as ' . $role);
        return ['ok' => true];
    }

    /** Reject a pending sign-up. The account stays on file (it can still be approved later). */
    public function reject(array $p, array $b): array
    {
        $c = $this->c;
        $c->authorize('users.manage');
        $u = $this->applicant((string) $p['id']);
        if ($u['approval'] !== 'pending') {
            throw new ApiException(422, 'Only pending sign-ups can be rejected');
        }
        $c->db->update('users', ['approval' => 'rejected', 'active' => 0], 'id', $u['id']);
        $c->audit('user.rejected', $u['email']);
        return ['ok' => true];
    }
}
