# Real-Time Collaborative Code Editor

A real-time multiplayer code editor built with **React**, **Monaco Editor**, **Yjs (CRDT)**, and **Socket.IO**, containerized with **Docker** and deployed on **AWS EC2**.

## Live Demo
- **Live App:** http://13.238.185.70
- **Docker Hub Image:** `vamshisikshi/collab-editor:latest`

## Tech Stack
- **Frontend:** React, Vite, Monaco Editor, Yjs (`y-monaco`, `y-socket.io`)
- **Backend:** Node.js, Express, Socket.IO, `y-socket.io`
- **DevOps & Cloud:** Multi-stage Docker build (`node:20-alpine`), Docker Hub, AWS EC2 (Ubuntu 24.04)

## Run Locally with Docker
```bash
docker run -d -p 3000:3000 --name collab-app vamshisikshi/collab-editor:latest
