import http from "node:http";
import { spawn } from "node:child_process";

const npmCommand = process.platform === "win32" ? "npm" : "npm";
const api = spawn(`${npmCommand} run dev:api`, { stdio: "inherit", shell: true });

function waitForApi(timeoutMs = 60_000) {
  const startedAt = Date.now();
  return new Promise((resolve, reject) => {
    const probe = () => {
      const request = http.get("http://127.0.0.1:3000/api/auth/setup", response => {
        response.resume();
        if (response.statusCode === 200) {
          resolve();
          return;
        }
        retry();
      });
      request.once("error", retry);
      request.setTimeout(2_000, () => request.destroy());
    };
    const retry = () => {
      if (Date.now() - startedAt >= timeoutMs) {
        reject(new Error("API did not become ready on port 3000."));
      } else {
        setTimeout(probe, 250);
      }
    };
    probe();
  });
}

let web;
try {
  await waitForApi();
  web = spawn(`${npmCommand} run dev:web`, { stdio: "inherit", shell: true });
} catch (error) {
  console.error(error instanceof Error ? error.message : "Could not start the development servers.");
  api.kill();
  process.exitCode = 1;
}

const stop = () => {
  web?.kill();
  api.kill();
};

process.on("SIGINT", stop);
process.on("SIGTERM", stop);
api.on("exit", code => {
  if (code && code !== 0) process.exitCode = code;
});
web?.on("exit", code => {
  if (code && code !== 0) process.exitCode = code;
  api.kill();
});
