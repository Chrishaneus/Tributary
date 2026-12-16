import { NODE_META } from "../../shared/defaults";
import type { NodeKind, Workflow } from "../../shared/types";

export const DRAG_MIME = "application/x-workflow-node";
const KINDS: NodeKind[] = ["trigger", "claude", "http", "template", "condition", "output"];

interface Props {
  saved: Workflow[];
  currentId: string;
  onAddNode: (kind: NodeKind) => void;
  onOpen: (wf: Workflow) => void;
  onDelete: (wf: Workflow) => void;
  children?: React.ReactNode;
}

export function Sidebar({ saved, currentId, onAddNode, onOpen, onDelete, children }: Props) {
  return (
    <aside className="sidebar">
      <div className="section-title">Nodes</div>
      <p className="hint">Drag onto the canvas, or click to add.</p>
      <div className="palette">
        {KINDS.map((kind) => {
          const meta = NODE_META[kind];
          return (
            <button
              key={kind}
              className="palette-item"
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData(DRAG_MIME, kind);
                e.dataTransfer.effectAllowed = "move";
              }}
              onClick={() => onAddNode(kind)}
              title={meta.description}
            >
              <span className="wf-node-icon" style={{ background: meta.color }}>
                {meta.icon}
              </span>
              <span>
                <strong>{meta.title}</strong>
                <small>{meta.description}</small>
              </span>
            </button>
          );
        })}
      </div>

      {children}

      <div className="section-title">Saved workflows</div>
      {saved.length === 0 && <p className="hint">Nothing saved yet.</p>}
      <ul className="list">
        {saved.map((wf) => (
          <li key={wf.id} className={wf.id === currentId ? "active" : ""}>
            <button className="link" onClick={() => onOpen(wf)} title={wf.description}>
              {wf.name}
            </button>
            <button className="icon" onClick={() => onDelete(wf)} title="Delete workflow" aria-label={`Delete ${wf.name}`}>
              ×
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}
