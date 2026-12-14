# ReelMind CS324 presentation and demo

## Introduction

ReelMind turns a text prompt into a narrated MP4. It connects scriptwriting,
scene images, voice-over and video assembly in one workflow for short-form or
widescreen publishing.

## Features

- Choose an aspect ratio, visual style, image provider, voice, language and captions.
- Create a video, follow render progress, and stop an active job to recover its credit.
- Open the library, play and download a result, rename a finished video, or delete it.
- Demonstrate Standard, Premium and Admin using separate test accounts.

## Entity diagram

```mermaid
erDiagram
    USER ||--o{ SESSION : has
    USER o|--o{ VIDEO : owns
    VIDEO ||--o{ SCENE : embeds
    VIDEO ||--o{ LOG_ENTRY : embeds

    USER {
        ObjectId _id PK
        string email UK
        string passwordHash
        string role
        number videosUsed
    }
    SESSION {
        ObjectId _id PK
        ObjectId user FK
        string tokenHash UK
        date expiresAt
    }
    VIDEO {
        ObjectId _id PK
        ObjectId owner FK
        string prompt
        string title
        string voiceGender
        string status
        string videoPath
    }
    SCENE {
        number index
        string narration
        string imagePrompt
        number durationSec
    }
    LOG_ENTRY {
        date at
        string step
        string level
        string message
    }
```

MongoDB stores users, sessions and videos in separate collections. Each video
also represents a render job and contains its scenes and progress logs. The
owner link is optional for legacy videos. MongoDB indexes email and token hashes
uniquely, expires sessions automatically, and indexes owner, creation time and queue status.

## Frontend

Show `client/src/main.jsx` and `client/src/App.jsx` for React Router, static
routes, the dynamic `/videos/:id` route and access guards. Open
`components/` for the screens, `api/client.js` for requests, and
`hooks/usePolling.js` for progress updates. The frontend uses React and Vite.

## Backend

Show `server/src/routes/`, `controllers/`, and `models/` for the Express REST API
and MongoDB schemas. The worker in `pipeline/` takes jobs from the database and
runs the script, image, narration and assembly stages. Providers in `providers/`
handle AI calls. FFprobe measures scene audio and FFmpeg builds the MP4.
Authentication uses signed JWTs with jose, hashed passwords, and server-side role and owner checks.

## Conclusion

The job queue lets the API accept a render while the browser stays responsive.
ReelMind combines provider fallback, synchronized captions, and an authenticated
video library in a single application.

## Live demonstration

1. Follow the [README quick start](README.md#quick-start), run `npm run doctor`,
   and start `npm run dev` with the editor and terminal open. Use separate regular
   and admin demo accounts. Keep passwords and `server/.env` off the projector.
2. Pre-render a short 9:16 sample and verify playback. Keep the MP4 handy while
   the new job runs. The Windows offline settings use placeholders and local narration.
3. Open `/library` signed out and show the redirect to `/login`. Sign in as a
   regular user. Show how `/accounts` redirects to Create.
4. Generate a 15-second video, then show the detail URL and render progress.
   Show the Stop control and the credit refund on a disposable job if time allows.
5. Open the prepared clip, play it, rename it, and reload the page. Go to Library
   to see the saved title. Delete a disposable clip to finish the CRUD demonstration.
6. Sign in as the admin, open Accounts and change a test account's role.
