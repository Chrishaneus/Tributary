#!/bin/sh
# Points Phorge at its database, brings the schema up to date, makes the test user and its API token,
# then serves Phorge. Safe to run on every start.
set -e
cd /srv/phorge
# Written directly: "bin/config set" would try the default database host before it's changed.
php -r 'file_put_contents("conf/local/local.json", json_encode([
  "mysql.host" => getenv("MYSQL_HOST"),
  "mysql.user" => "root",
  "mysql.pass" => getenv("MYSQL_PASSWORD"),
  "phabricator.base-uri" => getenv("PHORGE_URL"),
], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));'
./bin/storage upgrade --force
php /usr/local/share/phorge/setup.php
exec apache2-foreground
