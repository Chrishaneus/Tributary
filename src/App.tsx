import {
  addEdge,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_MODEL, NODE_DEFAULTS, NODE_META } from "../shared/defaults";
import type { ClaudeConfig, NodeKind, Preset, RunEvent, Workflow, WorkflowEdge, WorkflowNode, WorkflowNodeData } from "../shared/types";
import { api, runWorkflow } from "./api";
import { Inspector } from "./components/Inspector";
import { RunPanel, type RunLogEntry } from "./components/RunPanel";
import { PresetList } from "./components/PresetList";
import { DRAG_MIME, Sidebar } from "./components/Sidebar";
import { WorkflowNode as WorkflowNodeView, type FlowNode } from "./components/WorkflowNode";
import { RunStateContext, type NodeRunState } from "./runState";

const nodeTypes = { workflow: WorkflowNodeView };

const shortId = () => Math.random().toString(36).slice(2, 7);

function makeNode(kind: NodeKind, position: { x: number; y: number }, defaultModel: string): FlowNode {
  const defaults = NODE_DEFAULTS[kind];
  const config = kind === "claude" ? { ...(defaults.config as ClaudeConfig), model: defaultModel } : { ...defaults.config };
  return {
    id: `${kind}-${shortId()}`,
    type: "workflow",
    position,
    data: { kind, label: defaults.label, config } as WorkflowNodeData,
  };
}

/** A new workflow starts as: trigger → Claude → output. */
function starterWorkflow(defaultModel: string): Workflow {
  const trigger = makeNode("trigger", { x: 0, y: 0 }, defaultModel);
  const claude = makeNode("claude", { x: 280, y: 0 }, defaultModel);
  const output = makeNode("output", { x: 560, y: 0 }, defaultModel);
  return {
    id: `wf-${Date.now().toString(36)}`,
    name: "Untitled workflow",
    description: "",
    nodes: [trigger, claude, output] as WorkflowNode[],
    edges: [
      { id: `e-${shortId()}`, source: trigger.id, target: claude.id },
      { id: `e-${shortId()}`, source: claude.id, target: output.id },
    ],
  };
}

const now = () => new Date().toLocaleTimeString();

function Editor() {
  const flow = useReactFlow();
  const [defaultModel, setDefaultModel] = useState(DEFAULT_MODEL);
  const initial = useMemo(() => starterWorkflow(DEFAULT_MODEL), []);
  const [meta, setMeta] = useState({ id: initial.id, name: initial.name, description: initial.description });
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>(initial.nodes as FlowNode[]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(initial.edges as Edge[]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saved, setSaved] = useState<Workflow[]>([]);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [status, setStatus] = useState("");

  const [runInput, setRunInput] = useState("");
  const [running, setRunning] = useState(false);
  const [runState, setRunState] = useState<Record<string, NodeRunState>>({});
  const [runLog, setRunLog] = useState<RunLogEntry[]>([]);
  const [outputs, setOutputs] = useState<Record<string, string>>({});
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    api.health().then((h) => setDefaultModel(h.defaultModel)).catch(() => setStatus("Can't reach the server. Is `npm run dev` running?"));
    api.listWorkflows().then(setSaved).catch(() => {});
    api.presets().then(setPresets).catch(() => {});
  }, []);

  const flash = (text: string) => {
    setStatus(text);
    setTimeout(() => setStatus((s) => (s === text ? "" : s)), 3000);
  };

  const currentWorkflow = useCallback(
    (): Workflow => ({
      ...meta,
      nodes: nodes.map(({ id, type, position, data }) => ({ id, type: type ?? "workflow", position, data })) as WorkflowNode[],
      edges: edges.map(({ id, source, target, sourceHandle, targetHandle }) => ({ id, source, target, sourceHandle, targetHandle })) as WorkflowEdge[],
    }),
    [meta, nodes, edges],
  );

  const loadWorkflow = useCallback(
    (wf: Workflow) => {
      setMeta({ id: wf.id, name: wf.name, description: wf.description });
      setNodes(wf.nodes.map((n) => ({ ...n, data: structuredClone(n.data) })) as FlowNode[]);
      setEdges(wf.edges as Edge[]);
      setSelectedId(null);
      setRunState({});
      setRunLog([]);
      setOutputs({});
      setRunInput("");
      requestAnimationFrame(() => flow.fitView({ padding: 0.2 }));
    },
    [flow, setNodes, setEdges],
  );

  /** Opens a preset as a new, unsaved workflow so the preset itself never changes. */
  const openPreset = (preset: Preset) => {
    const { category: _category, ...wf } = structuredClone(preset);
    loadWorkflow({ ...wf, id: `wf-${Date.now().toString(36)}` });
    flash(`Loaded preset "${preset.name}". Save to keep your changes.`);
  };

  const onConnect = useCallback(
    (c: Connection) => setEdges((eds) => addEdge({ ...c, id: `e-${shortId()}` }, eds)),
    [setEdges],
  );

  const addNode = useCallback(
    (kind: NodeKind, position?: { x: number; y: number }) => {
      const pos =
        position ??
        flow.screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
      const node = makeNode(kind, pos, defaultModel);
      setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), { ...node, selected: true }]);
      setSelectedId(node.id);
    },
    [flow, defaultModel, setNodes],
  );

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const kind = e.dataTransfer.getData(DRAG_MIME) as NodeKind;
    if (!kind || !(kind in NODE_META)) return;
    addNode(kind, flow.screenToFlowPosition({ x: e.clientX - 100, y: e.clientY - 30 }));
  };

  const updateNodeData = (id: string, data: WorkflowNodeData) =>
    setNodes((ns) => ns.map((n) => (n.id === id ? { ...n, data } : n)));

  const deleteNode = (id: string) => {
    setNodes((ns) => ns.filter((n) => n.id !== id));
    setEdges((es) => es.filter((e) => e.source !== id && e.target !== id));
    setSelectedId(null);
  };

  const save = async () => {
    try {
      const result = await api.saveWorkflow(currentWorkflow());
      setSaved((list) => [result, ...list.filter((w) => w.id !== result.id)]);
      flash("Saved");
    } catch (err) {
      flash(`Save failed: ${(err as Error).message}`);
    }
  };

  const removeSaved = async (wf: Workflow) => {
    if (!confirm(`Delete "${wf.name}"? This can't be undone.`)) return;
    await api.deleteWorkflow(wf.id);
    setSaved((list) => list.filter((w) => w.id !== wf.id));
  };

  const log = (text: string, kind: RunLogEntry["kind"] = "info") =>
    setRunLog((l) => [...l, { time: now(), text, kind }]);

  const labelOf = (id: string) => nodes.find((n) => n.id === id)?.data.label ?? id;

  const handleEvent = (event: RunEvent) => {
    switch (event.type) {
      case "node-start":
        setRunState((s) => ({ ...s, [event.nodeId]: { status: "running", output: "" } }));
        log(`${labelOf(event.nodeId)} started`);
        break;
      case "node-delta":
        setRunState((s) => {
          const prev = s[event.nodeId] ?? { status: "running", output: "" };
          return { ...s, [event.nodeId]: { ...prev, output: prev.output + event.text } };
        });
        break;
      case "node-end":
        setRunState((s) => ({ ...s, [event.nodeId]: { status: "success", output: event.output, meta: event.meta } }));
        log(
          `${labelOf(event.nodeId)} finished${event.meta?.truncated ? " (output was cut off at the token limit)" : ""}`,
          event.meta?.truncated ? "error" : "success",
        );
        break;
      case "node-skip":
        setRunState((s) => ({ ...s, [event.nodeId]: { status: "skipped", output: "" } }));
        log(`${labelOf(event.nodeId)} skipped`);
        break;
      case "node-error":
        setRunState((s) => ({ ...s, [event.nodeId]: { status: "error", output: "", error: event.error } }));
        log(`${labelOf(event.nodeId)}: ${event.error}`, "error");
        break;
      case "run-end":
        setOutputs(event.outputs);
        if (event.ok) log("Run complete", "success");
        else if (event.error) log(`Run stopped: ${event.error}`, "error");
        break;
    }
  };

  const run = async () => {
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setSelectedId(null);
    setNodes((ns) => ns.map((n) => ({ ...n, selected: false })));
    setRunState(Object.fromEntries(nodes.map((n) => [n.id, { status: "pending", output: "" } as NodeRunState])));
    setOutputs({});
    setRunLog([{ time: now(), text: "Run started", kind: "info" }]);
    try {
      await runWorkflow(currentWorkflow(), runInput, handleEvent, controller.signal);
    } catch (err) {
      if (!controller.signal.aborted) log((err as Error).message, "error");
      else log("Run cancelled", "error");
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  };

  const selected = nodes.find((n) => n.id === selectedId);

  return (
    <RunStateContext.Provider value={runState}>
      <div className="app">
        <header className="topbar">
          <div className="brand">
            <span className="brand-mark">✦</span> Workflows
          </div>
          <input
            className="wf-name"
            value={meta.name}
            onChange={(e) => setMeta((m) => ({ ...m, name: e.target.value }))}
            aria-label="Workflow name"
          />
          <span className="status-text">{status}</span>
          <div className="topbar-actions">
            <button className="secondary" onClick={() => loadWorkflow(starterWorkflow(defaultModel))}>
              New
            </button>
            <button className="secondary" onClick={save}>
              Save
            </button>
            {running ? (
              <button className="secondary" onClick={() => abortRef.current?.abort()}>
                ■ Stop
              </button>
            ) : (
              <button className="primary" onClick={run}>
                ▶ Run
              </button>
            )}
          </div>
        </header>

        <Sidebar
          saved={saved}
          currentId={meta.id}
          onAddNode={(kind) => addNode(kind)}
          onOpen={loadWorkflow}
          onDelete={removeSaved}
        >
          <PresetList presets={presets} onOpen={openPreset} />
        </Sidebar>

        <main className="canvas" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={(_, n) => setSelectedId(n.id)}
            onPaneClick={() => setSelectedId(null)}
            onNodesDelete={(deleted) => deleted.some((n) => n.id === selectedId) && setSelectedId(null)}
            defaultEdgeOptions={{ animated: running }}
            forceColorMode="dark"
            fitView
            fitViewOptions={{ padding: 0.2 }}
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
            <Controls />
            <MiniMap pannable zoomable nodeColor={(n) => NODE_META[(n.data as WorkflowNodeData).kind].color} />
          </ReactFlow>
        </main>

        <aside className="panel">
          {selected ? (
            <Inspector
              key={selected.id}
              nodeId={selected.id}
              data={selected.data}
              onChange={(data) => updateNodeData(selected.id, data)}
              onDelete={() => deleteNode(selected.id)}
            />
          ) : (
            <RunPanel
              input={runInput}
              onInput={setRunInput}
              running={running}
              onRun={run}
              onStop={() => abortRef.current?.abort()}
              log={runLog}
              outputs={outputs}
              nodes={currentWorkflow().nodes}
              description={meta.description}
              onDescription={(description) => setMeta((m) => ({ ...m, description }))}
            />
          )}
        </aside>
      </div>
    </RunStateContext.Provider>
  );
}

export default function App() {
  return (
    <ReactFlowProvider>
      <Editor />
    </ReactFlowProvider>
  );
}
