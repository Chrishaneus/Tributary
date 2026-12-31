<script lang="ts">
  import SecretName from "#lib/components/controls/SecretName.svelte";
  import TextField from "#lib/components/controls/TextField.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import NumberField from "#lib/components/controls/NumberField.svelte";
  import Choice from "#lib/components/controls/Choice.svelte";
  import { fieldId } from "#lib/components/inspector/fields.ts";
  import { Label } from "#lib/components/ui/label/index.js";
  import type { DatabaseConfig } from "#lib/common/types.ts";
  import { MAX_DB_ROWS } from "#lib/common/validation/limits.ts";

  /** Settings fields of Database nodes. */
  let {
    nodeId,
    config: db,
    set,
  }: {
    nodeId: string;
    config: DatabaseConfig;
    set: (patch: Partial<DatabaseConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);
  const marker = $derived(db.engine === "postgres" ? "$1, $2…" : "?");
</script>

<div class="row">
  <div class="field" style="flex: 0 0 120px">
    <Label for={inputId("engine")}>Database</Label>
    <Choice
      id={inputId("engine")}
      value={db.engine}
      options={[
        { value: "postgres", label: "Postgres" },
        { value: "sqlite", label: "SQLite" },
      ]}
      onchange={(value) => set({ engine: value })}
    />
  </div>
  {#if db.engine === "postgres"}
    <TextField
      id={inputId("connection")}
      label="Connection secret"
      class="mono"
      value={db.connectionSecret}
      onchange={(value) => set({ connectionSecret: value })}
    />
  {:else}
    <TextField
      id={inputId("sqlite-file")}
      label="Database file"
      class="mono"
      placeholder="shop.db"
      value={db.sqlitePath}
      onchange={(value) => set({ sqlitePath: value })}
    />
  {/if}
</div>
<TextareaField
  id={inputId("query")}
  label="SQL"
  class="mono"
  rows={6}
  spellcheck={false}
  value={db.query}
  onchange={(value) => set({ query: value })}
/>
<TextareaField
  id={inputId("params")}
  label={`Parameters, one per line (for ${marker})`}
  class="mono"
  rows={3}
  value={db.params}
  onchange={(value) => set({ params: value })}
/>
<NumberField
  id={inputId("max-rows")}
  label="At most this many rows"
  min="1"
  max={MAX_DB_ROWS}
  value={db.maxRows}
  onchange={(value) => set({ maxRows: value })}
/>
<p class="hint">
  Queries are read-only: Postgres runs them in a read-only transaction that's rolled back, and SQLite files are opened
  read-only. Put values from the input under Parameters, for example <code>{"{{input}}"}</code>, and refer to them as
  {marker} in the SQL. They never become part of the SQL text, so they can't change the query.
  {#if db.engine === "postgres"}Set <SecretName name={db.connectionSecret} /> in <code>.env</code> to a URL such as
    <code>postgres://user:password@host:5432/db</code>.{:else}The file must be inside the files folder (<code>
      data/files
    </code>).{/if} The output is a JSON list of rows.
</p>
