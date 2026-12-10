import { useEffect, useRef, useState } from "react";
import { EditorView, basicSetup } from "codemirror";
import { yCollab } from "y-codemirror.next";
import { Awareness } from "y-protocols/awareness";

export default function ProjectEditor({ doc }) {
    const files = doc.getMap("files");
    const [entries, setEntries] = useState(() => Array.from(files.entries()));
    const [activeId, setActiveId] = useState("code");
    const [name, setName] = useState("");
    const [message, setMessage] = useState("");
    const editorHost = useRef(null);

    // Refresh the sidebar when anyone creates or renames a file.
    useEffect(() => {
        function refreshFiles() {
            setEntries(Array.from(files.entries()));
        }

        files.observe(refreshFiles);
        refreshFiles();
        return () => files.unobserve(refreshFiles);
    }, [files]);

    // Bind CodeMirror to the text of the file selected in this tab.
    useEffect(() => {
        const text = doc.getText(activeId);
        const awareness = new Awareness(doc);

        const editor = new EditorView({
            doc: text.toString(),
            extensions: [basicSetup, yCollab(text, awareness)],
            parent: editorHost.current
        });

        return () => {
            editor.destroy();
            awareness.destroy();
        };
    }, [doc, activeId]);

    function saveFileName(action) {
        const nextName = name.trim();

        if (!nextName) {
            setMessage("Enter a file name first.");
            return;
        }

        const duplicate = Array.from(files.entries()).some(([id, label]) =>
            label === nextName && (action === "create" || id !== activeId)
        );

        if (duplicate) {
            setMessage("A file with that name already exists.");
            return;
        }

        if (action === "create") {
            const id = `file:${crypto.randomUUID()}`;
            files.set(id, nextName);
            setActiveId(id);
        } else {
            files.set(activeId, nextName);
        }

        setName("");
        setMessage("");
    }

    return (
        <section className="workspace">
            <aside aria-label="Project files">
                <h3>Files</h3>
                <ul>
                    {entries.map(([id, label]) => (
                        <li key={id}>
                            <button
                                type="button"
                                aria-pressed={id === activeId}
                                onClick={() => setActiveId(id)}
                            >
                                {label}
                            </button>
                        </li>
                    ))}
                </ul>

                <label>
                    File name{" "}
                    <input
                        value={name}
                        placeholder="Utils.java"
                        onChange={(event) => setName(event.target.value)}
                    />
                </label>
                <button type="button" onClick={() => saveFileName("create")}>
                    Create file
                </button>
                <button type="button" onClick={() => saveFileName("rename")}>
                    Rename current file
                </button>
                {message && <p role="status">{message}</p>}
            </aside>

            <div className="editor-pane">
                <h3>{files.get(activeId)}</h3>
                <div className="editor-host" ref={editorHost} />
            </div>
        </section>
    );
}