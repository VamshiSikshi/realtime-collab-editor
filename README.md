# Real-Time Collaborative IDE & Multi-Language Code Runner

A full-stack, real-time collaborative code editor and cloud IDE built with **React**, **Monaco Editor**, **Yjs (CRDT)**, **Socket.IO**, and **Node.js**, containerized with **Docker** and deployed on **AWS EC2**.

Multiple developers can join isolated rooms via shareable invite links, edit nested files and folders simultaneously with conflict-free synchronization, chat in real time, preview HTML/CSS, and execute **JavaScript**, **Python**, **Java**, and **C++** code directly on the server.

---

## Key Features

- **Conflict-Free Real-Time Collaboration (CRDT):** Powered by `Yjs` and `y-monaco` over `Socket.IO`, ensuring zero merge conflicts even when multiple users type on the same line concurrently.
- **Multi-Room & Presence Awareness:** Instant room creation (`room-xxxxx`), one-click invite link sharing, color-coded remote cursors with username labels, and live active-file indicators per user.
- **Multi-Folder & Multi-File Project Explorer:** Create nested folders (`+ Folder`) and files (`+ File`) with automatic language boilerplate generation, single-file downloads, and one-click full-project **`.zip` export** (`JSZip`).
- **Multi-Language Code Execution (`stdin` / `stdout`):** Executes **JavaScript (Node.js)**, **Python 3**, **Java (OpenJDK 17)**, and **C++ (`g++`)** in isolated temporary directories with custom `stdin` support, output buffer caps, and a 10-second hard execution timeout.
- **Live Browser Preview & JSON Utilities:** Sandboxed real-time preview pane for `HTML` and `CSS` files, plus one-click formatting and validation for `JSON`.
- **Real-Time Room Chat & Server-Side Persistence:** Integrated CRDT-synced team chat and debounced binary snapshot persistence (`Y.encodeStateAsUpdate`), preserving files, folders, and chat history across page reloads and container restarts via Docker volumes.

---

## System Architecture

    +-------------------------------------------------------------------+
    |                        Browser Client (React)                     |
    |  +-----------------------+  +----------------+  +--------------+  |
    |  |  Monaco Code Editor   |  | File/Folder    |  |  Room Chat   |  |
    |  |  (y-monaco binding)   |  | Explorer (ZIP) |  |  & Console   |  |
    |  +-----------+-----------+  +-------+--------+  +------+-------+  |
    |              |                      |                  |          |
    |              +----------------------+------------------+          |
    |                                     |                             |
    |                        Y.Doc (CRDT State + Awareness)             |
    +-------------------------------------+-----------------------------+
                                          | WebSocket (Socket.IO)
                                          | & REST (/api/run)
                                          v
    +-------------------------------------------------------------------+
    |               Docker Container (Alpine Linux + Node 20)           |
    |  +-------------------------------------------------------------+  |
    |  |                 Express + Socket.IO Server                  |  |
    |  |  - YSocketIO Room Sync & Awareness Broadcast                |  |
    |  |  - Debounced Binary Snapshot Persistence (/app/data/*.bin)  |  |
    |  |  - Static Frontend Bundle (/app/public)                     |  |
    |  +------------------------------+------------------------------+  |
    |                                 |                                 |
    |                                 v                                 |
    |  +-------------------------------------------------------------+  |
    |  |           Isolated Child-Process Execution Sandbox          |  |
    |  |     Node.js  |  Python 3  |  OpenJDK 17 (javac)  |  g++     |  |
    |  +-------------------------------------------------------------+  |
    +-------------------------------------------------------------------+

---

## Tech Stack

| Layer                    | Technologies                                                             |
| :----------------------- | :----------------------------------------------------------------------- |
| **Frontend**             | React, Vite, Tailwind CSS, Monaco Editor (`@monaco-editor/react`), JSZip |
| **Real-Time Sync**       | Yjs (CRDT), `y-monaco`, `y-socket.io`, Socket.IO Client                  |
| **Backend**              | Node.js, Express v5, Socket.IO, `child_process`                          |
| **Compilers & Runtimes** | Node.js 20, Python 3, OpenJDK 17, GNU `g++`                              |
| **DevOps & Cloud**       | Docker (Alpine Linux), Docker Hub, AWS EC2 (Ubuntu)                      |

---

## Project Structure

    docker-aws/
    ├── backend/
    │   ├── data/               # Persisted binary Yjs room snapshots (.bin)
    │   ├── public/             # Production Vite frontend build output
    │   ├── package.json
    │   └── server.js           # Express API, YSocketIO server & code runner
    ├── frontend/
    │   ├── src/
    │   │   └── app/
    │   │       ├── App.jsx     # Main collaborative IDE workspace
    │   │       └── App.css     # Remote cursor & editor styling
    │   ├── package.json
    │   └── vite.config.js
    ├── .dockerignore
    ├── .gitignore
    ├── dockerfile
    └── README.md

---

## Running Locally

### Prerequisites

- **Node.js** (v20+)
- Optional local compilers for code execution: `python` / `python3`, `javac` + `java` (JDK 17+), and `g++`

### 1. Install Dependencies & Build Frontend

    cd backend
    npm install

    cd ../frontend
    npm install
    npm run build

### 2. Start the Backend Server

    cd ../backend
    node server.js

Open `http://localhost:3000` in two browser tabs, join the same Room ID, and start collaborating. _(For frontend hot-reload during UI development, run `npm run dev` inside `frontend/` while `node server.js` runs on port `3000`.)_

---

## Docker Build & AWS EC2 Deployment

### Build & Push Image

    cd frontend && npm run build && cd ..
    docker build -t backend .
    docker tag backend:latest vamshisikshi/collab-editor:latest
    docker push vamshisikshi/collab-editor:latest

### Deploy on AWS EC2 with Persistent Room Storage

    sudo docker pull vamshisikshi/collab-editor:latest
    sudo docker rm -f collab-app
    sudo docker run -d -p 80:3000 -v collab-data:/app/data --restart always --name collab-app vamshisikshi/collab-editor:latest

Mounting `-v collab-data:/app/data` ensures all room files, folders, and chat histories persist across container updates and instance reboots.
