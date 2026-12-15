# Client on Vercel, server on your computer

On this branch the React client is hosted on Vercel and the API, the render
worker and FFmpeg run on your own computer. Vercel cannot run FFmpeg, and a
free container host does not have the memory for it, so the rendering stays
local.

```
visitor's browser ──► Vercel (the built client)
                        │  /api/* and /media/*
                        ▼
                      tunnel ──► server on your computer ──► MongoDB, FFmpeg
```

The browser only ever talks to the Vercel address. Vercel forwards `/api` and
`/media` to a tunnel that leads to your computer, so sign-in, cookies and
video playback work exactly as they do locally. The rules are in
[client/vercel.json](client/vercel.json).

The site works only while your computer is on, the server is running and the
tunnel is open.

## One-time setup

1. **Vercel project.** On vercel.com choose Add New → Project and import this
   repository. Set **Root Directory** to `client`. Vercel detects Vite by
   itself. In the project's Settings, make `vercel-frontend` the production
   branch.
2. **Tunnel program.** Install Cloudflare's tunnel client. It needs no
   account:

   ```bash
   brew install cloudflared
   ```

   On Windows: `winget install Cloudflare.cloudflared`.
3. **Server settings.** In `server/.env`, set the address Vercel gave the
   project and the number of proxies in front of the server:

   ```
   CLIENT_ORIGIN=https://your-project.vercel.app
   TRUST_PROXY=2
   ```

   `CLIENT_ORIGIN` must match the Vercel address exactly, with no slash at the
   end. Sign-in and every other change is refused from any other address.

## Every time you put the site online

1. Start the server:

   ```bash
   npm run dev:server
   ```

2. In a second terminal, open the tunnel to the server's port (the `PORT` in
   `server/.env`: 5000, or 5001 on a Mac):

   ```bash
   cloudflared tunnel --url http://localhost:5001
   ```

   It prints an address ending in `.trycloudflare.com`.
3. Give that address to the client and publish it:

   ```bash
   npm run vercel:backend -- https://the-address.trycloudflare.com
   ```

   ```bash
   git commit -am "Point Vercel at the current tunnel" && git push
   ```

   Vercel redeploys in about a minute.

A free tunnel gets a new address each time it starts, so step 3 is needed
again after every restart of `cloudflared`. Leave it running and the address
stays. A tunnel with a fixed address (a Cloudflare named tunnel on your own
domain, or another tunnel service) makes step 3 a one-time job.

## Things to know

- Renders use your computer's CPU and your API keys, for anyone who has the
  link.
- Videos are stored where `STORAGE_DRIVER` in `server/.env` says: `local`
  keeps them on your disk, `gridfs` in MongoDB.
- Running everything locally is unchanged: `npm run dev` and
  http://localhost:5173 work as before, with or without the tunnel.
- If the site loads but sign-in fails with "Request origin is not allowed",
  `CLIENT_ORIGIN` does not match the Vercel address. If every request fails,
  the tunnel is closed or `client/vercel.json` holds an old address.
