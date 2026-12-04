<?php
/* Database connection settings. The defaults match a fresh XAMPP install
   (MySQL user "root" with an empty password), so normally you change nothing.
   To override without editing this file, create a .env file in the project root, e.g.
       DB_HOST=127.0.0.1
       DB_NAME=leadsdesk_db
       DB_USER=root
       DB_PASS=secret
   This file is never served to browsers (backend/ is blocked by .htaccess). */
use LeadsDesk\Env;

return [
    'host' => Env::get('DB_HOST', '127.0.0.1'),
    'port' => (int) Env::get('DB_PORT', '3306'),
    'name' => Env::get('DB_NAME', 'leadsdesk_db'),
    'user' => Env::get('DB_USER', 'root'),
    'pass' => Env::get('DB_PASS', ''),
];
