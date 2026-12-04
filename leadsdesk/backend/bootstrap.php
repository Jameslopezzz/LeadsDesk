<?php
declare(strict_types=1);

/* Loads configuration, registers the class autoloader and sets the time zone. */

define('LD_ROOT', dirname(__DIR__));

spl_autoload_register(static function (string $class): void {
    $prefix = 'LeadsDesk\\';
    if (strncmp($class, $prefix, strlen($prefix)) !== 0) {
        return;
    }
    $file = __DIR__ . '/src/' . str_replace('\\', '/', substr($class, strlen($prefix))) . '.php';
    if (is_file($file)) {
        require $file;
    }
});

\LeadsDesk\Env::load(LD_ROOT . '/.env');
date_default_timezone_set(\LeadsDesk\Env::get('APP_TIMEZONE', 'Asia/Manila'));
