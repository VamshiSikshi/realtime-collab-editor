import express from "express"
import http from "http"
import path from "path"
import fs from "fs"
import os from "os"
import { exec } from "child_process"
import { fileURLToPath } from "url"
import cors from "cors"
import * as Y from "yjs"
import { Server } from "socket.io"
import { YSocketIO } from "y-socket.io/dist/server"

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const app = express()
app.use(cors())
app.use(express.json({ limit: "1mb" }))

// Directory for persisted Yjs room snapshots
const DATA_DIR = path.join(__dirname, "data")
fs.mkdirSync(DATA_DIR, { recursive: true })

function getRoomFilePath(roomName) {
  const safeName = roomName.replace(/[^a-zA-Z0-9._-]/g, "_")
  return path.join(DATA_DIR, `${safeName}.bin`)
}

const saveTimers = new Map()

function scheduleRoomSave(doc) {
  const roomName = doc.name
  if (!roomName) return

  if (saveTimers.has(roomName)) {
    clearTimeout(saveTimers.get(roomName))
  }

  const timer = setTimeout(() => {
    try {
      const update = Y.encodeStateAsUpdate(doc)
      fs.writeFileSync(getRoomFilePath(roomName), Buffer.from(update))
    } catch (err) {
      console.error(`Failed to persist room "${roomName}":`, err)
    } finally {
      saveTimers.delete(roomName)
    }
  }, 1000)

  saveTimers.set(roomName, timer)
}

const server = http.createServer(app)
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
  },
})
const ysocketio = new YSocketIO(io)

ysocketio.on("document-loaded", (doc) => {
  const filePath = getRoomFilePath(doc.name)
  if (fs.existsSync(filePath)) {
    try {
      const savedData = fs.readFileSync(filePath)
      Y.applyUpdate(doc, new Uint8Array(savedData))
      console.log(`Loaded persisted room: ${doc.name}`)
    } catch (err) {
      console.error(`Failed to load room "${doc.name}":`, err)
    }
  }
})

ysocketio.on("document-update", (doc) => {
  scheduleRoomSave(doc)
})

ysocketio.initialize()

function runCommand(cmd, cwd, stdinInput = "") {
  return new Promise((resolve) => {
    let settled = false
    const done = (result) => {
      if (!settled) {
        settled = true
        resolve(result)
      }
    }

    const child = exec(
      cmd,
      { cwd, timeout: 10000, maxBuffer: 1024 * 256, windowsHide: true },
      (error, stdout, stderr) => {
        if (error && error.killed) {
          done({
            output: "Execution timed out (10s limit).",
            isError: true,
          })
          return
        }

        const combined = [stdout, stderr].filter(Boolean).join("\n").trim()
        if (
          error &&
          (combined.includes("not recognized") || combined.includes("not found"))
        ) {
          done({
            output: `Compiler/runtime not installed on this host (${cmd.split(" ")[0]}).`,
            isError: true,
          })
          return
        }

        done({
          output: combined || (error ? error.message : "(No output)"),
          isError: Boolean(error),
        })
      }
    )

    const killTimer = setTimeout(() => {
      try {
        child.kill("SIGKILL")
      } catch {}
      done({
        output: "Execution timed out (10s limit).",
        isError: true,
      })
    }, 10500)

    child.on("exit", () => clearTimeout(killTimer))

    if (child.stdin) {
      if (stdinInput) {
        child.stdin.write(stdinInput)
      }
      child.stdin.end()
    }
  })
}

app.post("/api/run", async (req, res) => {
  const { language, code, stdin = "" } = req.body || {}
  if (!code || typeof code !== "string") {
    return res.status(400).json({ output: "No code provided.", isError: true })
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "collab-run-"))

  try {
    let result
    if (language === "javascript") {
      const file = path.join(tempDir, "index.js")
      fs.writeFileSync(file, code)
      result = await runCommand(`node "${file}"`, tempDir, stdin)
    } else if (language === "python") {
      const file = path.join(tempDir, "main.py")
      fs.writeFileSync(file, code)
      const pyCmd = process.platform === "win32" ? "python" : "python3"
      result = await runCommand(`${pyCmd} "${file}"`, tempDir, stdin)
    } else if (language === "java") {
      const file = path.join(tempDir, "Main.java")
      fs.writeFileSync(file, code)
      result = await runCommand("javac Main.java && java Main", tempDir, stdin)
    } else if (language === "cpp") {
      const file = path.join(tempDir, "main.cpp")
      const outBin = process.platform === "win32" ? "main.exe" : "./main"
      fs.writeFileSync(file, code)
      result = await runCommand(
        `g++ main.cpp -o main && ${outBin}`,
        tempDir,
        stdin
      )
    } else {
      result = {
        output: `Execution not supported for language: ${language}`,
        isError: true,
      }
    }

    res.json(result)
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
})

// Serve built frontend static files
const publicDir = path.join(__dirname, "public")
app.use(express.static(publicDir))
app.get("/{*splat}", (req, res) => {
  res.sendFile(path.join(publicDir, "index.html"))
})

const PORT = process.env.PORT || 3000
server.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`)
})