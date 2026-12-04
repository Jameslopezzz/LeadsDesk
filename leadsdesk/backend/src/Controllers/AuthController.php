<?php
declare(strict_types=1);

namespace LeadsDesk\Controllers;

use LeadsDesk\ApiException;
use LeadsDesk\Auth;
use LeadsDesk\Context;

final class AuthController
{
    public function __construct(private Context $c)
    {
    }

    public function login(array $p, array $b): array
    {
        Auth::login($this->c, (string) ($b['email'] ?? ''), (string) ($b['password'] ?? ''));
        return BootstrapController::build($this->c);
    }

    public function logout(array $p, array $b): array
    {
        Auth::logout($this->c);
        return ['ok' => true];
    }

    public function changePassword(array $p, array $b): array
    {
        $u = $this->c->user;
        $row = $this->c->db->one('SELECT password_hash FROM users WHERE id = ?', [$u['id']]);
        if (!$row || !password_verify((string) ($b['current'] ?? ''), $row['password_hash'])) {
            throw new ApiException(422, 'Current password is incorrect');
        }
        $new = Auth::validatePassword($b['password'] ?? null);
        $this->c->db->update('users', ['password_hash' => password_hash($new, PASSWORD_DEFAULT)], 'id', $u['id']);
        $this->c->audit('password.changed', $u['email']);
        return ['ok' => true];
    }
}
