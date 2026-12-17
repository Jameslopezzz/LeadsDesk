<?php
declare(strict_types=1);

/* API front controller: every /api/* request lands here. */

require __DIR__ . '/../../backend/bootstrap.php';

use LeadsDesk\ApiException;
use LeadsDesk\Auth;
use LeadsDesk\Context;
use LeadsDesk\Http;
use LeadsDesk\Controllers as C;

header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');
header('Referrer-Policy: same-origin');

/* [method, path pattern, controller, action, public?] */
$routes = [
    ['POST', '/auth/login',              C\AuthController::class,      'login',          true],
    ['POST', '/auth/logout',             C\AuthController::class,      'logout',         false],
    ['POST', '/auth/password',           C\AuthController::class,      'changePassword', false],
    ['GET',  '/bootstrap',               C\BootstrapController::class, 'show',           false],

    ['GET',  '/usage',                   C\UsageController::class,    'show',           false],

    ['POST', '/tickets',                 C\TicketController::class,    'create',         false],
    ['PUT',  '/tickets/{id}/answers',    C\TicketController::class,    'answers',        false],
    ['POST', '/tickets/{id}/transition', C\TicketController::class,    'transition',     false],
    ['POST', '/tickets/{id}/claim',      C\TicketController::class,    'claim',          false],
    ['POST', '/tickets/{id}/triage',     C\TicketController::class,    'triage',         false],
    ['POST', '/tickets/{id}/attachments',C\TicketController::class,    'attach',         false],
    ['POST', '/tickets/{id}/respond',    C\TicketController::class,    'respond',        false],
    ['PUT',  '/tickets/{id}/owner',      C\TicketController::class,    'owner',          false],

    ['PUT',  '/settings/policies',       C\SettingsController::class,  'policies',       false],
    ['PUT',  '/settings/calendar',       C\SettingsController::class,  'calendar',       false],
    ['PUT',  '/settings/lists',          C\SettingsController::class,  'lists',          false],

    ['POST', '/materials',               C\CatalogController::class,   'create',         false],
    ['PUT',  '/materials/{id}',          C\CatalogController::class,   'update',         false],
    ['DELETE', '/materials/{id}',        C\CatalogController::class,   'delete',         false],

    ['POST', '/users',                   C\UserController::class,      'create',         false],
    ['PUT',  '/users/{id}',              C\UserController::class,      'update',         false],
    ['DELETE', '/users/{id}',            C\UserController::class,      'delete',         false],
    ['POST', '/users/{id}/approve',      C\UserController::class,      'approve',        false],
    ['POST', '/users/{id}/reject',       C\UserController::class,      'reject',         false],

    ['PUT',  '/staff/{id}/sla-rating',   C\SlaRatingController::class, 'save',           false],

    ['POST', '/feedback',                C\FeedbackController::class,  'save',           false],

    ['PUT',  '/system/clock',            C\SystemController::class,    'clock',          false],
    ['POST', '/system/reset',            C\SystemController::class,    'reset',          false],
    ['GET',  '/export',                  C\SystemController::class,    'export',         false],
];

$ctx = null;
try {
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $path = (string) parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
    $pos = strpos($path, '/api/');
    $path = '/' . trim($pos === false ? $path : substr($path, $pos + 5), '/');
    $path = preg_replace('#^/index\.php(?=/|$)#', '', $path) ?: '/'; /* also works as api/index.php/bootstrap */

    $match = null;
    $params = [];
    foreach ($routes as $r) {
        $re = '#^' . preg_replace('#\{(\w+)\}#', '(?P<$1>[A-Za-z0-9_-]+)', $r[1]) . '$#';
        if ($r[0] === $method && preg_match($re, $path, $m)) {
            $match = $r;
            $params = array_filter($m, 'is_string', ARRAY_FILTER_USE_KEY);
            break;
        }
    }
    if (!$match) {
        throw new ApiException(404, 'Not found');
    }

    /* Cross-site forms cannot set this header, which blocks CSRF on every state-changing call. */
    if ($method !== 'GET' && ($_SERVER['HTTP_X_REQUESTED_WITH'] ?? '') !== 'XMLHttpRequest') {
        throw new ApiException(403, 'Forbidden');
    }

    $ctx = new Context();
    Auth::start();
    if (!$match[4]) {
        if (Auth::resolve($ctx) === null) {
            throw new ApiException(401, 'Please sign in');
        }
        if ($method !== 'GET') {
            Auth::checkCsrf();
        }
    }

    $controller = new $match[2]($ctx);
    $result = $controller->{$match[3]}($params, $method === 'GET' ? [] : Http::body());
    $ctx->db->finish(); /* commit the transaction a workflow action may have opened */
    Http::send($result);
} catch (ApiException $e) {
    $ctx?->db->abort();
    Http::send(['error' => $e->getMessage()], $e->status);
} catch (\Throwable $e) {
    $ctx?->db->abort();
    error_log('Unhandled: ' . $e);
    Http::send(['error' => 'Something went wrong on the server'], 500);
}
