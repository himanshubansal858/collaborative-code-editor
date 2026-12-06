import { useState } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { javascript } from "@codemirror/lang-javascript";

const extensions = [javascript()];

export default function App() {
  const [code, setCode] = useState("function add(a, b) {\n  return a + b;\n}");

  return (
    <main>
      <h1>Collaborative Code Editor</h1>
      <CodeMirror
        value={code}
        onChange={setCode}
        extensions={extensions}
        height="400px"
        theme="dark"
      />
    </main>
  );
}