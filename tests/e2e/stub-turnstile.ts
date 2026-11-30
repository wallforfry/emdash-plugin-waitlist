import { createServer } from "node:http";

/** Stands in for Cloudflare's siteverify: any token passes with the expected secret, except the rejected one. */
const [, , port, expectedSecret, rejectedToken] = process.argv;

createServer((request, response) => {
  const chunks: Buffer[] = [];
  request.on("data", (chunk: Buffer) => chunks.push(chunk));
  request.on("end", () => {
    const form = new URLSearchParams(Buffer.concat(chunks).toString());
    const token = form.get("response") ?? "";
    const success =
      request.method === "POST" && form.get("secret") === expectedSecret && token !== "" && token !== rejectedToken;
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ success }));
  });
}).listen(Number(port), "127.0.0.1");
