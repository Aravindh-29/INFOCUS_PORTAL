# Nginx configuration

`infocus-portal.conf` routes `portal.infocuscs.com` to the portal at `127.0.0.1:3200`. It matches the initial HTTP configuration in the deployment guide. A second application should use its own server name, configuration file, and internal port.

Run these commands on Ubuntu as a sudo-enabled account. The portal service must already be running, and the domain must point to this VM.

## 1. Install the initial configuration

For a new setup:

```bash
sudo install -o root -g root -m 644 /opt/infocus/portal/hosting/nginx/infocus-portal.conf /etc/nginx/sites-available/infocus-portal
```

Copies the configuration into Nginx's available sites with root ownership. This replaces that destination file if it exists. Do not run this over a working Certbot-managed HTTPS configuration: this source file is the initial HTTP setup only. Routine application deployments do not require copying it again.

## 2. Enable the site

```bash
sudo ls -l /etc/nginx/sites-enabled/
```

Lists enabled sites. If an `infocus-portal` link already points to `/etc/nginx/sites-available/infocus-portal`, skip the next command.

```bash
sudo ln -s /etc/nginx/sites-available/infocus-portal /etc/nginx/sites-enabled/infocus-portal
```

Creates the link that enables the site. Keep other applications' configurations in place. Avoid enabling a duplicate configuration for the same domain.

## 3. Check and apply

```bash
sudo nginx -t
```

Validates the configuration. Continue only when the test succeeds without conflicting server-name warnings.

```bash
sudo systemctl reload nginx
```

Applies the configuration without stopping Nginx.

```bash
curl -I -H "Host: portal.infocuscs.com" http://127.0.0.1/login
```

Tests the domain routing through Nginx. Before SSO and HTTPS redirection are enabled, expect HTTP 200.

## 4. Enable HTTPS

Allow inbound TCP 80 and 443 in the VM's cloud firewall and any active host firewall. Keep application port 3200 and PostgreSQL port 5432 private. DNS must resolve to the VM from the public internet.

If Certbot is not already installed:

```bash
sudo snap install --classic certbot
```

Installs Certbot through Snap. Use this installation method consistently; do not mix it with another Certbot installation.

```bash
sudo /snap/bin/certbot --nginx -d portal.infocuscs.com --redirect
```

Requests the domain certificate, updates the installed Nginx configuration for HTTPS, and redirects HTTP to HTTPS. Follow the email and terms prompts. Stop and resolve any validation error before proceeding. Certificate files remain on the server; do not commit private keys to Git.

```bash
curl -I https://portal.infocuscs.com/login
curl -I http://portal.infocuscs.com/login
```

The first command verifies HTTPS (normally HTTP 200 before SSO). The second should redirect to HTTPS. A Microsoft sign-in redirect can be expected after SSO is enabled.

```bash
sudo /snap/bin/certbot renew --dry-run
```

Tests certificate renewal. The Certbot Snap supplies automatic renewal scheduling.

Set `APP_URL=https://portal.infocuscs.com` in the portal's private `.env.local`. For Microsoft SSO, register `https://portal.infocuscs.com/auth/callback` as the Web redirect URI in Entra ID.

## Troubleshooting

```bash
sudo tail -n 50 /var/log/nginx/infocus-error.log
```

Shows recent portal proxy errors. A 502 can indicate that the portal service is unavailable; a default Nginx 404 can indicate that this site is not enabled or the domain does not match.
