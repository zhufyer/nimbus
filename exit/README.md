# Exit locations

Each location is a tiny Worker (`exit.js`) deployed with a Cloudflare **placement hint** (`placement.region`), so it runs in the Cloudflare data center next to that cloud region. Outbound connections then leave from that city, and sites see a Cloudflare IP from that country.

`regions.txt` lists the 55 regions the apps ship with (one per distinct data center, 31 countries). `exit_relay.json` maps each exit to the nearest relay region, used for Cloudflare-hosted sites (Workers can't open sockets to Cloudflare's own IPs).

## Deploy

```bash
npm i -g wrangler && wrangler login
EXIT_TOKEN=$(openssl rand -hex 24) ZONE=example.com ./exit/deploy.sh
```

Then on the main `nimbus` Worker:

- vars `EXIT_BASE` = `https://example.com/_x/`, `EXITS` = the id list the script prints, `EXIT_RELAY` = the contents of `exit_relay.json`
- secret `EXIT_TOKEN` = the same token
- compatibility flag `global_fetch_strictly_public` (lets the Worker reach the exit routes on its own zone)

Check an exit: `curl "https://example.com/_x/aws-eu-central-1/whoami?k=$EXIT_TOKEN"` prints its country, city, IP and data center.

Free plan note: an account can hold 100 Workers, so 55 exits fit alongside the main one.
