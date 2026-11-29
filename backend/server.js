import express from "express"
import path from "path"
import fs from "fs/promises"
import os from "os"
import { exec } from "child_process"
import { fileURLToPath } from "url"
import { createServer } from "http"
import { Server } from "socket.io"
import { YSocketIO } from "y-socket.io/dist/server"

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const app = express()
app.use(express.json({ limit: "100kb" }))

app.use("/api", (req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*")
  res.header("Access-Control-Allow-Methods", "POST, OPTIONS")
  res.header("Access-Control-Allow-Headers", "Content-Type")
  if (req.method === "OPTIONS") return res.sendStatus(200)
  next()
})

app.use(express.static(path.join(__dirname, "public")))

const httpServer = createServer(app)

const io = new Server(httpServer, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
  },
})

const ySocketIO = new YSocketIO(io)
ySocketIO.initialize()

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

    // Fallback hard-kill timer in case Windows child process keeps stdout open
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
  const { language, code, stdin } = req.body || {}
  if (typeof code !== "string" || !code.trim()) {
    return res.status(400).json({ output: "No code provided.", isError: true })
  }

  const runConfig = {
    javascript: { file: "index.js", cmd: "node index.js" },
    python: {
      file: "main.py",
      cmd: process.platform === "win32" ? "python main.py" : "python3 main.py",
    },
    java: { file: "Main.java", cmd: "javac Main.java && java Main" },
    cpp: {
      file: "main.cpp",
      cmd:
        process.platform === "win32"
          ? "g++ main.cpp -o main.exe && main.exe"
          : "g++ main.cpp -o main && ./main",
    },
  }[language]

  if (!runConfig) {
    return res.status(400).json({
      output: `Execution is supported for JavaScript, Python, Java, and C++ (selected: ${language}).`,
      isError: true,
    })
  }

  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "collab-run-"))
  try {
    await fs.writeFile(path.join(tempDir, runConfig.file), code, "utf8")
    const result = await runCommand(
      runConfig.cmd,
      tempDir,
      typeof stdin === "string" ? stdin : ""
    )
    res.json(result)
  } catch (err) {
    res.status(500).json({ output: err.message, isError: true })
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {})
  }
})

app.get("/health", (req, res) => {
  res.status(200).json({
    message: "ok",
    success: true,
  })
})

app.get("/{*splat}", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"))
})

const PORT = process.env.PORT || 3000
httpServer.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`)
})