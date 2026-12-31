<script lang="ts">
  import Choice from "#lib/components/controls/Choice.svelte";
  import { fieldId, inputValue as value } from "#lib/components/inspector/fields.ts";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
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
      onchange={(v) => set({ engine: v })}
    />
  </div>
  {#if db.engine === "postgres"}
    <div class="field">
      <Label for={inputId("connection")}>Connection secret</Label>
      <Input
        id={inputId("connection")}
        class="mono"
        value={db.connectionSecret}
        oninput={(e) => set({ connectionSecret: value(e) })}
      />
    </div>
  {:else}
    <div class="field">
      <Label for={inputId("sqlite-file")}>Database file</Label>
      <Input
        id={inputId("sqlite-file")}
        class="mono"
        value={db.sqlitePath}
        oninput={(e) => set({ sqlitePath: value(e) })}
        placeholder="shop.db"
      />
    </div>
  {/if}
</div>
<div class="field">
  <Label for={inputId("query")}>SQL</Label>
  <Textarea
    id={inputId("query")}
    class="mono"
    rows={6}
    spellcheck={false}
    value={db.query}
    oninput={(e) => set({ query: value(e) })}
  />
</div>
<div class="field">
  <Label for={inputId("params")}>Parameters, one per line (for {marker})</Label>
  <Textarea id={inputId("params")} class="mono" rows={3} value={db.params} oninput={(e) => set({ params: value(e) })} />
</div>
<div class="field">
  <Label for={inputId("max-rows")}>At most this many rows</Label>
  <Input
    id={inputId("max-rows")}
    type="number"
    min="1"
    max={MAX_DB_ROWS}
    value={db.maxRows}
    oninput={(e) => set({ maxRows: Number(value(e)) })}
  />
</div>
<p class="hint">
  Queries are read-only: Postgres runs them in a read-only transaction that's rolled back, and SQLite files are opened
  read-only. Put values from the input under Parameters, for example <code>{"{{input}}"}</code>, and refer to them as
  {marker} in the SQL. They never become part of the SQL text, so they can't change the query.
  {#if db.engine === "postgres"}Set <code>SECRET_{db.connectionSecret || "NAME"}</code> in <code>.env</code> to a URL
    such as <code>postgres://user:password@host:5432/db</code>.{:else}The file must be inside the files folder (<code>
      data/files
    </code>).{/if} The output is a JSON list of rows.
</p>
