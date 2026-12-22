# Phorge (the community fork of Phabricator) for testing the Git node's Phabricator provider.
# Built from the official PHP image and Phorge's own repository; see compose.test.yaml.
FROM php:8.2-apache
RUN apt-get update \
 && apt-get install -y --no-install-recommends git libzip-dev libpng-dev libcurl4-openssl-dev \
 && docker-php-ext-install mysqli pcntl gd zip curl opcache \
 && rm -rf /var/lib/apt/lists/*
ARG PHORGE_BRANCH=stable
RUN git clone --depth 1 --branch "$PHORGE_BRANCH" https://we.phorge.it/source/arcanist.git /srv/arcanist \
 && git clone --depth 1 --branch "$PHORGE_BRANCH" https://we.phorge.it/source/phorge.git /srv/phorge
RUN a2enmod rewrite && echo "ServerName 127.0.0.1" > /etc/apache2/conf-enabled/servername.conf
COPY vhost.conf /etc/apache2/sites-available/000-default.conf
COPY setup.php /usr/local/share/phorge/setup.php
COPY entrypoint.sh /usr/local/bin/phorge-entrypoint
RUN chmod +x /usr/local/bin/phorge-entrypoint
CMD ["phorge-entrypoint"]
