/** A run's row in the history database, without its steps. */
export interface RunSummaryRow {
  id: string;
  workflow_id: string;
  workflow_name: string;
  trigger: string;
  started_at: string;
  finished_at: string | null;
  ok: number | null;
  error: string | null;
}
