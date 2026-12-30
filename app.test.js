const test = require("node:test");
const assert = require("node:assert");
const { spawn } = require("node:child_process");

test("server.js starts and responds on HTTP", async (t) => {
  const port = 3999;
  const child = spawn(process.execPath, ["server.js"], {
    env: { ...process.env, PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"]
  });

  t.after(() => {
    child.kill();
  });

  // Wait briefly for Express to bind
  await new Promise((resolve) => setTimeout(resolve, 800));

  const res = await fetch(`http://127.0.0.1:${port}/`);
  assert.ok(res.status >= 200 && res.status < 500, `Unexpected status: ${res.status}`);
});