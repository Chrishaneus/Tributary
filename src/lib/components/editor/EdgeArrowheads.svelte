<script lang="ts" module>
  /** The arrowhead colors: a connection's own state, or selected, which wins. */
  export type ArrowheadColor = "idle" | "selected" | "flowing" | "taken";

  /** The marker-end value for a connection's arrowhead. */
  export const arrowheadUrl = (color: ArrowheadColor) => `url(#wf-arrowhead-${color})`;
</script>

<script lang="ts">
  // The connections' arrowheads, one per color. Svelte Flow's own markers are shared by every connection
  // of the same color, so they can't follow a selected connection or the path a run took; each connection
  // picks one of these instead (WorkflowEdge.svelte). A dimmed connection dims its arrowhead with it.
  // Rendered inside the canvas, so the colors come from its CSS variables (canvas.css).
  const COLORS: ArrowheadColor[] = ["idle", "selected", "flowing", "taken"];
</script>

<svg class="wf-arrowheads" aria-hidden="true">
  <defs>
    {#each COLORS as color (color)}
      <!-- The same shape and size as Svelte Flow's closed arrow. -->
      <marker
        id="wf-arrowhead-{color}"
        class="wf-arrowhead wf-arrowhead-{color}"
        markerWidth="12.5"
        markerHeight="12.5"
        viewBox="-10 -10 20 20"
        markerUnits="strokeWidth"
        orient="auto-start-reverse"
        refX="0"
        refY="0"
      >
        <polyline stroke-linecap="round" stroke-linejoin="round" points="-5,-4 0,0 -5,4 -5,-4" />
      </marker>
    {/each}
  </defs>
</svg>
