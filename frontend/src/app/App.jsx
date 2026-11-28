import "./App.css"
import { Editor } from "@monaco-editor/react"
import { MonacoBinding } from "y-monaco"
import { useEffect, useMemo, useState } from "react"
import * as Y from "yjs"
import { SocketIOProvider } from "y-socket.io"

const SERVER_URL = import.meta.env.DEV
  ? "http://localhost:3000"
  : window.location.origin

function App() {
  const [editor, setEditor] = useState(null)
  const [username, setUsername] = useState(() => {
    return new URLSearchParams(window.location.search).get("username") || ""
  })
  const [users, setUsers] = useState([])

  const ydoc = useMemo(() => new Y.Doc(), [])
  const yText = useMemo(() => ydoc.getText("monaco"), [ydoc])

  const handleJoin = (e) => {
    e.preventDefault()
    const trimmed = e.target.username.value.trim()
    if (!trimmed) return

    setUsername(trimmed)
    window.history.pushState({}, "", `?username=${encodeURIComponent(trimmed)}`)
  }

  useEffect(() => {
    if (!editor || !username) return

    const provider = new SocketIOProvider(
      SERVER_URL,
      "monaco-room",
      ydoc,
      { autoConnect: true }
    )

    provider.awareness.setLocalStateField("user", { username })

    const updateUsers = () => {
      const states = Array.from(provider.awareness.getStates().values())
      const activeUsers = states
        .filter((state) => state?.user?.username)
        .map((state) => state.user)
      setUsers(activeUsers)
    }

    provider.awareness.on("change", updateUsers)
    updateUsers()

    const handleBeforeUnload = () => {
      provider.awareness.setLocalStateField("user", null)
    }
    window.addEventListener("beforeunload", handleBeforeUnload)

    const binding = new MonacoBinding(
      yText,
      editor.getModel(),
      new Set([editor]),
      provider.awareness
    )

    return () => {
      provider.awareness.off("change", updateUsers)
      window.removeEventListener("beforeunload", handleBeforeUnload)
      binding.destroy()
      provider.destroy()
    }
  }, [editor, username, ydoc, yText])

  if (!username) {
    return (
      <main className="h-screen w-full bg-gray-950 flex gap-4 p-4 items-center justify-center">
        <form onSubmit={handleJoin} className="flex flex-col gap-4">
          <input
            type="text"
            placeholder="Enter your username"
            className="p-2 rounded-lg bg-gray-800 text-white"
            name="username"
            required
          />
          <button
            type="submit"
            className="p-2 rounded-lg bg-amber-50 text-gray-950 font-bold cursor-pointer"
          >
            Join
          </button>
        </form>
      </main>
    )
  }

  return (
    <main className="h-screen w-full bg-gray-950 flex gap-4 p-4">
      <aside className="h-full w-1/4 bg-amber-50 rounded-lg">
        <h2 className="text-2xl font-bold p-4 border-b border-gray-300">
          Users ({users.length})
        </h2>
        <ul className="p-4">
          {users.map((user, index) => (
            <li key={index} className="p-2 bg-gray-800 text-white rounded mb-2">
              {user.username}
            </li>
          ))}
        </ul>
      </aside>

      <section className="h-full w-3/4 bg-neutral-800 rounded-lg overflow-hidden">
        <Editor
          height="100%"
          defaultLanguage="javascript"
          theme="vs-dark"
          onMount={(editorInstance) => setEditor(editorInstance)}
        />
      </section>
    </main>
  )
}

export default App