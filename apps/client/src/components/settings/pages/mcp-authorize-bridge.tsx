// Fork addition (feat/mcp-oauth). Not an upstream file.
//
// Bridge between the SPA login and the MCP OAuth authorize endpoint. The
// sidecar's `/mcp/oauth/authorize` sends signed-out browsers to
// `/login?redirect=/mcp-authorize?q=<original authorize query>`; SPA routing
// cannot reach a server endpoint, so after sign-in this route does a
// full-page load of the authorize URL (marked `from_login=1` so the sidecar
// can break a redirect loop instead of bouncing again).
import { useEffect } from "react";
import { Center, Loader } from "@mantine/core";

export default function McpAuthorizeBridge() {
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("q") ?? "";
    // Only ever navigate to the fixed same-origin authorize path; `q` is just
    // its query string, never a URL.
    const params = new URLSearchParams(q);
    params.set("from_login", "1");
    window.location.replace(`/mcp/oauth/authorize?${params.toString()}`);
  }, []);

  return (
    <Center h="100vh">
      <Loader />
    </Center>
  );
}
