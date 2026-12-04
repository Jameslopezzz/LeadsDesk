<?php
declare(strict_types=1);

namespace LeadsDesk;

/* PHP-session authentication. Passwords are password_hash() hashes in the users table. */
final class Auth
{
    private const IDLE_SECONDS = 8 * 3600;

    public static function start(): void
    {
        if (session_status() === PHP_SESSION_ACTIVE) {
            return;
        }
        session_name(Env::get('SESSION_NAME', 'leadsdesk') ?? 'leadsdesk');
        session_set_cookie_params([
            'lifetime' => 0,
            'path'     => '/',
            'httponly' => true,
            'samesite' => 'Lax',
            'secure'   => Env::bool('COOKIE_SECURE', false),
        ]);
        session_start();
    }

    /** Loads the signed-in user fresh from the database on EVERY request, so a role change or
     *  deactivation takes effect immediately. Returns null when not signed in. */
    public static function resolve(Context $c): ?array
    {
        $uid = $_SESSION['uid'] ?? null;
        if (!is_string($uid)) {
            return null;
        }
        if (time() - (int) ($_SESSION['last'] ?? 0) > self::IDLE_SECONDS) {
            self::destroy();
            return null;
        }
        $u = $c->db->one('SELECT id, email, name, role, dep, `position`, active, approval FROM users WHERE id = ?', [$uid]);
        if (!$u || !$u['active'] || $u['approval'] !== 'approved') {
            self::destroy();
            return null;
        }
        $u['active'] = (bool) $u['active'];
        $_SESSION['last'] = time();
        return $c->user = $u;
    }

    /** Lower-cases and validates an e-mail address (used for sign-in and for account creation). */
    public static function normalizeEmail(mixed $v): string
    {
        $e = is_scalar($v) ? strtolower(trim((string) $v)) : '';
        if ($e === '' || strlen($e) > 190 || !filter_var($e, FILTER_VALIDATE_EMAIL)) {
            throw new ApiException(422, 'Enter a valid email address (e.g. name@company.com)');
        }
        return $e;
    }

    public static function login(Context $c, string $email, string $password): array
    {
        if ($password === '') {
            throw new ApiException(422, 'Enter your email address and password');
        }
        $email = self::normalizeEmail($email); /* 422 when it is not an email address (e.g. an old-style username) */

        /* Throttle: 5 failures per email and 30 per network in 15 minutes. */
        $since = gmdate('Y-m-d H:i:s', time() - 900);
        $net = self::net();
        $byUser = (int) $c->db->value("SELECT COUNT(*) FROM audit_logs WHERE action = 'login.failed' AND actor = ? AND at >= ?", [mb_substr($email, 0, 190), $since]);
        $byNet = (int) $c->db->value("SELECT COUNT(*) FROM audit_logs WHERE action = 'login.failed' AND detail LIKE ? AND at >= ?", ['%net=' . $net . '%', $since]);
        if ($byUser >= 5 || $byNet >= 30) {
            throw new ApiException(429, 'Too many failed attempts. Try again in 15 minutes.');
        }

        $u = $c->db->one('SELECT id, email, name, role, dep, `position`, active, approval, password_hash FROM users WHERE email = ?', [$email]);
        /* Always run one hash verification so timing does not reveal whether the user exists. */
        $ok = password_verify($password, $u['password_hash'] ?? password_hash('x', PASSWORD_DEFAULT));
        if (!$u || !$ok) {
            Audit::log($c->db, 'login.failed', 'bad credentials net=' . $net, $email);
            throw new ApiException(401, 'Incorrect email or password');
        }
        /* The password is correct, so it is safe to tell the person why they cannot get in yet.
           (Telling this before checking the password would reveal which email addresses exist.) */
        if ($u['approval'] === 'pending') {
            throw new ApiException(403, 'Your account is waiting for administrator approval.');
        }
        if ($u['approval'] === 'rejected') {
            throw new ApiException(403, 'Your account was not approved. Please contact an administrator.');
        }
        if (!$u['active']) {
            Audit::log($c->db, 'login.failed', 'inactive account net=' . $net, $email);
            throw new ApiException(401, 'Incorrect email or password');
        }

        session_regenerate_id(true);
        $_SESSION['uid'] = $u['id'];
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
        $_SESSION['last'] = time();
        unset($u['password_hash']);
        $u['active'] = (bool) $u['active'];
        $c->user = $u;
        $c->audit('login', $email . ' as ' . $u['role']);
        return $u;
    }

    public static function logout(Context $c): void
    {
        $c->audit('logout', (string) ($c->user['email'] ?? ''));
        self::destroy();
    }

    public static function destroy(): void
    {
        $_SESSION = [];
        if (session_status() === PHP_SESSION_ACTIVE) {
            session_destroy();
        }
    }

    /** Short anonymous fingerprint of the client address (used for abuse limits, never shown). */
    public static function net(): string
    {
        return substr(hash('sha256', (string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown')), 0, 12);
    }

    public static function csrf(): string
    {
        return (string) ($_SESSION['csrf'] ?? '');
    }

    public static function checkCsrf(): void
    {
        $sent = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
        if (!is_string($sent) || $sent === '' || !hash_equals(self::csrf(), $sent)) {
            throw new ApiException(403, 'Your session expired. Reload the page.');
        }
    }

    public static function validatePassword(mixed $pw): string
    {
        if (!is_string($pw) || strlen($pw) < 8 || strlen($pw) > 200) {
            throw new ApiException(422, 'Password must be 8 to 200 characters');
        }
        return $pw;
    }
}
