import { createContext, useContext } from "react";
import type { NodeStatus } from "../shared/types";

export interface NodeRunState {
  status: NodeStatus;
  output: string;
  error?: string;
  meta?: Record<string, unknown>;
}

/** Live run state per node id. Kept out of node data so it never gets saved with the workflow. */
export const RunStateContext = createContext<Record<string, NodeRunState>>({});

export const useNodeRunState = (id: string): NodeRunState | undefined => useContext(RunStateContext)[id];
