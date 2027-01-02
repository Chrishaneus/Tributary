import {
  describe,
  expect,
  it,
} from "vitest";
import { htmlToText } from "#lib/server/nodes/web/html-text.ts";

describe("htmlToText", () => {
  it("keeps the title and readable text, with blank lines between blocks", () => {
    const html = `<!doctype html><html><head><title>My &amp; Page</title><style>p{color:red}</style>
      <script>alert("x")</script></head><body><nav>Home</nav><h1>Hello</h1><p>First   para&nbsp;here.</p>
      <p>Second <b>para</b> &#8212; done &#x2713;</p><!-- hidden --></body></html>`;
    expect(htmlToText(html)).toBe("My & Page\n\nHome\n\nHello\n\nFirst para here.\n\nSecond para — done ✓");
  });

  it("keeps link targets for absolute links", () => {
    expect(htmlToText('<p>Read <a href="https://example.com/doc">the docs</a> or <a href="/rel">this</a>.</p>')).toBe(
      "Read the docs [https://example.com/doc] or this.",
    );
  });

  it("leaves plain text alone", () => {
    expect(htmlToText("just text")).toBe("just text");
  });
});
