<?php
declare(strict_types=1);

namespace LeadsDesk;

/* Central access control (RBAC). The single source of truth for WHO may do WHAT.
   The browser receives the resulting permission list only to hide buttons; every API
   endpoint re-checks here, so hiding a control is never the security boundary. */
final class Permissions
{
    public const ROLE_LABELS = [
        'requestor' => 'Requestor',
        'employee'  => 'Employee',
        'supervisor'=> 'Supervisor',
        'admin'     => 'Administrator',
    ];

    /* Used only to give a legacy pending sign-up a role when it is approved. Accounts created or edited by an
       administrator get the role chosen in the role dropdown. */
    public const MARKETING_DEPARTMENT = 'Marketing';

    public static function roleForDepartment(string $dep): string
    {
        return $dep === self::MARKETING_DEPARTMENT ? 'employee' : 'requestor';
    }

    public const REGISTRY = [
        'dashboard.requestor'  => 'View the personal dashboard (own requests only)',
        'dashboard.employee'   => 'View the Employee Dashboard (all requests)',
        'dashboard.admin'      => 'View the Administrator Dashboard',
        'ticket.create'        => 'Submit marketing requests',
        'ticket.create.behalf' => "Submit a request in another requester's name / department",
        'ticket.view.own'      => 'View requests the user submitted',
        'ticket.view.all'      => 'View requests submitted by all users',
        'ticket.attach.own'    => 'Add attachments to own open requests',
        'ticket.attach.any'    => 'Add attachments to any open request',
        'ticket.respond.own'   => 'Respond to a revision request on own request',
        'ticket.manage'        => 'Process requests: validate, update, hold, send for revision / approval, triage and close',
        'ticket.approve'       => 'Approve and close requests (Marketing Supervisor or Administrator only; employees can only send a request For Approval)',
        'sla.ratings.view'     => 'See the SLA rating of every Marketing employee (Marketing Supervisor or Administrator)',
        'sla.ratings.edit'     => 'Adjust an employee SLA rating, with a reason (Marketing Supervisor only)',
        'ticket.reassign'      => 'Reassign the owner of a request',
        'ticket.claim'         => 'See the Pending Requests tab and claim requests',
        'ticket.takeover'      => 'Process a request that another employee has claimed',
        'usage.view'           => "View the rush and revision usage of the user's own department (which requests used them)",
        'analytics.view'       => 'View request statistics and analytics',
        'settings.policies'    => 'Manage SLA / revision / rush policies (workflow rules)',
        'settings.catalog'     => 'Customize materials, request forms, fields and SLAs',
        'settings.calendar'    => 'Manage the business calendar',
        'settings.lists'       => 'Manage categories, departments and hold reasons',
        'users.view'           => 'View user accounts (a Supervisor sees only the accounts in their own department)',
        'users.manage'         => 'Edit users, activate / deactivate, reset passwords, approve sign-ups (Administrator only)',
        'users.create'         => 'Create user accounts (Administrator only)',
        'users.roles'          => 'Choose the role of an account: Requestor, Employee, Supervisor or Administrator (Administrator only)',
        'users.delete'         => 'Delete user accounts (Administrator only)',
        'audit.view'           => 'View the access / security log',
        'feedback.submit'      => 'Record UAT feedback',
        'system.manage'        => 'Test clock and demo reset',
        'data.export'          => 'Export system data and configuration',
    ];

    public static function grants(string $role): array
    {
        return match ($role) {
            'requestor' => [
                'dashboard.requestor', 'usage.view', 'ticket.create', 'ticket.view.own',
                'ticket.attach.own', 'ticket.respond.own', 'feedback.submit',
            ],
            'employee' => [
                'dashboard.employee', 'ticket.create', 'ticket.create.behalf',
                'ticket.view.all', 'ticket.attach.any', 'ticket.manage', 'ticket.claim',
                'usage.view', 'analytics.view', 'feedback.submit',
            ],
            /* Supervisor: every feature and function except creating, editing and deleting accounts (view-only, own department). Granting the Supervisor /
               Administrator roles is also kept with the Administrator, otherwise a supervisor could promote
               someone to admin and so get accounts created anyway. */
            'supervisor' => array_values(array_diff(array_keys(self::REGISTRY), ['users.create', 'users.roles', 'users.delete', 'users.manage'])),
            'admin' => array_values(array_diff(array_keys(self::REGISTRY), ['sla.ratings.edit'])),
            default => [],
        };
    }

    public static function roleMatrix(): array
    {
        $m = [];
        foreach (array_keys(self::ROLE_LABELS) as $r) {
            $m[$r] = self::grants($r);
        }
        return $m;
    }

    public static function has(?array $user, string $perm): bool
    {
        return $user !== null
            && !empty($user['active'])
            && isset(self::REGISTRY[$perm])
            && in_array($perm, self::grants((string) $user['role']), true)
            && (!in_array($perm, ['ticket.approve', 'sla.ratings.view', 'sla.ratings.edit'], true) || self::mayApprove($user));
    }

    /* Approving and closing: an Administrator, or a Supervisor who belongs to the Marketing department. */
    public static function mayApprove(array $user): bool
    {
        return $user['role'] === 'admin'
            || ($user['role'] === 'supervisor' && ($user['dep'] ?? '') === self::MARKETING_DEPARTMENT);
    }

    /** The permissions one account actually holds (role grants, minus those that also depend on the account, like department). */
    public static function forUser(array $user): array
    {
        return array_values(array_filter(self::grants((string) $user['role']), fn($p) => self::has($user, $p)));
    }

    /* Object-level ticket rules ($t is the client-shaped ticket). */
    public static function canTicket(string $action, ?array $user, array $t): bool
    {
        if ($user === null) {
            return false;
        }
        $owner = ($t['ownerId'] ?? null) !== null && $t['ownerId'] === $user['id'];
        return match ($action) {
            'view'    => self::has($user, 'ticket.view.all') || (self::has($user, 'ticket.view.own') && $owner),
            'attach'  => $t['status'] !== 'Closed'
                         && (self::has($user, 'ticket.attach.any') || (self::has($user, 'ticket.attach.own') && $owner)),
            'respond' => $t['status'] === 'Revision' && self::has($user, 'ticket.respond.own') && $owner,
            'manage'  => self::has($user, 'ticket.manage'),
            'reassign'=> self::has($user, 'ticket.reassign'),
            default   => false,
        };
    }
}
