import {
  afterEach,
  expect,
  it,
} from "vitest";
import { errorJson } from "#lib/server/http/error-response.ts";
import { signInPage } from "#lib/server/http/sign-in-page.ts";

afterEach(() => {
  delete process.env.SECRET_ERROR_TEST;
});

it("hides secrets in the errors routes answer with", async () => {
  process.env.SECRET_ERROR_TEST = "quoted-by-a-server";
  const response = errorJson(new Error("The key quoted-by-a-server was refused."), 502);

  expect(response.status).toBe(502);
  expect(await response.json()).toEqual({ message: "The key [secret ERROR_TEST] was refused." });
});

it("shows what a sign-in's server said as text, never as markup", async () => {
  const response = signInPage("Not signed in", `<script>alert("x")</script>`, 400);
  const html = await response.text();

  expect(html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
  expect(html).not.toContain("<script>");
  expect(response.headers.get("content-security-policy")).toContain("default-src 'none'");
});
