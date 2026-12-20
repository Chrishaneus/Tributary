// See https://svelte.dev/docs/kit/types#app.d.ts
declare global {
  namespace App {
    interface PageState {
      /** The settings page is open over the editor (shallow routing to /settings). */
      settings?: boolean;
    }
  }
}

export {};
