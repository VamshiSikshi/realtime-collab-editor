import "./App.css"
import { Editor } from "@monaco-editor/react"
import { MonacoBinding } from "y-monaco"
import { useEffect, useMemo, useRef, useState } from "react"
import * as Y from "yjs"
import { SocketIOProvider } from "y-socket.io"
import JSZip from "jszip"

const SERVER_URL = import.meta.env.DEV
  ? "http://localhost:3000"
  : window.location.origin

const USER_COLORS = [
  "#f43f5e", // rose
  "#3b82f6", // blue
  "#10b981", // emerald
  "#f59e0b", // amber
  "#a855f7", // purple
  "#06b6d4", // cyan
  "#ec4899", // pink
  "#84cc16", // lime
]

const LANGUAGES = [
  {
    id: "javascript",
    label: "JavaScript",
    ext: "js",
    defaultFile: "index.js",
    mode: "run",
    template: `function greet(name) {\n  return \`Hello, \${name}!\`;\n}\n\nconsole.log(greet("World"));\n`,
  },
  {
    id: "typescript",
    label: "TypeScript",
    ext: "ts",
    defaultFile: "index.ts",
    mode: "none",
    template: `interface User {\n  id: number;\n  name: string;\n}\n\nconst user: User = { id: 1, name: "Vamshi" };\nconsole.log(user);\n`,
  },
  {
    id: "python",
    label: "Python",
    ext: "py",
    defaultFile: "main.py",
    mode: "run",
    template: `def main():\n    name = input().strip() or "World"\n    print(f"Hello, {name}!")\n\nif __name__ == "__main__":\n    main()\n`,
  },
  {
    id: "java",
    label: "Java",
    ext: "java",
    defaultFile: "Main.java",
    mode: "run",
    template: `import java.util.Scanner;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        String name = sc.hasNextLine() ? sc.nextLine() : "World";\n        System.out.println("Hello, " + name + "!");\n    }\n}\n`,
  },
  {
    id: "cpp",
    label: "C++",
    ext: "cpp",
    defaultFile: "main.cpp",
    mode: "run",
    template: `#include <iostream>\n#include <string>\nusing namespace std;\n\nint main() {\n    string name;\n    if (!getline(cin, name) || name.empty()) name = "World";\n    cout << "Hello, " << name << "!" << endl;\n    return 0;\n}\n`,
  },
  {
    id: "html",
    label: "HTML",
    ext: "html",
    defaultFile: "index.html",
    mode: "preview",
    template: `<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8" />\n  <title>Collab Preview</title>\n  <style>\n    body { font-family: system-ui; padding: 24px; background: #0f172a; color: #f8fafc; }\n    h1 { color: #38bdf8; }\n  </style>\n</head>\n<body>\n  <h1>Hello Collaborative World!</h1>\n  <p>Edit this HTML and see live changes below.</p>\n</body>\n</html>\n`,
  },
  {
    id: "css",
    label: "CSS",
    ext: "css",
    defaultFile: "styles.css",
    mode: "preview",
    template: `body {\n  margin: 0;\n  padding: 24px;\n  font-family: system-ui, sans-serif;\n  background: #0f172a;\n  color: #38bdf8;\n}\n`,
  },
  {
    id: "json",
    label: "JSON",
    ext: "json",
    defaultFile: "data.json",
    mode: "format",
    template: `{\n  "project": "realtime-collab-editor",\n  "version": "1.0.0",\n  "features": ["CRDT", "Multi-File", "Live-Run"]\n}\n`,
  },
]

const ALL_TEMPLATES = new Set(LANGUAGES.map((l) => l.template.trim()))

function detectLangFromFilename(filename) {
  const baseName = filename.split("/").pop() || filename
  const ext = baseName.split(".").pop()?.toLowerCase()
  return LANGUAGES.find((l) => l.ext === ext) || LANGUAGES[0]
}

function generateRoomId() {
  return `room-${Math.random().toString(36).substring(2, 7)}`
}

function getUserColor(name) {
  let hash = 0
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash)
  }
  return USER_COLORS[Math.abs(hash) % USER_COLORS.length]
}

function sanitizePath(raw) {
  return raw
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "")
    .replace(/[^a-zA-Z0-9._/-]/g, "")
}

function App() {
  const [editor, setEditor] = useState(null)
  const providerRef = useRef(null)
  const chatEndRef = useRef(null)

  const [username, setUsername] = useState(() => {
    return new URLSearchParams(window.location.search).get("username") || ""
  })

  const [roomId, setRoomId] = useState(() => {
    return new URLSearchParams(window.location.search).get("room") || ""
  })

  const [roomInput, setRoomInput] = useState(() => {
    return (
      new URLSearchParams(window.location.search).get("room") ||
      generateRoomId()
    )
  })

  const [users, setUsers] = useState([])
  const [copied, setCopied] = useState(false)
  const [files, setFiles] = useState(["index.js"])
  const [folders, setFolders] = useState([])
  const [collapsedFolders, setCollapsedFolders] = useState({})
  const [activeFile, setActiveFile] = useState("index.js")
  const [createMode, setCreateMode] = useState(null) // null | "file" | "folder"
  const [targetFolder, setTargetFolder] = useState("")
  const [newEntryName, setNewEntryName] = useState("")
  const [theme, setTheme] = useState("vs-dark")
  const [isRunning, setIsRunning] = useState(false)
  const [stdin, setStdin] = useState("")
  const [consoleTab, setConsoleTab] = useState("output")
  const [previewOpen, setPreviewOpen] = useState(false)
  const [codeSnapshot, setCodeSnapshot] = useState("")
  const [messages, setMessages] = useState([])
  const [chatInput, setChatInput] = useState("")
  const [terminal, setTerminal] = useState({
    open: false,
    output: "",
    isError: false,
    ranBy: "",
  })

  const ydoc = useMemo(() => new Y.Doc(), [roomId])
  const yFiles = useMemo(() => ydoc.getMap("files"), [ydoc])
  const yFolders = useMemo(() => ydoc.getMap("folders"), [ydoc])
  const ySettings = useMemo(() => ydoc.getMap("settings"), [ydoc])
  const yChat = useMemo(() => ydoc.getArray("chat"), [ydoc])

  const activeLangObj = useMemo(
    () => detectLangFromFilename(activeFile),
    [activeFile]
  )

  const handleJoin = (e) => {
    e.preventDefault()
    const trimmedUser = e.target.username.value.trim()
    const trimmedRoom = e.target.room.value.trim() || generateRoomId()
    if (!trimmedUser) return

    setUsername(trimmedUser)
    setRoomId(trimmedRoom)
    window.history.pushState(
      {},
      "",
      `?room=${encodeURIComponent(trimmedRoom)}&username=${encodeURIComponent(trimmedUser)}`
    )
  }

  const handleLeaveRoom = () => {
    setEditor(null)
    setRoomId("")
    setUsers([])
    setFiles(["index.js"])
    setFolders([])
    setActiveFile("index.js")
    setMessages([])
    setPreviewOpen(false)
    setTerminal({ open: false, output: "", isError: false, ranBy: "" })
    setRoomInput(generateRoomId())
    window.history.pushState({}, "", window.location.pathname)
  }

  const handleCopyInvite = () => {
    const inviteUrl = `${window.location.origin}/?room=${encodeURIComponent(roomId)}`
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(inviteUrl)
    } else {
      const textarea = document.createElement("textarea")
      textarea.value = inviteUrl
      document.body.appendChild(textarea)
      textarea.select()
      document.execCommand("copy")
      document.body.removeChild(textarea)
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const ensureFileWithBoilerplate = (filepath) => {
    if (!yFiles.has(filepath)) {
      const langObj = detectLangFromFilename(filepath)
      const text = new Y.Text()
      text.insert(0, langObj.template)
      yFiles.set(filepath, text)
    }
  }

  const handleCreateEntry = (e) => {
    e.preventDefault()
    const cleaned = sanitizePath(newEntryName)
    if (!cleaned) return

    if (createMode === "folder") {
      const folderPath = targetFolder ? `${targetFolder}/${cleaned}` : cleaned
      yFolders.set(folderPath, true)
      setCollapsedFolders((prev) => ({ ...prev, [folderPath]: false }))
    } else if (createMode === "file") {
      const withPrefix = targetFolder ? `${targetFolder}/${cleaned}` : cleaned
      const parts = withPrefix.split("/")
      const filePart = parts.pop()
      const finalFilePart = filePart.includes(".") ? filePart : `${filePart}.js`
      const finalPath = [...parts, finalFilePart].join("/")

      if (parts.length > 0) {
        yFolders.set(parts.join("/"), true)
      }
      ensureFileWithBoilerplate(finalPath)
      setActiveFile(finalPath)
    }

    setNewEntryName("")
    setTargetFolder("")
    setCreateMode(null)
  }

  const handleDeleteFile = (filepath, e) => {
    e.stopPropagation()
    if (files.length <= 1) return
    if (!window.confirm(`Delete ${filepath}?`)) return

    yFiles.delete(filepath)
    if (activeFile === filepath) {
      const remaining = files.filter((f) => f !== filepath)
      setActiveFile(remaining[0])
    }
  }

  const handleDeleteFolder = (folderPath, e) => {
    e.stopPropagation()
    const filesInFolder = files.filter((f) => f.startsWith(`${folderPath}/`))
    if (files.length - filesInFolder.length < 1) {
      alert("At least one file must remain in the workspace.")
      return
    }
    if (
      !window.confirm(
        `Delete folder "${folderPath}" and its ${filesInFolder.length} file(s)?`
      )
    ) {
      return
    }

    ydoc.transact(() => {
      filesInFolder.forEach((f) => yFiles.delete(f))
      Array.from(yFolders.keys()).forEach((fld) => {
        if (fld === folderPath || fld.startsWith(`${folderPath}/`)) {
          yFolders.delete(fld)
        }
      })
    })
  }

  const handleLanguageDropdown = (e) => {
    const targetLangId = e.target.value
    const targetLang =
      LANGUAGES.find((item) => item.id === targetLangId) || LANGUAGES[0]

    const currentYText = yFiles.get(activeFile)
    const currentContent = currentYText ? currentYText.toString().trim() : ""
    const isUntouchedBoilerplate =
      !currentContent || ALL_TEMPLATES.has(currentContent)

    if (
      isUntouchedBoilerplate &&
      files.length === 1 &&
      folders.length === 0 &&
      !yFiles.has(targetLang.defaultFile)
    ) {
      ydoc.transact(() => {
        yFiles.delete(activeFile)
        const nextText = new Y.Text()
        nextText.insert(0, targetLang.template)
        yFiles.set(targetLang.defaultFile, nextText)
      })
      setActiveFile(targetLang.defaultFile)
    } else {
      ensureFileWithBoilerplate(targetLang.defaultFile)
      setActiveFile(targetLang.defaultFile)
    }

    if (targetLang.mode !== "preview") setPreviewOpen(false)
    if (targetLang.mode !== "run" && targetLang.mode !== "format") {
      const closedTerminal = {
        open: false,
        output: "",
        isError: false,
        ranBy: "",
      }
      setTerminal(closedTerminal)
      ySettings.set("terminal", closedTerminal)
    }
  }

  const handleFormatJson = () => {
    if (!editor) return
    const model = editor.getModel()
    if (!model) return

    try {
      const parsed = JSON.parse(model.getValue())
      const formatted = JSON.stringify(parsed, null, 2) + "\n"
      editor.pushUndoStop()
      editor.executeEdits("format-json", [
        {
          range: model.getFullModelRange(),
          text: formatted,
          forceMoveMarkers: true,
        },
      ])
      editor.pushUndoStop()
      setTerminal({
        open: true,
        output: "Valid JSON formatted cleanly.",
        isError: false,
        ranBy: username,
      })
      setConsoleTab("output")
    } catch (err) {
      setTerminal({
        open: true,
        output: `Invalid JSON: ${err.message}`,
        isError: true,
        ranBy: username,
      })
      setConsoleTab("output")
    }
  }

  const handleStdinChange = (e) => {
    const nextStdin = e.target.value
    setStdin(nextStdin)
    ySettings.set("stdin", nextStdin)
  }

  const handleDownloadCode = () => {
    if (!editor) return
    const blob = new Blob([editor.getValue()], {
      type: "text/plain;charset=utf-8",
    })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = activeFile.split("/").pop() || activeFile
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
  }

  const handleDownloadZip = async () => {
    const zip = new JSZip()
    yFolders.forEach((_, folderPath) => {
      zip.folder(folderPath)
    })
    yFiles.forEach((yTextVal, filepath) => {
      zip.file(filepath, yTextVal.toString())
    })
    const blob = await zip.generateAsync({ type: "blob" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = `${roomId || "project"}.zip`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
  }

  const handleSendChat = (e) => {
    e.preventDefault()
    const trimmed = chatInput.trim()
    if (!trimmed) return

    yChat.push([
      {
        id: `${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        sender: username,
        color: getUserColor(username),
        text: trimmed,
        time: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
      },
    ])
    setChatInput("")
  }

  const handleRunCode = async () => {
    if (!editor || isRunning) return
    setIsRunning(true)
    setConsoleTab("output")
    const runningState = {
      open: true,
      output: "Running...",
      isError: false,
      ranBy: username,
    }
    setTerminal(runningState)
    ySettings.set("terminal", runningState)

    try {
      const res = await fetch(`${SERVER_URL}/api/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(12000),
        body: JSON.stringify({
          language: activeLangObj.id,
          code: editor.getValue(),
          stdin,
        }),
      })
      const data = await res.json()
      const finishedState = {
        open: true,
        output: data.output,
        isError: Boolean(data.isError),
        ranBy: username,
      }
      setTerminal(finishedState)
      ySettings.set("terminal", finishedState)
    } catch (err) {
      const errState = {
        open: true,
        output: `Request failed: ${err.message}`,
        isError: true,
        ranBy: username,
      }
      setTerminal(errState)
      ySettings.set("terminal", errState)
    } finally {
      setIsRunning(false)
    }
  }

  // 1. Room-level SocketIOProvider, Awareness, File/Folder List, Chat, and Settings Sync
  useEffect(() => {
    if (!username || !roomId) return

    const provider = new SocketIOProvider(SERVER_URL, roomId, ydoc, {
      autoConnect: true,
    })
    providerRef.current = provider

    const color = getUserColor(username)
    provider.awareness.setLocalStateField("user", {
      username,
      color,
      activeFile,
    })

    const updateUsersAndCursors = () => {
      const states = provider.awareness.getStates()
      const activeUsers = []
      let cursorCss = ""

      states.forEach((state, clientId) => {
        if (state?.user?.username) {
          const userColor = state.user.color || "#3b82f6"
          const safeName = state.user.username.replace(/"/g, '\\"')
          activeUsers.push({
            clientId,
            username: state.user.username,
            color: userColor,
            activeFile: state.user.activeFile || "",
          })

          cursorCss += `
            .yRemoteSelection-${clientId} {
              background-color: ${userColor}33;
            }
            .yRemoteSelectionHead-${clientId} {
              border-color: ${userColor};
            }
            .yRemoteSelectionHead-${clientId}::after {
              content: "${safeName}";
              background-color: ${userColor};
            }
          `
        }
      })

      setUsers(activeUsers)

      let styleTag = document.getElementById("yjs-remote-cursors")
      if (!styleTag) {
        styleTag = document.createElement("style")
        styleTag.id = "yjs-remote-cursors"
        document.head.appendChild(styleTag)
      }
      styleTag.innerHTML = cursorCss
    }

    const syncTreeFromYjs = () => {
      const fileKeys = Array.from(yFiles.keys()).sort()
      const folderSet = new Set(Array.from(yFolders.keys()))
      fileKeys.forEach((fp) => {
        if (fp.includes("/")) {
          folderSet.add(fp.slice(0, fp.lastIndexOf("/")))
        }
      })
      setFolders(Array.from(folderSet).sort())

      if (fileKeys.length > 0) {
        setFiles(fileKeys)
        setActiveFile((prev) => (fileKeys.includes(prev) ? prev : fileKeys[0]))
      }
    }

    const syncChatFromYjs = () => {
      setMessages(yChat.toArray())
      setTimeout(() => {
        chatEndRef.current?.scrollIntoView({ behavior: "smooth" })
      }, 50)
    }

    const handleInitialSync = (isSynced) => {
      if (isSynced && yFiles.size === 0) {
        const defaultLang = LANGUAGES[0]
        const text = new Y.Text()
        text.insert(0, defaultLang.template)
        yFiles.set(defaultLang.defaultFile, text)
      }
      syncTreeFromYjs()
    }

    const syncSettingsFromYjs = (event) => {
      const changedKeys = event?.keysChanged

      if (!changedKeys || changedKeys.has("stdin")) {
        const sharedStdin = ySettings.get("stdin")
        if (typeof sharedStdin === "string") setStdin(sharedStdin)
      }

      if (!changedKeys || changedKeys.has("terminal")) {
        const sharedTerminal = ySettings.get("terminal")
        if (sharedTerminal) {
          setTerminal(sharedTerminal)
          if (sharedTerminal.open) setConsoleTab("output")
        }
      }
    }

    provider.on("sync", handleInitialSync)
    yFiles.observe(syncTreeFromYjs)
    yFolders.observe(syncTreeFromYjs)
    yChat.observe(syncChatFromYjs)
    ySettings.observe(syncSettingsFromYjs)
    provider.awareness.on("change", updateUsersAndCursors)

    syncTreeFromYjs()
    syncChatFromYjs()
    syncSettingsFromYjs()
    updateUsersAndCursors()

    const handleBeforeUnload = () => {
      provider.awareness.setLocalStateField("user", null)
    }
    window.addEventListener("beforeunload", handleBeforeUnload)

    return () => {
      provider.off("sync", handleInitialSync)
      yFiles.unobserve(syncTreeFromYjs)
      yFolders.unobserve(syncTreeFromYjs)
      yChat.unobserve(syncChatFromYjs)
      ySettings.unobserve(syncSettingsFromYjs)
      provider.awareness.off("change", updateUsersAndCursors)
      window.removeEventListener("beforeunload", handleBeforeUnload)
      provider.destroy()
      providerRef.current = null
    }
  }, [username, roomId, ydoc, yFiles, yFolders, yChat, ySettings])

  // 2. Bind Monaco Editor to whichever file is currently active
  useEffect(() => {
    if (!editor || !roomId || !activeFile) return

    let targetYText = yFiles.get(activeFile)
    if (!targetYText) {
      targetYText = new Y.Text()
      yFiles.set(activeFile, targetYText)
    }

    const provider = providerRef.current
    if (provider) {
      const currentLocalUser = provider.awareness.getLocalState()?.user || {
        username,
        color: getUserColor(username),
      }
      provider.awareness.setLocalStateField("user", {
        ...currentLocalUser,
        activeFile,
      })
    }

    const syncCodeSnapshot = () => {
      setCodeSnapshot(targetYText.toString())
    }
    targetYText.observe(syncCodeSnapshot)
    syncCodeSnapshot()

    const binding = new MonacoBinding(
      targetYText,
      editor.getModel(),
      new Set([editor]),
      provider?.awareness
    )

    return () => {
      targetYText.unobserve(syncCodeSnapshot)
      binding.destroy()
    }
  }, [editor, roomId, activeFile, yFiles, username])

  if (!username || !roomId) {
    return (
      <main className="h-screen w-full bg-gray-950 flex gap-4 p-4 items-center justify-center">
        <form
          onSubmit={handleJoin}
          className="flex flex-col gap-4 w-full max-w-sm bg-gray-900 p-6 rounded-xl border border-gray-800"
        >
          <h1 className="text-xl font-bold text-amber-50">
            Join Collaborative Room
          </h1>

          <div className="flex flex-col gap-1">
            <label className="text-xs text-gray-400">Username</label>
            <input
              type="text"
              defaultValue={username}
              placeholder="Enter your username"
              className="p-2 rounded-lg bg-gray-800 text-white outline-none focus:ring-2 focus:ring-amber-200"
              name="username"
              required
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-xs text-gray-400">Room ID</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={roomInput}
                onChange={(e) => setRoomInput(e.target.value)}
                placeholder="Room ID"
                className="p-2 rounded-lg bg-gray-800 text-white w-full outline-none focus:ring-2 focus:ring-amber-200"
                name="room"
                required
              />
              <button
                type="button"
                onClick={() => setRoomInput(generateRoomId())}
                className="px-3 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-amber-50 text-sm cursor-pointer"
              >
                New
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="p-2 mt-2 rounded-lg bg-amber-50 text-gray-950 font-bold cursor-pointer hover:bg-amber-100"
          >
            Join Room
          </button>
        </form>
      </main>
    )
  }

  const rootFiles = files.filter((f) => !f.includes("/"))
  const previewSrcDoc =
    activeLangObj.id === "css"
      ? `<!DOCTYPE html><html><head><style>${codeSnapshot}</style></head><body><h1>CSS Live Preview</h1><p>Edit CSS above to style this sample page.</p><button>Sample Button</button></body></html>`
      : codeSnapshot

  return (
    <main className="h-screen w-full bg-gray-950 flex gap-4 p-4">
      <aside className="h-full w-1/4 bg-amber-50 rounded-lg flex flex-col justify-between overflow-hidden">
        {/* Top: Room Info + Folder/File Tree + Users */}
        <div className="overflow-y-auto shrink-0 max-h-[60%] border-b border-gray-300">
          <div className="p-3.5 border-b border-gray-300">
            <div className="text-xs font-semibold uppercase tracking-wider text-gray-500">
              Room
            </div>
            <div className="flex items-center justify-between gap-2 mt-1">
              <span className="font-mono text-sm font-bold text-gray-900 truncate">
                {roomId}
              </span>
              <button
                onClick={handleCopyInvite}
                className="px-2.5 py-1 text-xs font-semibold rounded bg-gray-900 text-amber-50 hover:bg-gray-700 cursor-pointer shrink-0"
              >
                {copied ? "Copied!" : "Copy Link"}
              </button>
            </div>
          </div>

          {/* Multi-Folder & File Explorer */}
          <div className="p-3.5 border-b border-gray-300">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-gray-700">
                Explorer ({files.length})
              </h2>
              <div className="flex items-center gap-1">
                {(files.length > 1 || folders.length > 0) && (
                  <button
                    onClick={handleDownloadZip}
                    title="Download project as ZIP"
                    className="px-2 py-0.5 text-xs font-semibold rounded bg-amber-200 text-gray-900 hover:bg-amber-300 cursor-pointer"
                  >
                    ZIP
                  </button>
                )}
                <button
                  onClick={() => {
                    setTargetFolder("")
                    setNewEntryName("")
                    setCreateMode((prev) =>
                      prev === "folder" ? null : "folder"
                    )
                  }}
                  title="New folder"
                  className="px-2 py-0.5 text-xs font-semibold rounded bg-gray-700 text-amber-50 hover:bg-gray-600 cursor-pointer"
                >
                  + Folder
                </button>
                <button
                  onClick={() => {
                    setTargetFolder("")
                    setNewEntryName("")
                    setCreateMode((prev) => (prev === "file" ? null : "file"))
                  }}
                  title="New file"
                  className="px-2 py-0.5 text-xs font-bold rounded bg-gray-900 text-amber-50 hover:bg-gray-700 cursor-pointer"
                >
                  + File
                </button>
              </div>
            </div>

            {createMode && (
              <form onSubmit={handleCreateEntry} className="mb-2 space-y-1">
                {targetFolder && (
                  <div className="text-[11px] font-mono text-gray-600">
                    Inside: <span className="font-bold">{targetFolder}/</span>
                  </div>
                )}
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={newEntryName}
                    onChange={(e) => setNewEntryName(e.target.value)}
                    placeholder={
                      createMode === "folder"
                        ? "Folder name (e.g. src)"
                        : "File name (e.g. App.java)"
                    }
                    className="px-2 py-1 text-xs font-mono rounded bg-white border border-gray-400 text-gray-900 w-full outline-none"
                    autoFocus
                  />
                  <button
                    type="submit"
                    className="px-2 py-1 text-xs font-semibold rounded bg-emerald-600 text-white cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              </form>
            )}

            <ul className="space-y-1">
              {/* Folders + their files */}
              {folders.map((folderPath) => {
                const isCollapsed = Boolean(collapsedFolders[folderPath])
                const folderFiles = files.filter(
                  (f) => f.slice(0, f.lastIndexOf("/")) === folderPath
                )
                return (
                  <li key={folderPath} className="space-y-0.5">
                    <div
                      onClick={() =>
                        setCollapsedFolders((prev) => ({
                          ...prev,
                          [folderPath]: !prev[folderPath],
                        }))
                      }
                      className="px-2 py-1 rounded text-xs font-mono font-bold text-gray-800 hover:bg-amber-100 flex items-center justify-between cursor-pointer"
                    >
                      <span className="truncate">
                        {isCollapsed ? "▸" : "▾"} {folderPath}/
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                            setTargetFolder(folderPath)
                            setNewEntryName("")
                            setCreateMode("file")
                          }}
                          title={`New file in ${folderPath}`}
                          className="text-xs px-1 rounded text-gray-700 hover:bg-amber-200 font-bold"
                        >
                          +
                        </button>
                        <button
                          onClick={(e) => handleDeleteFolder(folderPath, e)}
                          title={`Delete ${folderPath}`}
                          className="text-xs px-1 rounded text-gray-500 hover:text-rose-500"
                        >
                          ✕
                        </button>
                      </div>
                    </div>

                    {!isCollapsed && (
                      <ul className="pl-3.5 space-y-0.5 border-l border-amber-300 ml-2">
                        {folderFiles.length === 0 ? (
                          <li className="text-[11px] italic text-gray-400 px-2 py-0.5">
                            (empty)
                          </li>
                        ) : (
                          folderFiles.map((filepath) => {
                            const isActive = filepath === activeFile
                            const shortName = filepath.split("/").pop()
                            return (
                              <li
                                key={filepath}
                                onClick={() => setActiveFile(filepath)}
                                className={`px-2 py-1 rounded text-xs font-mono flex items-center justify-between cursor-pointer ${
                                  isActive
                                    ? "bg-gray-900 text-amber-50 font-semibold"
                                    : "text-gray-800 hover:bg-amber-100"
                                }`}
                              >
                                <span className="truncate">{shortName}</span>
                                {files.length > 1 && (
                                  <button
                                    onClick={(e) =>
                                      handleDeleteFile(filepath, e)
                                    }
                                    title="Delete file"
                                    className={`text-xs px-1 rounded hover:text-rose-400 ${
                                      isActive
                                        ? "text-gray-400"
                                        : "text-gray-500"
                                    }`}
                                  >
                                    ✕
                                  </button>
                                )}
                              </li>
                            )
                          })
                        )}
                      </ul>
                    )}
                  </li>
                )
              })}

              {/* Root-level files */}
              {rootFiles.map((filepath) => {
                const isActive = filepath === activeFile
                return (
                  <li
                    key={filepath}
                    onClick={() => setActiveFile(filepath)}
                    className={`px-2.5 py-1 rounded text-xs font-mono flex items-center justify-between cursor-pointer ${
                      isActive
                        ? "bg-gray-900 text-amber-50 font-semibold"
                        : "text-gray-800 hover:bg-amber-100"
                    }`}
                  >
                    <span className="truncate">{filepath}</span>
                    {files.length > 1 && (
                      <button
                        onClick={(e) => handleDeleteFile(filepath, e)}
                        title="Delete file"
                        className={`text-xs px-1 rounded hover:text-rose-400 ${
                          isActive ? "text-gray-400" : "text-gray-500"
                        }`}
                      >
                        ✕
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>

          {/* Active Users */}
          <div className="p-3.5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-gray-700 mb-2">
              Users ({users.length})
            </h2>
            <ul className="space-y-1.5">
              {users.map((user) => (
                <li
                  key={user.clientId}
                  className="px-2.5 py-1.5 bg-gray-800 text-white rounded flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: user.color }}
                    />
                    <span className="truncate text-xs">{user.username}</span>
                  </div>
                  {user.activeFile && (
                    <span className="text-[10px] font-mono text-gray-400 truncate max-w-[90px]">
                      {user.activeFile}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Middle: Real-Time Room Chat */}
        <div className="flex-1 min-h-0 flex flex-col p-3.5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-gray-700 mb-2">
            Room Chat
          </h2>
          <div className="flex-1 overflow-y-auto space-y-2 pr-1 mb-2">
            {messages.length === 0 ? (
              <p className="text-xs text-gray-500 italic">
                No messages yet. Say hi to your team!
              </p>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className="bg-white border border-gray-200 rounded p-2 text-xs shadow-2xs"
                >
                  <div className="flex items-center justify-between gap-1 mb-0.5">
                    <span
                      className="font-bold truncate"
                      style={{ color: msg.color }}
                    >
                      {msg.sender}
                    </span>
                    <span className="text-[10px] text-gray-400 shrink-0">
                      {msg.time}
                    </span>
                  </div>
                  <p className="text-gray-800 break-words whitespace-pre-wrap">
                    {msg.text}
                  </p>
                </div>
              ))
            )}
            <div ref={chatEndRef} />
          </div>

          <form onSubmit={handleSendChat} className="flex gap-1.5">
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Type a message..."
              className="px-2.5 py-1.5 text-xs rounded bg-white border border-gray-400 text-gray-900 w-full outline-none"
            />
            <button
              type="submit"
              className="px-2.5 py-1.5 text-xs font-semibold rounded bg-gray-900 text-amber-50 hover:bg-gray-700 cursor-pointer shrink-0"
            >
              Send
            </button>
          </form>
        </div>

        {/* Bottom: Leave Room */}
        <div className="p-3.5 border-t border-gray-300 shrink-0">
          <button
            onClick={handleLeaveRoom}
            className="w-full py-2 rounded-lg bg-gray-900 text-amber-50 text-xs font-semibold hover:bg-gray-800 cursor-pointer"
          >
            Leave Room
          </button>
        </div>
      </aside>

      <section className="h-full w-3/4 bg-neutral-800 rounded-lg overflow-hidden flex flex-col">
        <header className="px-4 py-2.5 bg-neutral-900 border-b border-neutral-700 flex items-center justify-between">
          <span className="font-mono text-sm text-gray-300">{activeFile}</span>

          <div className="flex items-center gap-2.5">
            <select
              value={activeLangObj.id}
              onChange={handleLanguageDropdown}
              className="px-3 py-1.5 rounded bg-neutral-800 text-white text-sm border border-neutral-700 outline-none cursor-pointer"
            >
              {LANGUAGES.map((lang) => (
                <option key={lang.id} value={lang.id}>
                  {lang.label}
                </option>
              ))}
            </select>

            <button
              onClick={() =>
                setTheme((prev) => (prev === "vs-dark" ? "light" : "vs-dark"))
              }
              className="px-3 py-1.5 rounded bg-neutral-800 text-gray-200 text-sm border border-neutral-700 hover:bg-neutral-700 cursor-pointer"
            >
              {theme === "vs-dark" ? "Light" : "Dark"}
            </button>

            {activeLangObj.mode === "run" && (
              <button
                onClick={handleRunCode}
                disabled={isRunning}
                className="px-3 py-1.5 rounded bg-emerald-500 text-gray-950 text-sm font-semibold hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
              >
                {isRunning ? "Running..." : "▶ Run"}
              </button>
            )}

            {activeLangObj.mode === "preview" && (
              <button
                onClick={() => setPreviewOpen((prev) => !prev)}
                className="px-3 py-1.5 rounded bg-sky-500 text-gray-950 text-sm font-semibold hover:bg-sky-400 cursor-pointer"
              >
                {previewOpen ? "Hide Preview" : "👁 Preview"}
              </button>
            )}

            {activeLangObj.mode === "format" && (
              <button
                onClick={handleFormatJson}
                className="px-3 py-1.5 rounded bg-amber-400 text-gray-950 text-sm font-semibold hover:bg-amber-300 cursor-pointer"
              >
                Format & Validate
              </button>
            )}

            <button
              onClick={handleDownloadCode}
              className="px-3 py-1.5 rounded bg-amber-50 text-gray-950 text-sm font-semibold hover:bg-amber-100 cursor-pointer"
            >
              Download
            </button>
          </div>
        </header>

        <div className="flex-1 min-h-0">
          <Editor
            height="100%"
            language={activeLangObj.id}
            theme={theme}
            onMount={(editorInstance) => setEditor(editorInstance)}
          />
        </div>

        {previewOpen && activeLangObj.mode === "preview" && (
          <div className="h-56 bg-white border-t border-neutral-700 flex flex-col">
            <div className="px-4 py-1.5 bg-neutral-900 border-b border-neutral-800 flex items-center justify-between text-xs text-gray-300">
              <span>Live Browser Preview ({activeFile})</span>
              <button
                onClick={() => setPreviewOpen(false)}
                className="text-gray-400 hover:text-white cursor-pointer"
              >
                Close ✕
              </button>
            </div>
            <iframe
              title="Live HTML/CSS Preview"
              sandbox=""
              srcDoc={previewSrcDoc}
              className="w-full flex-1 bg-white border-0"
            />
          </div>
        )}

        {terminal.open && (
          <div className="h-44 bg-gray-950 border-t border-neutral-700 flex flex-col">
            <div className="px-4 py-1.5 bg-neutral-900 border-b border-neutral-800 flex items-center justify-between text-xs text-gray-400">
              <div className="flex items-center gap-4">
                <button
                  onClick={() => setConsoleTab("input")}
                  className={`cursor-pointer font-semibold ${
                    consoleTab === "input"
                      ? "text-amber-200 underline underline-offset-4"
                      : "text-gray-400 hover:text-gray-200"
                  }`}
                >
                  Input (stdin)
                </button>
                <button
                  onClick={() => setConsoleTab("output")}
                  className={`cursor-pointer font-semibold ${
                    consoleTab === "output"
                      ? "text-amber-200 underline underline-offset-4"
                      : "text-gray-400 hover:text-gray-200"
                  }`}
                >
                  Output {terminal.ranBy ? `(ran by ${terminal.ranBy})` : ""}
                </button>
              </div>

              <button
                onClick={() => setTerminal((prev) => ({ ...prev, open: false }))}
                className="text-gray-400 hover:text-white cursor-pointer"
              >
                Close ✕
              </button>
            </div>

            {consoleTab === "input" ? (
              <textarea
                value={stdin}
                onChange={handleStdinChange}
                placeholder="Enter standard input (stdin) here before clicking Run..."
                className="p-3 text-sm font-mono bg-gray-950 text-gray-100 flex-1 resize-none outline-none"
              />
            ) : (
              <pre
                className={`p-3 text-sm font-mono overflow-auto flex-1 whitespace-pre-wrap ${
                  terminal.isError ? "text-rose-400" : "text-emerald-300"
                }`}
              >
                {terminal.output}
              </pre>
            )}
          </div>
        )}
      </section>
    </main>
  )
}

export default App