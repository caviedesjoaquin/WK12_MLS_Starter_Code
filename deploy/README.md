# Deployment (Podman + Quadlet + Caddy)

```
Internet :80/:443 -> Caddy (TLS, auto Let's Encrypt)
                       |- /api/*  -> threadhive-backend:3000   (private network)
                       '- /*      -> threadhive-frontend:5143  (private network)
```

Only Caddy publishes ports. Backend and frontend are reachable only on the
`threadhive` Podman network. The frontend calls `/api` (same origin), so there
is no CORS and no mixed content.

## One-time server setup
```bash
# 1. Let rootless Podman bind 80/443
sudo cp deploy/system/99-unprivileged-ports.conf /etc/sysctl.d/ && sudo sysctl --system

# 2. Firewall: allow web traffic, close the old direct ports
sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw allow 443/udp
sudo ufw delete allow 3000/tcp; sudo ufw delete allow 5143/tcp
#    ...and do the same in the Vultr dashboard firewall (80, 443 tcp+udp)

# 3. Keep user services alive without a login session
sudo loginctl enable-linger "$USER"
```
DNS for the hostname in `caddy/Caddyfile` must point at the server before the
first start, or certificate issuance fails.

## Build images (frontend now defaults to `VITE_API_URL=/api`)
```bash
cd ~/app/threadhive-backend  && podman build -t threadhive-backend  -f Containerfile .
cd ~/app/threadhive-frontend && podman build -t threadhive-frontend -f Containerfile .
```
Backend env file (not in the repo): `~/threadhive-backend.env`.

## Install and start
```bash
mkdir -p ~/.config/containers/systemd
cp ~/app/deploy/quadlet/* ~/.config/containers/systemd/
systemctl --user daemon-reload
systemctl --user start threadhive-backend threadhive-frontend threadhive-caddy
```
Remove any hand-started containers with the same names first (`podman rm -f`).

## Operations
```bash
systemctl --user restart threadhive-caddy        # after editing the Caddyfile
journalctl --user -u threadhive-caddy -f         # certificate / proxy logs
```
Certificates live in the `caddy_data` volume; don't delete it (Let's Encrypt
rate limits).
